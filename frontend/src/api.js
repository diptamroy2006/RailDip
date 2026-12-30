async function request(path, params = {}, options = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      qs.set(k, String(v));
    }
  }
  const url = qs.toString() ? `${path}?${qs.toString()}` : path;

  const headers = {};
  try {
    const token = window.RailDipNative?.getApiToken?.();
    if (token) headers["X-RailDip-Token"] = token;
  } catch {}

  let res;
  try {
    res = await fetch(url, {
      headers,
      signal: options.signal,
      cache: "no-store",
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw new Error("You appear to be offline. Live data requires an internet connection.");
    }
    throw new Error("Network error. Please try again.");
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = (data && (data.detail || data.message)) || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data;
}

export const api = {
  health: () => request("/api/health"),

  searchStations: (q, limit = 15, signal) =>
    request("/api/stations/search", { q, limit }, { signal }),
  nearestStations: (lat, lng, limit = 5) => request("/api/stations/nearest", { lat, lng, limit }),
  stationRoadDistance: (lat, lng, station) => request("/api/geo/distance", { lat, lng, station }),
  searchTrainsAutocomplete: (q, limit = 15, signal) =>
    request("/api/trains/search", { q, limit }, { signal }),

  planJourney: ({ from, to, date, breaks = 0, via1, halt1, via2, halt2, via3, halt3 }) =>
    request("/api/plan", { from, to, date, breaks, via1, halt1, via2, halt2, via3, halt3 }),

  searchDirectTrains: ({ from, to, date, mode = "all", hours = 2 }) =>
    request("/api/trains", { from, to, date, mode, hours }),

  trainSchedule: (train) => request("/api/schedule", { train }),
  stationSchedule: (station, date) => request("/api/station/schedule", { station, date }),
  stationLive: (station, hours = 2) => request("/api/station/live", { station, hours }),

  pnrStatus: (pnr, refresh = false) =>
    request("/api/pnr", { pnr, refresh: refresh ? "true" : undefined }),

  liveStatus: ({ train, date, station, toStation, fallbackLastRun }) =>
    request("/api/live", {
      train,
      date,
      station,
      to_station: toStation,
      fallback_last_run: fallbackLastRun ? "true" : undefined,
    }),

  trainServices: (train) => request("/api/train/services", { train }),
  avgDelay: (train) => request("/api/avg-delay", { train }),
  coaches: (train) => request("/api/coaches", { train }),
  chartVacancy: ({ train, station, date, chartType }) =>
    request("/api/chart-vacancy", {
      train,
      station,
      date,
      chart_type: chartType || undefined,
    }),
};
