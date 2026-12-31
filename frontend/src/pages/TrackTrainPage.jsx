import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Armchair,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  History,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  Radio,
  RefreshCw,
  Share2,
  TrainFront,
  X,
} from "lucide-react";
import { api } from "../api";
import AppHeader from "../components/AppHeader";
import AutocompleteInput from "../components/AutocompleteInput";
import CalendarPopover from "../components/CalendarPopover";
import CardHero from "../components/CardHero";
import DateRow from "../components/DateRow";
import { CoachModal, RouteMapModal } from "../components/Modals";
import {
  formatShortDate,
  getIstDateIso,
  openDirectionsUrl,
  shareText,
} from "../utils/format";
import { t } from "../utils/i18n";
import { loadPageState, savePageState } from "../utils/session";
import { storage } from "../utils/storage";

const SESSION_KEY = "track_page";

function shiftIsoDate(iso, deltaDays) {
  const parts = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function cleanClock(val) {
  const s = String(val || "").trim();
  if (!s) return "";
  const up = s.toUpperCase();
  if (
    up.includes("UA") ||
    ["NA", "N/A", "--", "-", "NIL", "NONE", "CANCEL", "CANCELLED"].includes(up)
  ) {
    return "";
  }
  if (up.includes("SOURCE") || up === "SRC") return "SRC";
  if (up.includes("DEST") || up === "DST") return "DST";
  const m = s.match(/\b(\d{1,2}):(\d{2})\b/);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
}

function clockToMinutes(hhmm) {
  const m = String(hhmm || "").match(/^(\d{2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function extractClockMinutes(text) {
  const m = String(text || "").match(/\b(\d{1,2}):(\d{2})\b/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function addMinutesToClock(hhmm, deltaMin) {
  const base = clockToMinutes(hhmm);
  if (base === null) return "";
  const total = (((base + Math.round(deltaMin)) % 1440) + 1440) % 1440;
  const h = String(Math.floor(total / 60)).padStart(2, "0");
  const min = String(total % 60).padStart(2, "0");
  return `${h}:${min}`;
}

function getNowIstMinutes() {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes() + ist.getUTCSeconds() / 60;
}

function ordinalDay(n) {
  const num = Number(n) || 1;
  if (num === 1) return "1st Day";
  if (num === 2) return "2nd Day";
  if (num === 3) return "3rd Day";
  return `${num}th Day`;
}

function formatAvgDelay(mins) {
  if (mins === null || mins === undefined) return "";
  const n = Math.round(Number(mins));
  if (Number.isNaN(n)) return "";
  if (n <= 0) return "Avg delay: On time";
  if (n < 60) return `Avg delay: ${n}m`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m > 0 ? `Avg delay: ${h}h ${m}m` : `Avg delay: ${h}h`;
}

function delayTone(mins) {
  if (mins >= 30) return "var(--crimson-700)";
  if (mins > 5) return "var(--amber-700)";
  return "var(--emerald-700)";
}

function buildEstimatedStops(stations, activeIdx, liveData, avgDelayMap) {
  if (!stations || stations.length === 0) return [];
  const isLiveOrArchive = liveData?.mode === "live" || liveData?.mode === "archive";
  const currDelay = Math.max(0, Number(liveData?.delay_min || 0));
  const currCode = activeIdx >= 0 ? stations[activeIdx]?.code : "";
  const currAvg = currCode ? avgDelayMap?.stations?.[currCode] : undefined;

  return stations.map((st, idx) => {
    const sta = cleanClock(st.sta);
    const std = cleanClock(st.std);
    const rawEta = cleanClock(st.eta);
    const rawEtd = cleanClock(st.etd);
    const avgVal = avgDelayMap?.stations?.[st.code];

    if (!isLiveOrArchive) {
      return {
        ...st,
        _sta: sta,
        _std: std,
        _eta: "",
        _etd: "",
        _estDelay: 0,
        _isEstimated: false,
        _avgVal: avgVal,
      };
    }

    if (idx <= activeIdx) {
      const actualEta = rawEta || (st.arrived || idx < activeIdx ? sta : "");
      const actualEtd = rawEtd || (st.departed || idx < activeIdx ? std : "");
      const stopDelay =
        st.delay_min !== null && st.delay_min !== undefined ? st.delay_min : currDelay;
      return {
        ...st,
        _sta: sta,
        _std: std,
        _eta: actualEta,
        _etd: actualEtd,
        _estDelay: stopDelay,
        _isEstimated: false,
        _avgVal: avgVal,
      };
    }

    let projDelay = currDelay;
    if (typeof currAvg === "number" && typeof avgVal === "number") {
      projDelay = Math.max(0, Math.round(currDelay + (avgVal - currAvg)));
    } else if (typeof avgVal === "number") {
      projDelay = Math.max(0, Math.round(currDelay * 0.65 + avgVal * 0.35));
    }

    let estEta = "";
    if (sta && sta !== "SRC" && sta !== "DST") {
      if (rawEta && rawEta !== sta && typeof avgVal !== "number") {
        estEta = rawEta;
      } else {
        estEta = addMinutesToClock(sta, projDelay);
      }
    }

    let estEtd = "";
    if (std && std !== "SRC" && std !== "DST") {
      if (rawEtd && rawEtd !== std && typeof avgVal !== "number") {
        estEtd = rawEtd;
      } else {
        let depDelay = projDelay;
        const staMin = clockToMinutes(sta);
        const stdMin = clockToMinutes(std);
        if (staMin !== null && stdMin !== null) {
          const schedHalt = (stdMin - staMin + 1440) % 1440;
          if (schedHalt > 5 && projDelay > 15) {
            const recoverable = Math.min(schedHalt - 3, Math.floor(projDelay * 0.2));
            depDelay = Math.max(0, projDelay - recoverable);
          }
        }
        estEtd = addMinutesToClock(std, depDelay);
      }
    }

    return {
      ...st,
      _sta: sta,
      _std: std,
      _eta: estEta,
      _etd: estEtd,
      _estDelay: projDelay,
      _isEstimated: true,
      _avgVal: avgVal,
    };
  });
}

/**
 * Estimates live distance covered between NTES checkpoints when the train is moving,
 * and derives the 4-state live location label:
 *   1. Standing (stoppage or non-stop) -> 'At XXXX'
 *   2. Just departed (stoppage or non-stop) -> 'Departed XXXX'
 *   3. Between stations -> 'Near XXXX' (nearest stoppage or non-stop)
 *   4. Approaching scheduled stoppage <= 5 km -> 'X km to XXXX'
 */
function computeLiveTransitState(stations, activeIdx, inTransit, liveData) {
  const reportedKm = Number(liveData?.distance_covered_km ?? 0);
  const fallbackLabel = liveData?.current_station_label || liveData?.status_summary || "";

  if (!liveData || !stations.length || activeIdx < 0) {
    return {
      effectiveKm: reportedKm,
      label: fallbackLabel,
      overallPct: 0,
      matchedNsIdx: -1,
      afterNsIdx: -1,
    };
  }

  if (liveData.mode !== "live" && liveData.mode !== "archive") {
    return {
      effectiveKm: reportedKm,
      label: fallbackLabel,
      overallPct: 0,
      matchedNsIdx: -1,
      afterNsIdx: -1,
    };
  }

  const currSt = stations[activeIdx];
  const nextSt = activeIdx + 1 < stations.length ? stations[activeIdx + 1] : null;
  const nonStops = currSt?.intermediate_stations || [];

  if (liveData.arrived_destination) {
    const dest = stations[stations.length - 1];
    return {
      effectiveKm: Number(dest?.distance_km ?? reportedKm),
      label: `At ${dest?.name || liveData.dest_name}`,
      overallPct: 100,
      matchedNsIdx: -1,
      afterNsIdx: -1,
    };
  }

  // Rule 1: Standing at a scheduled stopping station
  if (!inTransit || !nextSt) {
    return {
      effectiveKm: reportedKm,
      label: `At ${currSt.name}`,
      overallPct: 0,
      matchedNsIdx: -1,
      afterNsIdx: -1,
    };
  }

  const d0 = Number(currSt.distance_km ?? 0);
  const d1 = Number(nextSt.distance_km ?? d0);
  const lastCode = (liveData.last_station_code || "").trim().toUpperCase();
  const lastName = (liveData.last_station_name || "").trim();
  const isStanding = Boolean(liveData.is_standing);
  const atNonStop = Boolean(liveData.at_non_stop);
  const anchorKm = Number(
    liveData.last_station_km !== undefined && liveData.last_station_km !== null
      ? liveData.last_station_km
      : d0
  );
  const anchorName = atNonStop && lastName ? lastName : currSt.name;

  // Estimate live distance between NTES updates when moving in real time
  let effectiveKm = Math.max(d0, reportedKm);
  if (liveData.mode === "live" && !isStanding && d1 > d0) {
    const nowMin = getNowIstMinutes();
    const t0 = clockToMinutes(currSt._etd || currSt._std);
    const t1 = clockToMinutes(nextSt._eta || nextSt._sta);
    const segDur = t0 !== null && t1 !== null ? (t1 - t0 + 1440) % 1440 : 0;
    const rawSpeed = segDur >= 2 && segDur <= 360 ? (d1 - d0) / segDur : 0.9;
    const kmPerMin = Math.min(1.8, Math.max(0.45, rawSpeed));

    const updMin = extractClockMinutes(liveData.last_updated);
    let sinceUpd = 0;
    if (updMin !== null) {
      const diff = (nowMin - updMin + 1440) % 1440;
      if (diff >= 0 && diff <= 90) {
        sinceUpd = diff;
      }
    } else if (t0 !== null && segDur >= 2 && segDur <= 360) {
      const elapsed = (nowMin - t0 + 1440) % 1440;
      if (elapsed >= 0 && elapsed <= segDur + 15) {
        const clockKm = d0 + (d1 - d0) * Math.min(0.95, elapsed / segDur);
        effectiveKm = Math.max(effectiveKm, clockKm);
      }
    }

    if (sinceUpd > 0) {
      const maxCap = Math.max(reportedKm, d1 - 1);
      effectiveKm = Math.min(maxCap, Math.max(effectiveKm, reportedKm + sinceUpd * kmPerMin));
    }
  }

  // Clamp effectiveKm within segment
  if (d1 > d0) {
    effectiveKm = Math.min(d1 - 0.2, Math.max(d0, effectiveKm));
  }

  // Compute proportional position for collapsed view
  let overallPct = 22;
  if (d1 > d0) {
    overallPct = Math.min(88, Math.max(12, Math.round(((effectiveKm - d0) / (d1 - d0)) * 100)));
  }

  // Compute exact station/gap match for expanded non-stopping station view
  let matchedNsIdx = -1;
  let afterNsIdx = -1;
  if (nonStops.length > 0) {
    const codeIdx = lastCode
      ? nonStops.findIndex((ns) => (ns.code || "").toUpperCase() === lastCode)
      : -1;

    if (isStanding && codeIdx >= 0) {
      matchedNsIdx = codeIdx;
    } else {
      for (let i = 0; i < nonStops.length; i += 1) {
        const nsDist = Number(nonStops[i].distance_km ?? -1);
        if (nsDist < 0) continue;
        if (Math.abs(effectiveKm - nsDist) <= 0.45) {
          matchedNsIdx = i;
          break;
        }
        if (effectiveKm > nsDist) {
          afterNsIdx = i;
        }
      }
      // If NTES explicitly reported departed/crossed codeIdx and we haven't moved past it yet
      if (matchedNsIdx === codeIdx && !isStanding && codeIdx >= 0 && effectiveKm >= Number(nonStops[codeIdx].distance_km ?? 0)) {
        matchedNsIdx = -1;
        afterNsIdx = codeIdx;
      }
    }
  }

  // Compute 4-state green badge label
  let label = fallbackLabel;
  if (isStanding && atNonStop && lastName) {
    // Rule 1: Standing at a non-stopping station
    label = `At ${lastName}`;
  } else {
    const movedFromAnchor = effectiveKm - anchorKm;
    const remToNextStop = Math.max(1, Math.round(d1 - effectiveKm));

    if (d1 - effectiveKm <= 5 && d1 > effectiveKm && (movedFromAnchor >= 0.8 || d1 - d0 <= 5)) {
      // Rule 4: Approaching upcoming stoppage within <= 5 km
      label = `${remToNextStop} km to ${nextSt.name}`;
    } else if (movedFromAnchor < 1.2) {
      // Rule 2: Left stoppage or non-stopping station
      label = `Departed ${anchorName}`;
    } else if (d1 - effectiveKm <= 5 && d1 > effectiveKm) {
      label = `${remToNextStop} km to ${nextSt.name}`;
    } else {
      // Rule 3: Between two stations -> nearest stoppage or non-stopping station
      const candidates = [{ km: d0, name: currSt.name }];
      for (const ns of nonStops) {
        if (ns.distance_km !== null && ns.distance_km !== undefined) {
          candidates.push({ km: Number(ns.distance_km), name: ns.name || ns.code });
        }
      }
      candidates.push({ km: d1, name: nextSt.name });

      let bestName = anchorName;
      let bestDiff = Infinity;
      for (const c of candidates) {
        if (!c.name) continue;
        const diff = Math.abs(c.km - effectiveKm);
        if (diff < bestDiff || (diff === bestDiff && c.km >= effectiveKm)) {
          bestDiff = diff;
          bestName = c.name;
        }
      }
      label = `Near ${bestName}`;
    }
  }

  return {
    effectiveKm: Math.round(effectiveKm),
    label,
    overallPct,
    matchedNsIdx,
    afterNsIdx,
  };
}

function LiveCalloutBadge({ label, lastUpdated }) {
  return (
    <div className="inline-flex flex-col px-2.5 py-1.5 rounded-[8px] bg-[#15803d] text-white shadow-sm max-w-full">
      <div className="flex items-center gap-1.5 text-[length:calc(12px*var(--rd-fs))] font-extrabold leading-tight">
        <span className="w-2 h-2 rounded-full bg-[#bbf7d0] animate-pulse shrink-0" />
        <span className="truncate">{label}</span>
      </div>
      {lastUpdated && (
        <span className="text-[length:calc(10.5px*var(--rd-fs))] text-white/85 font-medium mt-0.5">
          Updated {lastUpdated}
        </span>
      )}
    </div>
  );
}

export default function TrackTrainPage({
  lang = "en",
  activeSubview = "input",
  onSubviewChange,
  initialParams,
  onBack,
  launchPreset,
  onToast,
}) {
  const saved = useMemo(() => loadPageState(SESSION_KEY, null), []);
  const hasDeepLink = Boolean(initialParams?.trainNo);
  const restoreLive = !hasDeepLink && activeSubview === "live" && Boolean(saved?.liveData);

  const [view, setView] = useState(hasDeepLink || restoreLive ? "live" : "input");

  const [selectedTrain, setSelectedTrain] = useState(
    hasDeepLink
      ? {
          train_no: initialParams.trainNo,
          train_name: initialParams.trainName || "",
        }
      : restoreLive
        ? saved?.selectedTrain || null
        : null
  );
  const [routeStops, setRouteStops] = useState(restoreLive ? saved?.routeStops || [] : []);
  const [journeyStation, setJourneyStation] = useState(
    hasDeepLink
      ? initialParams.stationCode || ""
      : restoreLive
        ? saved?.journeyStation || ""
        : ""
  );
  const [toStation, setToStation] = useState(
    hasDeepLink
      ? initialParams.toStation || ""
      : restoreLive
        ? saved?.toStation || ""
        : ""
  );
  const [date, setDate] = useState(
    hasDeepLink
      ? initialParams.date || getIstDateIso(0)
      : restoreLive && saved?.date
        ? saved.date
        : getIstDateIso(0)
  );
  const [services, setServices] = useState([]);
  const [servicesLoading, setServicesLoading] = useState(false);

  const [liveData, setLiveData] = useState(restoreLive ? saved?.liveData || null : null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [avgDelayMap, setAvgDelayMap] = useState(null);
  const [avgDelayLoading, setAvgDelayLoading] = useState(false);
  const [scrollNonce, setScrollNonce] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [expandedSegments, setExpandedSegments] = useState({});
  const [sheetOpen, setSheetOpen] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const dragStartYRef = useRef(null);

  const [coachOpen, setCoachOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [recents, setRecents] = useState(() => storage.getRecentTrack());
  const handledPresetRef = useRef(null);

  const activeAnchorRef = useRef(null);
  const dateTriggerRef = useRef(null);
  const minDate = getIstDateIso(-15);
  const maxDate = getIstDateIso(60);

  // Tick every 30s while tracking a live train so distance/label transitions stay fresh
  useEffect(() => {
    if (view !== "live" || liveData?.mode !== "live" || liveData?.arrived_destination) return;
    const id = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, [view, liveData?.mode, liveData?.arrived_destination]);

  useEffect(() => {
    if (activeSubview === "input" && view !== "input") {
      setView("input");
      setSheetOpen(false);
      setDatePickerOpen(false);
      setSelectedTrain(null);
      setRouteStops([]);
      setJourneyStation("");
      setToStation("");
      setServices([]);
      setDate(getIstDateIso(0));
      setError("");
    } else if (activeSubview === "live" && view !== "live" && liveData) {
      setView("live");
      setScrollNonce((n) => n + 1);
    }
  }, [activeSubview]);

  useEffect(() => {
    if (view === "live" && liveData) {
      savePageState(SESSION_KEY, {
        view,
        selectedTrain,
        routeStops,
        journeyStation,
        toStation,
        date,
        liveData,
      });
    }
  }, [view, selectedTrain, routeStops, journeyStation, toStation, date, liveData]);

  useEffect(() => {
    if (restoreLive && liveData?.train_no) {
      if (!avgDelayMap) loadAvgDelay(liveData.train_no);
      setScrollNonce((n) => n + 1);
    }
  }, []);

  const hydrateTrainMeta = async (trainObj) => {
    if (!trainObj?.train_no) {
      setRouteStops([]);
      setJourneyStation("");
      setToStation("");
      setServices([]);
      return;
    }

    try {
      const sched = await api.trainSchedule(trainObj.train_no);
      const stops = sched.stops || [];
      setRouteStops(stops);
      setJourneyStation((prev) =>
        prev && stops.some((s) => s.code === prev) ? prev : stops[0]?.code || ""
      );
    } catch {
      setRouteStops([]);
    }

    setServicesLoading(true);
    try {
      const res = await api.trainServices(trainObj.train_no);
      setServices(res.services || []);
    } catch {
      setServices([]);
    } finally {
      setServicesLoading(false);
    }
  };

  const loadAvgDelay = (trainNo) => {
    setAvgDelayMap(null);
    setAvgDelayLoading(true);
    api
      .avgDelay(trainNo)
      .then((res) => {
        if (res?.available) setAvgDelayMap(res);
      })
      .catch(() => {})
      .finally(() => setAvgDelayLoading(false));
  };

  const fetchLive = async ({
    trainNo = selectedTrain?.train_no || liveData?.train_no,
    trainName = selectedTrain?.train_name || liveData?.train_name,
    targetDate = date,
    stationCode = journeyStation,
    destCode = toStation,
    fallbackLastRun = false,
    silent = false,
  }) => {
    if (!trainNo) {
      setError("Please select a train number or name.");
      return;
    }

    const isSameTrainReload = silent && liveData && liveData.train_no === trainNo;
    setError("");
    if (isSameTrainReload) {
      setRefreshing(true);
    } else {
      setLoading(true);
      setExpandedSegments({});
    }

    if (view !== "live") {
      setView("live");
      onSubviewChange?.("live");
    }

    try {
      const res = await api.liveStatus({
        train: trainNo,
        date: targetDate,
        station: stationCode || undefined,
        toStation: destCode || undefined,
        fallbackLastRun,
      });
      const trainChanged = !liveData || liveData.train_no !== res.train_no;
      setLiveData(res);
      setNowTick(Date.now());
      setDate(res.requested_date || res.start_date || targetDate);
      setSelectedTrain({
        train_no: res.train_no,
        train_name: res.train_name || trainName || "",
      });
      if (res.journey_station) setJourneyStation(res.journey_station);

      setRecents(
        storage.addRecentTrack({
          trainNo: res.train_no,
          trainName: res.train_name || trainName || "",
          sourceCode: res.source_code,
          destCode: res.dest_code,
        })
      );

      if (trainChanged || !avgDelayMap) {
        loadAvgDelay(res.train_no);
      }

      setScrollNonce((n) => n + 1);
      if (isSameTrainReload) {
        onToast?.("Live status updated");
      }
    } catch (e) {
      const msg = e.message || "Unable to fetch live running status.";
      if (isSameTrainReload) {
        onToast?.(msg);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (initialParams?.trainNo) {
      fetchLive({
        trainNo: initialParams.trainNo,
        trainName: initialParams.trainName || "",
        targetDate: initialParams.date || getIstDateIso(0),
        stationCode: initialParams.stationCode || "",
        destCode: initialParams.toStation || "",
        fallbackLastRun: Boolean(initialParams.fallbackLastRun),
        silent: false,
      });
    }
  }, [initialParams?._ts]);

  const fillFromRecent = (r) => {
    if (!r?.trainNo) return;
    const tr = { train_no: r.trainNo, train_name: r.trainName || "" };
    setView("input");
    setSelectedTrain(tr);
    setDate(getIstDateIso(0));
    setError("");
    hydrateTrainMeta(tr);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    if (launchPreset?._ts && launchPreset._ts !== handledPresetRef.current && launchPreset.trainNo) {
      handledPresetRef.current = launchPreset._ts;
      fillFromRecent(launchPreset);
    }
  }, [launchPreset?._ts]);

  useEffect(() => {
    if (view !== "live" || !liveData || scrollNonce === 0) return;
    const timer = setTimeout(() => {
      if (activeAnchorRef.current) {
        activeAnchorRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [view, scrollNonce]);

  const handleDateStep = (delta) => {
    const nextIso = shiftIsoDate(date, delta);
    if (nextIso < minDate || nextIso > maxDate) return;
    setDatePickerOpen(false);
    setDate(nextIso);
    fetchLive({ targetDate: nextIso, fallbackLastRun: false, silent: true });
  };

  const handleDeleteRecent = (e, trainNo) => {
    e.stopPropagation();
    setRecents(storage.removeRecentTrack(trainNo));
  };

  const toggleSegment = (idx) => {
    setExpandedSegments((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const onSheetTouchStart = (e) => {
    dragStartYRef.current = e.touches?.[0]?.clientY ?? null;
  };
  const onSheetTouchEnd = (e) => {
    if (dragStartYRef.current === null) return;
    const endY = e.changedTouches?.[0]?.clientY ?? dragStartYRef.current;
    const delta = dragStartYRef.current - endY;
    if (delta > 30) setSheetOpen(true);
    else if (delta < -30) setSheetOpen(false);
    dragStartYRef.current = null;
  };

  const rawStations = liveData?.stations || [];
  let activeIdx =
    typeof liveData?.active_station_index === "number" ? liveData.active_station_index : -1;
  if (activeIdx === -1 && (liveData?.mode === "live" || liveData?.mode === "archive")) {
    const lastCode = (liveData.last_station_code || "").toUpperCase();
    if (lastCode) {
      activeIdx = rawStations.findIndex((s) => s.code === lastCode);
      if (activeIdx === -1) {
        activeIdx = rawStations.findIndex((s) =>
          (s.intermediate_stations || []).some((ns) => (ns.code || "").toUpperCase() === lastCode)
        );
      }
    }
    if (activeIdx === -1) {
      for (let i = rawStations.length - 1; i >= 0; i -= 1) {
        if (rawStations[i].arrived || rawStations[i].departed) {
          activeIdx = i;
          break;
        }
      }
    }
  }

  const stations = useMemo(
    () => buildEstimatedStops(rawStations, activeIdx, liveData, avgDelayMap),
    [rawStations, activeIdx, liveData, avgDelayMap]
  );

  const inTransit = Boolean(
    liveData &&
      (liveData.mode === "live" || liveData.mode === "archive") &&
      !liveData.arrived_destination &&
      activeIdx >= 0 &&
      activeIdx + 1 < stations.length &&
      (stations[activeIdx]?.departed || liveData.at_non_stop) &&
      !stations[activeIdx + 1]?.arrived
  );

  const transitState = useMemo(
    () => computeLiveTransitState(stations, activeIdx, inTransit, liveData),
    [stations, activeIdx, inTransit, liveData, nowTick]
  );

  const coveredKmTotal = transitState.effectiveKm;
  const totalKm = Number(liveData?.total_distance_km ?? 0);
  const progressPct =
    totalKm > 0 ? Math.min(100, Math.max(0, Math.round((coveredKmTotal / totalKm) * 100))) : 0;
  const smartLiveLabel =
    transitState.label || liveData?.current_station_label || liveData?.status_summary || "";

  const handleShareLive = async () => {
    if (!liveData) return;
    const delayLabel =
      liveData.delay_text ||
      (liveData.delay_min > 0 ? `Delayed by ${liveData.delay_min} min` : "Running On Time");
    const text =
      `${liveData.train_no} - ${liveData.train_name}\n` +
      `Start Date: ${formatShortDate(liveData.start_date)}\n` +
      `Status: ${smartLiveLabel}\n` +
      `${delayLabel}`;
    const res = await shareText(`${liveData.train_no} Live Status`, text);
    if (res === "copied") onToast?.("Live status copied to clipboard");
  };

  const nextStopDisplay = useMemo(() => {
    if (!liveData?.next_stop) return null;
    const matched = stations.find((s) => s.code === liveData.next_stop.code);
    const eta =
      matched?._eta ||
      matched?._etd ||
      cleanClock(liveData.next_stop.eta) ||
      matched?._sta ||
      matched?._std ||
      "--";
    const nxtDist = Number(matched?.distance_km ?? -1);
    const remKm =
      nxtDist >= 0
        ? Math.max(0, nxtDist - coveredKmTotal)
        : liveData.next_stop.distance_remaining_km;
    return { ...liveData.next_stop, eta, distance_remaining_km: remKm };
  }, [liveData, stations, coveredKmTotal]);

  const toReachDisplay = useMemo(() => {
    if (!stations.length) return liveData?.to_reach || null;
    const targetCode = (toStation || liveData?.to_reach?.code || "").trim().toUpperCase();
    const matched =
      (targetCode ? stations.find((s) => s.code === targetCode) : null) ||
      stations[stations.length - 1];
    if (!matched) return liveData?.to_reach || null;
    const eta = matched._eta || cleanClock(liveData?.to_reach?.eta) || matched._sta || "--";
    const tgtDist = Number(matched.distance_km ?? totalKm);
    return {
      code: matched.code,
      name: matched.name,
      eta,
      distance_remaining_km: Math.max(0, tgtDist - coveredKmTotal),
      platform: matched.platform || "",
    };
  }, [liveData, stations, toStation, coveredKmTotal, totalKm]);

  const multiDay = stations.some((s) => (s.day || 1) > 1);
  const highlightStationCode =
    liveData?.journey_station || journeyStation || liveData?.source_code || "";

  const delayMin = liveData?.delay_min || 0;
  const delayColor = delayTone(delayMin);
  const delayBg =
    delayMin >= 30
      ? "var(--crimson-100)"
      : delayMin > 5
        ? "var(--amber-100)"
        : "var(--emerald-100)";

  const todayIso = getIstDateIso(0);
  const dateChipLabel =
    date === todayIso
      ? "Today"
      : date === getIstDateIso(-1)
        ? "Yesterday"
        : date === getIstDateIso(1)
          ? "Tomorrow"
          : formatShortDate(date);

  const openChangeTrain = () => {
    setSheetOpen(false);
    setDatePickerOpen(false);
    setView("input");
    setSelectedTrain(null);
    setRouteStops([]);
    setJourneyStation("");
    setToStation("");
    setServices([]);
    setDate(getIstDateIso(0));
    onSubviewChange?.("input");
  };

  return (
    <div className="flex-1 flex flex-col">
      <AppHeader
        title={
          view === "live" && liveData
            ? `${liveData.train_no} • ${liveData.train_name}`
            : t(lang, "trackTrain")
        }
        subtitle={
          view === "live" && liveData
            ? `${liveData.source_name} → ${liveData.dest_name}`
            : undefined
        }
        onBack={onBack}
        rightAction={
          view === "live" && (
            <button
              type="button"
              onClick={openChangeTrain}
              className="px-2.5 py-1.5 rounded-[7px] bg-white/14 hover:bg-white/22 text-[length:calc(12px*var(--rd-fs))] font-bold cursor-pointer"
            >
              Change
            </button>
          )
        }
      />

      {view === "input" ? (
        <main className="flex-1 pb-10">
          <CardHero title={t(lang, "heroTrack")} />

          <div className="rd-container px-4">
            <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-5 items-start">
              <div
                className="rd-card p-4 sm:p-5 space-y-3.5"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.defaultPrevented) fetchLive({ silent: false });
                }}
              >
                <AutocompleteInput
                  mode="train"
                  label="Train Number / Name"
                  placeholder="e.g., 12828 or Howrah Exp"
                  value={selectedTrain}
                  icon={<TrainFront className="w-4 h-4" />}
                  onSelect={(tr) => {
                    setSelectedTrain(tr);
                    setError("");
                    hydrateTrainMeta(tr);
                  }}
                  onClear={() => {
                    setSelectedTrain(null);
                    setRouteStops([]);
                    setJourneyStation("");
                    setToStation("");
                    setServices([]);
                  }}
                />

                <div>
                  <label className="block text-[length:calc(11px*var(--rd-fs))] font-bold uppercase tracking-[0.06em] text-[var(--text-muted)] mb-1">
                    Journey Station (Defaults to Origin)
                  </label>
                  <div className="rd-input-box px-2.5 py-2.5 flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-[var(--maroon-800)] shrink-0" />
                    <select
                      value={journeyStation}
                      disabled={routeStops.length === 0}
                      onChange={(e) => setJourneyStation(e.target.value)}
                      className="w-full bg-transparent outline-none text-[length:calc(13.5px*var(--rd-fs))] font-bold text-[var(--text-primary)] disabled:opacity-55 cursor-pointer"
                    >
                      {routeStops.length === 0 ? (
                        <option value="">Select a train first</option>
                      ) : (
                        routeStops.map((st) => (
                          <option key={st.seq} value={st.code}>
                            {st.code} - {st.name} (Day {st.day})
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                <DateRow
                  label="Journey Date"
                  value={date}
                  onChange={(d) => setDate(d || getIstDateIso(0))}
                  minOffset={-15}
                  maxOffset={60}
                  quickButtons={["today", "yesterday"]}
                />

                {error && (
                  <div className="px-3 py-2 rounded-[7px] bg-[var(--crimson-100)] text-[var(--crimson-700)] text-[length:calc(12px*var(--rd-fs))] font-semibold">
                    {error}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => fetchLive({ silent: false })}
                  className="rd-btn-primary w-full py-3 text-[length:calc(14px*var(--rd-fs))] flex items-center justify-center gap-2"
                >
                  <Radio className="w-4 h-4" />
                  <span>Show Status</span>
                </button>
              </div>

              <div className="space-y-4">
                {selectedTrain && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[length:calc(12px*var(--rd-fs))] font-extrabold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                        Active & Recent Runs
                      </span>
                      {servicesLoading && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--maroon-800)]" />
                      )}
                    </div>

                    {!servicesLoading && services.length === 0 && (
                      <div className="rd-subcard p-3.5 text-[length:calc(12.5px*var(--rd-fs))] text-[var(--text-muted)]">
                        Tap <strong>Show Status</strong> to view today&apos;s live status or the
                        train&apos;s most recent journey.
                      </div>
                    )}

                    <div className="space-y-2">
                      {services.map((svc) => (
                        <button
                          key={svc.start_date}
                          type="button"
                          onClick={() =>
                            fetchLive({
                              trainNo: selectedTrain.train_no,
                              trainName: selectedTrain.train_name,
                              targetDate: svc.start_date,
                              stationCode: routeStops[0]?.code || "",
                              silent: false,
                            })
                          }
                          className="rd-card w-full p-3.5 text-left hover:border-[var(--maroon-800)] transition cursor-pointer space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[length:calc(13px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                              <TrainFront className="w-4 h-4 text-[var(--gold-600)]" />
                              <span>{formatShortDate(svc.start_date)}</span>
                            </span>
                            <span
                              className="text-[length:calc(11px*var(--rd-fs))] font-extrabold px-2 py-0.5 rounded-[5px]"
                              style={{
                                background:
                                  svc.delay_min > 5 ? "var(--amber-100)" : "var(--emerald-100)",
                                color:
                                  svc.delay_min > 5 ? "var(--amber-700)" : "var(--emerald-700)",
                              }}
                            >
                              {svc.delay_min > 0 ? `Late ${svc.delay_min}m` : "On Time"}
                            </span>
                          </div>
                          <p className="text-[length:calc(12px*var(--rd-fs))] text-[var(--text-secondary)] leading-snug">
                            {svc.summary || "Tap to inspect live running timeline"}
                          </p>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {recents.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-[length:calc(12px*var(--rd-fs))] font-extrabold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                      <History className="w-3.5 h-3.5" />
                      <span>{t(lang, "recentSearches")}</span>
                    </div>
                    <div className="space-y-2">
                      {recents.map((r) => (
                        <div
                          key={r.trainNo}
                          onClick={() => fillFromRecent(r)}
                          className="rd-card w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:border-[var(--maroon-800)] transition cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-[length:calc(13.5px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] truncate">
                              <span className="font-mono-num text-[var(--maroon-800)] mr-1.5">
                                {r.trainNo}
                              </span>
                              {r.trainName}
                            </div>
                            {r.sourceCode && r.destCode && (
                              <div className="text-[length:calc(11px*var(--rd-fs))] text-[var(--text-muted)] font-mono-num">
                                {r.sourceCode} → {r.destCode}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[length:calc(11px*var(--rd-fs))] font-bold text-[var(--teal-700)]">
                              Fill →
                            </span>
                            <button
                              type="button"
                              aria-label="Remove train"
                              onClick={(e) => handleDeleteRecent(e, r.trainNo)}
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
            </div>
          </div>
        </main>
      ) : (
        /* ---------- LIVE TRACKING TIMELINE SCREEN ---------- */
        <main className="flex-1 flex flex-col pb-28">
          <div className="bg-[var(--bg-surface)] border-b border-[var(--border-soft)] sticky top-[60px] z-30">
            <div className="rd-container-narrow px-3.5 py-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar">
              <div className="flex items-center border border-[var(--border-strong)] rounded-[8px] bg-[var(--bg-elevated)] shrink-0">
                <button
                  type="button"
                  disabled={date <= minDate || loading || refreshing}
                  onClick={() => handleDateStep(-1)}
                  title="Previous day"
                  aria-label="Previous day"
                  className="px-2 py-1.5 text-[var(--text-secondary)] hover:text-[var(--maroon-800)] disabled:opacity-35 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <div
                  ref={dateTriggerRef}
                  className="relative border-x border-[var(--border-soft)]"
                >
                  <button
                    type="button"
                    onClick={() => setDatePickerOpen((v) => !v)}
                    className="px-2 py-1.5 flex items-center gap-1.5 text-[length:calc(12.5px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] cursor-pointer hover:text-[var(--maroon-800)] transition"
                  >
                    <Calendar className="w-3.5 h-3.5 text-[var(--maroon-800)]" />
                    <span>{dateChipLabel}</span>
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={date >= maxDate || loading || refreshing}
                  onClick={() => handleDateStep(1)}
                  title="Next day"
                  aria-label="Next day"
                  className="px-2 py-1.5 text-[var(--text-secondary)] hover:text-[var(--maroon-800)] disabled:opacity-35 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setCoachOpen(true)}
                className="rd-chip px-3 py-1.5 inline-flex items-center gap-1.5 shrink-0"
              >
                <Armchair className="w-3.5 h-3.5 text-[var(--maroon-800)]" />
                <span>Coach</span>
              </button>

              <button
                type="button"
                onClick={handleShareLive}
                className="rd-chip px-3 py-1.5 inline-flex items-center gap-1.5 shrink-0 ml-auto"
              >
                <Share2 className="w-3.5 h-3.5 text-[var(--gold-600)]" />
                <span>Share</span>
              </button>
            </div>
          </div>

          <CalendarPopover
            open={datePickerOpen}
            anchorRef={dateTriggerRef}
            value={date}
            minDate={minDate}
            maxDate={maxDate}
            onSelect={(iso) => {
              if (!iso) return;
              setDate(iso);
              fetchLive({
                targetDate: iso,
                fallbackLastRun: false,
                silent: Boolean(liveData),
              });
            }}
            onClose={() => setDatePickerOpen(false)}
          />

          <div className="rd-container-narrow flex-1 flex flex-col">
            {liveData && (liveData.alert || liveData.mode !== "live") && (
              <div className="px-4 py-2.5 bg-[var(--amber-100)] text-[var(--amber-700)] text-[length:calc(12px*var(--rd-fs))] font-bold border-b border-[var(--border-soft)] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  {liveData.alert ||
                    (liveData.mode === "archive"
                      ? `Historical run from ${formatShortDate(liveData.start_date)}`
                      : liveData.status_summary)}
                </span>
              </div>
            )}

            {liveData && (
              <div className="px-4 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border-soft)] grid grid-cols-[62px_1fr_62px] text-[length:calc(11px*var(--rd-fs))] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                <span>Arrival</span>
                <span className="text-center">
                  {formatShortDate(liveData.start_date)}
                  {refreshing ? " • updating..." : avgDelayLoading ? " • estimating..." : ""}
                </span>
                <span className="text-right">Departure</span>
              </div>
            )}

            {loading && !liveData && (
              <div className="py-16 flex flex-col items-center gap-2.5 text-[var(--text-muted)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--maroon-800)]" />
                <span className="text-[length:calc(13px*var(--rd-fs))] font-semibold">Fetching live running status...</span>
              </div>
            )}

            {!loading && error && !liveData && (
              <div className="p-4">
                <div className="rd-card p-5 text-center space-y-3">
                  <AlertCircle className="w-7 h-7 mx-auto text-[var(--crimson-700)]" />
                  <div className="text-[length:calc(14px*var(--rd-fs))] font-bold text-[var(--crimson-700)]">{error}</div>
                  <button
                    type="button"
                    onClick={() => fetchLive({ fallbackLastRun: false, silent: false })}
                    className="rd-btn-secondary px-4 py-2 text-[length:calc(12.5px*var(--rd-fs))]"
                  >
                    Retry
                  </button>
                </div>
              </div>
            )}

            {liveData && (
              <div className="bg-[var(--bg-surface)] sm:border-x sm:border-[var(--border-soft)]">
                {stations.map((st, idx) => {
                  const isPassed = activeIdx >= 0 && idx < activeIdx;
                  const isCurrentStop = idx === activeIdx;
                  const isStationaryHere = isCurrentStop && !inTransit;
                  const isTransitSegment = isCurrentStop && inTransit;
                  const isAnchorStop = isStationaryHere || (activeIdx === -1 && idx === 0);
                  const isBoarding = st.code === highlightStationCode;

                  const sta = st._sta;
                  const std = st._std;
                  const eta = st._eta;
                  const etd = st._etd;
                  const actualColor = delayTone(st._estDelay || 0);

                  const avgVal = st._avgVal;
                  const avgLabel = formatAvgDelay(avgVal);

                  const nonStops = st.intermediate_stations || [];
                  const isExpanded = Boolean(expandedSegments[idx]);

                  const showDayDivider = multiDay && (idx === 0 || st.is_day_change);
                  const dividerDate =
                    liveData.start_date && st.day
                      ? formatShortDate(shiftIsoDate(liveData.start_date, (st.day || 1) - 1))
                      : "";

                  const liveLabel =
                    smartLiveLabel || (isTransitSegment ? `Departed ${st.name}` : `At ${st.name}`);

                  const badgeTopPct = Math.min(72, Math.max(28, transitState.overallPct));

                  return (
                    <div key={`${st.code}-${st.seq}`}>
                      {showDayDivider && (
                        <div className="px-4 py-1.5 bg-[var(--maroon-100)]/70 border-y border-[var(--border-soft)] flex items-center justify-between text-[length:calc(11px*var(--rd-fs))] font-extrabold text-[var(--maroon-800)]">
                          <span>{ordinalDay(st.day)}</span>
                          {dividerDate && <span className="font-mono-num">{dividerDate}</span>}
                        </div>
                      )}

                      {/* Scheduled Stop Row */}
                      <div
                        ref={isAnchorStop ? activeAnchorRef : null}
                        className={`px-3.5 py-3 grid grid-cols-[62px_1fr_62px] items-start gap-2 relative border-b border-[var(--border-soft)] ${
                          isStationaryHere ? "bg-[var(--maroon-100)]/45" : ""
                        }`}
                      >
                        <div className="font-mono-num text-[length:calc(12.5px*var(--rd-fs))] leading-tight pt-0.5">
                          <div className="text-[var(--text-muted)]">{sta || "--"}</div>
                          {eta && eta !== "SRC" && eta !== "DST" && (
                            <div
                              className="font-extrabold mt-0.5"
                              style={{ color: actualColor }}
                              title={st._isEstimated ? "Estimated arrival" : "Actual arrival"}
                            >
                              {eta}
                            </div>
                          )}
                        </div>

                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="flex flex-col items-center self-stretch pt-1 shrink-0 w-6">
                            <div
                              className={`w-[3px] flex-1 -mt-4 mb-0.5 rounded-full transition-colors duration-500 ${
                                idx === 0
                                  ? "opacity-0"
                                  : isPassed || isCurrentStop
                                    ? "bg-[var(--maroon-800)]"
                                    : "bg-[var(--border-strong)]"
                              }`}
                            />

                            {isStationaryHere ? (
                              <div className="w-6 h-6 rounded-[7px] rd-header-shine flex items-center justify-center shadow-sm z-10 ring-2 ring-[var(--emerald-700)]/45 transition-all duration-700">
                                <TrainFront className="w-3.5 h-3.5 text-[#fde68a]" />
                              </div>
                            ) : (
                              <span
                                className="w-2.5 h-2.5 rounded-full border-2 z-10 transition-colors duration-500"
                                style={{
                                  background:
                                    isPassed || isCurrentStop
                                      ? "var(--maroon-800)"
                                      : "var(--bg-surface)",
                                  borderColor:
                                    isPassed || isCurrentStop
                                      ? "var(--maroon-800)"
                                      : "var(--border-strong)",
                                }}
                              />
                            )}

                            <div
                              className={`w-[3px] flex-1 mt-0.5 -mb-4 rounded-full transition-colors duration-500 ${
                                idx === stations.length - 1
                                  ? "opacity-0"
                                  : isPassed || isTransitSegment
                                    ? "bg-[var(--maroon-800)]"
                                    : "bg-[var(--border-strong)]"
                              }`}
                            />
                          </div>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            {isStationaryHere &&
                              (liveData.mode === "live" || liveData.mode === "archive") && (
                                <LiveCalloutBadge
                                  label={liveLabel}
                                  lastUpdated={liveData.last_updated}
                                />
                              )}

                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[length:calc(13.5px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] leading-tight">
                                {st.name}
                              </span>
                              <span className="font-mono-num text-[length:calc(10.5px*var(--rd-fs))] font-bold text-[var(--maroon-800)]">
                                {st.code}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap text-[length:calc(11px*var(--rd-fs))] font-semibold text-[var(--text-muted)]">
                              <span className="font-mono-num">{st.distance_km ?? 0} km</span>

                              {st.platform && (
                                <span className="font-mono-num px-1.5 py-0.5 rounded-[4px] bg-[var(--slate-100)] text-[var(--slate-700)] font-extrabold text-[length:calc(10px*var(--rd-fs))]">
                                  PF {st.platform}
                                </span>
                              )}

                              {avgLabel && (
                                <span
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] text-[length:calc(10px*var(--rd-fs))] font-bold"
                                  style={{
                                    background:
                                      avgVal > 15
                                        ? "var(--crimson-100)"
                                        : avgVal > 5
                                          ? "var(--amber-100)"
                                          : "var(--emerald-100)",
                                    color:
                                      avgVal > 15
                                        ? "var(--crimson-700)"
                                        : avgVal > 5
                                          ? "var(--amber-700)"
                                          : "var(--emerald-700)",
                                  }}
                                >
                                  <Clock className="w-2.5 h-2.5" />
                                  <span>{avgLabel}</span>
                                </span>
                              )}
                            </div>

                            {isBoarding && (
                              <button
                                type="button"
                                onClick={() => openDirectionsUrl(st.lat, st.lng, st.name)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-[var(--teal-100)] text-[var(--teal-700)] hover:brightness-95 text-[length:calc(11px*var(--rd-fs))] font-extrabold cursor-pointer"
                              >
                                <Navigation className="w-3 h-3" />
                                <span>Get directions</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="font-mono-num text-[length:calc(12.5px*var(--rd-fs))] text-right leading-tight pt-0.5">
                          <div className="text-[var(--text-muted)]">{std || "--"}</div>
                          {etd && etd !== "SRC" && etd !== "DST" && (
                            <div
                              className="font-extrabold mt-0.5"
                              style={{ color: actualColor }}
                              title={st._isEstimated ? "Estimated departure" : "Actual departure"}
                            >
                              {etd}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Case 1: In-transit AND collapsed (or no WTTSTNS) */}
                      {isTransitSegment && (!isExpanded || nonStops.length === 0) && (
                        <div
                          ref={activeAnchorRef}
                          className="px-3.5 py-2 grid grid-cols-[62px_1fr_62px] items-stretch gap-2 bg-[var(--maroon-100)]/25 border-b border-[var(--border-soft)]"
                        >
                          <div className="relative min-h-[96px]">
                            {coveredKmTotal > 0 && (
                              <span
                                className="absolute left-0 -translate-y-1/2 font-mono-num text-[length:calc(10.5px*var(--rd-fs))] font-bold text-[var(--maroon-800)] transition-all duration-700 ease-out"
                                style={{ top: `${transitState.overallPct}%` }}
                              >
                                {coveredKmTotal} km
                              </span>
                            )}
                          </div>

                          <div className="flex items-stretch gap-2.5 min-h-[96px]">
                            <div className="relative w-6 shrink-0 flex justify-center">
                              <div className="w-[3px] h-full rounded-full bg-[var(--border-strong)] relative overflow-hidden">
                                <div
                                  className="w-full bg-[var(--maroon-800)] rounded-full transition-all duration-700 ease-out"
                                  style={{ height: `${transitState.overallPct}%` }}
                                />
                              </div>
                              <div
                                className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-[7px] rd-header-shine flex items-center justify-center shadow-md z-10 ring-2 ring-[var(--emerald-700)]/55 transition-all duration-700 ease-out"
                                style={{ top: `${transitState.overallPct}%` }}
                              >
                                <TrainFront className="w-3.5 h-3.5 text-[#fde68a]" />
                              </div>
                            </div>

                            <div className="relative flex-1 min-w-0">
                              <div
                                className="absolute left-0 right-0 -translate-y-1/2 transition-all duration-700 ease-out"
                                style={{ top: `${badgeTopPct}%` }}
                              >
                                <LiveCalloutBadge
                                  label={liveLabel}
                                  lastUpdated={liveData.last_updated}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-end">
                            {nonStops.length > 0 && (
                              <button
                                type="button"
                                onClick={() => toggleSegment(idx)}
                                aria-label="Show non-stopping stations"
                                className="w-7 h-7 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--maroon-800)] hover:bg-[var(--maroon-100)] flex items-center justify-center cursor-pointer transition"
                              >
                                <ChevronDown className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Case 2: Non-transit collapsed expander arrow */}
                      {idx < stations.length - 1 &&
                        nonStops.length > 0 &&
                        !isTransitSegment &&
                        !isExpanded && (
                          <div className="border-b border-[var(--border-soft)] bg-[var(--bg-elevated)]/60">
                            <button
                              type="button"
                              onClick={() => toggleSegment(idx)}
                              aria-label="Show non-stopping stations"
                              className="w-full px-3.5 py-1 grid grid-cols-[62px_1fr_62px] items-center gap-2 hover:bg-[var(--bg-subtle)] transition cursor-pointer"
                            >
                              <span />
                              <div className="flex items-center gap-2.5">
                                <div className="w-6 flex justify-center shrink-0">
                                  <span
                                    className={`w-[3px] h-5 rounded-full ${
                                      isPassed
                                        ? "bg-[var(--maroon-800)]"
                                        : "bg-[var(--border-strong)]"
                                    }`}
                                  />
                                </div>
                                <span className="w-6 h-6 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--maroon-800)] flex items-center justify-center shadow-2xs">
                                  <ChevronDown className="w-3.5 h-3.5" />
                                </span>
                              </div>
                              <span />
                            </button>
                          </div>
                        )}

                      {/* Case 3: Expanded intermediate non-stopping stations */}
                      {idx < stations.length - 1 && nonStops.length > 0 && isExpanded && (
                        <div className="border-b border-[var(--border-soft)] bg-[var(--bg-elevated)]/60">
                          <button
                            type="button"
                            onClick={() => toggleSegment(idx)}
                            aria-label="Hide non-stopping stations"
                            className="w-full px-3.5 py-1 grid grid-cols-[62px_1fr_62px] items-center gap-2 hover:bg-[var(--bg-subtle)] transition cursor-pointer border-b border-[var(--border-soft)]/50"
                          >
                            <span />
                            <div className="flex items-center gap-2.5">
                              <div className="w-6 flex justify-center shrink-0">
                                <span
                                  className={`w-[3px] h-5 rounded-full ${
                                    isPassed || isTransitSegment
                                      ? "bg-[var(--maroon-800)]"
                                      : "bg-[var(--border-strong)]"
                                  }`}
                                />
                              </div>
                              <span className="w-6 h-6 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--maroon-800)] flex items-center justify-center shadow-2xs">
                                <ChevronUp className="w-3.5 h-3.5" />
                              </span>
                            </div>
                            <span />
                          </button>

                          {isTransitSegment &&
                            transitState.matchedNsIdx === -1 &&
                            transitState.afterNsIdx === -1 && (
                              <div
                                ref={activeAnchorRef}
                                className="px-3.5 py-2 grid grid-cols-[62px_1fr_62px] items-center gap-2 bg-[var(--maroon-100)]/35 border-b border-[var(--border-soft)]/60"
                              >
                                <span className="font-mono-num text-[length:calc(10.5px*var(--rd-fs))] font-bold text-[var(--maroon-800)]">
                                  {coveredKmTotal > 0 ? `${coveredKmTotal} km` : ""}
                                </span>
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-6 flex flex-col items-center self-stretch shrink-0">
                                    <span className="w-[3px] flex-1 bg-[var(--maroon-800)]" />
                                    <div className="w-6 h-6 rounded-[7px] rd-header-shine flex items-center justify-center shadow-md z-10 ring-2 ring-[var(--emerald-700)]/55">
                                      <TrainFront className="w-3.5 h-3.5 text-[#fde68a]" />
                                    </div>
                                    <span className="w-[3px] flex-1 bg-[var(--border-strong)]" />
                                  </div>
                                  <div className="min-w-0 flex-1 py-0.5">
                                    <LiveCalloutBadge
                                      label={liveLabel}
                                      lastUpdated={liveData.last_updated}
                                    />
                                  </div>
                                </div>
                                <span />
                              </div>
                            )}

                          <div className="divide-y divide-[var(--border-soft)]/50">
                            {nonStops.map((ns, nsIdx) => {
                              const isTrainAtThisNs =
                                isTransitSegment && transitState.matchedNsIdx === nsIdx;
                              const isTrainRightAfterNs =
                                isTransitSegment &&
                                transitState.matchedNsIdx === -1 &&
                                transitState.afterNsIdx === nsIdx;

                              const topPassed =
                                isPassed ||
                                (isTransitSegment &&
                                  ((transitState.matchedNsIdx >= 0 &&
                                    nsIdx <= transitState.matchedNsIdx) ||
                                    (transitState.matchedNsIdx === -1 &&
                                      nsIdx <= transitState.afterNsIdx)));

                              const bottomPassed =
                                isPassed ||
                                (isTransitSegment &&
                                  ((transitState.matchedNsIdx >= 0 &&
                                    nsIdx < transitState.matchedNsIdx) ||
                                    (transitState.matchedNsIdx === -1 &&
                                      nsIdx <= transitState.afterNsIdx)));

                              return (
                                <div key={`${ns.code}-${nsIdx}`}>
                                  <div
                                    ref={isTrainAtThisNs ? activeAnchorRef : null}
                                    className={`px-3.5 py-2 grid grid-cols-[62px_1fr_62px] items-center gap-2 text-[length:calc(11.5px*var(--rd-fs))] ${
                                      isTrainAtThisNs ? "bg-[var(--maroon-100)]/45" : ""
                                    }`}
                                  >
                                    <span className="font-mono-num text-[var(--text-muted)]">
                                      {cleanClock(ns.pass_time)}
                                    </span>

                                    <div className="flex items-stretch gap-2.5 min-w-0">
                                      <div className="w-6 flex flex-col items-center shrink-0">
                                        <span
                                          className={`w-[3px] flex-1 -mt-2.5 ${
                                            topPassed
                                              ? "bg-[var(--maroon-800)]"
                                              : "bg-[var(--border-strong)]"
                                          }`}
                                        />
                                        {isTrainAtThisNs ? (
                                          <div className="w-6 h-6 my-0.5 rounded-[7px] rd-header-shine flex items-center justify-center shadow-md z-10 ring-2 ring-[var(--emerald-700)]/55">
                                            <TrainFront className="w-3.5 h-3.5 text-[#fde68a]" />
                                          </div>
                                        ) : (
                                          <span
                                            className={`w-2 h-2 my-1 rounded-full shrink-0 ${
                                              topPassed
                                                ? "bg-[var(--maroon-800)]"
                                                : "bg-[var(--border-strong)]"
                                            }`}
                                          />
                                        )}
                                        <span
                                          className={`w-[3px] flex-1 -mb-2.5 ${
                                            bottomPassed
                                              ? "bg-[var(--maroon-800)]"
                                              : "bg-[var(--border-strong)]"
                                          }`}
                                        />
                                      </div>

                                      <div className="min-w-0 flex-1 space-y-1 py-0.5">
                                        {isTrainAtThisNs && (
                                          <LiveCalloutBadge
                                            label={liveLabel}
                                            lastUpdated={liveData.last_updated}
                                          />
                                        )}
                                        <div
                                          className={`truncate ${
                                            isTrainAtThisNs
                                              ? "text-[var(--text-primary)] font-extrabold"
                                              : "text-[var(--text-secondary)]"
                                          }`}
                                        >
                                          <span className="font-semibold">{ns.name}</span>{" "}
                                          <span className="font-mono-num text-[length:calc(10.5px*var(--rd-fs))] text-[var(--text-muted)]">
                                            {ns.code}
                                          </span>
                                          {ns.distance_km !== null &&
                                            ns.distance_km !== undefined && (
                                              <span className="font-mono-num text-[length:calc(10.5px*var(--rd-fs))] text-[var(--text-muted)] ml-1.5">
                                                • {ns.distance_km} km
                                              </span>
                                            )}
                                        </div>
                                      </div>
                                    </div>

                                    <span className="text-right text-[length:calc(10px*var(--rd-fs))] font-semibold uppercase text-[var(--text-muted)]">
                                      Pass
                                    </span>
                                  </div>

                                  {isTrainRightAfterNs && (
                                    <div
                                      ref={activeAnchorRef}
                                      className="px-3.5 py-2 grid grid-cols-[62px_1fr_62px] items-center gap-2 bg-[var(--maroon-100)]/35 border-t border-[var(--border-soft)]/60"
                                    >
                                      <span className="font-mono-num text-[length:calc(10.5px*var(--rd-fs))] font-bold text-[var(--maroon-800)]">
                                        {coveredKmTotal > 0 ? `${coveredKmTotal} km` : ""}
                                      </span>
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="w-6 flex flex-col items-center self-stretch shrink-0">
                                          <span className="w-[3px] flex-1 -mt-2 bg-[var(--maroon-800)]" />
                                          <div className="w-6 h-6 rounded-[7px] rd-header-shine flex items-center justify-center shadow-md z-10 ring-2 ring-[var(--emerald-700)]/55">
                                            <TrainFront className="w-3.5 h-3.5 text-[#fde68a]" />
                                          </div>
                                          <span className="w-[3px] flex-1 -mb-2 bg-[var(--border-strong)]" />
                                        </div>
                                        <div className="min-w-0 flex-1 py-0.5">
                                          <LiveCalloutBadge
                                            label={liveLabel}
                                            lastUpdated={liveData.last_updated}
                                          />
                                        </div>
                                      </div>
                                      <span />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {liveData && stations.length > 0 && !sheetOpen && (
            <button
              type="button"
              onClick={() => setMapOpen(true)}
              title="Open Route Map"
              className="fixed bottom-[94px] left-4 lg:left-[max(1rem,calc(50%-410px))] z-30 px-3 py-2 rounded-[9px] rd-card border-[var(--maroon-800)]/40 bg-[var(--bg-surface)] text-[var(--maroon-800)] font-extrabold text-[length:calc(12px*var(--rd-fs))] inline-flex items-center gap-1.5 cursor-pointer hover:brightness-95"
              style={{ boxShadow: "var(--shadow-pop)" }}
            >
              <MapIcon className="w-4 h-4 text-[var(--teal-700)]" />
              <span>Route Map</span>
            </button>
          )}

          {sheetOpen && (
            <div
              onClick={() => setSheetOpen(false)}
              className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px]"
            />
          )}

          {liveData && (
            <div
              onTouchStart={onSheetTouchStart}
              onTouchEnd={onSheetTouchEnd}
              className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[820px] z-40 bg-[var(--bg-surface)] border-t border-x border-[var(--border-strong)] rounded-t-[16px] transition-all duration-200"
              style={{ boxShadow: "0 -10px 30px rgba(38, 20, 24, 0.16)" }}
            >
              <button
                type="button"
                onClick={() => setSheetOpen((v) => !v)}
                aria-label={sheetOpen ? "Collapse live summary" : "Expand live summary"}
                className="w-full pt-2 pb-1 flex flex-col items-center justify-center cursor-pointer"
              >
                <span className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
              </button>

              <div className="px-4 pb-3 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSheetOpen((v) => !v)}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="text-[length:calc(11px*var(--rd-fs))] font-extrabold px-2 py-0.5 rounded-[5px]"
                      style={{ background: delayBg, color: delayColor }}
                    >
                      {liveData.mode === "schedule"
                        ? "Scheduled"
                        : delayMin > 0
                          ? `Late ${delayMin}m`
                          : "On Time"}
                    </span>
                    <span className="text-[length:calc(11px*var(--rd-fs))] font-semibold text-[var(--text-muted)] truncate">
                      {refreshing ? "Updating..." : liveData.last_updated || "Just updated"}
                    </span>
                    <span className="text-[length:calc(10.5px*var(--rd-fs))] font-bold text-[var(--maroon-800)] inline-flex items-center gap-0.5 ml-auto sm:ml-1">
                      {sheetOpen ? (
                        <>
                          <span>Less</span>
                          <ChevronDown className="w-3.5 h-3.5" />
                        </>
                      ) : (
                        <>
                          <span>Details</span>
                          <ChevronUp className="w-3.5 h-3.5" />
                        </>
                      )}
                    </span>
                  </div>

                  <div className="text-[length:calc(13.5px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] mt-1 leading-snug">
                    {smartLiveLabel || "Live status loaded"}
                  </div>
                </button>

                <button
                  type="button"
                  disabled={loading || refreshing}
                  onClick={() => fetchLive({ fallbackLastRun: false, silent: true })}
                  aria-label="Refresh live status"
                  className="rd-btn-primary w-10 h-10 flex items-center justify-center shrink-0"
                >
                  <RefreshCw className={`w-4 h-4 ${loading || refreshing ? "animate-spin" : ""}`} />
                </button>
              </div>

              {sheetOpen && (
                <div className="px-4 pb-5 pt-2 border-t border-[var(--border-soft)] space-y-3.5">
                  <div className="rd-subcard p-3 space-y-2">
                    <div className="flex items-center justify-between text-[length:calc(12px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] gap-2">
                      <span className="truncate">
                        {liveData.source_name || liveData.source_code}
                      </span>
                      <span className="truncate text-right">
                        {liveData.dest_name || liveData.dest_code}
                      </span>
                    </div>

                    <div className="relative h-2 rounded-full bg-[var(--border-soft)] overflow-visible">
                      <div
                        className="h-full rounded-full bg-[var(--emerald-700)] transition-all duration-500"
                        style={{ width: `${progressPct}%` }}
                      />
                      <span
                        className="w-3.5 h-3.5 rounded-full bg-[var(--bg-surface)] border-[3px] border-[var(--emerald-700)] absolute top-1/2 -translate-y-1/2 -translate-x-1/2 shadow-sm transition-all duration-500"
                        style={{ left: `${progressPct}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[length:calc(11px*var(--rd-fs))] font-mono-num font-bold text-[var(--text-muted)]">
                      <span>{coveredKmTotal} km covered</span>
                      <span>{totalKm} km total</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rd-subcard p-3 text-center space-y-1">
                      <div className="text-[length:calc(10.5px*var(--rd-fs))] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                        Next Stop
                      </div>
                      <div className="text-[length:calc(13.5px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] leading-snug">
                        {nextStopDisplay?.name || "Destination Reached"}
                      </div>
                      {nextStopDisplay && (
                        <div className="font-mono-num text-[length:calc(12px*var(--rd-fs))] font-bold text-[var(--maroon-800)]">
                          {nextStopDisplay.distance_remaining_km} km • {nextStopDisplay.eta}
                        </div>
                      )}
                      {nextStopDisplay?.platform && (
                        <div className="text-[length:calc(10.5px*var(--rd-fs))] font-bold text-[var(--slate-700)]">
                          Platform {nextStopDisplay.platform}
                        </div>
                      )}
                    </div>

                    <div className="rd-subcard p-3 text-center space-y-1">
                      <div className="text-[length:calc(10.5px*var(--rd-fs))] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                        To Reach
                      </div>
                      <div className="text-[length:calc(13.5px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] leading-snug">
                        {toReachDisplay?.name || liveData.dest_name || "--"}
                      </div>
                      {toReachDisplay && (
                        <div className="font-mono-num text-[length:calc(12px*var(--rd-fs))] font-bold text-[var(--teal-700)]">
                          {toReachDisplay.distance_remaining_km} km • {toReachDisplay.eta}
                        </div>
                      )}
                      {toReachDisplay?.platform && (
                        <div className="text-[length:calc(10.5px*var(--rd-fs))] font-bold text-[var(--slate-700)]">
                          Platform {toReachDisplay.platform}
                        </div>
                      )}
                    </div>
                  </div>

                  <div
                    className="px-3.5 py-2.5 rounded-[9px] text-center text-[length:calc(12.5px*var(--rd-fs))] font-extrabold leading-relaxed"
                    style={{ background: delayBg, color: delayColor }}
                  >
                    {liveData.mode === "schedule"
                      ? liveData.status_summary
                      : `${
                          liveData.delay_text ||
                          (delayMin > 0 ? `Delayed by ${delayMin} min` : "Running On Time")
                        }${liveData.last_station_name ? ` at ${liveData.last_station_name}` : ""}`}
                  </div>

                  {liveData.status_summary &&
                    liveData.status_summary !== smartLiveLabel && (
                      <div className="text-[length:calc(12px*var(--rd-fs))] text-[var(--text-secondary)] text-center leading-relaxed">
                        {liveData.status_summary}
                      </div>
                    )}
                </div>
              )}
            </div>
          )}
        </main>
      )}

      {coachOpen && liveData && (
        <CoachModal trainNo={liveData.train_no} onClose={() => setCoachOpen(false)} />
      )}

      {mapOpen && liveData && (
        <RouteMapModal
          trainNo={liveData.train_no}
          trainName={liveData.train_name}
          stations={stations}
          activeStationCode={liveData.last_station_code || highlightStationCode}
          onClose={() => setMapOpen(false)}
        />
      )}
    </div>
  );
}