import mimetypes
import sys
from datetime import datetime
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from engine.history import fetch_avg_delay, fetch_coach_composition, get_road_distance
from engine.live import (
    fetch_live_station,
    fetch_live_status,
    fetch_train_services,
    fetch_trains_on_run,
    today_ist_iso,
)
from engine.chart import fetch_chart_vacancy
from engine.pnr import fetch_pnr_status
from engine.router import RailRouter

app = FastAPI(title="RailDip API")

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^https?://(127\.0\.0\.1|localhost)(:\d+)?$",
    allow_credentials=False,
    allow_methods=["GET", "OPTIONS"],
    allow_headers=["X-RailDip-Token", "Content-Type"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return response

from engine.paths import DB_PATH, FRONTEND_DIST_DIR, HUBS_PATH

_router: Optional[RailRouter] = None
_db_mtime: Optional[float] = None


def get_router() -> RailRouter:
    global _router, _db_mtime
    if not DB_PATH.exists():
        raise HTTPException(status_code=503, detail="Database raildip.db not found.")
    mtime = DB_PATH.stat().st_mtime
    if _router is None or _db_mtime != mtime:
        _router = RailRouter(DB_PATH, HUBS_PATH)
        _db_mtime = mtime
    return _router


def validate_date(date_str: str) -> str:
    try:
        datetime.strptime(date_str, "%Y-%m-%d")
        return date_str
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Use YYYY-MM-DD.")


@app.get("/api/health")
def health():
    router = get_router()
    return {
        "status": "ok",
        "db_ready": True,
        "stations_loaded": len(router.stations),
        "trains_loaded": len(router.trains),
        "today_ist": today_ist_iso(),
    }


# ---------- Autocomplete & Geo ----------

@app.get("/api/stations/search")
def search_stations(
    q: str = Query(..., min_length=2, max_length=60),
    limit: int = Query(15, ge=1, le=30),
):
    router = get_router()
    return {"query": q, "stations": router.search_stations(q, limit=limit)}


@app.get("/api/stations/nearest")
def nearest_stations(
    lat: float = Query(..., ge=-90, le=90),
    lng: float = Query(..., ge=-180, le=180),
    limit: int = Query(5, ge=1, le=15),
):
    router = get_router()
    nearest = router.nearest_stations(lat, lng, limit=limit)
    if nearest and nearest[0]["lat"] is not None:
        road = get_road_distance(round(lat, 3), round(lng, 3), nearest[0]["lat"], nearest[0]["lng"])
        nearest[0]["road_distance_km"] = road["distance_km"]
        nearest[0]["road_duration_min"] = road["duration_min"]
        nearest[0]["distance_source"] = road["source"]
    return {"lat": lat, "lng": lng, "stations": nearest}


@app.get("/api/geo/distance")
def station_road_distance(
    lat: float = Query(..., ge=-90, le=90),
    lng: float = Query(..., ge=-180, le=180),
    station: str = Query(..., min_length=1, max_length=10),
):
    router = get_router()
    code = station.strip().upper()
    s_lat, s_lng = router.station_coords.get(code, (None, None))
    if s_lat is None or s_lng is None:
        raise HTTPException(status_code=404, detail=f"Coordinates unavailable for {code}.")
    road = get_road_distance(round(lat, 3), round(lng, 3), s_lat, s_lng)
    return {
        "station_code": code,
        "station_name": router.stations.get(code, code),
        "station_lat": s_lat,
        "station_lng": s_lng,
        **road,
    }


@app.get("/api/trains/search")
def autocomplete_trains(
    q: str = Query(..., min_length=2, max_length=60),
    limit: int = Query(15, ge=1, le=30),
):
    router = get_router()
    return {"query": q, "trains": router.search_trains(q, limit=limit)}


# ---------- Card #1: Journey Planner ----------

@app.get("/api/plan")
def plan_journey(
    from_code: str = Query(..., alias="from", min_length=1, max_length=10),
    to_code: str = Query(..., alias="to", min_length=1, max_length=10),
    date: str = Query(...),
    breaks: int = Query(0, ge=0, le=3),
    via1: Optional[str] = Query(None),
    halt1: int = Query(1, ge=1, le=48),
    via2: Optional[str] = Query(None),
    halt2: int = Query(1, ge=1, le=48),
    via3: Optional[str] = Query(None),
    halt3: int = Query(1, ge=1, le=48),
):
    validate_date(date)
    src = from_code.strip().upper()
    dst = to_code.strip().upper()
    router = get_router()
    vias = [v.strip().upper() if v and v.strip() else None for v in (via1, via2, via3)]
    halts = [halt1, halt2, halt3]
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


# ---------- Card #2: Search Trains, Schedule & Live Station ----------

@app.get("/api/trains")
def search_direct_trains(
    from_code: str = Query(..., alias="from", min_length=1, max_length=10),
    to_code: str = Query(..., alias="to", min_length=1, max_length=10),
    date: Optional[str] = Query(None),
    mode: str = Query("all"),
    hours: int = Query(2, ge=2, le=8),
):
    src = from_code.strip().upper()
    dst = to_code.strip().upper()
    router = get_router()

    if mode == "running":
        return fetch_trains_on_run(src, dst, hours, router)

    clean_date = validate_date(date.strip()) if (date and date.strip()) else None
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


@app.get("/api/schedule")
def train_schedule(train: str = Query(..., min_length=5, max_length=5)):
    clean_train = train.strip()
    if not clean_train.isdigit():
        raise HTTPException(status_code=400, detail="Train number must be 5 digits.")
    router = get_router()
    sched = router.get_train_schedule(clean_train)
    if not sched:
        raise HTTPException(status_code=404, detail=f"Train {clean_train} not found.")
    return sched


@app.get("/api/station/schedule")
def station_schedule(
    station: str = Query(..., min_length=1, max_length=10),
    date: Optional[str] = Query(None),
):
    code = station.strip().upper()
    clean_date = validate_date(date.strip()) if (date and date.strip()) else None
    router = get_router()
    trains = router.get_station_schedule(code, clean_date)
    return {
        "station_code": code,
        "station_name": router.stations.get(code, code),
        "date": clean_date,
        "count": len(trains),
        "trains": trains,
    }


@app.get("/api/station/live")
def station_live(
    station: str = Query(..., min_length=1, max_length=10),
    hours: int = Query(2, ge=2, le=8),
):
    router = get_router()
    return fetch_live_station(station, hours, router)


# ---------- Card #3: PNR Status ----------

@app.get("/api/pnr")
def pnr_status(
    pnr: str = Query(..., min_length=10, max_length=10),
    refresh: bool = Query(False),
):
    clean_pnr = pnr.strip()
    if not clean_pnr.isdigit():
        raise HTTPException(status_code=400, detail="PNR must be a 10-digit number.")
    try:
        return fetch_pnr_status(clean_pnr, force_refresh=refresh)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception:
        raise HTTPException(status_code=502, detail="PNR service is temporarily unavailable. Please try again.")


# ---------- Card #4: Track Your Train, Services, Avg Delay & Coaches ----------

@app.get("/api/live")
def live_train_status(
    train: str = Query(..., min_length=5, max_length=5),
    date: Optional[str] = Query(None),
    station: Optional[str] = Query(None),
    fallback_last_run: bool = Query(False),
):
    clean_train = train.strip()
    if not clean_train.isdigit():
        raise HTTPException(status_code=400, detail="Train number must be 5 digits.")
    target_date = validate_date(date.strip()) if (date and date.strip()) else today_ist_iso()
    clean_station = station.strip().upper() if (station and station.strip()) else None
    router = get_router()
    try:
        return fetch_live_status(
            clean_train,
            target_date,
            router=router,
            station_code=clean_station,
            fallback_last_run=fallback_last_run,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception:
        raise HTTPException(status_code=502, detail="Live running status is temporarily unavailable. Please try again.")


@app.get("/api/train/services")
def train_services(train: str = Query(..., min_length=5, max_length=5)):
    clean_train = train.strip()
    if not clean_train.isdigit():
        raise HTTPException(status_code=400, detail="Train number must be 5 digits.")
    router = get_router()
    return {"train_no": clean_train, "services": fetch_train_services(clean_train, router)}


@app.get("/api/avg-delay")
def train_avg_delay(train: str = Query(..., min_length=5, max_length=5)):
    clean_train = train.strip()
    if not clean_train.isdigit():
        raise HTTPException(status_code=400, detail="Train number must be 5 digits.")
    router = get_router()
    sched = router.get_train_schedule(clean_train)
    return fetch_avg_delay(clean_train, sched)


@app.get("/api/coaches")
def train_coaches(train: str = Query(..., min_length=5, max_length=5)):
    clean_train = train.strip()
    if not clean_train.isdigit():
        raise HTTPException(status_code=400, detail="Train number must be 5 digits.")
    router = get_router()
    if clean_train not in router.trains:
        raise HTTPException(status_code=404, detail=f"Train {clean_train} not found.")
    _, t_type, _, classes = router.trains[clean_train]
    return fetch_coach_composition(clean_train, t_type, classes)


@app.get("/api/chart-vacancy")
def chart_vacancy(
    train: str = Query(..., min_length=5, max_length=5),
    station: str = Query(..., min_length=1, max_length=10),
    date: Optional[str] = Query(None),
    chart_type: Optional[int] = Query(None, ge=1, le=2),
):
    clean_train = train.strip()
    if not clean_train.isdigit():
        raise HTTPException(status_code=400, detail="Train number must be 5 digits.")
    clean_station = station.strip().upper()
    target_date = validate_date(date.strip()) if (date and date.strip()) else today_ist_iso()
    try:
        return fetch_chart_vacancy(
            clean_train, clean_station, journey_date=target_date, chart_type=chart_type
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception:
        raise HTTPException(
            status_code=502,
            detail="Chart vacancy service is temporarily unavailable. Please try again.",
        )

# ---------- Built Frontend (Desktop / Standalone) ----------

if FRONTEND_DIST_DIR.exists():
    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found.")
        dist_root = FRONTEND_DIST_DIR.resolve()
        if full_path:
            target = (dist_root / full_path).resolve()
            if target.is_file() and (target.parent == dist_root or dist_root in target.parents):
                return FileResponse(target)
        return FileResponse(dist_root / "index.html")