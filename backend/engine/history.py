from __future__ import annotations

import json
import re
import sqlite3
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests

from engine.router import haversine_km

DB_PATH = Path(__file__).resolve().parent.parent / "db" / "raildip.db"

HTTP_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "en-IN,en;q=0.9",
}

AVG_DELAY_TTL = 12 * 3600       # 12 hours
COACH_CACHE_TTL = 7 * 86400     # 7 days
PNR_CACHE_TTL = 180             # 3 minutes


def _conn() -> sqlite3.Connection:
    c = sqlite3.connect(str(DB_PATH), timeout=15)
    c.execute("PRAGMA journal_mode=WAL")
    return c


# ---------- SQLite Cache Helpers ----------

def get_cached_history(train_no: str, start_date: str, max_age_sec: Optional[int] = None) -> Optional[dict]:
    with _conn() as conn:
        row = conn.execute(
            "SELECT payload_json, source, fetched_at FROM train_history_cache "
            "WHERE train_no = ? AND start_date = ?",
            (train_no, start_date),
        ).fetchone()
    if not row:
        return None
    payload_json, source, fetched_at = row
    if max_age_sec is not None and (time.time() - fetched_at) > max_age_sec:
        return None
    data = json.loads(payload_json)
    data["_cache_source"] = source
    data["_fetched_at"] = fetched_at
    return data


def save_cached_history(train_no: str, start_date: str, source: str, payload: dict) -> None:
    with _conn() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO train_history_cache "
            "(train_no, start_date, source, payload_json, fetched_at) VALUES (?, ?, ?, ?, ?)",
            (train_no, start_date, source, json.dumps(payload), int(time.time())),
        )
        conn.commit()


def get_cached_pnr(pnr: str) -> Optional[Tuple[dict, str, int]]:
    with _conn() as conn:
        row = conn.execute(
            "SELECT payload_json, source, fetched_at FROM pnr_cache WHERE pnr = ?",
            (pnr,),
        ).fetchone()
    if not row:
        return None
    payload_json, source, fetched_at = row
    if (time.time() - fetched_at) > PNR_CACHE_TTL:
        return None
    return json.loads(payload_json), source or "cache", int(fetched_at)


def save_cached_pnr(pnr: str, source: str, payload: dict) -> int:
    now = int(time.time())
    with _conn() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO pnr_cache (pnr, payload_json, source, fetched_at) "
            "VALUES (?, ?, ?, ?)",
            (pnr, json.dumps(payload), source, now),
        )
        conn.commit()
    return now


def get_cached_coaches(train_no: str) -> Optional[dict]:
    with _conn() as conn:
        row = conn.execute(
            "SELECT coaches_json, classes, source, fetched_at FROM coach_cache WHERE train_no = ?",
            (train_no,),
        ).fetchone()
    if not row:
        return None
    coaches_json, classes, source, fetched_at = row
    if (time.time() - fetched_at) > COACH_CACHE_TTL:
        return None
    return {
        "train_no": train_no,
        "coaches": json.loads(coaches_json),
        "classes": [c for c in (classes or "").split(",") if c],
        "source": source or "cache",
        "estimated": source == "estimated",
    }


def save_cached_coaches(train_no: str, coaches: List[dict], classes: List[str], source: str) -> None:
    with _conn() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO coach_cache (train_no, coaches_json, classes, source, fetched_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (train_no, json.dumps(coaches), ",".join(classes), source, int(time.time())),
        )
        conn.commit()


# ---------- OSRM Road Distance ----------

def get_road_distance(lat1: float, lng1: float, lat2: float, lng2: float) -> dict:
    url = (
        f"https://router.project-osrm.org/route/v1/driving/"
        f"{lng1},{lat1};{lng2},{lat2}?overview=false"
    )
    try:
        resp = requests.get(url, headers=HTTP_HEADERS, timeout=4)
        if resp.ok:
            data = resp.json()
            routes = data.get("routes") or []
            if routes:
                dist_km = round(routes[0]["distance"] / 1000.0, 1)
                dur_min = max(1, round(routes[0]["duration"] / 60.0))
                return {"distance_km": dist_km, "duration_min": dur_min, "source": "osrm"}
    except Exception:
        pass

    air = haversine_km(lat1, lng1, lat2, lng2)
    est_road = round(air * 1.25, 1)
    return {
        "distance_km": est_road,
        "duration_min": max(1, round(est_road * 2.2)),
        "source": "estimated",
    }


# ---------- Delay Parsing Helpers ----------

def parse_delay_text(text: str) -> Optional[int]:
    if not text:
        return None
    t = text.strip().lower()
    if any(k in t for k in ("right time", "on time", "rt", "0 min", "no delay")):
        return 0
    if "early" in t:
        m = re.search(r"(\d+)\s*m", t)
        return -int(m.group(1)) if m else 0
    hrs = 0
    mins = 0
    hm = re.search(r"(\d+)\s*(?:hr|hrs|hour|hours|h)\b", t)
    mm = re.search(r"(\d+)\s*(?:min|mins|minute|minutes|m)\b", t)
    if hm:
        hrs = int(hm.group(1))
    if mm:
        mins = int(mm.group(1))
    if hm or mm:
        return hrs * 60 + mins
    m_plain = re.search(r"(\d{1,2}):(\d{2})", t)
    if m_plain:
        return int(m_plain.group(1)) * 60 + int(m_plain.group(2))
    m_num = re.fullmatch(r"\+?\s*(\d+)", t)
    if m_num:
        return int(m_num.group(1))
    return None


# ---------- 3rd-Party 15-Day Historical Run Fallback ----------

def fetch_third_party_history(
    train_no: str, start_date_iso: str, schedule: Optional[dict]
) -> Optional[dict]:
    """
    Attempts to fetch historical running status for past dates (up to ~15-20 days)
    from runningstatus.in when NTES no longer serves that date.
    """
    ymd = start_date_iso.replace("-", "")
    url = f"https://www.runningstatus.in/status/{train_no}-on-{ymd}"
    try:
        resp = requests.get(url, headers=HTTP_HEADERS, timeout=8)
        if not resp.ok or len(resp.text) < 500:
            return None
        html = resp.text
    except Exception:
        return None

    # Parse table rows containing station code in parentheses e.g. "Purulia Jn (PRR)"
    rows = re.findall(r"<tr[^>]*>(.*?)</tr>", html, flags=re.S | re.I)
    parsed_by_code: Dict[str, dict] = {}
    for row in rows:
        cells = [
            re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", c)).strip()
            for c in re.findall(r"<td[^>]*>(.*?)</td>", row, flags=re.S | re.I)
        ]
        if len(cells) < 3:
            continue
        m_code = re.search(r"\(([A-Z0-9]{1,6})\)", cells[0])
        if not m_code:
            continue
        code = m_code.group(1).upper()
        times = re.findall(r"\b\d{1,2}:\d{2}\b", " ".join(cells[1:]))
        delay_val = None
        for cell in cells[1:]:
            d = parse_delay_text(cell)
            if d is not None:
                delay_val = d
        pf_match = re.search(r"\bPF\s*#?\s*(\d+[A-Z]?)\b", " ".join(cells), flags=re.I)
        parsed_by_code[code] = {
            "eta": times[1] if len(times) >= 2 else (times[0] if times else ""),
            "etd": times[-1] if times else "",
            "delay_min": delay_val,
            "platform": pf_match.group(1) if pf_match else "",
        }

    if len(parsed_by_code) < 2 or not schedule:
        return None

    stations = []
    delays = []
    for st in schedule["stops"]:
        code = st["code"]
        hit = parsed_by_code.get(code, {})
        d_min = hit.get("delay_min")
        if d_min is not None:
            delays.append(d_min)
        delay_str = (
            "On Time"
            if d_min == 0
            else (f"{d_min}m late" if (d_min and d_min > 0) else "")
        )
        stations.append(
            {
                "seq": st["seq"],
                "code": code,
                "name": st["name"],
                "sta": st["arr_time"],
                "std": st["dep_time"],
                "eta": hit.get("eta") or st["arr_time"],
                "etd": hit.get("etd") or st["dep_time"],
                "arrived": True,
                "departed": st["seq"] < len(schedule["stops"]),
                "delay_arr": delay_str,
                "delay_dep": delay_str,
                "delay_min": d_min,
                "platform": hit.get("platform") or "",
                "distance_km": st["distance_km"],
                "day": st["day"],
                "lat": st["lat"],
                "lng": st["lng"],
            }
        )

    last_delay = delays[-1] if delays else 0
    result = {
        "train_no": schedule["train_no"],
        "train_name": schedule["train_name"],
        "train_type": schedule["train_type"],
        "classes": schedule["classes"],
        "runs_days": schedule["runs_days"],
        "start_date": start_date_iso,
        "source_code": schedule["source_code"],
        "source_name": schedule["source_name"],
        "dest_code": schedule["dest_code"],
        "dest_name": schedule["dest_name"],
        "total_distance_km": schedule["total_distance_km"],
        "delay_min": last_delay,
        "mode": "archive",
        "source": "runningstatus.in",
        "current_position": f"Historical record for {start_date_iso}",
        "status_summary": f"Archived run ({start_date_iso})",
        "last_updated": "Archive",
        "arrived_destination": True,
        "stations": stations,
    }
    save_cached_history(train_no, start_date_iso, "runningstatus.in", result)
    return result


# ---------- Station-wise Average Delay (Async for Track Screen) ----------

def fetch_avg_delay(train_no: str, schedule: Optional[dict]) -> dict:
    clean_no = train_no.strip()
    cached = get_cached_history(clean_no, "__AVG_DELAY__", max_age_sec=AVG_DELAY_TTL)
    if cached:
        return cached

    station_avgs: Dict[str, int] = {}
    source = "none"

    # 1. Try etrain.info history page
    try:
        url = f"https://etrain.info/train/{clean_no}/history"
        resp = requests.get(url, headers=HTTP_HEADERS, timeout=8)
        if resp.ok and len(resp.text) > 500:
            rows = re.findall(r"<tr[^>]*>(.*?)</tr>", resp.text, flags=re.S | re.I)
            for row in rows:
                cells = [
                    re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", c)).strip()
                    for c in re.findall(r"<td[^>]*>(.*?)</td>", row, flags=re.S | re.I)
                ]
                if len(cells) < 3:
                    continue
                m_code = re.search(r"\b([A-Z]{2,5})\b", cells[0]) or re.search(
                    r"\(([A-Z0-9]{1,5})\)", " ".join(cells[:2])
                )
                if not m_code:
                    continue
                code = m_code.group(1).upper()
                if schedule and not any(s["code"] == code for s in schedule["stops"]):
                    continue
                for cell in reversed(cells[1:]):
                    d = parse_delay_text(cell)
                    if d is not None:
                        station_avgs[code] = max(0, d)
                        break
            if station_avgs:
                source = "etrain.info"
    except Exception:
        pass

    # 2. Fallback: aggregate from local train_history_cache rows
    if not station_avgs:
        with _conn() as conn:
            rows = conn.execute(
                "SELECT payload_json FROM train_history_cache "
                "WHERE train_no = ? AND start_date != '__AVG_DELAY__' "
                "ORDER BY start_date DESC LIMIT 15",
                (clean_no,),
            ).fetchall()
        sums: Dict[str, List[int]] = {}
        for (p_json,) in rows:
            try:
                p = json.loads(p_json)
            except Exception:
                continue
            for st in p.get("stations") or []:
                code = (st.get("code") or "").upper()
                d = st.get("delay_min")
                if d is None:
                    d = parse_delay_text(st.get("delay_arr") or st.get("delay_dep") or "")
                if code and d is not None:
                    sums.setdefault(code, []).append(max(0, d))
        if sums:
            station_avgs = {c: round(sum(v) / len(v)) for c, v in sums.items()}
            source = "local_history"

    overall = (
        round(sum(station_avgs.values()) / len(station_avgs))
        if station_avgs
        else None
    )
    payload = {
        "train_no": clean_no,
        "available": bool(station_avgs),
        "overall_avg_min": overall,
        "stations": station_avgs,
        "source": source,
    }
    if station_avgs:
        save_cached_history(clean_no, "__AVG_DELAY__", source, payload)
    return payload


# ---------- Coach Composition Parsing & Layout ----------

COACH_META = {
    "ENG": ("ENG", "Engine"),
    "LOCO": ("ENG", "Engine"),
    "SLR": ("SLR", "Luggage / Guard"),
    "EOG": ("EOG", "Generator Car"),
    "GEN": ("GN", "General Unreserved"),
    "GN": ("GN", "General Unreserved"),
    "GS": ("GN", "General Unreserved"),
    "UR": ("GN", "General Unreserved"),
    "PC": ("PC", "Pantry Car"),
    "S": ("SL", "Sleeper (SL)"),
    "SE": ("SL", "Sleeper Extra"),
    "D": ("2S", "Second Sitting (2S)"),
    "C": ("CC", "AC Chair Car (CC)"),
    "E": ("EC", "Exec Chair Car (EC)"),
    "EV": ("EV", "Vistadome (EV)"),
    "M": ("3E", "AC 3 Economy (3E)"),
    "B": ("3A", "AC 3 Tier (3A)"),
    "BE": ("3A", "AC 3 Tier Extra"),
    "A": ("2A", "AC 2 Tier (2A)"),
    "AE": ("2A", "AC 2 Tier Extra"),
    "H": ("1A", "First AC (1A)"),
    "HA": ("1A", "1A + 2A Composite"),
    "G": ("3A", "Garib Rath 3A"),
}


def _classify_coach_code(raw_code: str) -> Tuple[str, str]:
    c = raw_code.strip().upper()
    if c in COACH_META:
        return COACH_META[c]
    if c.startswith("EV"):
        return COACH_META["EV"]
    if c.startswith("HA"):
        return COACH_META["HA"]
    if c.startswith(("SLR", "DL", "LSLRD")):
        return COACH_META["SLR"]
    if c.startswith(("EOG", "LWLRRM")):
        return COACH_META["EOG"]
    if c.startswith(("GEN", "GS", "GN", "UR")):
        return COACH_META["GEN"]
    prefix = re.match(r"([A-Z]+)", c)
    if prefix:
        p = prefix.group(1)
        if p in COACH_META:
            return COACH_META[p]
        if p[0] in COACH_META:
            return COACH_META[p[0]]
    return ("OTHER", c)


def parse_coach_string(coach_str: str) -> List[dict]:
    if not coach_str:
        return []
    tokens = [t.strip().upper() for t in re.split(r"[\s,\-|/]+", coach_str) if t.strip()]
    coaches = []
    for idx, tok in enumerate(tokens):
        ctype, label = _classify_coach_code(tok)
        coaches.append(
            {
                "position": idx,
                "code": tok,
                "type": ctype,
                "label": label,
            }
        )
    return coaches


def build_estimated_coaches(train_type: str, classes: List[str]) -> List[dict]:
    t = (train_type or "").upper()
    cls = set(classes or [])
    if t in ("SUB", "MEMU", "DMU", "EMU", "VNDM"):
        seq = ["ENG", "GN", "GN", "GN", "GN", "GN", "GN", "GN", "GN"]
    elif t in ("VNDB", "SHT", "TEJ"):
        seq = ["ENG", "C1", "C2", "C3", "C4", "E1", "C5", "C6", "C7"]
    else:
        seq = ["ENG", "SLR", "GEN", "GEN"]
        if "2S" in cls:
            seq += ["D1", "D2", "D3"]
        if "CC" in cls:
            seq += ["C1", "C2"]
        if "SL" in cls:
            seq += ["S1", "S2", "S3", "S4", "S5", "S6"]
        if "3E" in cls:
            seq += ["M1", "M2"]
        if "3A" in cls:
            seq += ["B1", "B2", "B3", "B4"]
        if "2A" in cls:
            seq += ["A1", "A2"]
        if "1A" in cls:
            seq += ["H1"]
        seq += ["GEN", "SLR"]
    return parse_coach_string("-".join(seq))


def fetch_coach_composition(
    train_no: str, train_type: str, classes: List[str], ntes_coach_str: str = ""
) -> dict:
    clean_no = train_no.strip()
    if ntes_coach_str:
        parsed = parse_coach_string(ntes_coach_str)
        if len(parsed) >= 3:
            save_cached_coaches(clean_no, parsed, classes, "ntes")
            return {
                "train_no": clean_no,
                "coaches": parsed,
                "classes": classes,
                "source": "ntes",
                "estimated": False,
            }

    cached = get_cached_coaches(clean_no)
    if cached and not cached.get("estimated"):
        return cached

    # Fallback estimate so Coach Position UI always works cleanly
    est = build_estimated_coaches(train_type, classes)
    return {
        "train_no": clean_no,
        "coaches": est,
        "classes": classes,
        "source": "estimated",
        "estimated": True,
    }