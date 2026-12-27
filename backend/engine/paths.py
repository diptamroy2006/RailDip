from __future__ import annotations

import os
import shutil
import sys
from pathlib import Path

IS_FROZEN = bool(getattr(sys, "frozen", False))
ANDROID_DATA_DIR = os.environ.get("RAILDIP_DATA_DIR")

if ANDROID_DATA_DIR:
    DATA_DIR = Path(ANDROID_DATA_DIR)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    DB_PATH = DATA_DIR / "raildip.db"
    HUBS_PATH = DATA_DIR / "city_hubs.json"
    ENV_PATH = DATA_DIR / ".env"
    FRONTEND_DIST_DIR = DATA_DIR / "frontend_dist"
elif IS_FROZEN:
    BUNDLE_DIR = Path(sys._MEIPASS)
    EXE_DIR = Path(sys.executable).resolve().parent
    DATA_DIR = Path(os.environ.get("LOCALAPPDATA") or EXE_DIR) / "RailDip"
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    DB_PATH = DATA_DIR / "raildip.db"
    _bundled_db = BUNDLE_DIR / "db" / "raildip.db"
    if not DB_PATH.exists() and _bundled_db.exists():
        shutil.copy2(_bundled_db, DB_PATH)

    HUBS_PATH = BUNDLE_DIR / "engine" / "city_hubs.json"
    ENV_PATH = EXE_DIR / ".env"
    FRONTEND_DIST_DIR = BUNDLE_DIR / "frontend_dist"
else:
    BACKEND_DIR = Path(__file__).resolve().parent.parent
    DB_PATH = BACKEND_DIR / "db" / "raildip.db"
    HUBS_PATH = BACKEND_DIR / "engine" / "city_hubs.json"
    ENV_PATH = BACKEND_DIR / ".env"
    FRONTEND_DIST_DIR = BACKEND_DIR.parent / "frontend" / "dist"