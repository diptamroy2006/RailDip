from __future__ import annotations

import re
import threading
import time
from datetime import date as date_cls, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from ntes import NTESClient

from engine.history import (
    fetch_coach_composition,
    fetch_third_party_history,
    get_cached_history,
    parse_delay_text,
    save_cached_history,
)
from engine.router import RailRouter, format_hhmm, mask_to_days, train_category

IST = timezone(timedelta(hours=5, minutes=30))
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
MONTH_INDEX = {m.upper(): i + 1 for i, m in enumerate(MONTHS)}

LIVE_MEM_TTL = 90
MAX_CACHE_ENTRIES = 200

_cache_lock = threading.Lock()
_live_cache: Dict[Tuple[str, str], Tuple[float, Dict[str, Any]]] = {}
_station_cache: Dict[Tuple[str, int], Tuple[float, Dict[str, Any]]] = {}


def now_ist() -> datetime:
    return datetime.now(IST)


def today_ist_iso() -> str:
    return now_ist().strftime("%Y-%m-%d")


def iso_to_ntes_date(date_str: str) -> str:
    dt = datetime.strptime(date_str, "%Y-%m-%d")
    return f"{dt.day:02d}-{MONTHS[dt.month - 1]}-{dt.year}"


def _parse_int(val: Any, default: int = 0) -> int:
    text = str(val or "").strip()
    m = re.match(r"^-?\d+", text)
    if m:
        return int(m.group(0))
    return default


def _clean_time(val: Any) -> str:
    raw = str(val or "").strip()
    if not raw:
        return ""
    up = raw.upper()
    if "UA" in up or up in ("NA", "N/A", "--", "-", "NIL", "NONE", "CANCEL", "CANCELLED"):
        return ""
    if "SOURCE" in up or up == "SRC":
        return "SRC"
    if "DEST" in up or up == "DST":
        return "DST"
    m = re.search(r"\b(\d{1,2}):(\d{2})\b", raw)
    if m:
        return f"{int(m.group(1)):02d}:{m.group(2)}"
    return ""


def _clock_minutes(hhmm: str) -> Optional[int]:
    m = re.fullmatch(r"(\d{2}):(\d{2})", hhmm or "")
    if not m:
        return None
    return int(m.group(1)) * 60 + int(m.group(2))


def _extract_day_number(raw_texts: List[Any], start_dt: date_cls) -> Optional[int]:
    for val in raw_texts:
        s = str(val or "")
        m = re.search(r"\b(\d{1,2})-([A-Za-z]{3})(?:-(\d{4}))?\b", s)
        if not m:
            continue
        day_num = int(m.group(1))
        mon_num = MONTH_INDEX.get(m.group(2).upper())
        if not mon_num:
            continue
        if m.group(3):
            yr = int(m.group(3))
        else:
            yr = start_dt.year
            if start_dt.month == 12 and mon_num == 1:
                yr += 1
            elif start_dt.month == 1 and mon_num == 12:
                yr -= 1
        try:
            d_obj = date_cls(yr, mon_num, day_num)
            diff = (d_obj - start_dt).days
            if 0 <= diff <= 6:
                return diff + 1
        except ValueError:
            continue
    return None


def _format_delay_text(delay_min: int) -> str:
    if delay_min <= 0:
        return "On Time"
    if delay_min < 60:
        return f"Delayed by {delay_min} min"
    hrs, mins = divmod(delay_min, 60)
    hr_lbl = "hr" if hrs == 1 else "hrs"
    if mins == 0:
        return f"Delayed by {hrs} {hr_lbl}"
    return f"Delayed by {hrs} {hr_lbl} {mins} min"


def _compute_smart_live_label(
    result: Dict[str, Any],
    stations: List[Dict[str, Any]],
    active_idx: int,
    at_non_stop: bool,
    last_name: str,
    covered_km: int,
    matched_ns_dist: Optional[int],
) -> Tuple[str, bool, int]:
    """
    Returns (label, is_standing, last_anchor_km) matching:
      1. Standing at stoppage or non-stop -> 'At XXXX'
      2. Left a stoppage or non-stop -> 'Departed XXXX'
      3. Between two stations -> 'Near XXXX' (nearest stoppage or non-stop)
      4. Scheduled stoppage <= 5 km away -> 'X km to XXXX'
    """
    mode = result.get("mode")
    if mode in ("schedule", "schedule_fallback"):
        return ("Scheduled timetable", False, 0)

    if result.get("arrived_destination") and stations:
        dest = stations[-1]
        return (f"At {dest['name']}", True, _parse_int(dest.get("distance_km"), covered_km))

    if active_idx < 0 or not stations:
        return (result.get("current_position") or "Yet to depart", False, 0)

    cur_st = stations[active_idx]
    cur_km = _parse_int(cur_st.get("distance_km"), 0)
    summary_l = (result.get("status_summary") or result.get("current_position") or "").strip().lower()
    ev = str(result.get("last_event") or "").strip().upper()

    left_non_stop = (
        ev in ("D", "P")
        or summary_l.startswith("departed")
        or summary_l.startswith("crossed")
        or summary_l.startswith("passed")
    )
    arrived_non_stop = (
        ev == "A" or summary_l.startswith("arrived") or summary_l.startswith("at ")
    ) and not left_non_stop

    # Rule 1: Standing at a scheduled stopping station
    if not at_non_stop and cur_st.get("arrived") and not cur_st.get("departed"):
        return (f"At {cur_st['name']}", True, cur_km)

    # Rule 1: Standing at a non-stopping station
    ns_km = matched_ns_dist if (matched_ns_dist is not None and matched_ns_dist >= 0) else covered_km
    if at_non_stop and last_name and arrived_non_stop and covered_km <= ns_km:
        return (f"At {last_name}", True, ns_km)

    # Train is in motion
    if at_non_stop and last_name:
        last_anchor_km = ns_km
        last_anchor_name = last_name
    else:
        last_anchor_km = cur_km
        last_anchor_name = cur_st["name"]

    nxt_st = stations[active_idx + 1] if active_idx + 1 < len(stations) else None
    nxt_km = _parse_int(nxt_st.get("distance_km"), 0) if nxt_st else 0
    rem_to_next_stop = (nxt_km - covered_km) if nxt_st else 999999
    moved_from_last = covered_km - last_anchor_km

    # Rule 4: Approaching next scheduled stoppage within 5 km
    if nxt_st and 0 < rem_to_next_stop <= 5 and (moved_from_last > 0 or at_non_stop):
        return (f"{rem_to_next_stop} km to {nxt_st['name']}", False, last_anchor_km)

    # Rule 2: Just departed a stoppage or non-stopping station
    if moved_from_last <= 1:
        return (f"Departed {last_anchor_name}", False, last_anchor_km)

    # Rule 4 fallback when stops are <= 5 km apart
    if nxt_st and 0 < rem_to_next_stop <= 5:
        return (f"{rem_to_next_stop} km to {nxt_st['name']}", False, last_anchor_km)

    # Rule 3: Between two stations -> nearest stoppage or non-stopping station
    candidates: List[Tuple[int, str]] = [(cur_km, cur_st["name"])]
    for ns in cur_st.get("intermediate_stations") or []:
        ns_d = ns.get("distance_km")
        if ns_d is not None:
            candidates.append((_parse_int(ns_d, cur_km), ns.get("name") or ns.get("code") or ""))
    if nxt_st:
        candidates.append((nxt_km, nxt_st["name"]))

    best_name = last_anchor_name
    best_diff = 10**9
    for cand_km, cand_name in candidates:
        if not cand_name:
            continue
        diff = abs(cand_km - covered_km)
        # On exact tie, prefer the station ahead in the direction of travel
        if diff < best_diff or (diff == best_diff and cand_km >= covered_km):
            best_diff = diff
            best_name = cand_name

    return (f"Near {best_name}", False, last_anchor_km)


def _assign_days_and_enrich(
    result: Dict[str, Any],
    start_date_iso: str,
    to_station: Optional[str] = None,
) -> Dict[str, Any]:
    stations = result.get("stations") or []
    start_dt = datetime.strptime(start_date_iso, "%Y-%m-%d").date()

    current_day = 1
    prev_clk: Optional[int] = None

    for idx, st in enumerate(stations):
        raw_sta, raw_std = st.get("sta", ""), st.get("std", "")
        raw_eta, raw_etd = st.get("eta", ""), st.get("etd", "")

        explicit_day = _extract_day_number([raw_eta, raw_sta, raw_etd, raw_std], start_dt)
        st["sta"] = _clean_time(raw_sta)
        st["std"] = _clean_time(raw_std)
        st["eta"] = _clean_time(raw_eta)
        st["etd"] = _clean_time(raw_etd)

        ref_clk = _clock_minutes(st["sta"]) or _clock_minutes(st["std"])
        if explicit_day is not None:
            current_day = max(current_day, explicit_day)
        elif st.get("day") and int(st["day"]) >= current_day:
            current_day = int(st["day"])
        elif prev_clk is not None and ref_clk is not None and ref_clk < prev_clk - 60:
            current_day += 1

        if ref_clk is not None:
            prev_clk = ref_clk

        st["day"] = current_day
        st["day_label"] = f"Day {current_day}"
        st["is_day_change"] = idx == 0 or (current_day != stations[idx - 1]["day"])
        if "intermediate_stations" not in st:
            st["intermediate_stations"] = []

    active_idx = -1
    at_non_stop = False
    matched_ns_dist: Optional[int] = None
    last_code = (result.get("last_station_code") or "").strip().upper()
    last_name = (result.get("last_station_name") or "").strip()

    if result.get("mode") in ("live", "archive") and stations:
        if last_code:
            for i, s in enumerate(stations):
                if s["code"] == last_code:
                    active_idx = i
                    break

        if active_idx == -1 and last_code:
            for i, s in enumerate(stations):
                for ns in s.get("intermediate_stations") or []:
                    if (ns.get("code") or "").upper() == last_code:
                        active_idx = i
                        at_non_stop = True
                        if ns.get("distance_km") is not None:
                            matched_ns_dist = _parse_int(ns.get("distance_km"), -1)
                        s["arrived"] = True
                        s["departed"] = True
                        break
                if active_idx != -1:
                    break

        if active_idx == -1:
            for i in range(len(stations) - 1, -1, -1):
                if stations[i].get("arrived") or stations[i].get("departed"):
                    active_idx = i
                    break

        if active_idx >= 0 and last_code and last_code != stations[active_idx]["code"]:
            at_non_stop = True
            stations[active_idx]["arrived"] = True
            stations[active_idx]["departed"] = True

    total_km = _parse_int(result.get("total_distance_km"), 0)
    if total_km <= 0 and stations:
        total_km = _parse_int(stations[-1].get("distance_km"), 0)
    result["total_distance_km"] = total_km

    covered_km = _parse_int(result.get("distance_covered_km"), -1)
    if covered_km < 0:
        if result.get("arrived_destination"):
            covered_km = total_km
        elif matched_ns_dist is not None and matched_ns_dist >= 0:
            covered_km = matched_ns_dist
        elif active_idx >= 0:
            covered_km = _parse_int(stations[active_idx].get("distance_km"), 0)
        else:
            covered_km = 0
    elif matched_ns_dist is not None and matched_ns_dist > covered_km:
        covered_km = matched_ns_dist

    result["distance_covered_km"] = covered_km
    result["progress_pct"] = (
        min(100, max(0, round((covered_km / total_km) * 100))) if total_km > 0 else 0
    )

    next_stop_obj = None
    if stations and not result.get("arrived_destination"):
        nxt_code = (result.get("next_stop_code") or "").upper()
        nxt_st = next((s for s in stations if s["code"] == nxt_code), None) if nxt_code else None
        if not nxt_st and active_idx >= 0 and active_idx + 1 < len(stations):
            nxt_st = stations[active_idx + 1]
        elif not nxt_st and active_idx == -1:
            nxt_st = stations[0]
        if nxt_st:
            nxt_km = _parse_int(nxt_st.get("distance_km"), 0)
            raw_eta = nxt_st.get("eta") or nxt_st.get("sta") or ""
            if raw_eta in ("", "SRC", "DST"):
                raw_eta = nxt_st.get("etd") or nxt_st.get("std") or "--"
            next_stop_obj = {
                "code": nxt_st["code"],
                "name": nxt_st["name"],
                "eta": raw_eta,
                "distance_remaining_km": max(0, nxt_km - covered_km),
                "platform": nxt_st.get("platform") or "",
            }
    result["next_stop"] = next_stop_obj

    to_reach_obj = None
    if stations:
        target_code = (to_station or "").strip().upper()
        target_st = (
            next((s for s in stations if s["code"] == target_code), None)
            if target_code
            else None
        ) or stations[-1]
        tgt_km = _parse_int(target_st.get("distance_km"), total_km)
        to_reach_obj = {
            "code": target_st["code"],
            "name": target_st["name"],
            "eta": target_st.get("eta") or target_st.get("sta") or "--",
            "distance_remaining_km": max(0, tgt_km - covered_km),
            "platform": target_st.get("platform") or "",
        }
    result["to_reach"] = to_reach_obj

    loc_label, is_standing, last_anchor_km = _compute_smart_live_label(
        result=result,
        stations=stations,
        active_idx=active_idx,
        at_non_stop=at_non_stop,
        last_name=last_name,
        covered_km=covered_km,
        matched_ns_dist=matched_ns_dist,
    )

    result["at_non_stop"] = at_non_stop
    result["is_standing"] = is_standing
    result["last_station_km"] = last_anchor_km
    result["last_event"] = str(result.get("last_event") or "").strip().upper()
    result["current_station_label"] = loc_label
    result["active_station_index"] = active_idx
    result["delay_text"] = _format_delay_text(_parse_int(result.get("delay_min"), 0))
    return result


def _build_static_tracking(
    schedule: dict,
    start_date_iso: str,
    mode: str,
    summary: str,
    requested_date: Optional[str] = None,
    station_code: Optional[str] = None,
    to_station: Optional[str] = None,
) -> dict:
    stations = []
    for st in schedule["stops"]:
        stations.append(
            {
                "seq": st["seq"],
                "code": st["code"],
                "name": st["name"],
                "sta": st["arr_time"],
                "std": st["dep_time"],
                "eta": "",
                "etd": "",
                "arrived": False,
                "departed": False,
                "delay_arr": "",
                "delay_dep": "",
                "delay_min": None,
                "platform": "",
                "distance_km": st["distance_km"],
                "day": st["day"],
                "lat": st["lat"],
                "lng": st["lng"],
                "coach_position": "",
                "intermediate_stations": [],
            }
        )
    payload = {
        "train_no": schedule["train_no"],
        "train_name": schedule["train_name"],
        "train_type": schedule["train_type"],
        "category": schedule["category"],
        "classes": schedule["classes"],
        "runs_days": schedule["runs_days"],
        "start_date": start_date_iso,
        "requested_date": requested_date or start_date_iso,
        "journey_station": station_code or schedule["source_code"],
        "source_code": schedule["source_code"],
        "source_name": schedule["source_name"],
        "dest_code": schedule["dest_code"],
        "dest_name": schedule["dest_name"],
        "total_distance_km": schedule["total_distance_km"],
        "distance_covered_km": 0,
        "delay_min": 0,
        "mode": mode,
        "source": "schedule",
        "fallback_to_last_run": False,
        "current_position": summary,
        "status_summary": summary,
        "last_updated": "Scheduled timetable",
        "last_station_code": "",
        "last_station_name": "",
        "last_event": "",
        "next_stop_code": schedule["source_code"],
        "next_stop_name": schedule["source_name"],
        "alert": "",
        "arrived_destination": False,
        "coach_string": "",
        "stations": stations,
    }
    return _assign_days_and_enrich(payload, start_date_iso, to_station=to_station)


def _extract_non_stops(st: Dict[str, Any]) -> List[Dict[str, Any]]:
    raw_list = (
        st.get("WTTSTNS")
        or st.get("nonStopStations")
        or st.get("intermediateStations")
        or st.get("passingStations")
        or st.get("NONSTNS")
        or []
    )
    if not isinstance(raw_list, list):
        return []
    out = []
    for item in raw_list:
        if not isinstance(item, dict):
            continue
        code = str(item.get("SC") or item.get("code") or item.get("stnCode") or "").strip().upper()
        name = str(item.get("SN") or item.get("name") or item.get("stnName") or code).strip()
        pass_time = _clean_time(item.get("ETA") or item.get("STA") or item.get("STD") or "")
        if code or name:
            out.append(
                {
                    "code": code,
                    "name": name,
                    "distance_km": item.get("DIST") if item.get("DIST") is not None else item.get("distance_km"),
                    "pass_time": pass_time,
                }
            )
    return out


def _normalize_live_response(
    raw: Dict[str, Any],
    train_no: str,
    start_date_iso: str,
    router: Optional[RailRouter],
    requested_date: Optional[str] = None,
    station_code: Optional[str] = None,
    to_station: Optional[str] = None,
) -> Dict[str, Any]:
    stns = raw.get("STNS") or []
    if not raw.get("TN") and not stns:
        msg = raw.get("AlertMsg") or raw.get("ErrorMsg") or "No live status found for this train and date."
        raise ValueError(msg)

    schedule = router.get_train_schedule(train_no) if router else None
    sched_by_code = {s["code"]: s for s in (schedule["stops"] if schedule else [])}
    train_meta = router.trains.get(train_no) if router else None

    stations = []
    best_coach_str = ""
    for idx, st in enumerate(stns, start=1):
        code = (st.get("SC") or "").strip().upper()
        s_info = sched_by_code.get(code, {})
        lat, lng = (
            router.station_coords.get(code, (None, None))
            if router
            else (s_info.get("lat"), s_info.get("lng"))
        )
        coach_pos = (
            st.get("departureCoachPosition") or st.get("arrivalCoachPosition") or ""
        ).strip()
        if len(coach_pos) > len(best_coach_str):
            best_coach_str = coach_pos

        darr = str(st.get("DARR") or "").strip()
        ddep = str(st.get("DDEP") or "").strip()
        d_min = parse_delay_text(ddep or darr)

        is_non_stop = st.get("isStop") is False or st.get("ISSTOP") is False
        if is_non_stop and stations:
            stations[-1]["intermediate_stations"].append(
                {
                    "code": code,
                    "name": (st.get("SN") or s_info.get("name") or code).strip(),
                    "distance_km": st.get("DIST"),
                    "pass_time": _clean_time(st.get("ETA") or st.get("STA") or st.get("STD") or ""),
                }
            )
            continue

        stations.append(
            {
                "seq": st.get("Sr") or idx,
                "code": code,
                "name": (st.get("SN") or s_info.get("name") or code).strip(),
                "sta": st.get("STA") or s_info.get("arr_time") or "",
                "std": st.get("STD") or s_info.get("dep_time") or "",
                "eta": st.get("ETA") or "",
                "etd": st.get("ETD") or "",
                "arrived": bool(st.get("ISA")),
                "departed": bool(st.get("ISD")),
                "delay_arr": darr,
                "delay_dep": ddep,
                "delay_min": d_min,
                "platform": str(st.get("PF") or "").strip(),
                "distance_km": st.get("DIST") if st.get("DIST") is not None else s_info.get("distance_km", 0),
                "day": s_info.get("day", 1),
                "lat": lat,
                "lng": lng,
                "coach_position": coach_pos,
                "intermediate_stations": _extract_non_stops(st),
            }
        )

    if best_coach_str and train_meta:
        fetch_coach_composition(train_no, train_meta[1], train_meta[3], ntes_coach_str=best_coach_str)

    payload = {
        "train_no": str(raw.get("TN") or train_no).strip(),
        "train_name": (raw.get("TNM") or (train_meta[0] if train_meta else "")).strip(),
        "train_type": train_meta[1] if train_meta else "",
        "category": schedule["category"] if schedule else "",
        "classes": train_meta[3] if train_meta else [],
        "runs_days": schedule["runs_days"] if schedule else [True] * 7,
        "start_date": start_date_iso,
        "requested_date": requested_date or start_date_iso,
        "journey_station": station_code or (raw.get("SRC") or "").strip().upper(),
        "source_code": (raw.get("SRC") or (schedule["source_code"] if schedule else "")).strip().upper(),
        "source_name": (raw.get("SRCN") or (schedule["source_name"] if schedule else "")).strip(),
        "dest_code": (raw.get("DSTN") or (schedule["dest_code"] if schedule else "")).strip().upper(),
        "dest_name": (raw.get("DSTNN") or (schedule["dest_name"] if schedule else "")).strip(),
        "total_distance_km": raw.get("TTLDIST") or (schedule["total_distance_km"] if schedule else 0),
        "distance_covered_km": raw.get("LDSRC"),
        "delay_min": _parse_int(raw.get("LDEL"), 0),
        "mode": "live",
        "source": "ntes",
        "fallback_to_last_run": False,
        "current_position": raw.get("CPOS") or raw.get("LASTUPD") or "",
        "status_summary": raw.get("LUPDFULL") or raw.get("LASTUPD") or "",
        "last_updated": raw.get("LUPDT") or raw.get("LTIME") or "",
        "last_station_code": (raw.get("LSTN") or "").strip().upper(),
        "last_station_name": (raw.get("LSTNN") or "").strip(),
        "last_event": str(raw.get("LEVNT") or "").strip().upper(),
        "next_stop_code": (raw.get("NPSTN") or "").strip().upper(),
        "next_stop_name": (raw.get("NPSTNN") or "").strip(),
        "alert": (raw.get("AlertMsg") or "").strip(),
        "arrived_destination": bool(raw.get("isArrDSTN")),
        "coach_string": best_coach_str,
        "stations": stations,
    }
    return _assign_days_and_enrich(payload, start_date_iso, to_station=to_station)


def _try_fetch_run_for_start_date(
    clean_no: str,
    start_iso: str,
    today_dt: datetime,
    router: Optional[RailRouter],
    schedule: Optional[dict],
    req_iso: str,
    clean_station: Optional[str],
    to_station: Optional[str],
) -> Optional[Dict[str, Any]]:
    start_dt = datetime.strptime(start_iso, "%Y-%m-%d")
    delta_days = (start_dt - today_dt).days

    if -4 <= delta_days <= 0:
        ntes_date = iso_to_ntes_date(start_iso)
        cache_key = (clean_no, ntes_date)
        now = time.monotonic()

        with _cache_lock:
            hit = _live_cache.get(cache_key)
            if hit and (now - hit[0]) < LIVE_MEM_TTL:
                enriched = _assign_days_and_enrich({**hit[1]}, start_iso, to_station=to_station)
                enriched["requested_date"] = req_iso
                enriched["journey_station"] = clean_station or enriched.get("source_code", "")
                enriched["cached"] = True
                return enriched

        try:
            raw = NTESClient(timeout=5, retries=1).live_status(clean_no, ntes_date)
            if isinstance(raw, dict):
                result = _normalize_live_response(
                    raw, clean_no, start_iso, router, req_iso, clean_station, to_station
                )
                with _cache_lock:
                    if len(_live_cache) >= MAX_CACHE_ENTRIES:
                        oldest_key = min(_live_cache, key=lambda k: _live_cache[k][0])
                        del _live_cache[oldest_key]
                    _live_cache[cache_key] = (now, result)
                save_cached_history(clean_no, start_iso, "ntes", result)
                return {**result, "cached": False}
        except Exception:
            pass

    cached_hist = get_cached_history(clean_no, start_iso)
    if cached_hist:
        cached_hist["requested_date"] = req_iso
        cached_hist["journey_station"] = clean_station or cached_hist.get("source_code", "")
        cached_hist["cached"] = True
        return _assign_days_and_enrich(cached_hist, start_iso, to_station=to_station)

    if -20 <= delta_days < 0:
        archived = fetch_third_party_history(clean_no, start_iso, schedule)
        if archived:
            archived["requested_date"] = req_iso
            archived["journey_station"] = clean_station or archived.get("source_code", "")
            archived["cached"] = False
            return _assign_days_and_enrich(archived, start_iso, to_station=to_station)

    return None


def _runs_on_start_date(clean_no: str, dt: datetime, router: Optional[RailRouter]) -> bool:
    if not router or clean_no not in router.trains:
        return True
    _, _, runs_mask, _ = router.trains[clean_no]
    return bool(runs_mask & (1 << dt.weekday()))


def fetch_live_status(
    train_no: str,
    date_iso: Optional[str] = None,
    router: Optional[RailRouter] = None,
    station_code: Optional[str] = None,
    fallback_last_run: bool = False,
    to_station: Optional[str] = None,
) -> Dict[str, Any]:
    clean_no = train_no.strip()
    if not clean_no.isdigit() or len(clean_no) != 5:
        raise ValueError("Train number must be 5 digits.")

    today_iso = today_ist_iso()
    today_dt = datetime.strptime(today_iso, "%Y-%m-%d")
    req_iso = date_iso.strip() if date_iso else today_iso
    req_dt = datetime.strptime(req_iso, "%Y-%m-%d")

    clean_station = station_code.strip().upper() if station_code else None
    schedule = router.get_train_schedule(clean_no) if router else None

    day_offset = (
        router.get_stop_day_offset(clean_no, clean_station)
        if (router and clean_station)
        else 0
    )
    start_dt = req_dt - timedelta(days=day_offset)
    start_iso = start_dt.strftime("%Y-%m-%d")

    if req_dt > today_dt and not fallback_last_run:
        if not schedule:
            raise ValueError(f"Train {clean_no} not found in local database.")
        return _build_static_tracking(
            schedule,
            start_iso,
            mode="schedule",
            summary=f"Scheduled timetable for {req_iso}",
            requested_date=req_iso,
            station_code=clean_station,
            to_station=to_station,
        )

    is_today_query = req_iso == today_iso or fallback_last_run
    if is_today_query:
        base_start = min(start_dt, today_dt)
        candidate_dates: List[Tuple[str, bool]] = []

        if _runs_on_start_date(clean_no, base_start, router):
            candidate_dates.append((base_start.strftime("%Y-%m-%d"), False))

        for back in range(1, 8):
            cand = base_start - timedelta(days=back)
            if _runs_on_start_date(clean_no, cand, router):
                candidate_dates.append((cand.strftime("%Y-%m-%d"), True))

        if not candidate_dates:
            candidate_dates.append((base_start.strftime("%Y-%m-%d"), False))

        deadline = time.monotonic() + 12.0
        for cand_iso, is_fallback in candidate_dates:
            if time.monotonic() > deadline:
                break
            res = _try_fetch_run_for_start_date(
                clean_no, cand_iso, today_dt, router, schedule, req_iso, clean_station, to_station
            )
            if res:
                res["fallback_to_last_run"] = is_fallback
                if is_fallback:
                    res["alert"] = (
                        res.get("alert")
                        or f"Train does not run today — showing last journey ({cand_iso})"
                    )
                return res
    else:
        res = _try_fetch_run_for_start_date(
            clean_no, start_iso, today_dt, router, schedule, req_iso, clean_station, to_station
        )
        if res:
            return res

    if schedule:
        return _build_static_tracking(
            schedule,
            start_iso,
            mode="schedule_fallback",
            summary=f"Live/archived status unavailable for {start_iso}; showing scheduled timetable",
            requested_date=req_iso,
            station_code=clean_station,
            to_station=to_station,
        )

    raise ValueError(f"No live or scheduled data found for train {clean_no} on {start_iso}.")


def fetch_train_services(train_no: str, router: Optional[RailRouter]) -> List[dict]:
    clean_no = train_no.strip()
    if not router or clean_no not in router.trains:
        return []

    _, _, runs_mask, _ = router.trains[clean_no]
    today_dt = datetime.strptime(today_ist_iso(), "%Y-%m-%d")
    candidate_dates = []
    for back in range(0, 7):
        cand = today_dt - timedelta(days=back)
        if runs_mask & (1 << cand.weekday()):
            candidate_dates.append(cand.strftime("%Y-%m-%d"))
        if len(candidate_dates) >= 3:
            break

    services = []
    for d_iso in candidate_dates:
        try:
            data = fetch_live_status(clean_no, d_iso, router=router)
            if data.get("mode") in ("live", "archive") and data.get("start_date") == d_iso:
                services.append(
                    {
                        "start_date": d_iso,
                        "mode": data.get("mode"),
                        "summary": data.get("status_summary") or data.get("current_position") or "",
                        "delay_min": data.get("delay_min", 0),
                        "arrived_destination": bool(data.get("arrived_destination")),
                    }
                )
        except Exception:
            continue
        if len(services) >= 3:
            break

    return services


# ---------- Live Station & Trains on Run ----------

def _extract_ntes_station_list(raw: Any) -> List[dict]:
    if isinstance(raw, list):
        return [x for x in raw if isinstance(x, dict)]
    if isinstance(raw, dict):
        for key in ("trains", "trainList", "vTrainList", "STNS", "data", "Trains"):
            val = raw.get(key)
            if isinstance(val, list):
                return [x for x in val if isinstance(x, dict)]
    return []


def _parse_ntes_live_station_row(row: dict, router: Optional[RailRouter]) -> Optional[dict]:
    t_no = str(
        row.get("trainNo") or row.get("TN") or row.get("trainNumber") or row.get("train_no") or ""
    ).strip()
    if not t_no:
        return None
    meta = router.trains.get(t_no) if router else None
    stops = router.train_stops.get(t_no) if router else None

    src_code = (
        row.get("source") or row.get("SRC") or (stops[0][0] if stops else "")
    ).strip().upper()
    dst_code = (
        row.get("destination") or row.get("DSTN") or (stops[-1][0] if stops else "")
    ).strip().upper()

    sta = _clean_time(row.get("STA") or row.get("scheduledArrival") or row.get("schArrTime")) or "--"
    std = _clean_time(row.get("STD") or row.get("scheduledDeparture") or row.get("schDepTime")) or "--"
    eta = _clean_time(row.get("ETA") or row.get("expectedArrival") or row.get("expArrTime")) or sta
    etd = _clean_time(row.get("ETD") or row.get("expectedDeparture") or row.get("expDepTime")) or std
    delay_arr = str(row.get("DARR") or row.get("delayArr") or "").strip()
    delay_dep = str(row.get("DDEP") or row.get("delayDep") or "").strip()
    delay_min = parse_delay_text(delay_dep or delay_arr) or 0
    platform = str(row.get("PF") or row.get("platform") or row.get("expectedPlatformNo") or "").strip()

    return {
        "train_no": t_no,
        "train_name": (
            row.get("trainName") or row.get("TNM") or (meta[0] if meta else t_no)
        ).strip(),
        "train_type": (row.get("trainType") or (meta[1] if meta else "")).strip(),
        "category": train_category(meta[1] if meta else ""),
        "classes": meta[3] if meta else ["GN"],
        "runs_days": mask_to_days(meta[2]) if meta else [True] * 7,
        "source_code": src_code,
        "source_name": router.stations.get(src_code, src_code) if router else src_code,
        "dest_code": dst_code,
        "dest_name": router.stations.get(dst_code, dst_code) if router else dst_code,
        "sta": sta,
        "std": std,
        "eta": eta,
        "etd": etd,
        "delay_arr": delay_arr,
        "delay_dep": delay_dep,
        "delay_min": delay_min,
        "platform": platform,
        "live": True,
    }


def fetch_live_station(
    station_code: str, hours: int, router: RailRouter
) -> Dict[str, Any]:
    code = station_code.strip().upper()
    hours = hours if hours in (2, 4, 8) else 2
    cache_key = (code, hours)
    now = time.monotonic()

    with _cache_lock:
        hit = _station_cache.get(cache_key)
        if hit and (now - hit[0]) < LIVE_MEM_TTL:
            return {**hit[1], "cached": True}

    trains: List[dict] = []
    source = "ntes"
    try:
        raw = NTESClient(timeout=5, retries=1).station_live(code, hours=hours)
        for row in _extract_ntes_station_list(raw):
            parsed = _parse_ntes_live_station_row(row, router)
            if parsed:
                trains.append(parsed)
    except Exception:
        trains = []

    if not trains:
        source = "schedule_fallback"
        ist_now = now_ist()
        now_min = ist_now.hour * 60 + ist_now.minute
        window_end = now_min + hours * 60
        sched = router.get_station_schedule(code, today_ist_iso())
        for item in sched:
            clk = item["sort_clock"]
            diff = (clk - now_min) % 1440
            if 0 <= diff <= (hours * 60) or (now_min - 15 <= clk <= window_end):
                trains.append(
                    {
                        "train_no": item["train_no"],
                        "train_name": item["train_name"],
                        "train_type": item["train_type"],
                        "category": item["category"],
                        "classes": item["classes"],
                        "runs_days": item["runs_days"],
                        "source_code": item["source_code"],
                        "source_name": item["source_name"],
                        "dest_code": item["dest_code"],
                        "dest_name": item["dest_name"],
                        "sta": item["arr_time"],
                        "std": item["dep_time"],
                        "eta": item["arr_time"],
                        "etd": item["dep_time"],
                        "delay_arr": "",
                        "delay_dep": "",
                        "delay_min": 0,
                        "platform": "",
                        "live": False,
                    }
                )

    result = {
        "station_code": code,
        "station_name": router.stations.get(code, code),
        "hours": hours,
        "source": source,
        "count": len(trains),
        "trains": trains,
    }
    with _cache_lock:
        if len(_station_cache) >= MAX_CACHE_ENTRIES:
            oldest_key = min(_station_cache, key=lambda k: _station_cache[k][0])
            del _station_cache[oldest_key]
        _station_cache[cache_key] = (now, result)
    return {**result, "cached": False}


def fetch_trains_on_run(
    from_code: str, to_code: str, hours: int, router: RailRouter
) -> Dict[str, Any]:
    src = from_code.strip().upper()
    dst = to_code.strip().upper()
    hours = hours if hours in (2, 4, 8) else 2

    live_st = fetch_live_station(src, hours, router)
    matched: List[dict] = []

    if live_st["source"] == "ntes" and live_st["trains"]:
        for tr in live_st["trains"]:
            t_no = tr["train_no"]
            stops = router.train_stops.get(t_no) or []
            idx_from = next((i for i, s in enumerate(stops) if s[0] == src), None)
            if idx_from is None:
                continue
            idx_to = next(
                (i for i in range(idx_from + 1, len(stops)) if stops[i][0] == dst), None
            )
            if idx_to is None:
                continue
            dep_min = stops[idx_from][2]
            arr_min = stops[idx_to][1]
            dur = (
                arr_min - dep_min
                if (dep_min is not None and arr_min is not None and arr_min > dep_min)
                else 0
            )
            dist = max(0, stops[idx_to][4] - stops[idx_from][4])
            matched.append(
                {
                    "train_no": t_no,
                    "train_name": tr["train_name"],
                    "train_type": tr["train_type"],
                    "category": tr["category"],
                    "classes": tr["classes"],
                    "runs_days": tr["runs_days"],
                    "from_code": src,
                    "from_name": router.stations.get(src, src),
                    "to_code": dst,
                    "to_name": router.stations.get(dst, dst),
                    "dep_time": tr["std"] if tr["std"] != "--" else format_hhmm(dep_min),
                    "arr_time": format_hhmm(arr_min),
                    "expected_dep": tr["etd"],
                    "delay_min": tr["delay_min"],
                    "platform": tr["platform"],
                    "duration_min": dur,
                    "distance_km": dist,
                    "intermediate_stops": max(0, idx_to - idx_from - 1),
                    "live": True,
                }
            )
        if matched:
            return {
                "from": src,
                "to": dst,
                "date": today_ist_iso(),
                "mode": "running",
                "hours": hours,
                "source": "ntes",
                "count": len(matched),
                "trains": matched,
            }

    ist_now = now_ist()
    now_min = ist_now.hour * 60 + ist_now.minute
    direct = router.find_direct_trains(src, dst, today_ist_iso())
    for leg in direct:
        hh, mm = map(int, leg["dep_time"].split(":"))
        dep_clk = hh * 60 + mm
        diff = (dep_clk - now_min) % 1440
        if 0 <= diff <= hours * 60:
            matched.append(
                {
                    **leg,
                    "expected_dep": leg["dep_time"],
                    "delay_min": 0,
                    "platform": "",
                    "live": False,
                }
            )

    return {
        "from": src,
        "to": dst,
        "date": today_ist_iso(),
        "mode": "running",
        "hours": hours,
        "source": "schedule_fallback",
        "count": len(matched),
        "trains": matched,
    }