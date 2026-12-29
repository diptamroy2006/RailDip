from __future__ import annotations

import json
import mimetypes
import os
import sys
import threading
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, Optional
from urllib.parse import parse_qs, unquote, urlparse

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/manifest+json", ".webmanifest")

_server: Optional[ThreadingHTTPServer] = None
_server_port: Optional[int] = None
_server_lock = threading.Lock()

_router = None
_db_mtime: Optional[float] = None
_router_lock = threading.Lock()


class ApiError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


def _ensure_backend_on_path() -> None:
    backend_dir = str(Path(__file__).resolve().parent)
    if backend_dir not in sys.path:
        sys.path.insert(0, backend_dir)


def _get_router():
    global _router, _db_mtime
    from engine.paths import DB_PATH, HUBS_PATH
    from engine.router import RailRouter

    if not DB_PATH.exists():
        raise ApiError(503, "Database raildip.db not found.")

    with _router_lock:
        mtime = DB_PATH.stat().st_mtime
        if _router is None or _db_mtime != mtime:
            _router = RailRouter(DB_PATH, HUBS_PATH)
            _db_mtime = mtime
        return _router


def _validate_date(date_str: str) -> str:
    try:
        datetime.strptime(date_str, "%Y-%m-%d")
        return date_str
    except ValueError:
        raise ApiError(400, "Invalid date format. Use YYYY-MM-DD.")


def _q_str(params: Dict[str, list[str]], key: str, default: Optional[str] = None) -> Optional[str]:
    vals = params.get(key)
    if not vals:
        return default
    return vals[0]


def _q_req_str(params: Dict[str, list[str]], key: str, min_len: int = 1, max_len: int = 100) -> str:
    val = _q_str(params, key)
    if val is None or len(val) < min_len or len(val) > max_len:
        raise ApiError(400, f"Invalid or missing parameter: {key}")
    return val


def _q_int(params: Dict[str, list[str]], key: str, default: int, lo: int, hi: int) -> int:
    raw = _q_str(params, key)
    if raw is None or raw == "":
        return default
    try:
        val = int(raw)
    except ValueError:
        raise ApiError(400, f"Parameter '{key}' must be an integer.")
    if val < lo or val > hi:
        raise ApiError(400, f"Parameter '{key}' must be between {lo} and {hi}.")
    return val


def _q_float(params: Dict[str, list[str]], key: str, lo: float, hi: float) -> float:
    raw = _q_str(params, key)
    if raw is None or raw == "":
        raise ApiError(400, f"Missing parameter: {key}")
    try:
        val = float(raw)
    except ValueError:
        raise ApiError(400, f"Parameter '{key}' must be a number.")
    if val < lo or val > hi:
        raise ApiError(400, f"Parameter '{key}' must be between {lo} and {hi}.")
    return val


def _q_bool(params: Dict[str, list[str]], key: str, default: bool = False) -> bool:
    raw = _q_str(params, key)
    if raw is None or raw == "":
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _dispatch_api(path: str, params: Dict[str, list[str]]) -> Any:
    from engine.history import fetch_avg_delay, fetch_coach_composition, get_road_distance
    from engine.live import (
        fetch_live_station,
        fetch_live_status,
        fetch_train_services,
        fetch_trains_on_run,
        today_ist_iso,
    )
    from engine.pnr import fetch_pnr_status

    if path == "/api/health":
        router = _get_router()
        return {
            "status": "ok",
            "db_ready": True,
            "stations_loaded": len(router.stations),
            "trains_loaded": len(router.trains),
            "today_ist": today_ist_iso(),
        }

    if path == "/api/stations/search":
        q = _q_req_str(params, "q", 2, 60)
        limit = _q_int(params, "limit", 15, 1, 30)
        router = _get_router()
        return {"query": q, "stations": router.search_stations(q, limit=limit)}

    if path == "/api/stations/nearest":
        lat = _q_float(params, "lat", -90.0, 90.0)
        lng = _q_float(params, "lng", -180.0, 180.0)
        limit = _q_int(params, "limit", 5, 1, 15)
        router = _get_router()
        nearest = router.nearest_stations(lat, lng, limit=limit)
        if nearest and nearest[0]["lat"] is not None:
            road = get_road_distance(lat, lng, nearest[0]["lat"], nearest[0]["lng"])
            nearest[0]["road_distance_km"] = road["distance_km"]
            nearest[0]["road_duration_min"] = road["duration_min"]
            nearest[0]["distance_source"] = road["source"]
        return {"lat": lat, "lng": lng, "stations": nearest}

    if path == "/api/geo/distance":
        lat = _q_float(params, "lat", -90.0, 90.0)
        lng = _q_float(params, "lng", -180.0, 180.0)
        station = _q_req_str(params, "station", 1, 10)
        router = _get_router()
        code = station.strip().upper()
        s_lat, s_lng = router.station_coords.get(code, (None, None))
        if s_lat is None or s_lng is None:
            raise ApiError(404, f"Coordinates unavailable for {code}.")
        road = get_road_distance(lat, lng, s_lat, s_lng)
        return {
            "station_code": code,
            "station_name": router.stations.get(code, code),
            "station_lat": s_lat,
            "station_lng": s_lng,
            **road,
        }

    if path == "/api/trains/search":
        q = _q_req_str(params, "q", 2, 60)
        limit = _q_int(params, "limit", 15, 1, 30)
        router = _get_router()
        return {"query": q, "trains": router.search_trains(q, limit=limit)}

    if path == "/api/plan":
        from_code = _q_req_str(params, "from", 1, 10)
        to_code = _q_req_str(params, "to", 1, 10)
        date = _validate_date(_q_req_str(params, "date", 10, 10))
        breaks = _q_int(params, "breaks", 0, 0, 3)
        vias = [
            v.strip().upper() if v and v.strip() else None
            for v in (_q_str(params, "via1"), _q_str(params, "via2"), _q_str(params, "via3"))
        ]
        halts = [
            _q_int(params, "halt1", 1, 1, 48),
            _q_int(params, "halt2", 1, 1, 48),
            _q_int(params, "halt3", 1, 1, 48),
        ]
        src = from_code.strip().upper()
        dst = to_code.strip().upper()
        router = _get_router()
        routes = router.plan_routes(
            src, dst, date, breaks=breaks, vias=vias[:breaks], min_halts_hours=halts[:breaks]
        )
        return {
            "from": src,
            "from_name": router.stations.get(src, src),
            "to": dst,
            "to_name": router.stations.get(dst, dst),
            "date": date,
            "breaks": breaks,
            "count": len(routes),
            "routes": routes,
        }

    if path == "/api/trains":
        from_code = _q_req_str(params, "from", 1, 10)
        to_code = _q_req_str(params, "to", 1, 10)
        date = _q_str(params, "date")
        mode = _q_str(params, "mode", "all") or "all"
        hours = _q_int(params, "hours", 2, 2, 8)
        src = from_code.strip().upper()
        dst = to_code.strip().upper()
        router = _get_router()

        if mode == "running":
            return fetch_trains_on_run(src, dst, hours, router)

        clean_date = _validate_date(date.strip()) if (date and date.strip()) else None
        trains = router.find_direct_trains(src, dst, clean_date)
        return {
            "from": src,
            "from_name": router.stations.get(src, src),
            "to": dst,
            "to_name": router.stations.get(dst, dst),
            "date": clean_date,
            "mode": "all",
            "count": len(trains),
            "trains": trains,
        }

    if path == "/api/schedule":
        clean_train = _q_req_str(params, "train", 5, 5).strip()
        if not clean_train.isdigit():
            raise ApiError(400, "Train number must be 5 digits.")
        router = _get_router()
        sched = router.get_train_schedule(clean_train)
        if not sched:
            raise ApiError(404, f"Train {clean_train} not found.")
        return sched

    if path == "/api/station/schedule":
        code = _q_req_str(params, "station", 1, 10).strip().upper()
        date = _q_str(params, "date")
        clean_date = _validate_date(date.strip()) if (date and date.strip()) else None
        router = _get_router()
        trains = router.get_station_schedule(code, clean_date)
        return {
            "station_code": code,
            "station_name": router.stations.get(code, code),
            "date": clean_date,
            "count": len(trains),
            "trains": trains,
        }

    if path == "/api/station/live":
        station = _q_req_str(params, "station", 1, 10)
        hours = _q_int(params, "hours", 2, 2, 8)
        router = _get_router()
        return fetch_live_station(station, hours, router)

    if path == "/api/pnr":
        clean_pnr = _q_req_str(params, "pnr", 10, 10).strip()
        if not clean_pnr.isdigit():
            raise ApiError(400, "PNR must be a 10-digit number.")
        refresh = _q_bool(params, "refresh", False)
        try:
            return fetch_pnr_status(clean_pnr, force_refresh=refresh)
        except ValueError as exc:
            raise ApiError(404, str(exc))
        except Exception as exc:
            raise ApiError(502, str(exc))

    if path == "/api/live":
        clean_train = _q_req_str(params, "train", 5, 5).strip()
        if not clean_train.isdigit():
            raise ApiError(400, "Train number must be 5 digits.")
        date = _q_str(params, "date")
        station = _q_str(params, "station")
        to_station = _q_str(params, "to_station") or _q_str(params, "toStation")
        fallback_last_run = _q_bool(params, "fallback_last_run", False)
        target_date = _validate_date(date.strip()) if (date and date.strip()) else today_ist_iso()
        clean_station = station.strip().upper() if (station and station.strip()) else None
        clean_to = to_station.strip().upper() if (to_station and to_station.strip()) else None
        router = _get_router()
        try:
            return fetch_live_status(
                clean_train,
                target_date,
                router=router,
                station_code=clean_station,
                fallback_last_run=fallback_last_run,
                to_station=clean_to,
            )
        except ValueError as exc:
            raise ApiError(404, str(exc))
        except Exception as exc:
            raise ApiError(502, f"Live status fetch failed: {exc}")

    if path == "/api/train/services":
        clean_train = _q_req_str(params, "train", 5, 5).strip()
        if not clean_train.isdigit():
            raise ApiError(400, "Train number must be 5 digits.")
        router = _get_router()
        return {"train_no": clean_train, "services": fetch_train_services(clean_train, router)}

    if path == "/api/avg-delay":
        clean_train = _q_req_str(params, "train", 5, 5).strip()
        if not clean_train.isdigit():
            raise ApiError(400, "Train number must be 5 digits.")
        router = _get_router()
        sched = router.get_train_schedule(clean_train)
        return fetch_avg_delay(clean_train, sched)

    if path == "/api/coaches":
        clean_train = _q_req_str(params, "train", 5, 5).strip()
        if not clean_train.isdigit():
            raise ApiError(400, "Train number must be 5 digits.")
        router = _get_router()
        if clean_train not in router.trains:
            raise ApiError(404, f"Train {clean_train} not found.")
        _, t_type, _, classes = router.trains[clean_train]
        return fetch_coach_composition(clean_train, t_type, classes)

    raise ApiError(404, "API endpoint not found.")


class RailDipHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        return

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")

    def _send_bytes(self, status: int, body: bytes, content_type: str) -> None:
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, status: int, payload: Any) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._send_bytes(status, body, "application/json; charset=utf-8")

    def do_OPTIONS(self) -> None:
        self._send_bytes(204, b"", "text/plain")

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        req_path = unquote(parsed.path)

        if req_path == "/api" or req_path.startswith("/api/"):
            params = parse_qs(parsed.query, keep_blank_values=False)
            try:
                data = _dispatch_api(req_path, params)
                self._send_json(200, data)
            except ApiError as exc:
                self._send_json(exc.status, {"detail": exc.detail})
            except Exception as exc:
                self._send_json(500, {"detail": str(exc)})
            return

        from engine.paths import FRONTEND_DIST_DIR

        if not FRONTEND_DIST_DIR.exists():
            self._send_json(404, {"detail": "Frontend build not found."})
            return

        dist_root = FRONTEND_DIST_DIR.resolve()
        rel = req_path.lstrip("/")
        target = (dist_root / rel).resolve() if rel else (dist_root / "index.html")
        if not (
            target.is_file()
            and (target.parent == dist_root or dist_root in target.parents)
        ):
            target = dist_root / "index.html"

        mime, _ = mimetypes.guess_type(str(target))
        content_type = mime or "application/octet-stream"
        if content_type.startswith("text/") or content_type in (
            "application/javascript",
            "application/json",
            "image/svg+xml",
        ):
            content_type = f"{content_type}; charset=utf-8"

        self._send_bytes(200, target.read_bytes(), content_type)


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def start_server(data_dir: Optional[str] = None, port: int = 0) -> int:
    global _server, _server_port
    with _server_lock:
        if _server is not None and _server_port is not None:
            return _server_port

        if data_dir:
            os.environ["RAILDIP_DATA_DIR"] = data_dir

        _ensure_backend_on_path()
        _server = ReusableThreadingHTTPServer(("127.0.0.1", port), RailDipHandler)
        _server_port = int(_server.server_address[1])

        thread = threading.Thread(target=_server.serve_forever, daemon=True)
        thread.start()
        return _server_port


if __name__ == "__main__":
    p = start_server(port=8765)
    print(f"RailDip Android server running at http://127.0.0.1:{p}/", flush=True)
    threading.Event().wait()