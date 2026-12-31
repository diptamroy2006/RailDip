import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpDown,
  Clock,
  Compass,
  Edit3,
  GitBranch,
  History,
  Loader2,
  MapPin,
  Navigation,
  Route,
  Search,
  SlidersHorizontal,
  TrainFront,
  X,
} from "lucide-react";
import { api } from "../api";
import AppHeader from "../components/AppHeader";
import AutocompleteInput from "../components/AutocompleteInput";
import CardHero from "../components/CardHero";
import DateRow from "../components/DateRow";
import { ScheduleModal } from "../components/Modals";
import {
  DAY_LABELS,
  formatDuration,
  formatShortDate,
  getIstDateIso,
  isExpiredDate,
  openDirectionsUrl,
} from "../utils/format";
import { t } from "../utils/i18n";
import { loadPageState, savePageState } from "../utils/session";
import { storage } from "../utils/storage";

const HALT_OPTIONS = [1, 2, 3, 4, 6, 8, 12, 18, 24, 36, 48];
const SESSION_KEY = "journey_page";

function getBrowserCoords() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("GPS not supported in this browser."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => reject(new Error(err.message || "Location permission denied.")),
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 180000 }
    );
  });
}

export default function JourneyPlannerPage({
  lang = "en",
  activeSubview = "input",
  onSubviewChange,
  launchPreset,
  onBack,
  onOpenTrack,
}) {
  const saved = useMemo(() => loadPageState(SESSION_KEY, null), []);
  const restoreResults = activeSubview === "results" && Boolean(saved?.routes?.length);

  const [view, setView] = useState(restoreResults ? "results" : "input");
  const [fromSt, setFromSt] = useState(restoreResults ? saved?.fromSt || null : null);
  const [toSt, setToSt] = useState(restoreResults ? saved?.toSt || null : null);
  const [date, setDate] = useState(
    restoreResults && saved?.date && !isExpiredDate(saved.date)
      ? saved.date
      : getIstDateIso(0)
  );

  const [breakEnabled, setBreakEnabled] = useState(
    restoreResults ? Boolean(saved?.breakEnabled) : false
  );
  const [preferredBreakSt, setPreferredBreakSt] = useState(
    restoreResults ? saved?.preferredBreakSt || null : null
  );

  // GPS & Road Distance state
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState("");
  const [distanceInfo, setDistanceInfo] = useState(
    restoreResults ? saved?.distanceInfo || null : null
  );
  const lastDistStationRef = useRef(
    restoreResults ? saved?.distanceInfo?.stationCode || "" : ""
  );
  const cachedUserCoordsRef = useRef(null);

  // Results & Filters state
  const [activeBreaks, setActiveBreaks] = useState(
    restoreResults ? saved?.activeBreaks || 0 : 0
  );
  const [breakConfigs, setBreakConfigs] = useState(
    restoreResults && saved?.breakConfigs
      ? saved.breakConfigs
      : [
          { station: null, halt: 1 },
          { station: null, halt: 1 },
          { station: null, halt: 1 },
        ]
  );
  const [routes, setRoutes] = useState(restoreResults ? saved?.routes || [] : []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Popups & inline edit
  const [editBarOpen, setEditBarOpen] = useState(false);
  const [breakModalCount, setBreakModalCount] = useState(null);
  const [draftConfigs, setDraftConfigs] = useState([]);
  const [sortOpen, setSortOpen] = useState(false);
  const [sortBy, setSortBy] = useState(restoreResults ? saved?.sortBy || "fastest" : "fastest");
  const [catFilter, setCatFilter] = useState(restoreResults ? saved?.catFilter || "All" : "All");
  const [scheduleTarget, setScheduleTarget] = useState(null);

  const [recents, setRecents] = useState(() => storage.getRecentJourney());
  const handledPresetRef = useRef(saved?.lastPresetTs || null);

  // Sync with phone/browser Back button and clear inputs when stepping back to input view
  useEffect(() => {
    if (activeSubview === "input" && view !== "input") {
      setView("input");
      setEditBarOpen(false);
      setSortOpen(false);
      setFromSt(null);
      setToSt(null);
      setDate(getIstDateIso(0));
      setBreakEnabled(false);
      setPreferredBreakSt(null);
      setDistanceInfo(null);
      lastDistStationRef.current = "";
      setError("");
    } else if (activeSubview === "results" && view !== "results" && routes.length > 0) {
      setView("results");
    }
  }, [activeSubview]);

  // Persist active results view so minimizing/reopening on mobile restores seamlessly
  useEffect(() => {
    if (view === "results") {
      savePageState(SESSION_KEY, {
        view,
        fromSt,
        toSt,
        date,
        breakEnabled,
        preferredBreakSt,
        distanceInfo,
        activeBreaks,
        breakConfigs,
        routes: routes.slice(0, 40),
        sortBy,
        catFilter,
        lastPresetTs: handledPresetRef.current,
      });
    }
  }, [
    view,
    fromSt,
    toSt,
    date,
    breakEnabled,
    preferredBreakSt,
    distanceInfo,
    activeBreaks,
    breakConfigs,
    routes,
    sortBy,
    catFilter,
  ]);

  const computeDistanceForStation = async (stationObj) => {
    if (!stationObj?.code) {
      setDistanceInfo(null);
      lastDistStationRef.current = "";
      return;
    }
    if (lastDistStationRef.current === stationObj.code && distanceInfo) return;
    lastDistStationRef.current = stationObj.code;
    setGpsError("");

    try {
      let coords = cachedUserCoordsRef.current;
      if (!coords) {
        coords = await getBrowserCoords();
        cachedUserCoordsRef.current = coords;
      }
      const res = await api.stationRoadDistance(coords.lat, coords.lng, stationObj.code);
      setDistanceInfo({
        stationCode: res.station_code,
        stationName: res.station_name,
        distanceKm: res.distance_km,
        lat: res.station_lat,
        lng: res.station_lng,
      });
    } catch {
      setDistanceInfo(null);
    }
  };

  const handleGpsLocate = async () => {
    setGpsLoading(true);
    setGpsError("");
    try {
      const coords = await getBrowserCoords();
      cachedUserCoordsRef.current = coords;
      const res = await api.nearestStations(coords.lat, coords.lng, 5);
      const nearest = (res.stations || [])[0];
      if (!nearest) {
        setGpsError("No nearby railway station found.");
        return;
      }
      const picked = {
        code: nearest.code,
        name: nearest.name,
        lat: nearest.lat,
        lng: nearest.lng,
      };
      setFromSt(picked);
      lastDistStationRef.current = nearest.code;
      setDistanceInfo({
        stationCode: nearest.code,
        stationName: nearest.name,
        distanceKm: nearest.road_distance_km ?? nearest.air_distance_km,
        lat: nearest.lat,
        lng: nearest.lng,
      });
    } catch (e) {
      setGpsError(e.message || "Unable to fetch GPS location.");
    } finally {
      setGpsLoading(false);
    }
  };

  const handleSwap = () => {
    const prevFrom = fromSt;
    const prevTo = toSt;
    setFromSt(prevTo);
    setToSt(prevFrom);
    if (prevTo) {
      computeDistanceForStation(prevTo);
    } else {
      setDistanceInfo(null);
      lastDistStationRef.current = "";
    }
  };

  const executePlan = async ({
    srcObj = fromSt,
    dstObj = toSt,
    targetDate = date,
    breaksCount = 0,
    configs = breakConfigs,
  }) => {
    if (!srcObj?.code || !dstObj?.code) {
      setError("Please select both From and To stations.");
      return;
    }
    if (srcObj.code === dstObj.code) {
      setError("From and To stations cannot be the same.");
      return;
    }

    setError("");
    setLoading(true);
    setActiveBreaks(breaksCount);
    setView("results");
    onSubviewChange?.("results");
    setEditBarOpen(false);

    const updatedRecents = storage.addRecentJourney({
      fromCode: srcObj.code,
      fromName: srcObj.name,
      toCode: dstObj.code,
      toName: dstObj.name,
      date: targetDate,
      breakEnabled: breaksCount > 0,
      viaCode: configs[0]?.station?.code || "",
      viaName: configs[0]?.station?.name || "",
    });
    setRecents(updatedRecents);

    try {
      const payload = {
        from: srcObj.code,
        to: dstObj.code,
        date: targetDate,
        breaks: breaksCount,
      };
      if (breaksCount >= 1) {
        payload.via1 = configs[0]?.station?.code || undefined;
        payload.halt1 = configs[0]?.halt || 1;
      }
      if (breaksCount >= 2) {
        payload.via2 = configs[1]?.station?.code || undefined;
        payload.halt2 = configs[1]?.halt || 1;
      }
      if (breaksCount >= 3) {
        payload.via3 = configs[2]?.station?.code || undefined;
        payload.halt3 = configs[2]?.halt || 1;
      }
      const res = await api.planJourney(payload);
      setRoutes(res.routes || []);
    } catch (e) {
      setRoutes([]);
      setError(e.message || "Failed to plan journey.");
    } finally {
      setLoading(false);
    }
  };

  const handleInitialSearch = () => {
    const nextConfigs = [
      { station: breakEnabled ? preferredBreakSt : null, halt: 1 },
      { station: null, halt: 1 },
      { station: null, halt: 1 },
    ];
    setBreakConfigs(nextConfigs);
    executePlan({
      breaksCount: breakEnabled ? 1 : 0,
      configs: nextConfigs,
    });
  };

  const runFromPreset = (r) => {
    const effectiveDate = isExpiredDate(r.date) ? getIstDateIso(0) : r.date || getIstDateIso(0);
    const src = { code: r.fromCode, name: r.fromName };
    const dst = { code: r.toCode, name: r.toName };
    const via = r.viaCode ? { code: r.viaCode, name: r.viaName } : null;
    setFromSt(src);
    setToSt(dst);
    setDate(effectiveDate);
    setBreakEnabled(Boolean(r.breakEnabled));
    setPreferredBreakSt(via);
    const nextConfigs = [
      { station: r.breakEnabled ? via : null, halt: 1 },
      { station: null, halt: 1 },
      { station: null, halt: 1 },
    ];
    setBreakConfigs(nextConfigs);
    setError("");
    setView("input");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    if (launchPreset?._ts && launchPreset._ts !== handledPresetRef.current) {
      handledPresetRef.current = launchPreset._ts;
      runFromPreset(launchPreset);
    }
  }, [launchPreset?._ts]);

  const openBreakFilterPopup = (count) => {
    setDraftConfigs(
      Array.from({ length: count }, (_, i) => ({
        station: breakConfigs[i]?.station || null,
        halt: breakConfigs[i]?.halt || 1,
      }))
    );
    setBreakModalCount(count);
  };

  const applyBreakFilterPopup = () => {
    const merged = [0, 1, 2].map(
      (i) => draftConfigs[i] || breakConfigs[i] || { station: null, halt: 1 }
    );
    setBreakConfigs(merged);
    const targetCount = breakModalCount;
    setBreakModalCount(null);
    executePlan({ breaksCount: targetCount, configs: merged });
  };

  const handleDeleteRecent = (e, r) => {
    e.stopPropagation();
    setRecents(storage.removeRecentJourney(r.fromCode, r.toCode));
  };

  const filteredRoutes = useMemo(() => {
    let list = [...routes];
    if (catFilter !== "All") {
      list = list.filter((r) => r.legs.some((leg) => leg.category === catFilter));
    }
    if (sortBy === "earliest") {
      list.sort((a, b) =>
        (a.legs[0]?.dep_time || "").localeCompare(b.legs[0]?.dep_time || "")
      );
    } else {
      list.sort((a, b) => a.total_minutes - b.total_minutes);
    }
    return list;
  }, [routes, catFilter, sortBy]);

  const handleTrackLeg = (leg) => {
    const today = getIstDateIso(0);
    const isFuture = date > today;
    onOpenTrack({
      trainNo: leg.train_no,
      trainName: leg.train_name,
      date: isFuture ? today : date,
      stationCode: leg.from_code,
      toStation: leg.to_code,
      fallbackLastRun: isFuture,
    });
  };

  useEffect(() => {
    if (!breakEnabled) setPreferredBreakSt(null);
  }, [breakEnabled]);

  return (
    <div className="flex-1 flex flex-col">
      <AppHeader
        title={
          view === "results" && fromSt && toSt
            ? `${fromSt.code} → ${toSt.code}`
            : t(lang, "journeyPlanner")
        }
        subtitle={
          view === "results"
            ? `${formatShortDate(date)} • ${activeBreaks === 0 ? "Direct" : `${activeBreaks} Break`}`
            : undefined
        }
        onBack={onBack}
        rightAction={
          view === "results" && (
            <button
              type="button"
              onClick={() => setEditBarOpen((v) => !v)}
              className="px-2.5 py-1.5 rounded-[7px] bg-white/14 hover:bg-white/22 text-[length:calc(12px*var(--rd-fs))] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit</span>
            </button>
          )
        }
      />

      {view === "input" ? (
        <main className="flex-1 pb-10">
          <CardHero title={t(lang, "heroJourney")} />

          <div className="rd-container-narrow px-4 space-y-5">
            {/* Main Search Card */}
            <div className="rd-card p-4 sm:p-5 space-y-3.5">
              <div>
                <AutocompleteInput
                  mode="station"
                  label="From Station"
                  placeholder="Enter origin station or code"
                  value={fromSt}
                  showGps
                  gpsLoading={gpsLoading}
                  onGpsClick={handleGpsLocate}
                  onSelect={(st) => {
                    setFromSt(st);
                    computeDistanceForStation(st);
                  }}
                  onClear={() => {
                    setFromSt(null);
                    setDistanceInfo(null);
                    lastDistStationRef.current = "";
                  }}
                  onBlurWithoutSelect={() => {
                    if (fromSt) computeDistanceForStation(fromSt);
                  }}
                />

                {/* Swap button centered vertically between From and To boxes on the right */}
                <div className="flex items-end justify-between py-1.5">
                  <label className="text-[length:calc(11px*var(--rd-fs))] font-bold uppercase tracking-[0.06em] text-[var(--text-muted)] leading-none">
                    To Station
                  </label>
                  <button
                    type="button"
                    onClick={handleSwap}
                    aria-label="Swap stations"
                    title="Swap From & To"
                    className="w-8 h-8 mr-2.5 rounded-[8px] rd-header-shine flex items-center justify-center cursor-pointer hover:brightness-110 transition shadow-sm shrink-0"
                  >
                    <ArrowUpDown className="w-4 h-4" />
                  </button>
                </div>

                <AutocompleteInput
                  mode="station"
                  placeholder="Enter destination station or code"
                  value={toSt}
                  onSelect={(st) => setToSt(st)}
                  onClear={() => setToSt(null)}
                />
              </div>

              {distanceInfo && (
                <div className="px-3 py-2 rounded-[8px] bg-[var(--teal-100)] border border-[var(--teal-700)]/20 flex items-center justify-between gap-2 text-[length:calc(12px*var(--rd-fs))]">
                  <div className="flex items-center gap-1.5 text-[var(--teal-700)] font-semibold min-w-0">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {distanceInfo.stationName} is{" "}
                      <strong className="font-mono-num">{distanceInfo.distanceKm} km</strong> away.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openDirectionsUrl(
                        distanceInfo.lat,
                        distanceInfo.lng,
                        distanceInfo.stationName
                      )
                    }
                    className="inline-flex items-center gap-1 font-extrabold text-[var(--teal-700)] underline underline-offset-2 shrink-0 cursor-pointer"
                  >
                    <Navigation className="w-3 h-3" />
                    <span>Direction?</span>
                  </button>
                </div>
              )}

              {gpsError && (
                <div className="text-[length:calc(12px*var(--rd-fs))] font-semibold text-[var(--amber-700)]">{gpsError}</div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-end">
                <DateRow
                  label="Date of Journey"
                  value={date}
                  onChange={(d) => setDate(d || getIstDateIso(0))}
                  minOffset={0}
                  maxOffset={60}
                  quickButtons={["today", "tomorrow"]}
                />

                <div className="flex items-end gap-2.5">
                  <div className="flex-1 min-w-0">
                    <AutocompleteInput
                      mode="station"
                      label="Break Station (Optional)"
                      placeholder={
                        breakEnabled ? "Any junction or pick station" : "Turn on Break Journey"
                      }
                      value={preferredBreakSt}
                      disabled={!breakEnabled}
                      icon={<GitBranch className="w-4 h-4" />}
                      onSelect={(st) => setPreferredBreakSt(st)}
                      onClear={() => setPreferredBreakSt(null)}
                    />
                  </div>

                  <div className="flex flex-col items-center justify-end pb-1 shrink-0">
                    <span className="text-[length:calc(10px*var(--rd-fs))] font-extrabold uppercase tracking-wider text-[var(--text-muted)] text-center leading-tight mb-1.5">
                      Break
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={breakEnabled}
                      onClick={() => setBreakEnabled((v) => !v)}
                      className={`w-12 h-7 rounded-[7px] p-0.5 transition flex items-center cursor-pointer border ${
                        breakEnabled
                          ? "bg-[var(--maroon-800)] border-[var(--maroon-900)] justify-end"
                          : "bg-[var(--bg-subtle)] border-[var(--border-strong)] justify-start"
                      }`}
                    >
                      <span className="w-5 h-5 rounded-[5px] bg-white shadow-sm block" />
                    </button>
                  </div>
                </div>
              </div>

              {error && (
                <div className="px-3 py-2 rounded-[7px] bg-[var(--crimson-100)] text-[var(--crimson-700)] text-[length:calc(12px*var(--rd-fs))] font-semibold">
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={handleInitialSearch}
                className="rd-btn-primary w-full py-3 text-[length:calc(14px*var(--rd-fs))] flex items-center justify-center gap-2"
              >
                <Search className="w-4 h-4" />
                <span>Search Trains</span>
              </button>
            </div>

            {recents.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-[length:calc(12px*var(--rd-fs))] font-extrabold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                  <History className="w-3.5 h-3.5" />
                  <span>{t(lang, "recentSearches")}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {recents.map((r, i) => (
                    <div
                      key={`${r.fromCode}-${r.toCode}-${i}`}
                      onClick={() => runFromPreset(r)}
                      className="rd-card px-3.5 py-2.5 flex items-center justify-between gap-2 hover:border-[var(--maroon-800)] transition cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[length:calc(13.5px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                          <span className="font-mono-num text-[var(--maroon-800)]">
                            {r.fromCode}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-[var(--gold-600)]" />
                          <span className="font-mono-num text-[var(--maroon-800)]">
                            {r.toCode}
                          </span>
                          {r.breakEnabled && (
                            <span className="text-[length:calc(10px*var(--rd-fs))] font-bold px-1.5 py-0.5 rounded-[4px] bg-[var(--amber-100)] text-[var(--amber-700)]">
                              {r.viaCode ? `Via ${r.viaCode}` : "Break"}
                            </span>
                          )}
                        </div>
                        <div className="text-[length:calc(11px*var(--rd-fs))] text-[var(--text-muted)] truncate mt-0.5">
                          {r.fromName} to {r.toName}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[length:calc(11px*var(--rd-fs))] font-bold px-2 py-1 rounded-[6px] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                          {isExpiredDate(r.date) ? "Today" : formatShortDate(r.date)}
                        </span>
                        <button
                          type="button"
                          aria-label="Remove search"
                          onClick={(e) => handleDeleteRecent(e, r)}
                          className="w-7 h-7 rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--crimson-100)] hover:text-[var(--crimson-700)] flex items-center justify-center cursor-pointer transition"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </main>
      ) : (
        <main className="flex-1 flex flex-col pb-10">
          {editBarOpen && (
            <div className="bg-[var(--bg-surface)] border-b border-[var(--border-soft)]">
              <div className="rd-container px-4 py-3.5 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 items-end">
                  <AutocompleteInput
                    mode="station"
                    label="From"
                    placeholder="From station"
                    value={fromSt}
                    onSelect={(st) => setFromSt(st)}
                    onClear={() => setFromSt(null)}
                  />
                  <AutocompleteInput
                    mode="station"
                    label="To"
                    placeholder="To station"
                    value={toSt}
                    onSelect={(st) => setToSt(st)}
                    onClear={() => setToSt(null)}
                  />
                  <DateRow
                    label="Date"
                    value={date}
                    onChange={(d) => setDate(d || getIstDateIso(0))}
                    minOffset={0}
                    maxOffset={60}
                    quickButtons={["today", "tomorrow"]}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => executePlan({ breaksCount: activeBreaks })}
                  className="rd-btn-primary w-full md:w-auto px-6 py-2.5 text-[length:calc(13px*var(--rd-fs))]"
                >
                  Update Search
                </button>
              </div>
            </div>
          )}

          <div className="bg-[var(--bg-surface)] border-b border-[var(--border-soft)]">
            <div className="rd-container px-4 py-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => executePlan({ breaksCount: 0 })}
                className={`px-3 py-1.5 shrink-0 ${
                  activeBreaks === 0 ? "rd-chip rd-chip-active" : "rd-chip"
                }`}
              >
                Direct
              </button>
              {[1, 2, 3].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => openBreakFilterPopup(cnt)}
                  className={`px-3 py-1.5 shrink-0 ${
                    activeBreaks === cnt ? "rd-chip rd-chip-active" : "rd-chip"
                  }`}
                >
                  {cnt} {cnt === 1 ? "Break" : "Breaks"}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSortOpen((v) => !v)}
                className={`px-3 py-1.5 shrink-0 inline-flex items-center gap-1 ml-auto ${
                  sortOpen || catFilter !== "All" ? "rd-chip rd-chip-active" : "rd-chip"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Sort & Filter</span>
              </button>
            </div>
          </div>

          {sortOpen && (
            <div className="bg-[var(--bg-subtle)] border-b border-[var(--border-soft)]">
              <div className="rd-container px-4 py-3 flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-[length:calc(11px*var(--rd-fs))] font-bold uppercase text-[var(--text-muted)]">
                    Sort:
                  </span>
                  {[
                    { id: "fastest", label: "Fastest" },
                    { id: "earliest", label: "Earliest Dep" },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSortBy(opt.id)}
                      className={`px-2.5 py-1 ${
                        sortBy === opt.id ? "rd-chip rd-chip-active" : "rd-chip"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[length:calc(11px*var(--rd-fs))] font-bold uppercase text-[var(--text-muted)]">
                    Type:
                  </span>
                  {["All", "Superfast", "Express", "MEMU / Local"].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCatFilter(c)}
                      className={`px-2.5 py-1 ${
                        catFilter === c ? "rd-chip rd-chip-active" : "rd-chip"
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="rd-container px-4 pt-4 space-y-3 flex-1">
            {loading && (
              <div className="py-16 flex flex-col items-center gap-2 text-[var(--text-muted)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--maroon-800)]" />
                <span className="text-[length:calc(13px*var(--rd-fs))] font-semibold">
                  Finding{" "}
                  {activeBreaks === 0 ? "direct trains" : `${activeBreaks}-break connections`}...
                </span>
              </div>
            )}

            {!loading && error && (
              <div className="rd-card p-4 text-[length:calc(13px*var(--rd-fs))] text-[var(--crimson-700)] font-semibold">
                {error}
              </div>
            )}

            {!loading && !error && filteredRoutes.length === 0 && (
              <div className="rd-card p-8 text-center space-y-3 max-w-[480px] mx-auto">
                <Compass className="w-8 h-8 mx-auto text-[var(--maroon-800)] opacity-75" />
                <div className="text-[length:calc(15px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                  {activeBreaks === 0
                    ? "No direct trains found"
                    : `No ${activeBreaks}-break routes found`}
                </div>
                <p className="text-[length:calc(12.5px*var(--rd-fs))] text-[var(--text-muted)]">
                  {activeBreaks === 0
                    ? "Try finding alternate connecting trains with a short layover."
                    : "Try relaxing your preferred break station, minimum halt time, or checking another break count."}
                </p>
                {activeBreaks === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const autoCfg = [
                        { station: null, halt: 1 },
                        { station: null, halt: 1 },
                        { station: null, halt: 1 },
                      ];
                      setBreakConfigs(autoCfg);
                      executePlan({ breaksCount: 1, configs: autoCfg });
                    }}
                    className="rd-btn-primary px-5 py-2.5 text-[length:calc(13px*var(--rd-fs))] inline-flex items-center gap-2"
                  >
                    <GitBranch className="w-4 h-4" />
                    <span>Find alternate ways</span>
                  </button>
                )}
              </div>
            )}

            {!loading && filteredRoutes.length > 0 && (
              <div className="text-[length:calc(12px*var(--rd-fs))] font-bold text-[var(--text-muted)]">
                {filteredRoutes.length}{" "}
                {activeBreaks === 0 ? "direct trains" : "connecting itineraries"} found
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-start">
              {!loading &&
                filteredRoutes.map((route, rIdx) =>
                  route.breaks === 0 ? (
                    (() => {
                      const leg = route.legs[0];
                      return (
                        <div
                          key={`${leg.train_no}-${rIdx}`}
                          onClick={() => handleTrackLeg(leg)}
                          className="rd-card p-4 hover:border-[var(--maroon-800)] transition cursor-pointer space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono-num text-[length:calc(13px*var(--rd-fs))] font-extrabold px-1.5 py-0.5 rounded-[5px] bg-[var(--maroon-100)] text-[var(--maroon-800)]">
                                {leg.train_no}
                              </span>
                              <span className="text-[length:calc(14px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] truncate">
                                {leg.train_name}
                              </span>
                            </div>
                            <span className="text-[length:calc(10px*var(--rd-fs))] font-extrabold uppercase px-2 py-0.5 rounded-[5px] bg-[var(--slate-100)] text-[var(--slate-700)] shrink-0">
                              {leg.category}
                            </span>
                          </div>

                          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                            <div>
                              <div className="font-mono-num text-[length:calc(17px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                                {leg.dep_time}
                              </div>
                              <div className="text-[length:calc(11px*var(--rd-fs))] font-bold text-[var(--text-secondary)] truncate">
                                {leg.from_code} • {leg.from_name}
                              </div>
                            </div>

                            <div className="text-center px-2">
                              <div className="font-mono-num text-[length:calc(11px*var(--rd-fs))] font-bold text-[var(--text-secondary)]">
                                {formatDuration(leg.duration_min)}
                              </div>
                              <div className="h-[2px] w-16 bg-[var(--border-strong)] my-1 mx-auto relative">
                                <span className="w-1.5 h-1.5 rounded-full bg-[var(--maroon-800)] absolute -left-0.5 -top-[2px]" />
                                <span className="w-1.5 h-1.5 rounded-full bg-[var(--gold-600)] absolute -right-0.5 -top-[2px]" />
                              </div>
                              <div className="text-[length:calc(10px*var(--rd-fs))] text-[var(--text-muted)] font-semibold">
                                {leg.intermediate_stops} stops • {leg.distance_km} km
                              </div>
                            </div>

                            <div className="text-right">
                              <div className="font-mono-num text-[length:calc(17px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                                {leg.arr_time}
                              </div>
                              <div className="text-[length:calc(11px*var(--rd-fs))] font-bold text-[var(--text-secondary)] truncate">
                                {leg.to_code} • {leg.to_name}
                              </div>
                            </div>
                          </div>

                          <div className="pt-2 border-t border-[var(--border-soft)] flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1 flex-wrap">
                              {(leg.classes || []).map((c) => (
                                <span
                                  key={c}
                                  className="text-[length:calc(10.5px*var(--rd-fs))] font-bold px-1.5 py-0.5 rounded-[4px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-soft)]"
                                >
                                  {c}
                                </span>
                              ))}
                            </div>

                            <div className="flex items-center gap-0.5">
                              {DAY_LABELS.map((d, i) => (
                                <span
                                  key={i}
                                  className={`text-[length:calc(10px*var(--rd-fs))] font-extrabold w-4 text-center ${
                                    leg.runs_days?.[i]
                                      ? "text-[var(--emerald-700)]"
                                      : "text-[var(--text-muted)] opacity-35"
                                  }`}
                                >
                                  {d}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-0.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setScheduleTarget({
                                  trainNo: leg.train_no,
                                  from: leg.from_code,
                                  to: leg.to_code,
                                });
                              }}
                              className="inline-flex items-center gap-1 text-[length:calc(12px*var(--rd-fs))] font-bold text-[var(--maroon-800)] hover:underline cursor-pointer"
                            >
                              <Route className="w-3.5 h-3.5" />
                              <span>View Schedule & Route</span>
                            </button>

                            <span className="text-[length:calc(11.5px*var(--rd-fs))] font-bold text-[var(--teal-700)]">
                              Track →
                            </span>
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <div key={`brk-${rIdx}`} className="rd-card overflow-hidden">
                      <div className="px-3.5 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border-soft)] flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[length:calc(11px*var(--rd-fs))] font-extrabold px-2 py-0.5 rounded-[5px] bg-[var(--amber-100)] text-[var(--amber-700)]">
                            {route.breaks} {route.breaks === 1 ? "Break" : "Breaks"}
                          </span>
                          {route.has_same_city && (
                            <span className="text-[length:calc(10.5px*var(--rd-fs))] font-bold px-1.5 py-0.5 rounded-[5px] bg-[var(--slate-100)] text-[var(--slate-700)]">
                              Station Change
                            </span>
                          )}
                        </div>
                        <div className="text-[length:calc(12px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] font-mono-num">
                          Total {formatDuration(route.total_minutes)}
                        </div>
                      </div>

                      <div className="divide-y divide-[var(--border-soft)]">
                        {route.legs.map((leg, lIdx) => (
                          <div key={`${leg.train_no}-${lIdx}`}>
                            {lIdx > 0 && (
                              <div className="px-3.5 py-1.5 bg-[var(--gold-100)] text-[var(--amber-700)] text-[length:calc(11.5px*var(--rd-fs))] font-bold flex items-center justify-between">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3.5 h-3.5" />
                                  {leg.transfer_type === "same_city"
                                    ? `Transfer to ${leg.from_code} (${leg.from_name})`
                                    : `Change at ${leg.from_code} (${leg.from_name})`}
                                </span>
                                <span className="font-mono-num">
                                  Halt {formatDuration(leg.wait_min)}
                                </span>
                              </div>
                            )}

                            <div
                              onClick={() => handleTrackLeg(leg)}
                              className="p-3.5 hover:bg-[var(--bg-subtle)]/50 transition cursor-pointer space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="text-[length:calc(13px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] truncate">
                                  <span className="font-mono-num text-[var(--maroon-800)] mr-1.5">
                                    {leg.train_no}
                                  </span>
                                  {leg.train_name}
                                </div>
                                <span className="text-[length:calc(10px*var(--rd-fs))] font-bold px-1.5 py-0.5 rounded-[4px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] shrink-0">
                                  Leg {lIdx + 1}
                                </span>
                              </div>

                              <div className="flex items-center justify-between text-[length:calc(13px*var(--rd-fs))]">
                                <div>
                                  <span className="font-mono-num font-extrabold">
                                    {leg.dep_time}
                                  </span>{" "}
                                  <span className="text-[length:calc(11.5px*var(--rd-fs))] font-bold text-[var(--text-secondary)]">
                                    {leg.from_code}
                                  </span>
                                </div>
                                <span className="text-[length:calc(11px*var(--rd-fs))] font-mono-num text-[var(--text-muted)]">
                                  {formatDuration(leg.duration_min)} • {leg.distance_km} km
                                </span>
                                <div>
                                  <span className="text-[length:calc(11.5px*var(--rd-fs))] font-bold text-[var(--text-secondary)]">
                                    {leg.to_code}
                                  </span>{" "}
                                  <span className="font-mono-num font-extrabold">
                                    {leg.arr_time}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center justify-between pt-0.5">
                                <div className="flex items-center gap-1 flex-wrap">
                                  {(leg.classes || []).slice(0, 5).map((c) => (
                                    <span
                                      key={c}
                                      className="text-[length:calc(10px*var(--rd-fs))] font-bold px-1.5 py-0.5 rounded-[4px] bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                                    >
                                      {c}
                                    </span>
                                  ))}
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setScheduleTarget({
                                      trainNo: leg.train_no,
                                      from: leg.from_code,
                                      to: leg.to_code,
                                    });
                                  }}
                                  className="text-[length:calc(11.5px*var(--rd-fs))] font-bold text-[var(--maroon-800)] hover:underline cursor-pointer"
                                >
                                  Schedule
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                )}
            </div>
          </div>
        </main>
      )}

      {breakModalCount !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-start justify-center pt-14 sm:pt-20 px-3 sm:px-4 pb-6 overflow-y-auto"
          onClick={() => setBreakModalCount(null)}
        >
          <div
            className="w-full max-w-[500px] rd-card overflow-visible"
            style={{ boxShadow: "var(--shadow-pop)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="rd-header-shine px-4 py-3 rounded-t-[12px] flex items-center justify-between">
              <div>
                <div className="text-[length:calc(15px*var(--rd-fs))] font-bold">
                  {breakModalCount} {breakModalCount === 1 ? "Break" : "Breaks"} Options
                </div>
                <div className="text-[length:calc(11.5px*var(--rd-fs))] text-white/80">
                  Leave stations blank for automatic best junctions
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBreakModalCount(null)}
                className="w-8 h-8 rounded-[7px] bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3.5">
              {draftConfigs.map((cfg, idx) => (
                <div key={idx} className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <AutocompleteInput
                      mode="station"
                      label={`Break ${idx + 1} Station (Optional)`}
                      placeholder="Auto best junction"
                      value={cfg.station}
                      icon={<TrainFront className="w-4 h-4" />}
                      onSelect={(st) => {
                        setDraftConfigs((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, station: st } : row))
                        );
                      }}
                      onClear={() => {
                        setDraftConfigs((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, station: null } : row))
                        );
                      }}
                    />
                  </div>
                  <div className="w-[88px] shrink-0">
                    <label className="block text-[length:calc(10px*var(--rd-fs))] font-bold uppercase text-[var(--text-muted)] mb-1">
                      Min Halt
                    </label>
                    <select
                      value={cfg.halt}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setDraftConfigs((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, halt: val } : row))
                        );
                      }}
                      className="rd-input-box w-full px-2 py-2.5 text-[length:calc(12.5px*var(--rd-fs))] font-bold text-[var(--text-primary)] bg-[var(--bg-elevated)] outline-none cursor-pointer"
                    >
                      {HALT_OPTIONS.map((h) => (
                        <option key={h} value={h}>
                          {h} hr{h > 1 ? "s" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3.5 border-t border-[var(--border-soft)] flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setDraftConfigs(
                    Array.from({ length: breakModalCount }, () => ({ station: null, halt: 1 }))
                  )
                }
                className="rd-btn-secondary px-4 py-2.5 text-[length:calc(13px*var(--rd-fs))]"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={applyBreakFilterPopup}
                className="rd-btn-primary flex-1 py-2.5 text-[length:calc(13.5px*var(--rd-fs))]"
              >
                Find {breakModalCount}-Break Routes
              </button>
            </div>
          </div>
        </div>
      )}

      {scheduleTarget && (
        <ScheduleModal
          trainNo={scheduleTarget.trainNo}
          highlightFrom={scheduleTarget.from}
          highlightTo={scheduleTarget.to}
          onClose={() => setScheduleTarget(null)}
          onTrackLive={(tNo) =>
            onOpenTrack({
              trainNo: tNo,
              date: getIstDateIso(0),
              stationCode: scheduleTarget.from,
              toStation: scheduleTarget.to,
              fallbackLastRun: true,
            })
          }
        />
      )}
    </div>
  );
}