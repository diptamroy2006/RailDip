const KEYS = {
  theme: "raildip_theme",
  lang: "raildip_lang",
  recentJourney: "raildip_recent_journey",
  recentSearch: "raildip_recent_search",
  recentPnr: "raildip_recent_pnr",
  recentTrack: "raildip_recent_track",
};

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
      // One-time migration from legacy WebView localStorage -> native store, then purge plain-text copy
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

function readArray(key) {
  try {
    const raw = getRaw(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJson(key, value) {
  try {
    setRaw(key, JSON.stringify(value));
  } catch {}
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

  // Journey Planner recents
  getRecentJourney: () => readArray(KEYS.recentJourney),
  addRecentJourney: (entry) => {
    const stamped = { ...entry, ts: Date.now() };
    const list = readArray(KEYS.recentJourney).filter(
      (x) => x && !(x.fromCode === entry.fromCode && x.toCode === entry.toCode)
    );
    const next = [stamped, ...list].slice(0, 6);
    writeJson(KEYS.recentJourney, next);
    return next;
  },
  removeRecentJourney: (fromCode, toCode) => {
    const next = readArray(KEYS.recentJourney).filter(
      (x) => x && !(x.fromCode === fromCode && x.toCode === toCode)
    );
    writeJson(KEYS.recentJourney, next);
    return next;
  },

  // Search Trains recents
  getRecentSearch: () => readArray(KEYS.recentSearch),
  addRecentSearch: (entry) => {
    const stamped = { ...entry, ts: Date.now() };
    const list = readArray(KEYS.recentSearch).filter((x) => x && x.key !== entry.key);
    const next = [stamped, ...list].slice(0, 8);
    writeJson(KEYS.recentSearch, next);
    return next;
  },
  removeRecentSearch: (key) => {
    const next = readArray(KEYS.recentSearch).filter((x) => x && x.key !== key);
    writeJson(KEYS.recentSearch, next);
    return next;
  },

  // PNR recents
  getRecentPnr: () => readArray(KEYS.recentPnr),
  upsertRecentPnr: (pnrObj) => {
    const stamped = { ...pnrObj, ts: Date.now() };
    const list = readArray(KEYS.recentPnr).filter((x) => x && x.pnr !== pnrObj.pnr);
    const next = [stamped, ...list].slice(0, 10);
    writeJson(KEYS.recentPnr, next);
    return next;
  },
  removeRecentPnr: (pnr) => {
    const next = readArray(KEYS.recentPnr).filter((x) => x && x.pnr !== pnr);
    writeJson(KEYS.recentPnr, next);
    return next;
  },

  // Track Train recents
  getRecentTrack: () => readArray(KEYS.recentTrack),
  addRecentTrack: (entry) => {
    const stamped = { ...entry, ts: Date.now() };
    const list = readArray(KEYS.recentTrack).filter((x) => x && x.trainNo !== entry.trainNo);
    const next = [stamped, ...list].slice(0, 8);
    writeJson(KEYS.recentTrack, next);
    return next;
  },
  removeRecentTrack: (trainNo) => {
    const next = readArray(KEYS.recentTrack).filter((x) => x && x.trainNo !== trainNo);
    writeJson(KEYS.recentTrack, next);
    return next;
  },

  // Combined recent items across all 4 cards for the Homepage
  getCombinedRecents: () => {
    const items = [];
    for (const j of readArray(KEYS.recentJourney)) {
      if (!j?.fromCode || !j?.toCode) continue;
      items.push({
        uid: `journey:${j.fromCode}:${j.toCode}`,
        kind: "journey",
        label: `${j.fromCode} → ${j.toCode}`,
        sub: j.breakEnabled ? "Break Route" : "Journey",
        ts: j.ts || 0,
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
        sub: s.type === "station" ? "Station" : s.type === "train" ? "Schedule" : "Search",
        ts: s.ts || 0,
        data: s,
      });
    }
    for (const p of readArray(KEYS.recentPnr)) {
      if (!p?.pnr) continue;
      items.push({
        uid: `pnr:${p.pnr}`,
        kind: "pnr",
        label: `PNR: ${p.pnr}`,
        sub: p.train_no ? `${p.train_no}` : "PNR",
        ts: p.ts || p.fetched_at * 1000 || 0,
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
        ts: t.ts || 0,
        data: t,
      });
    }
    items.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return items.slice(0, 12);
  },
};
