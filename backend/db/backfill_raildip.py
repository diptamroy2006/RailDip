import json
import os
import re
import sqlite3
import urllib.parse
import urllib.request

DB_PATH = os.path.join(os.path.dirname(__file__), "raildip.db")
HEADERS = {"User-Agent": "RailDipBackfill/1.0 (local-dev)"}


def fetch_json(url, data=None, timeout=60):
    req = urllib.request.Request(url, data=data, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="ignore"))


def valid_india_coord(lat, lng):
    try:
        lat, lng = float(lat), float(lng)
        return 6.0 <= lat <= 38.0 and 67.0 <= lng <= 98.0
    except (TypeError, ValueError):
        return False


def ensure_schema(conn):
    cur = conn.cursor()
    train_cols = {c[1] for c in cur.execute("PRAGMA table_info(trains)").fetchall()}
    if "classes" not in train_cols:
        cur.execute("ALTER TABLE trains ADD COLUMN classes TEXT")
        print("[schema] Added trains.classes")

    cur.executescript("""
        CREATE TABLE IF NOT EXISTS train_history_cache (
            train_no TEXT NOT NULL,
            start_date TEXT NOT NULL,
            source TEXT,
            payload_json TEXT NOT NULL,
            fetched_at INTEGER NOT NULL,
            PRIMARY KEY (train_no, start_date)
        );

        CREATE TABLE IF NOT EXISTS coach_cache (
            train_no TEXT PRIMARY KEY,
            coaches_json TEXT NOT NULL,
            classes TEXT,
            source TEXT,
            fetched_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS pnr_cache (
            pnr TEXT PRIMARY KEY,
            payload_json TEXT NOT NULL,
            source TEXT,
            fetched_at INTEGER NOT NULL
        );
    """)
    conn.commit()
    print("[schema] Cache tables ready")


def backfill_station_coords(conn):
    cur = conn.cursor()
    existing_codes = {
        r[0].upper(): (r[1], r[2])
        for r in cur.execute("SELECT code, lat, lng FROM stations").fetchall()
    }
    coords = {
        code: val for code, val in existing_codes.items()
        if val[0] is not None and val[1] is not None
    }

    # 1. DataMeet stations.json
    try:
        print("[coords] Fetching DataMeet stations.json...")
        dm = fetch_json("https://raw.githubusercontent.com/datameet/railways/master/stations.json")
        added = 0
        for feat in dm.get("features", []):
            props = feat.get("properties") or {}
            geom = feat.get("geometry") or {}
            code = (props.get("code") or "").strip().upper()
            c = geom.get("coordinates")
            if code in existing_codes and code not in coords and isinstance(c, list) and len(c) == 2:
                lng, lat = c[0], c[1]
                if valid_india_coord(lat, lng):
                    coords[code] = (round(float(lat), 6), round(float(lng), 6))
                    added += 1
        print(f"[coords] DataMeet matched: {added}")
    except Exception as e:
        print(f"[coords] DataMeet failed: {e}")

    # 2. Wikidata SPARQL (P5696 = Indian Railways station code, P625 = coordinates)
    try:
        print("[coords] Fetching Wikidata Indian Railway stations...")
        sparql = "SELECT ?code ?coord WHERE { ?item wdt:P5696 ?code . ?item wdt:P625 ?coord . }"
        url = "https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(sparql)
        wd = fetch_json(url, timeout=60)
        added = 0
        pt_re = re.compile(r"Point\(\s*([-\d.]+)\s+([-\d.]+)\s*\)")
        for row in wd.get("results", {}).get("bindings", []):
            code = row.get("code", {}).get("value", "").strip().upper()
            pt = row.get("coord", {}).get("value", "")
            m = pt_re.search(pt)
            if code in existing_codes and code not in coords and m:
                lng, lat = float(m.group(1)), float(m.group(2))
                if valid_india_coord(lat, lng):
                    coords[code] = (round(lat, 6), round(lng, 6))
                    added += 1
        print(f"[coords] Wikidata added: {added}")
    except Exception as e:
        print(f"[coords] Wikidata failed: {e}")

    # 3. OpenStreetMap Overpass API
    try:
        print("[coords] Fetching OpenStreetMap Overpass stations (may take ~20s)...")
        query = (
            '[out:json][timeout:60];'
            'area["ISO3166-1"="IN"]->.a;'
            '(node["railway"~"station|halt"]["ref"](area.a);'
            'way["railway"~"station|halt"]["ref"](area.a););'
            'out center tags;'
        )
        data = urllib.parse.urlencode({"data": query}).encode("utf-8")
        osm = fetch_json("https://overpass-api.de/api/interpreter", data=data, timeout=90)
        added = 0
        for el in osm.get("elements", []):
            tags = el.get("tags") or {}
            raw_ref = (tags.get("ref") or "").strip().upper()
            lat = el.get("lat") or (el.get("center") or {}).get("lat")
            lng = el.get("lon") or (el.get("center") or {}).get("lon")
            for code in re.split(r"[;,/\s]+", raw_ref):
                if code in existing_codes and code not in coords and valid_india_coord(lat, lng):
                    coords[code] = (round(float(lat), 6), round(float(lng), 6))
                    added += 1
        print(f"[coords] OSM Overpass added: {added}")
    except Exception as e:
        print(f"[coords] OSM Overpass failed: {e}")

    cur.executemany(
        "UPDATE stations SET lat = ?, lng = ? WHERE UPPER(code) = ?",
        [(lat, lng, code) for code, (lat, lng) in coords.items()],
    )
    conn.commit()
    print(f"[coords] Total stations with coordinates: {len(coords)} / {len(existing_codes)}")


def infer_default_classes(train_type, name):
    t = (train_type or "").upper()
    n = (name or "").upper()

    if any(k in t or k in n for k in ("MEMU", "DEMU", "SUB", "LOCAL", "EMU", "MMTS", "PASS", "DMU")):
        return "GN"
    if "VANDE BHARAT" in n or "VB" == t:
        return "CC,EC"
    if "JAN SHATABDI" in n or "JSHTB" in t:
        return "2S,CC"
    if "SHATABDI" in n or "SHTB" in t:
        return "CC,EC"
    if "RAJDHANI" in n or "RAJ" in t:
        return "3A,2A,1A"
    if "GARIB RATH" in n or "GR" == t:
        return "3A"
    if "DURONTO" in n or "DRNT" in t:
        return "SL,3A,2A,1A"
    if "HUMSAFAR" in n:
        return "3A,SL"
    if "INTERCITY" in n:
        return "GN,2S,CC"
    return "GN,SL,3A,2A"


def backfill_train_classes(conn):
    cur = conn.cursor()
    trains = cur.execute("SELECT train_no, name, train_type, classes FROM trains").fetchall()
    dm_classes = {}

    try:
        print("[classes] Fetching DataMeet trains.json...")
        dm = fetch_json("https://raw.githubusercontent.com/datameet/railways/master/trains.json", timeout=60)
        for feat in dm.get("features", []):
            p = feat.get("properties") or {}
            num = str(p.get("number") or "").strip().zfill(5)
            cls = []
            if p.get("chair_car"):
                cls.append("CC")
            if p.get("sleeper"):
                cls.append("SL")
            if p.get("third_ac"):
                cls.append("3A")
            if p.get("second_ac"):
                cls.append("2A")
            if p.get("first_ac"):
                cls.append("1A")
            if p.get("first_class"):
                cls.append("FC")
            if cls:
                dm_classes[num] = ",".join(cls)
        print(f"[classes] DataMeet matched trains: {len(dm_classes)}")
    except Exception as e:
        print(f"[classes] DataMeet trains.json failed: {e}")

    updates = []
    exact_hits = 0
    for train_no, name, train_type, existing in trains:
        if existing:
            continue
        key = str(train_no).strip().zfill(5)
        if key in dm_classes:
            cls_str = dm_classes[key]
            exact_hits += 1
        else:
            cls_str = infer_default_classes(train_type, name)
        updates.append((cls_str, train_no))

    cur.executemany("UPDATE trains SET classes = ? WHERE train_no = ?", updates)
    conn.commit()
    print(f"[classes] Updated {len(updates)} trains ({exact_hits} from DataMeet, {len(updates) - exact_hits} inferred)")


def main():
    conn = sqlite3.connect(DB_PATH)
    try:
        ensure_schema(conn)
        backfill_station_coords(conn)
        backfill_train_classes(conn)

        cur = conn.cursor()
        types = cur.execute(
            "SELECT train_type, COUNT(*) FROM trains GROUP BY train_type ORDER BY COUNT(*) DESC"
        ).fetchall()
        print("\n[summary] Distinct train_type values:", types)
    finally:
        conn.close()


if __name__ == "__main__":
    main()