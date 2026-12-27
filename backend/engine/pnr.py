from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Dict, List, Optional

import requests
from ntes import NTESClient

from engine.history import get_cached_pnr, save_cached_pnr

from engine.paths import ENV_PATH


def _load_env_key(key: str, default: str = "") -> str:
    val = os.environ.get(key)
    if val:
        return val.strip()
    if ENV_PATH.exists():
        for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            if k.strip() == key:
                return v.strip().strip('"').strip("'")
    return default


def _format_status(details: Any, status: Any, coach: Any, berth: Any, berth_code: Any) -> str:
    text = str(details or "").strip()
    if text:
        return text
    parts = [str(status or "").strip()]
    coach_s = str(coach or "").strip()
    berth_s = str(berth or "").strip()
    code_s = str(berth_code or "").strip()
    if coach_s:
        parts.append(coach_s)
    if berth_s and berth_s != "0":
        parts.append(berth_s)
    if code_s:
        parts.append(code_s)
    return "/".join(p for p in parts if p) or "--"


def _normalize_pnr_payload(raw: Dict[str, Any], pnr: str) -> Dict[str, Any]:
    if isinstance(raw.get("data"), dict) and (
        raw["data"].get("trainNumber")
        or raw["data"].get("passengerList")
        or raw["data"].get("TrainNo")
    ):
        raw = raw["data"]

    err = str(raw.get("errorMessage") or raw.get("error") or "").strip()
    if err and not (raw.get("trainNumber") or raw.get("TrainNo")):
        raise ValueError(err)

    train_no = str(raw.get("trainNumber") or raw.get("TrainNo") or "").strip()
    raw_pax = raw.get("passengerList") or raw.get("PassengerStatus") or []
    if not train_no and not raw_pax:
        raise ValueError("PNR details not found or flushed.")

    passengers: List[Dict[str, Any]] = []
    for idx, p in enumerate(raw_pax, start=1):
        booking_text = _format_status(
            p.get("bookingStatusDetails") or p.get("BookingStatus"),
            p.get("bookingStatus"),
            p.get("bookingCoachId") or p.get("BookingCoachId"),
            p.get("bookingBerthNo") or p.get("BookingBerthNo"),
            p.get("bookingBerthCode") or p.get("BookingBerthCode"),
        )
        current_text = _format_status(
            p.get("currentStatusDetails") or p.get("CurrentStatus"),
            p.get("currentStatus"),
            p.get("currentCoachId") or p.get("CurrentCoachId") or p.get("Coach"),
            p.get("currentBerthNo") or p.get("CurrentBerthNo") or p.get("Berth"),
            p.get("currentBerthCode") or p.get("CurrentBerthCode"),
        )
        coach = str(
            p.get("currentCoachId")
            or p.get("CurrentCoachId")
            or p.get("Coach")
            or p.get("bookingCoachId")
            or ""
        ).strip()
        berth = str(
            p.get("currentBerthNo")
            or p.get("CurrentBerthNo")
            or p.get("Berth")
            or p.get("bookingBerthNo")
            or ""
        ).strip()
        berth_type = str(
            p.get("currentBerthCode")
            or p.get("CurrentBerthCode")
            or p.get("bookingBerthCode")
            or ""
        ).strip()

        passengers.append(
            {
                "number": p.get("passengerSerialNumber") or p.get("Number") or idx,
                "booking_status": booking_text,
                "current_status": current_text,
                "coach": coach,
                "berth": berth if berth != "0" else "",
                "berth_type": berth_type,
            }
        )

    chart_raw = raw.get("chartStatus")
    if chart_raw is None and "ChartPrepared" in raw:
        chart_raw = "Chart Prepared" if raw.get("ChartPrepared") else "Chart Not Prepared"

    cancel_status = str(raw.get("trainCancelStatus") or "").strip()
    if cancel_status.upper() == "NORMAL":
        cancel_status = ""

    return {
        "pnr": str(raw.get("pnrNumber") or raw.get("Pnr") or pnr).strip(),
        "train_no": train_no,
        "train_name": str(raw.get("trainName") or raw.get("TrainName") or "").strip(),
        "date_of_journey": str(raw.get("dateOfJourney") or raw.get("Doj") or "").strip(),
        "source_code": str(raw.get("sourceStation") or raw.get("From") or "").strip().upper(),
        "dest_code": str(raw.get("destinationStation") or raw.get("To") or "").strip().upper(),
        "boarding_code": str(raw.get("boardingPoint") or raw.get("BoardingPoint") or "").strip().upper(),
        "reservation_upto": str(raw.get("reservationUpto") or raw.get("ReservationUpto") or "").strip().upper(),
        "departure_time": str(raw.get("departureTime") or raw.get("DepartureTime") or "").strip(),
        "arrival_time": str(raw.get("arrivalTime") or raw.get("ArrivalTime") or "").strip(),
        "journey_class": str(raw.get("journeyClass") or raw.get("Class") or "").strip(),
        "quota": str(raw.get("quota") or raw.get("Quota") or "").strip(),
        "chart_status": str(chart_raw or "Chart Not Prepared").strip(),
        "train_cancel_status": cancel_status,
        "passengers": passengers,
    }


def _fetch_rapidapi_pnr(pnr: str) -> Optional[Dict[str, Any]]:
    api_key = _load_env_key("RAPIDAPI_KEY")
    if not api_key:
        return None
    host = _load_env_key(
        "RAPIDAPI_PNR_HOST",
        "irctc-indian-railway-pnr-status.p.rapidapi.com",
    )
    url_tpl = _load_env_key(
        "RAPIDAPI_PNR_URL",
        f"https://{host}/getPNRStatus/{{pnr}}",
    )
    url = url_tpl.format(pnr=pnr)
    headers = {
        "x-rapidapi-key": api_key,
        "x-rapidapi-host": host,
    }
    resp = requests.get(url, headers=headers, timeout=10)
    if not resp.ok:
        return None
    data = resp.json()
    if not isinstance(data, dict):
        return None
    return _normalize_pnr_payload(data, pnr)


def fetch_pnr_status(pnr: str, force_refresh: bool = False) -> Dict[str, Any]:
    clean_pnr = pnr.strip()
    if not clean_pnr.isdigit() or len(clean_pnr) != 10:
        raise ValueError("PNR must be a 10-digit number.")

    if not force_refresh:
        cached = get_cached_pnr(clean_pnr)
        if cached:
            payload, source, fetched_at = cached
            return {**payload, "source": source, "fetched_at": fetched_at, "cached": True}

    rapid_err = None
    try:
        rapid_res = _fetch_rapidapi_pnr(clean_pnr)
        if rapid_res:
            ts = save_cached_pnr(clean_pnr, "rapidapi", rapid_res)
            return {**rapid_res, "source": "rapidapi", "fetched_at": ts, "cached": False}
    except Exception as exc:
        rapid_err = str(exc)

    try:
        client = NTESClient(timeout=5, retries=2)
        raw = client.pnr_status(clean_pnr)
        if not isinstance(raw, dict):
            raise ValueError("Unexpected response from PNR service.")
        result = _normalize_pnr_payload(raw, clean_pnr)
        ts = save_cached_pnr(clean_pnr, "ntes", result)
        return {**result, "source": "ntes", "fetched_at": ts, "cached": False}
    except ValueError:
        raise
    except Exception as exc:
        msg = str(exc)
        if "timed out" in msg.lower() or "timeout" in msg.lower():
            msg = "Indian Railways PNR server timed out. Please try again in a moment."
        detail = f"RapidAPI ({rapid_err}) & NTES ({msg})" if rapid_err else msg
        raise RuntimeError(f"PNR lookup failed: {detail}")