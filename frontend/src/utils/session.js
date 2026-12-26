const PREFIX = "raildip_state_v2_";
const VALID_PAGES = new Set(["home", "journey", "search", "pnr", "track"]);

export function loadPageState(key, fallback = null) {
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function savePageState(key, value) {
  try {
    if (value === null || value === undefined) {
      sessionStorage.removeItem(PREFIX + key);
    } else {
      sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function clearPageState(key) {
  try {
    sessionStorage.removeItem(PREFIX + key);
  } catch {
    // Ignore storage errors
  }
}

export function getInitialNavState() {
  const saved = loadPageState("nav", null);
  const hash = (window.location.hash || "").replace(/^#/, "").trim();
  if (hash && VALID_PAGES.has(hash)) {
    return {
      page: hash,
      subview: saved?.page === hash ? saved.subview || "input" : "input",
      trackParams: saved?.page === hash ? saved.trackParams || null : null,
      launchPreset: null,
    };
  }
  return { page: "home", subview: "input", trackParams: null, launchPreset: null };
}

export function pushNavHistory(nav) {
  savePageState("nav", nav);
  try {
    const targetHash = nav.page === "home" ? "" : `#${nav.page}`;
    window.history.pushState(nav, "", targetHash || window.location.pathname);
  } catch {
    // Ignore restricted environments
  }
}

export function replaceNavHistory(nav) {
  savePageState("nav", nav);
  try {
    const targetHash = nav.page === "home" ? "" : `#${nav.page}`;
    window.history.replaceState(nav, "", targetHash || window.location.pathname);
  } catch {
    // Ignore restricted environments
  }
}