import argparse
import csv
import json
import sqlite3
from pathlib import Path
from typing import Dict, Optional

BACKEND_DIR = Path(__file__).resolve().parent.parent
SCHEMA_PATH = BACKEND_DIR / "db" / "schema.sql"
HUBS_PATH = BACKEND_DIR / "engine" / "city_hubs.json"
DEFAULT_OUT_DB = BACKEND_DIR / "db" / "raildip.db"
DEFAULT_RAILPULL_OUT = BACKEND_DIR.parent.parent / "railpull" / "data" / "out"

SKIP_TRAIN_TYPES = {"PEXP"}  # Parcel Express (cargo, not passenger)

DAY_BITS = {
    "mon": 0,
    "tue": 1,
    "wed": 2,
    "thu": 3,
    "fri": 4,
    "sat": 5,
    "sun": 6,
}


def clean_text(val: str) -> str:
    return " ".join((val or "").strip().split())


def parse_runs_mask(runs_days: str) -> int:
    text = (runs_days or "").strip().lower()
    if not text:
        return 0
    if "daily" in text:
        return 127
    mask = 0
    for part in text.replace(" ", "").split(","):
        bit = DAY_BITS.get(part[:3])
        if bit is not None:
            mask |= 1 << bit
    return mask


def parse_hhmm(val: str) -> Optional[int]:
    val = (val or "").strip()
    if ":" not in val:
        return None
    parts = val.split(":")
    if len(parts) < 2:
        return None
    try:
        h, m = int(parts[0]), int(parts[1])
        if 0 <= h <= 23 and 0 <= m <= 59:
            return h * 60 + m
    except ValueError:
        return None
    return None


def parse_float(val: str) -> Optional[float]:
    val = (val or "").strip()
    if not val:
        return None
    try:
        return float(val)
    except ValueError:
        return None


def parse_int(val: str) -> Optional[int]:
    val = (val or "").strip()
    if not val:
        return None
    try:
        return int(round(float(val)))
    except ValueError:
        return None


def load_station_hubs() -> Dict[str, str]:
    mapping: Dict[str, str] = {}
    if HUBS_PATH.exists():
        raw = json.loads(HUBS_PATH.read_text(encoding="utf-8"))
        for hub, codes in raw.items():
            for code in codes:
                mapping[code.strip().upper()] = hub
    return mapping


def build_db(input_dir: Path, output_db: Path) -> None:
    trains_csv = input_dir / "trains.csv"
    stops_csv = input_dir / "stops.csv"
    stations_csv = input_dir / "stations.csv"

    for f in (trains_csv, stops_csv, stations_csv):
        if not f.exists():
            raise FileNotFoundError(f"Missing required file: {f}")

    station_to_hub = load_station_hubs()
    tmp_db = output_db.with_suffix(".db.tmp")
    if tmp_db.exists():
        tmp_db.unlink()

    conn = sqlite3.connect(tmp_db)
    try:
        conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
        cur = conn.cursor()

        # 1. Load stations
        station_rows = []
        with stations_csv.open("r", encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                code = clean_text(row.get("code", "")).upper()
                name = clean_text(row.get("name", "")) or code
                if not code:
                    continue
                station_rows.append(
                    (
                        code,
                        name,
                        station_to_hub.get(code),
                        parse_float(row.get("lat", "")),
                        parse_float(row.get("lon", "")),
                    )
                )
        cur.executemany(
            "INSERT OR REPLACE INTO stations (code, name, city_hub, lat, lng) VALUES (?, ?, ?, ?, ?)",
            station_rows,
        )

        # 2. Load passenger trains (skip parcel/cargo trains)
        valid_trains = set()
        skipped_parcel = 0
        train_rows = []
        with trains_csv.open("r", encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                t_no = clean_text(row.get("number", ""))
                t_type = clean_text(row.get("type", "")).upper()
                if not t_no:
                    continue
                if t_type in SKIP_TRAIN_TYPES:
                    skipped_parcel += 1
                    continue
                t_name = clean_text(row.get("name", "")) or t_no
                runs_mask = parse_runs_mask(row.get("runs_days", ""))
                valid_trains.add(t_no)
                train_rows.append((t_no, t_name, t_type, runs_mask))
        cur.executemany(
            "INSERT OR REPLACE INTO trains (train_no, name, train_type, runs_mask) VALUES (?, ?, ?, ?)",
            train_rows,
        )

        # 3. Load stops (day in NTES is departure day; adjust arrival if it crossed midnight)
        stop_rows = []
        extra_stations = {}
        with stops_csv.open("r", encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                t_no = clean_text(row.get("train_number", ""))
                if t_no not in valid_trains:
                    continue
                seq = parse_int(row.get("seq", ""))
                st_code = clean_text(row.get("station_code", "")).upper()
                if seq is None or not st_code:
                    continue

                day_num = parse_int(row.get("day", "")) or 1
                day_offset = max(0, day_num - 1)
                arr_clock = parse_hhmm(row.get("arrival", ""))
                dep_clock = parse_hhmm(row.get("departure", ""))

                dep_min = (day_offset * 1440 + dep_clock) if dep_clock is not None else None
                if arr_clock is not None:
                    if dep_clock is not None and arr_clock > dep_clock and day_offset > 0:
                        arr_day_offset = day_offset - 1
                    else:
                        arr_day_offset = day_offset
                    arr_min = arr_day_offset * 1440 + arr_clock
                else:
                    arr_min = None

                dist_km = parse_int(row.get("distance_km", ""))
                stop_rows.append((t_no, seq, st_code, arr_min, dep_min, day_offset, dist_km))

                st_name = clean_text(row.get("station_name", ""))
                if st_name:
                    extra_stations[st_code] = st_name

        if extra_stations:
            cur.executemany(
                "INSERT OR IGNORE INTO stations (code, name, city_hub, lat, lng) VALUES (?, ?, ?, NULL, NULL)",
                [(c, n, station_to_hub.get(c)) for c, n in extra_stations.items()],
            )

        cur.executemany(
            "INSERT OR REPLACE INTO stops "
            "(train_no, seq, station_code, arr_min, dep_min, day_offset, distance_km) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            stop_rows,
        )

        conn.commit()
        cur.execute("ANALYZE")
        cur.execute("VACUUM")
    finally:
        conn.close()

    tmp_db.replace(output_db)
    size_kb = output_db.stat().st_size / 1024
    print(
        f"Built {output_db.name} ({size_kb:.1f} KB): "
        f"{len(station_rows)} stations, {len(train_rows)} trains "
        f"(skipped {skipped_parcel} parcel), {len(stop_rows)} stops."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Import railpull CSVs into raildip.db")
    parser.add_argument("--input", type=Path, default=DEFAULT_RAILPULL_OUT)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUT_DB)
    args = parser.parse_args()
    build_db(args.input, args.output)