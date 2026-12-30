from __future__ import annotations

import time
from typing import Any, Dict, List, Optional


def _extract_berths_from_payload(cls_code: str, payload: Any) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    if isinstance(payload, list):
        candidates = payload
    elif isinstance(payload, dict):
        candidates = (
            payload.get("vbd")
            or payload.get("vacantBerths")
            or payload.get("berths")
            or []
        )
    else:
        candidates = []

    if not isinstance(candidates, list):
        return rows

    for item in candidates:
        if not isinstance(item, dict):
            continue
        coach = str(item.get("coachName") or item.get("coach") or "").strip()
        berth_no = str(item.get("berthNumber") or item.get("berthNo") or "").strip()
        berth_code = str(item.get("berthCode") or item.get("berthType") or "").strip()
        from_st = str(item.get("from") or item.get("fromStation") or "").strip().upper()
        to_st = str(item.get("to") or item.get("toStation") or "").strip().upper()
        cabin = str(item.get("cabinCoupeNameNo") or item.get("cabinCoupe") or "").strip()
        split_no = item.get("splitNo")

        if not coach and not berth_no:
            continue

        rows.append(
            {
                "class_code": cls_code,
                "coach": coach,
                "berth_no": berth_no,
                "berth_code": berth_code,
                "from_station": from_st,
                "to_station": to_st,
                "cabin": cabin,
                "split_no": split_no,
            }
        )
    return rows


def _normalize_chart(raw: Dict[str, Any], chart_type_used: int) -> Dict[str, Any]:
    composition_raw = raw.get("composition") or []
    coaches: List[Dict[str, Any]] = []
    class_order: List[str] = []

    for idx, c in enumerate(composition_raw):
        if not isinstance(c, dict):
            continue
        coach_name = str(c.get("coachName") or "").strip()
        cls_code = str(c.get("classCode") or "").strip()
        if cls_code and cls_code not in class_order:
            class_order.append(cls_code)
        if coach_name:
            coaches.append(
                {
                    "coach": coach_name,
                    "class_code": cls_code,
                    "position": c.get("positionFromEngine") or (idx + 1),
                    "vacant_count": c.get("vacantBerths"),
                }
            )

    berths: List[Dict[str, Any]] = []
    class_counts: Dict[str, int] = {cls: 0 for cls in class_order}

    for entry in raw.get("vacant_berths") or []:
        if not isinstance(entry, dict):
            continue
        cls_code = str(entry.get("cls") or "").strip()
        extracted = _extract_berths_from_payload(cls_code, entry.get("data"))
        if cls_code and cls_code not in class_counts:
            class_counts[cls_code] = 0
        class_counts[cls_code] = class_counts.get(cls_code, 0) + len(extracted)
        berths.extend(extracted)

    berths.sort(
        key=lambda b: (
            b["class_code"],
            b["coach"],
            int(b["berth_no"]) if b["berth_no"].isdigit() else 9999,
        )
    )

    classes_summary = [
        {"class_code": cls, "vacant_count": class_counts.get(cls, 0)}
        for cls in class_counts
    ]

    return {
        "train_no": str(raw.get("train_no") or "").strip(),
        "train_name": str(raw.get("train_name") or "").strip(),
        "from": str(raw.get("from") or "").strip().upper(),
        "to": str(raw.get("to") or "").strip().upper(),
        "boarding_station": str(raw.get("boarding_station") or "").strip().upper(),
        "remote_station": str(raw.get("remote") or "").strip().upper(),
        "next_remote": str(raw.get("next_remote") or "").strip().upper(),
        "journey_date": str(raw.get("journey_date") or "").strip(),
        "train_start_date": str(raw.get("train_start_date") or "").strip(),
        "chart_one_date": raw.get("chart_one_date"),
        "chart_two_date": raw.get("chart_two_date"),
        "chart_type_used": chart_type_used,
        "total_vacant": len(berths),
        "classes": classes_summary,
        "coaches": coaches,
        "berths": berths,
    }


def _friendly_irctc_error(msg: str, train_no: str, station: str) -> Optional[str]:
    low = msg.lower()
    if "chart unavailable for" in low:
        reason = msg.split(":", 1)[-1].strip()
        rlow = reason.lower()
        if not reason or "not prepared" in rlow or "chart" in rlow:
            return (
                f"Reservation chart is not prepared yet for train {train_no} from {station}. "
                "The first chart is normally prepared about 4 hours before departure."
            )
        if len(reason) <= 180 and "http" not in rlow:
            return f"IRCTC: {reason}"
        return f"Reservation chart is unavailable for train {train_no} from {station} on this date."
    if "not prepared" in low or "no record" in low:
        return (
            f"Reservation chart is not prepared yet for train {train_no} from {station}. "
            "The first chart is normally prepared about 4 hours before departure."
        )
    return None


def fetch_chart_vacancy(
    train_no: str,
    boarding_station: str,
    journey_date: Optional[str] = None,
    chart_type: Optional[int] = None,
) -> Dict[str, Any]:
    from ntes import IRCTCError, irctc_reservation_chart

    clean_train = str(train_no).strip()
    clean_station = str(boarding_station).strip().upper()
    preferred_type = chart_type if chart_type in (1, 2) else 2

    raw = None
    last_exc: Optional[Exception] = None
    for attempt in range(2):
        try:
            raw = irctc_reservation_chart(
                train_no=clean_train,
                boarding_station=clean_station,
                journey_date=journey_date,
                timeout=18,
                include_vacant_berths=True,
                include_coach_layout=False,
                chart_type=preferred_type,
            )
            break
        except IRCTCError as exc:
            friendly = _friendly_irctc_error(str(exc), clean_train, clean_station)
            if friendly:
                raise ValueError(friendly)
            last_exc = exc
            if attempt == 0:
                time.sleep(0.8)
        except Exception as exc:
            last_exc = exc
            if attempt == 0:
                time.sleep(0.8)

    if raw is None:
        raise RuntimeError(
            "IRCTC chart server is busy or did not respond. Please tap Check Vacant Berths again."
        ) from last_exc

    normalized = _normalize_chart(raw, preferred_type)

    if (
        chart_type is None
        and preferred_type == 2
        and normalized["total_vacant"] == 0
        and normalized.get("chart_one_date")
        and not normalized.get("chart_two_date")
    ):
        try:
            raw_c1 = irctc_reservation_chart(
                train_no=clean_train,
                boarding_station=clean_station,
                journey_date=journey_date,
                timeout=18,
                include_vacant_berths=True,
                include_coach_layout=False,
                chart_type=1,
            )
            normalized = _normalize_chart(raw_c1, 1)
        except Exception:
            pass

    return normalized
