import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpDown,
  Building2,
  Clock,
  History,
  Loader2,
  Radio,
  Route,
  Search,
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
} from "../utils/format";
import { t } from "../utils/i18n";
import { loadPageState, savePageState } from "../utils/session";
import { storage } from "../utils/storage";

const SESSION_KEY = "search_page";

export default function SearchTrainsPage({
  lang = "en",
  activeSubview = "input",
  onSubviewChange,
  launchPreset,
  onBack,
  onOpenTrack,
}) {
  const saved = useMemo(() => loadPageState(SESSION_KEY, null), []);
  const restoreResults = activeSubview === "results" && Boolean(saved?.trains?.length);
  const restoreStation = activeSubview === "station" && Boolean(saved?.stationData);
  const restoreAny = restoreResults || restoreStation;

  const [view, setView] = useState(
    restoreResults ? "results" : restoreStation ? "station" : "input"
  );

  // Card 1: Route search
  const [fromSt, setFromSt] = useState(restoreAny ? saved?.fromSt || null : null);
  const [toSt, setToSt] = useState(restoreAny ? saved?.toSt || null : null);
  const [date, setDate] = useState(
    restoreAny && saved?.date !== undefined
      ? saved.date && isExpiredDate(saved.date)
        ? getIstDateIso(0)
        : saved.date
      : getIstDateIso(0)
  );
  const [routeMode, setRouteMode] = useState(restoreAny ? saved?.routeMode || "all" : "all");
  const [runHours, setRunHours] = useState(restoreAny ? saved?.runHours || 2 : 2);

  // Card 2: Train OR Station
  const [directTrain, setDirectTrain] = useState(restoreAny ? saved?.directTrain || null : null);
  const [directStation, setDirectStation] = useState(
    restoreAny ? saved?.directStation || null : null
  );

  // Results state
  const [trains, setTrains] = useState(restoreResults ? saved?.trains || [] : []);
  const [resultMeta, setResultMeta] = useState(restoreResults ? saved?.resultMeta || null : null);
  const [catFilter, setCatFilter] = useState(restoreResults ? saved?.catFilter || "All" : "All");
  const [sortBy, setSortBy] = useState(
    restoreResults ? saved?.sortBy || "departure" : "departure"
  );

  // Station board state
  const [stationTab, setStationTab] = useState(restoreStation ? saved?.stationTab || "live" : "live");
  const [stationHours, setStationHours] = useState(restoreStation ? saved?.stationHours || 2 : 2);
  const [stationDate, setStationDate] = useState(
    restoreStation ? saved?.stationDate || getIstDateIso(0) : getIstDateIso(0)
  );
  const [stationData, setStationData] = useState(
    restoreStation ? saved?.stationData || null : null
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [scheduleTarget, setScheduleTarget] = useState(null);
  const [recents, setRecents] = useState(() => storage.getRecentSearch());
  const handledPresetRef = useRef(saved?.lastPresetTs || null);

  // Sync with phone/browser Back button and clear inputs when stepping back to input view
  useEffect(() => {
    if (activeSubview === "input" && view !== "input") {
      setView("input");
      setFromSt(null);
      setToSt(null);
      setDate(getIstDateIso(0));
      setRouteMode("all");
      setDirectTrain(null);
      setDirectStation(null);
      setError("");
    } else if (activeSubview === "results" && view !== "results" && trains.length > 0) {
      setView("results");
    } else if (activeSubview === "station" && view !== "station" && stationData) {
      setView("station");
    }
  }, [activeSubview]);

  // Persist active results/station screen across minimize/reload
  useEffect(() => {
    if (view === "results" || view === "station") {
      savePageState(SESSION_KEY, {
        view,
        fromSt,
        toSt,
        date,
        routeMode,
        runHours,
        directTrain,
        directStation,
        trains: trains.slice(0, 60),
        resultMeta,
        catFilter,
        sortBy,
        stationTab,
        stationHours,
        stationDate,
        stationData: stationData
          ? { ...stationData, trains: (stationData.trains || []).slice(0, 60) }
          : null,
        lastPresetTs: handledPresetRef.current,
      });
    }
  }, [
    view,
    fromSt,
    toSt,
    date,
    routeMode,
    runHours,
    directTrain,
    directStation,
    trains,
    resultMeta,
    catFilter,
    sortBy,
    stationTab,
    stationHours,
    stationDate,
    stationData,
  ]);

  const handleSwap = () => {
    const a = fromSt;
    setFromSt(toSt);
    setToSt(a);
  };

  const runRouteSearch = async ({
    src = fromSt,
    dst = toSt,
    targetDate = date,
    mode = routeMode,
    hrs = runHours,
  }) => {
    if (!src?.code || !dst?.code) {
      setError("Select both From and To stations.");
      return;
    }
    if (src.code === dst.code) {
      setError("From and To stations cannot be the same.");
      return;
    }
    setError("");
    setLoading(true);
    setView("results");
    onSubviewChange?.("results");

    const nextRecents = storage.addRecentSearch({
      key: `route:${src.code}:${dst.code}`,
      type: "route",
      fromCode: src.code,
      fromName: src.name,
      toCode: dst.code,
      toName: dst.name,
      date: mode === "running" ? getIstDateIso(0) : targetDate,
      mode,
    });
    setRecents(nextRecents);

    try {
      const res = await api.searchDirectTrains({
        from: src.code,
        to: dst.code,
        date: mode === "running" ? undefined : targetDate || undefined,
        mode,
        hours: hrs,
      });
      setTrains(res.trains || []);
      setResultMeta(res);
    } catch (e) {
      setTrains([]);
      setError(e.message || "Failed to search trains.");
    } finally {
      setLoading(false);
    }
  };

  const loadStationBoard = async (stObj, tab = "live", hrs = stationHours, dt = stationDate) => {
    setError("");
    setLoading(true);
    setView("station");
    onSubviewChange?.("station");
    setStationTab(tab);

    try {
      if (tab === "live") {
        const res = await api.stationLive(stObj.code, hrs);
        setStationData(res);
      } else {
        const res = await api.stationSchedule(stObj.code, dt || undefined);
        setStationData(res);
      }
    } catch (e) {
      setStationData(null);
      setError(e.message || "Unable to fetch station trains.");
    } finally {
      setLoading(false);
    }
  };

  const handleDirectLookup = () => {
    setError("");
    if (directTrain) {
      const nextRecents = storage.addRecentSearch({
        key: `train:${directTrain.train_no}`,
        type: "train",
        trainNo: directTrain.train_no,
        trainName: directTrain.train_name,
      });
      setRecents(nextRecents);
      setScheduleTarget({ trainNo: directTrain.train_no });
      return;
    }
    if (directStation) {
      const nextRecents = storage.addRecentSearch({
        key: `station:${directStation.code}`,
        type: "station",
        stationCode: directStation.code,
        stationName: directStation.name,
      });
      setRecents(nextRecents);
      loadStationBoard(directStation, "live", 2, getIstDateIso(0));
      return;
    }
    setError("Enter a train number/name or a station first.");
  };

  const handleRecentClick = (item) => {
    setError("");
    setView("input");
    if (item.type === "train") {
      setDirectTrain({ train_no: item.trainNo, train_name: item.trainName || "" });
      setDirectStation(null);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (item.type === "station") {
      const st = { code: item.stationCode, name: item.stationName || "" };
      setDirectStation(st);
      setDirectTrain(null);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const src = { code: item.fromCode, name: item.fromName };
    const dst = { code: item.toCode, name: item.toName };
    const effectiveDate =
      item.date && isExpiredDate(item.date) ? getIstDateIso(0) : item.date || "";
    setFromSt(src);
    setToSt(dst);
    setDate(effectiveDate);
    setRouteMode(item.mode || "all");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    if (launchPreset?._ts && launchPreset._ts !== handledPresetRef.current) {
      handledPresetRef.current = launchPreset._ts;
      handleRecentClick(launchPreset);
    }
  }, [launchPreset?._ts]);

  const handleDeleteRecent = (e, key) => {
    e.stopPropagation();
    setRecents(storage.removeRecentSearch(key));
  };

  const filteredTrains = useMemo(() => {
    let list = [...trains];
    if (catFilter !== "All") {
      list = list.filter((tr) => tr.category === catFilter);
    }
    if (sortBy === "fastest") {
      list.sort((a, b) => (a.duration_min || 9999) - (b.duration_min || 9999));
    } else {
      list.sort((a, b) => (a.dep_time || "").localeCompare(b.dep_time || ""));
    }
    return list;
  }, [trains, catFilter, sortBy]);

  const directBtnLabel = directTrain
    ? "View Schedule"
    : directStation
      ? "Live Station"
      : "View Schedule / Live Station";

  return (
    <div className="flex-1 flex flex-col">
      <AppHeader
        title={
          view === "results" && fromSt && toSt
            ? `${fromSt.code} → ${toSt.code}`
            : view === "station" && directStation
              ? `${directStation.name} (${directStation.code})`
              : t(lang, "searchTrains")
        }
        subtitle={
          view === "results"
            ? resultMeta?.mode === "running"
              ? `Trains on Run • Next ${resultMeta.hours} Hrs`
              : formatShortDate(resultMeta?.date)
            : view === "station"
              ? stationTab === "live"
                ? `Live Station • Next ${stationHours} Hrs`
                : `Full Schedule • ${formatShortDate(stationDate)}`
              : undefined
        }
        onBack={onBack}
      />

      {view === "input" && (
        <main className="flex-1 pb-10">
          <CardHero title={t(lang, "heroSearch")} />

          <div className="rd-container px-4 space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-5 items-start">
              {/* Card 1: Trains Between Stations */}
              <div className="rd-card p-4 sm:p-5 space-y-3.5">
                <div>
                  <AutocompleteInput
                    mode="station"
                    label="From Station"
                    placeholder="Enter source station or code"
                    value={fromSt}
                    onSelect={(st) => setFromSt(st)}
                    onClear={() => setFromSt(null)}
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

                <div className="grid grid-cols-2 gap-2 p-1 rounded-[8px] bg-[var(--bg-subtle)] border border-[var(--border-soft)]">
                  <button
                    type="button"
                    onClick={() => setRouteMode("all")}
                    className={`py-2 rounded-[6px] text-[length:calc(12.5px*var(--rd-fs))] font-bold transition cursor-pointer ${
                      routeMode === "all"
                        ? "bg-[var(--bg-surface)] text-[var(--maroon-800)] shadow-sm border border-[var(--maroon-200)]"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    All Trains
                  </button>
                  <button
                    type="button"
                    onClick={() => setRouteMode("running")}
                    className={`py-2 rounded-[6px] text-[length:calc(12.5px*var(--rd-fs))] font-bold transition cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                      routeMode === "running"
                        ? "bg-[var(--bg-surface)] text-[var(--teal-700)] shadow-sm border border-[var(--teal-700)]/30"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>Trains on Run</span>
                  </button>
                </div>

                {routeMode === "all" ? (
                  <DateRow
                    label="Date of Journey"
                    value={date}
                    onChange={(d) => setDate(d)}
                    minOffset={0}
                    maxOffset={60}
                    quickButtons={["today", "tomorrow"]}
                    clearable
                  />
                ) : (
                  <div>
                    <label className="block text-[length:calc(11px*var(--rd-fs))] font-bold uppercase tracking-[0.06em] text-[var(--text-muted)] mb-1">
                      Train in Next
                    </label>
                    <div className="rd-input-box px-3 py-2 flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[var(--teal-700)] shrink-0" />
                      <select
                        value={runHours}
                        onChange={(e) => setRunHours(Number(e.target.value))}
                        className="w-full bg-transparent outline-none text-[length:calc(14px*var(--rd-fs))] font-bold text-[var(--text-primary)] cursor-pointer"
                      >
                        <option value={2}>Next 2 Hours</option>
                        <option value={4}>Next 4 Hours</option>
                        <option value={8}>Next 8 Hours</option>
                      </select>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => runRouteSearch({})}
                  className="rd-btn-primary w-full py-3 text-[length:calc(14px*var(--rd-fs))] flex items-center justify-center gap-2"
                >
                  <Search className="w-4 h-4" />
                  <span>Search Trains</span>
                </button>
              </div>

              {/* Card 2: Direct Train OR Station */}
              <div className="space-y-4">
                <div className="flex lg:hidden items-center gap-3">
                  <div className="h-px flex-1 bg-[var(--border-soft)]" />
                  <span className="text-[length:calc(11px*var(--rd-fs))] font-extrabold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                    Or Search Directly
                  </span>
                  <div className="h-px flex-1 bg-[var(--border-soft)]" />
                </div>

                <div
                  className="rd-card p-4 sm:p-5 space-y-3.5"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.defaultPrevented) handleDirectLookup();
                  }}
                >
                  <div className="text-[length:calc(13px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                    Search by Train or Station
                  </div>

                  <AutocompleteInput
                    mode="train"
                    label="Train Number / Name"
                    placeholder="e.g., 12828 or Purulia Exp"
                    value={directTrain}
                    icon={<TrainFront className="w-4 h-4" />}
                    onSelect={(tr) => {
                      setDirectTrain(tr);
                      setDirectStation(null);
                      setError("");
                    }}
                    onClear={() => setDirectTrain(null)}
                  />

                  <div className="text-center text-[length:calc(11px*var(--rd-fs))] font-extrabold text-[var(--text-muted)]">
                    — OR —
                  </div>

                  <AutocompleteInput
                    mode="station"
                    label="Station Name / Code (Live Board)"
                    placeholder="e.g., PRR, HWH, NDLS"
                    value={directStation}
                    icon={<Building2 className="w-4 h-4" />}
                    onSelect={(st) => {
                      setDirectStation(st);
                      setDirectTrain(null);
                      setError("");
                    }}
                    onClear={() => setDirectStation(null)}
                  />

                  {error && (
                    <div className="px-3 py-2 rounded-[7px] bg-[var(--crimson-100)] text-[var(--crimson-700)] text-[length:calc(12px*var(--rd-fs))] font-semibold">
                      {error}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleDirectLookup}
                    className="rd-btn-secondary w-full py-2.5 text-[length:calc(13.5px*var(--rd-fs))] font-bold flex items-center justify-center gap-2"
                  >
                    {directStation ? (
                      <Radio className="w-4 h-4 text-[var(--teal-700)]" />
                    ) : (
                      <Route className="w-4 h-4 text-[var(--maroon-800)]" />
                    )}
                    <span>{directBtnLabel}</span>
                  </button>
                </div>
              </div>
            </div>

            {recents.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-[length:calc(12px*var(--rd-fs))] font-extrabold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                  <History className="w-3.5 h-3.5" />
                  <span>{t(lang, "recentSearches")}</span>
                </div>
                <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1">
                  {recents.map((item) => (
                    <div
                      key={item.key}
                      onClick={() => handleRecentClick(item)}
                      className="rd-card px-3.5 py-2.5 min-w-[180px] max-w-[230px] shrink-0 text-left hover:border-[var(--maroon-800)] transition cursor-pointer flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        {item.type === "route" ? (
                          <>
                            <div className="flex items-center gap-1 font-mono-num text-[length:calc(13px*var(--rd-fs))] font-extrabold text-[var(--maroon-800)]">
                              <span>{item.fromCode}</span>
                              <ArrowRight className="w-3.5 h-3.5 text-[var(--gold-600)]" />
                              <span>{item.toCode}</span>
                            </div>
                            <div className="text-[length:calc(11px*var(--rd-fs))] text-[var(--text-secondary)] truncate mt-0.5">
                              {item.fromName} → {item.toName}
                            </div>
                            <div className="text-[length:calc(10.5px*var(--rd-fs))] font-bold text-[var(--text-muted)] mt-1">
                              {item.mode === "running"
                                ? "Trains on Run"
                                : item.date
                                  ? isExpiredDate(item.date)
                                    ? "Today"
                                    : formatShortDate(item.date)
                                  : "All Days"}
                            </div>
                          </>
                        ) : item.type === "train" ? (
                          <>
                            <div className="font-mono-num text-[length:calc(13px*var(--rd-fs))] font-extrabold text-[var(--maroon-800)]">
                              {item.trainNo}
                            </div>
                            <div className="text-[length:calc(11.5px*var(--rd-fs))] font-semibold text-[var(--text-primary)] truncate mt-0.5">
                              {item.trainName}
                            </div>
                            <div className="text-[length:calc(10px*var(--rd-fs))] font-bold text-[var(--teal-700)] mt-1">
                              Train Schedule
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="font-mono-num text-[length:calc(13px*var(--rd-fs))] font-extrabold text-[var(--teal-700)]">
                              {item.stationCode}
                            </div>
                            <div className="text-[length:calc(11.5px*var(--rd-fs))] font-semibold text-[var(--text-primary)] truncate mt-0.5">
                              {item.stationName}
                            </div>
                            <div className="text-[length:calc(10px*var(--rd-fs))] font-bold text-[var(--text-muted)] mt-1">
                              Live Station
                            </div>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        aria-label="Remove search"
                        onClick={(e) => handleDeleteRecent(e, item.key)}
                        className="w-6 h-6 rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--crimson-100)] hover:text-[var(--crimson-700)] flex items-center justify-center shrink-0 cursor-pointer transition"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </main>
      )}

      {view === "results" && (
        <main className="flex-1 flex flex-col pb-10">
          <div className="bg-[var(--bg-surface)] border-b border-[var(--border-soft)]">
            <div className="rd-container px-4 py-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {["All", "Superfast", "Express", "MEMU / Local"].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCatFilter(c)}
                  className={`px-3 py-1.5 shrink-0 ${
                    catFilter === c ? "rd-chip rd-chip-active" : "rd-chip"
                  }`}
                >
                  {c}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSortBy((s) => (s === "departure" ? "fastest" : "departure"))}
                className="rd-chip px-3 py-1.5 shrink-0 ml-auto"
              >
                Sort: {sortBy === "departure" ? "Time" : "Fastest"}
              </button>
            </div>
          </div>

          <div className="rd-container px-4 pt-4 space-y-3 flex-1">
            {loading && (
              <div className="py-16 flex flex-col items-center gap-2 text-[var(--text-muted)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--maroon-800)]" />
                <span className="text-[length:calc(13px*var(--rd-fs))] font-semibold">Fetching trains...</span>
              </div>
            )}

            {!loading && error && (
              <div className="rd-card p-4 text-[length:calc(13px*var(--rd-fs))] text-[var(--crimson-700)] font-semibold">
                {error}
              </div>
            )}

            {!loading && !error && filteredTrains.length === 0 && (
              <div className="rd-card p-8 text-center space-y-2 max-w-[460px] mx-auto">
                <TrainFront className="w-8 h-8 mx-auto text-[var(--maroon-800)] opacity-70" />
                <div className="text-[length:calc(15px*var(--rd-fs))] font-extrabold">No trains found</div>
                <p className="text-[length:calc(12.5px*var(--rd-fs))] text-[var(--text-muted)]">
                  {routeMode === "running"
                    ? `No live trains departing in the next ${runHours} hours. Try increasing the time window or switching to All Trains.`
                    : "Try clearing the date filter to view trains running on all days."}
                </p>
              </div>
            )}

            {!loading && filteredTrains.length > 0 && (
              <div className="text-[length:calc(12px*var(--rd-fs))] font-bold text-[var(--text-muted)]">
                {filteredTrains.length} Trains found
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {!loading &&
                filteredTrains.map((tr) => (
                  <div key={tr.train_no} className="rd-card p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[length:calc(14px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] truncate">
                          <span className="font-mono-num text-[var(--maroon-800)] mr-1.5">
                            {tr.train_no}
                          </span>
                          {tr.train_name}
                        </div>
                        <div className="text-[length:calc(11px*var(--rd-fs))] font-semibold text-[var(--text-muted)] mt-0.5">
                          {tr.category}
                          {tr.platform ? ` • PF ${tr.platform}` : ""}
                          {tr.live && tr.delay_min > 0 ? (
                            <span className="text-[var(--crimson-700)] ml-1.5">
                              • Delayed {tr.delay_min}m
                            </span>
                          ) : tr.live ? (
                            <span className="text-[var(--emerald-700)] ml-1.5">• On Time</span>
                          ) : null}
                        </div>
                      </div>

                      <button
                        type="button"
                        title="View Train Schedule & Route"
                        onClick={() =>
                          setScheduleTarget({
                            trainNo: tr.train_no,
                            from: tr.from_code,
                            to: tr.to_code,
                          })
                        }
                        className="w-8 h-8 rounded-[7px] bg-[var(--maroon-100)] text-[var(--maroon-800)] hover:brightness-95 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Route className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                      <div>
                        <div className="font-mono-num text-[length:calc(17px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                          {tr.dep_time}
                        </div>
                        <div className="text-[length:calc(11px*var(--rd-fs))] font-bold text-[var(--text-secondary)] truncate">
                          {tr.from_name || tr.from_code}
                        </div>
                      </div>

                      <div className="text-center px-1.5">
                        <div className="font-mono-num text-[length:calc(11px*var(--rd-fs))] font-bold text-[var(--text-secondary)]">
                          {formatDuration(tr.duration_min)}
                        </div>
                        <div className="flex items-center justify-center gap-0.5 mt-1">
                          {DAY_LABELS.map((d, i) => (
                            <span
                              key={i}
                              className={`text-[length:calc(10px*var(--rd-fs))] font-extrabold ${
                                tr.runs_days?.[i]
                                  ? "text-[var(--emerald-700)]"
                                  : "text-[var(--text-muted)] opacity-35"
                              }`}
                            >
                              {d}
                            </span>
                          ))}
                        </div>
                        {tr.distance_km > 0 && (
                          <div className="text-[length:calc(10px*var(--rd-fs))] font-mono-num text-[var(--text-muted)] mt-0.5">
                            {tr.distance_km} km
                          </div>
                        )}
                      </div>

                      <div className="text-right">
                        <div className="font-mono-num text-[length:calc(17px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                          {tr.arr_time}
                        </div>
                        <div className="text-[length:calc(11px*var(--rd-fs))] font-bold text-[var(--text-secondary)] truncate">
                          {tr.to_name || tr.to_code}
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[var(--border-soft)] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 flex-wrap min-w-0">
                        {(tr.classes || []).map((c) => (
                          <span
                            key={c}
                            className="text-[length:calc(10px*var(--rd-fs))] font-bold px-1.5 py-0.5 rounded-[4px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-soft)]"
                          >
                            {c}
                          </span>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onOpenTrack({
                            trainNo: tr.train_no,
                            trainName: tr.train_name,
                            date: getIstDateIso(0),
                            stationCode: tr.from_code,
                            toStation: tr.to_code,
                            fallbackLastRun: true,
                          })
                        }
                        className="rd-btn-primary px-3 py-1.5 text-[length:calc(12px*var(--rd-fs))] inline-flex items-center gap-1.5 shrink-0"
                      >
                        <Radio className="w-3.5 h-3.5" />
                        <span>Track Live</span>
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </main>
      )}

      {view === "station" && directStation && (
        <main className="flex-1 flex flex-col pb-10">
          <div className="bg-[var(--bg-surface)] border-b border-[var(--border-soft)]">
            <div className="rd-container px-4 py-3 space-y-2.5">
              <div className="grid grid-cols-2 gap-2 p-1 rounded-[8px] bg-[var(--bg-subtle)] border border-[var(--border-soft)] max-w-[440px]">
                <button
                  type="button"
                  onClick={() => loadStationBoard(directStation, "live", stationHours, stationDate)}
                  className={`py-1.5 rounded-[6px] text-[length:calc(12.5px*var(--rd-fs))] font-bold cursor-pointer ${
                    stationTab === "live"
                      ? "bg-[var(--bg-surface)] text-[var(--teal-700)] shadow-sm"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  Live Arrivals / Deps
                </button>
                <button
                  type="button"
                  onClick={() =>
                    loadStationBoard(directStation, "schedule", stationHours, stationDate)
                  }
                  className={`py-1.5 rounded-[6px] text-[length:calc(12.5px*var(--rd-fs))] font-bold cursor-pointer ${
                    stationTab === "schedule"
                      ? "bg-[var(--bg-surface)] text-[var(--maroon-800)] shadow-sm"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  Full Schedule
                </button>
              </div>

              {stationTab === "live" ? (
                <div className="flex items-center gap-2">
                  <span className="text-[length:calc(11px*var(--rd-fs))] font-bold uppercase text-[var(--text-muted)]">
                    Window:
                  </span>
                  {[2, 4, 8].map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => {
                        setStationHours(h);
                        loadStationBoard(directStation, "live", h, stationDate);
                      }}
                      className={`px-3 py-1 ${
                        stationHours === h ? "rd-chip rd-chip-active" : "rd-chip"
                      }`}
                    >
                      Next {h} Hrs
                    </button>
                  ))}
                </div>
              ) : (
                <div className="max-w-[440px]">
                  <DateRow
                    label=""
                    value={stationDate}
                    onChange={(d) => {
                      setStationDate(d);
                      loadStationBoard(directStation, "schedule", stationHours, d);
                    }}
                    minOffset={0}
                    maxOffset={60}
                    quickButtons={["today", "tomorrow"]}
                    clearable
                  />
                </div>
              )}
            </div>
          </div>

          <div className="rd-container px-4 pt-4 space-y-3 flex-1">
            {loading && (
              <div className="py-16 flex flex-col items-center gap-2 text-[var(--text-muted)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--maroon-800)]" />
                <span className="text-[length:calc(13px*var(--rd-fs))] font-semibold">Loading station board...</span>
              </div>
            )}

            {!loading && stationData && (
              <>
                <div className="flex items-center justify-between text-[length:calc(12px*var(--rd-fs))] font-bold text-[var(--text-muted)]">
                  <span>{stationData.count} Trains found</span>
                  {stationTab === "live" && (
                    <span
                      className={`px-2 py-0.5 rounded-[5px] text-[length:calc(10.5px*var(--rd-fs))] ${
                        stationData.source === "ntes"
                          ? "bg-[var(--emerald-100)] text-[var(--emerald-700)]"
                          : "bg-[var(--amber-100)] text-[var(--amber-700)]"
                      }`}
                    >
                      {stationData.source === "ntes" ? "NTES Live" : "Timetable Fallback"}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {(stationData.trains || []).map((tr) => (
                    <div
                      key={`${tr.train_no}-${tr.std || tr.dep_time}`}
                      className="rd-card p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[length:calc(13.5px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] truncate">
                            <span className="font-mono-num text-[var(--maroon-800)] mr-1.5">
                              {tr.train_no}
                            </span>
                            {tr.train_name}
                          </div>
                          <div className="text-[length:calc(11px*var(--rd-fs))] font-semibold text-[var(--text-secondary)] truncate">
                            {tr.source_name} → {tr.dest_name}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setScheduleTarget({ trainNo: tr.train_no })}
                          className="w-7 h-7 rounded-[6px] bg-[var(--maroon-100)] text-[var(--maroon-800)] flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Route className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-soft)]">
                        <div className="flex items-center gap-4 text-[length:calc(12px*var(--rd-fs))]">
                          <div>
                            <div className="text-[length:calc(10px*var(--rd-fs))] uppercase font-bold text-[var(--text-muted)]">
                              Arrival
                            </div>
                            <div className="font-mono-num font-extrabold text-[var(--text-primary)]">
                              {stationTab === "live" ? tr.eta || tr.sta : tr.arr_time}
                            </div>
                          </div>
                          <div>
                            <div className="text-[length:calc(10px*var(--rd-fs))] uppercase font-bold text-[var(--text-muted)]">
                              Departure
                            </div>
                            <div className="font-mono-num font-extrabold text-[var(--text-primary)]">
                              {stationTab === "live" ? tr.etd || tr.std : tr.dep_time}
                            </div>
                          </div>
                          {tr.platform && (
                            <span className="px-2 py-0.5 rounded-[5px] bg-[var(--slate-100)] text-[var(--slate-700)] font-mono-num text-[length:calc(11px*var(--rd-fs))] font-extrabold">
                              PF {tr.platform}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            onOpenTrack({
                              trainNo: tr.train_no,
                              trainName: tr.train_name,
                              date: getIstDateIso(0),
                              stationCode: directStation.code,
                              fallbackLastRun: true,
                            })
                          }
                          className="rd-btn-primary px-3 py-1.5 text-[length:calc(11.5px*var(--rd-fs))] inline-flex items-center gap-1"
                        >
                          <Radio className="w-3 h-3" />
                          <span>Track</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </main>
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