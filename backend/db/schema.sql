PRAGMA journal_mode = OFF;
PRAGMA synchronous = OFF;

CREATE TABLE IF NOT EXISTS stations (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city_hub TEXT,
    lat REAL,
    lng REAL
);

CREATE TABLE IF NOT EXISTS trains (
    train_no TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    train_type TEXT,           -- SUF, VNDB, VNDS, MEX, DRNT, GBR, SUB, etc.
    runs_mask INTEGER NOT NULL -- 7-bit bitmask: bit 0=Mon ... bit 6=Sun
);

CREATE TABLE IF NOT EXISTS stops (
    train_no TEXT NOT NULL,
    seq INTEGER NOT NULL,
    station_code TEXT NOT NULL,
    arr_min INTEGER,           -- Minutes since train origin Day 1 00:00 (NULL at source)
    dep_min INTEGER,           -- Minutes since train origin Day 1 00:00 (NULL at dest)
    day_offset INTEGER NOT NULL,
    distance_km INTEGER,
    PRIMARY KEY (train_no, seq)
);

-- Critical indexes for sub-10ms direct and bidirectional multi-hop lookups
CREATE INDEX IF NOT EXISTS idx_stops_station_dep ON stops(station_code, dep_min, train_no);
CREATE INDEX IF NOT EXISTS idx_stops_station_arr ON stops(station_code, arr_min, train_no);
CREATE INDEX IF NOT EXISTS idx_stations_hub ON stations(city_hub);