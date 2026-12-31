export const DEFAULT_FONT_SCALE = 1.15;
export const MIN_FONT_SCALE = 0.85;
export const MAX_FONT_SCALE = 1.35;

function clampFontScale(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return DEFAULT_FONT_SCALE;
  const clamped = Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, n));
  return Math.round(clamped * 100) / 100;
}

const KEYS = {
  theme: "raildip_theme",
  lang: "raildip_lang",
  fontScale: "raildip_font_scale",
  recentJourney: "raildip_recent_journey",
  recentSearch: "raildip_recent_search",
  recentPnr: "raildip_recent_pnr",
  recentTrack: "raildip_recent_track",
};

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_STORED_PER_CATEGORY = 60;

function hasNativeBridge() {
  return typeof window !== "undefined" && Boolean(window.RailDipNative?.getItem);
}

function getRaw(key) {
  if (hasNativeBridge()) {
    try {
      const nativeVal = window.RailDipNative.getItem(key);
      if (nativeVal !== null && nativeVal !== undefined) {
        return nativeVal;
      }
      // One-time migration from legacy WebView localStorage -> native store
      const legacyVal = localStorage.getItem(key);
      if (legacyVal !== null && legacyVal !== undefined) {
        window.RailDipNative.setItem(key, legacyVal);
        localStorage.removeItem(key);
        return legacyVal;
      }
    } catch {}
    return null;
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function setRaw(key, value) {
  const str = String(value);
  if (hasNativeBridge()) {
    try {
      window.RailDipNative.setItem(key, str);
    } catch {}
    try {
      localStorage.removeItem(key);
    } catch {}
    return;
  }
  try {
    localStorage.setItem(key, str);
  } catch {}
}

function itemTimestamp(x) {
  if (!x || typeof x !== "object") return 0;
  if (typeof x.ts === "number" && x.ts > 0) return x.ts;
  if (typeof x.fetched_at === "number" && x.fetched_at > 0) return x.fetched_at * 1000;
  return 0;
}

function readArray(key) {
  try {
    const raw = getRaw(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - THIRTY_DAYS_MS;
    const valid = parsed.filter((x) => {
      if (!x || typeof x !== "object") return false;
      const ts = itemTimestamp(x);
      return ts === 0 || ts >= cutoff;
    });
    if (valid.length !== parsed.length) {
      writeJson(key, valid);
    }
    return valid;
  } catch {
    return [];
  }
}

function writeJson(key, value) {
  try {
    setRaw(key, JSON.stringify(value));
  } catch {}
}

function buildCombinedList() {
  const items = [];
  for (const j of readArray(KEYS.recentJourney)) {
    if (!j?.fromCode || !j?.toCode) continue;
    items.push({
      uid: `journey:${j.fromCode}:${j.toCode}`,
      kind: "journey",
      label: `${j.fromCode} → ${j.toCode}`,
      sub: j.breakEnabled ? "Break Route" : "Journey Planner",
      ts: itemTimestamp(j),
      data: j,
    });
  }
  for (const s of readArray(KEYS.recentSearch)) {
    if (!s?.key) continue;
    items.push({
      uid: `search:${s.key}`,
      kind: "search",
      label:
        s.type === "route"
          ? `${s.fromCode} → ${s.toCode}`
          : s.type === "train"
            ? `${s.trainNo} • ${s.trainName}`
            : `${s.stationCode} • ${s.stationName}`,
      sub: s.type === "station" ? "Station" : s.type === "train" ? "Schedule" : "Search Trains",
      ts: itemTimestamp(s),
      data: s,
    });
  }
  for (const p of readArray(KEYS.recentPnr)) {
    if (!p?.pnr) continue;
    items.push({
      uid: `pnr:${p.pnr}`,
      kind: "pnr",
      label: `PNR: ${p.pnr}`,
      sub: p.train_no ? `Train ${p.train_no}` : "PNR Status",
      ts: itemTimestamp(p),
      data: p,
    });
  }
  for (const t of readArray(KEYS.recentTrack)) {
    if (!t?.trainNo) continue;
    items.push({
      uid: `track:${t.trainNo}`,
      kind: "track",
      label: `${t.trainNo} • ${t.trainName}`,
      sub: "Live Track",
      ts: itemTimestamp(t),
      data: t,
    });
  }
  items.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return items;
}

export const storage = {
  getTheme: () => {
    const v = getRaw(KEYS.theme);
    return v === "dark" ? "dark" : "light";
  },
  setTheme: (theme) => setRaw(KEYS.theme, theme === "dark" ? "dark" : "light"),

  getLang: () => {
    const v = getRaw(KEYS.lang);
    return v && v.length <= 8 ? v : "en";
  },
  setLang: (lang) => setRaw(KEYS.lang, lang),

  getFontScale: () => {
    const v = getRaw(KEYS.fontScale);
    return v !== null && v !== undefined && v !== "" ? clampFontScale(v) : DEFAULT_FONT_SCALE;
  },
  setFontScale: (scale) => setRaw(KEYS.fontScale, String(clampFontScale(scale))),

  // Journey Planner recents
  getRecentJourney: () => readArray(KEYS.recentJourney).slice(0, 6),
  addRecentJourney: (entry) => {
    const stamped = { ...entry, ts: Date.now() };
    const list = readArray(KEYS.recentJourney).filter(
      (x) => x && !(x.fromCode === entry.fromCode && x.toCode === entry.toCode)
    );
    const next = [stamped, ...list].slice(0, MAX_STORED_PER_CATEGORY);
    writeJson(KEYS.recentJourney, next);
    return next.slice(0, 6);
  },
  removeRecentJourney: (fromCode, toCode) => {
    const next = readArray(KEYS.recentJourney).filter(
      (x) => x && !(x.fromCode === fromCode && x.toCode === toCode)
    );
    writeJson(KEYS.recentJourney, next);
    return next.slice(0, 6);
  },

  // Search Trains recents
  getRecentSearch: () => readArray(KEYS.recentSearch).slice(0, 8),
  addRecentSearch: (entry) => {
    const stamped = { ...entry, ts: Date.now() };
    const list = readArray(KEYS.recentSearch).filter((x) => x && x.key !== entry.key);
    const next = [stamped, ...list].slice(0, MAX_STORED_PER_CATEGORY);
    writeJson(KEYS.recentSearch, next);
    return next.slice(0, 8);
  },
  removeRecentSearch: (key) => {
    const next = readArray(KEYS.recentSearch).filter((x) => x && x.key !== key);
    writeJson(KEYS.recentSearch, next);
    return next.slice(0, 8);
  },

  // PNR recents
  getRecentPnr: () => readArray(KEYS.recentPnr).slice(0, 10),
  upsertRecentPnr: (pnrObj) => {
    const stamped = { ...pnrObj, ts: Date.now() };
    const list = readArray(KEYS.recentPnr).filter((x) => x && x.pnr !== pnrObj.pnr);
    const next = [stamped, ...list].slice(0, MAX_STORED_PER_CATEGORY);
    writeJson(KEYS.recentPnr, next);
    return next.slice(0, 10);
  },
  removeRecentPnr: (pnr) => {
    const next = readArray(KEYS.recentPnr).filter((x) => x && x.pnr !== pnr);
    writeJson(KEYS.recentPnr, next);
    return next.slice(0, 10);
  },

  // Track Train recents
  getRecentTrack: () => readArray(KEYS.recentTrack).slice(0, 8),
  addRecentTrack: (entry) => {
    const stamped = { ...entry, ts: Date.now() };
    const list = readArray(KEYS.recentTrack).filter((x) => x && x.trainNo !== entry.trainNo);
    const next = [stamped, ...list].slice(0, MAX_STORED_PER_CATEGORY);
    writeJson(KEYS.recentTrack, next);
    return next.slice(0, 8);
  },
  removeRecentTrack: (trainNo) => {
    const next = readArray(KEYS.recentTrack).filter((x) => x && x.trainNo !== trainNo);
    writeJson(KEYS.recentTrack, next);
    return next.slice(0, 8);
  },

  // Combined recent items for Homepage (top 12)
  getCombinedRecents: () => buildCombinedList().slice(0, 12),

  // Full 30-day history for the dedicated Sidebar Recent Searches tab
  getAllRecents30Days: () => buildCombinedList(),

  removeRecentItem: (item) => {
    if (!item) return;
    if (item.kind === "journey") {
      storage.removeRecentJourney(item.data.fromCode, item.data.toCode);
    } else if (item.kind === "search") {
      storage.removeRecentSearch(item.data.key);
    } else if (item.kind === "pnr") {
      storage.removeRecentPnr(item.data.pnr);
    } else if (item.kind === "track") {
      storage.removeRecentTrack(item.data.trainNo);
    }
  },
};
