const KEYS = {
  theme: "raildip_theme",
  lang: "raildip_lang",
  recentJourney: "raildip_recent_journey",
  recentSearch: "raildip_recent_search",
  recentPnr: "raildip_recent_pnr",
  recentTrack: "raildip_recent_track",
};

function getRaw(key) {
  try {
    if (typeof window !== "undefined" && window.RailDipNative?.getItem) {
      const nativeVal = window.RailDipNative.getItem(key);
      if (nativeVal !== null && nativeVal !== undefined) {
        return nativeVal;
      }
    }
  } catch {}
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function setRaw(key, value) {
  const str = String(value);
  try {
    if (typeof window !== "undefined" && window.RailDipNative?.setItem) {
      window.RailDipNative.setItem(key, str);
    }
  } catch {}
  try {
    localStorage.setItem(key, str);
  } catch {}
}

function readJson(key, fallback) {
  try {
    const raw = getRaw(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    setRaw(key, JSON.stringify(value));
  } catch {}
}

export const storage = {
  getTheme: () => getRaw(KEYS.theme) || "light",
  setTheme: (theme) => setRaw(KEYS.theme, theme),

  getLang: () => getRaw(KEYS.lang) || "en",
  setLang: (lang) => setRaw(KEYS.lang, lang),

  // Journey Planner recents
  getRecentJourney: () => readJson(KEYS.recentJourney, []),
  addRecentJourney: (entry) => {
    const stamped = { ...entry, ts: Date.now() };
    const list = readJson(KEYS.recentJourney, []).filter(
      (x) => !(x.fromCode === entry.fromCode && x.toCode === entry.toCode)
    );
    const next = [stamped, ...list].slice(0, 6);
    writeJson(KEYS.recentJourney, next);
    return next;
  },
  removeRecentJourney: (fromCode, toCode) => {
    const next = readJson(KEYS.recentJourney, []).filter(
      (x) => !(x.fromCode === fromCode && x.toCode === toCode)
    );
    writeJson(KEYS.recentJourney, next);
    return next;
  },

  // Search Trains recents
  getRecentSearch: () => readJson(KEYS.recentSearch, []),
  addRecentSearch: (entry) => {
    const stamped = { ...entry, ts: Date.now() };
    const list = readJson(KEYS.recentSearch, []).filter((x) => x.key !== entry.key);
    const next = [stamped, ...list].slice(0, 8);
    writeJson(KEYS.recentSearch, next);
    return next;
  },
  removeRecentSearch: (key) => {
    const next = readJson(KEYS.recentSearch, []).filter((x) => x.key !== key);
    writeJson(KEYS.recentSearch, next);
    return next;
  },

  // PNR recents
  getRecentPnr: () => readJson(KEYS.recentPnr, []),
  upsertRecentPnr: (pnrObj) => {
    const stamped = { ...pnrObj, ts: Date.now() };
    const list = readJson(KEYS.recentPnr, []).filter((x) => x.pnr !== pnrObj.pnr);
    const next = [stamped, ...list].slice(0, 10);
    writeJson(KEYS.recentPnr, next);
    return next;
  },
  removeRecentPnr: (pnr) => {
    const next = readJson(KEYS.recentPnr, []).filter((x) => x.pnr !== pnr);
    writeJson(KEYS.recentPnr, next);
    return next;
  },

  // Track Train recents
  getRecentTrack: () => readJson(KEYS.recentTrack, []),
  addRecentTrack: (entry) => {
    const stamped = { ...entry, ts: Date.now() };
    const list = readJson(KEYS.recentTrack, []).filter((x) => x.trainNo !== entry.trainNo);
    const next = [stamped, ...list].slice(0, 8);
    writeJson(KEYS.recentTrack, next);
    return next;
  },
  removeRecentTrack: (trainNo) => {
    const next = readJson(KEYS.recentTrack, []).filter((x) => x.trainNo !== trainNo);
    writeJson(KEYS.recentTrack, next);
    return next;
  },

  // Combined recent items across all 4 cards for the Homepage
  getCombinedRecents: () => {
    const items = [];
    for (const j of readJson(KEYS.recentJourney, [])) {
      items.push({
        uid: `journey:${j.fromCode}:${j.toCode}`,
        kind: "journey",
        label: `${j.fromCode} → ${j.toCode}`,
        sub: j.breakEnabled ? "Break Route" : "Journey",
        ts: j.ts || 0,
        data: j,
      });
    }
    for (const s of readJson(KEYS.recentSearch, [])) {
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
    for (const p of readJson(KEYS.recentPnr, [])) {
      items.push({
        uid: `pnr:${p.pnr}`,
        kind: "pnr",
        label: `PNR: ${p.pnr}`,
        sub: p.train_no ? `${p.train_no}` : "PNR",
        ts: p.ts || p.fetched_at * 1000 || 0,
        data: p,
      });
    }
    for (const t of readJson(KEYS.recentTrack, [])) {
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
