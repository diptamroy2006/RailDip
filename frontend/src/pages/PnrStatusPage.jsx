import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Armchair,
  CheckCircle2,
  ClipboardPaste,
  History,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Share2,
  Ticket,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../api";
import AppHeader from "../components/AppHeader";
import CardHero from "../components/CardHero";
import { CoachModal, ConfirmModal } from "../components/Modals";
import {
  formatRelativeTime,
  getIstDateIso,
  pnrBadgeKind,
  shareText,
} from "../utils/format";
import { t } from "../utils/i18n";
import { loadPageState, savePageState } from "../utils/session";
import { storage } from "../utils/storage";

const SESSION_KEY = "pnr_page";

const MONTH_MAP = {
  JAN: "01",
  FEB: "02",
  MAR: "03",
  APR: "04",
  MAY: "05",
  JUN: "06",
  JUL: "07",
  AUG: "08",
  SEP: "09",
  OCT: "10",
  NOV: "11",
  DEC: "12",
};

function parsePnrDateToIso(raw = "") {
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  let m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{4})$/);
  if (m && MONTH_MAP[m[2].toUpperCase()]) {
    return `${m[3]}-${MONTH_MAP[m[2].toUpperCase()]}-${m[1].padStart(2, "0")}`;
  }
  m = s.match(/^([A-Za-z]{3})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m && MONTH_MAP[m[1].toUpperCase()]) {
    return `${m[3]}-${MONTH_MAP[m[1].toUpperCase()]}-${m[2].padStart(2, "0")}`;
  }
  return getIstDateIso(0);
}

function getBadgeStyles(kind) {
  if (kind === "cnf") {
    return {
      bar: "var(--emerald-700)",
      bg: "var(--emerald-100)",
      text: "var(--emerald-700)",
    };
  }
  if (kind === "rac") {
    return {
      bar: "var(--amber-700)",
      bg: "var(--amber-100)",
      text: "var(--amber-700)",
    };
  }
  return {
    bar: "var(--crimson-700)",
    bg: "var(--crimson-100)",
    text: "var(--crimson-700)",
  };
}

function getPrimarySeat(pnrObj) {
  const pax = pnrObj?.passengers || [];
  for (const p of pax) {
    if (p.coach && p.coach.trim()) {
      return { coach: p.coach.trim(), berth: (p.berth || "").trim() };
    }
  }
  return { coach: "", berth: "" };
}

function summarizePassenger(p) {
  if (!p) return "Status Pending";
  if (p.coach && p.berth) {
    const type = p.berth_type ? ` (${p.berth_type})` : "";
    const prefix = p.current_status?.toUpperCase().includes("RAC") ? "RAC" : "CNF";
    return `${prefix} • ${p.coach} / ${p.berth}${type}`;
  }
  return p.current_status || p.booking_status || "--";
}

export default function PnrStatusPage({
  lang = "en",
  launchPreset,
  onBack,
  onOpenTrack,
  onToast,
}) {
  const saved = useMemo(() => loadPageState(SESSION_KEY, null), []);

  const [pnrInput, setPnrInput] = useState(saved?.pnrInput || "");
  const [activeResult, setActiveResult] = useState(saved?.activeResult || null);
  const [loading, setLoading] = useState(false);
  const [refreshingPnr, setRefreshingPnr] = useState("");
  const [error, setError] = useState("");

  const [recents, setRecents] = useState(() => storage.getRecentPnr());
  const [coachModalTarget, setCoachModalTarget] = useState(null);
  const [deleteTargetPnr, setDeleteTargetPnr] = useState(null);
  const handledPresetRef = useRef(saved?.lastPresetTs || null);

  useEffect(() => {
    savePageState(SESSION_KEY, {
      pnrInput,
      activeResult,
      lastPresetTs: handledPresetRef.current,
    });
  }, [pnrInput, activeResult]);

  const handlePaste = async () => {
    try {
      let clip = "";
      if (window.RailDipNative?.getClipboardText) {
        clip = window.RailDipNative.getClipboardText() || "";
      } else if (navigator.clipboard?.readText) {
        clip = await navigator.clipboard.readText();
      } else {
        throw new Error("Clipboard unavailable");
      }
      const match10 = String(clip).match(/\b(\d{10})\b/);
      const digits = match10 ? match10[1] : String(clip).replace(/\D/g, "").slice(0, 10);
      if (!digits) {
        onToast?.("No PNR digits found in clipboard");
        return;
      }
      setPnrInput(digits);
      setError("");
    } catch {
      onToast?.("Clipboard blocked — long-press the input box to paste");
    }
  };

  const fetchPnr = async (pnrCode, forceRefresh = false) => {
    const clean = String(pnrCode || "").replace(/\D/g, "");
    if (clean.length !== 10) {
      setError("Enter a valid 10-digit PNR number.");
      return;
    }

    setError("");
    if (forceRefresh) {
      setRefreshingPnr(clean);
    } else {
      setLoading(true);
    }

    try {
      const data = await api.pnrStatus(clean, forceRefresh);
      const record = {
        ...data,
        fetched_at: data.fetched_at || Math.floor(Date.now() / 1000),
      };
      setActiveResult(record);
      setRecents(storage.upsertRecentPnr(record));
      if (forceRefresh) onToast?.("PNR status refreshed");
    } catch (e) {
      const msg = e.message || "Unable to fetch PNR status right now.";
      if (forceRefresh) {
        onToast?.(msg);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
      setRefreshingPnr("");
    }
  };

  useEffect(() => {
    if (launchPreset?._ts && launchPreset._ts !== handledPresetRef.current && launchPreset.pnr) {
      handledPresetRef.current = launchPreset._ts;
      setPnrInput(launchPreset.pnr);
      setActiveResult(null);
      setError("");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [launchPreset?._ts]);

  const handleSharePnr = async (item) => {
    const paxLines = (item.passengers || [])
      .map((p) => `P${p.number}: ${summarizePassenger(p)} (Booked: ${p.booking_status})`)
      .join("\n");
    const text =
      `PNR ${item.pnr}\n` +
      `${item.train_no} - ${item.train_name}\n` +
      `${item.boarding_code || item.source_code} → ${item.reservation_upto || item.dest_code} | ${item.date_of_journey}\n` +
      `Class: ${item.journey_class || "--"} | ${item.chart_status}\n` +
      `${paxLines}`;
    const res = await shareText(`PNR ${item.pnr}`, text);
    if (res === "copied") onToast?.("PNR details copied to clipboard");
  };

  const handleTrackFromPnr = (item) => {
    const today = getIstDateIso(0);
    const parsedIso = parsePnrDateToIso(item.date_of_journey);
    const isFuture = parsedIso > today;
    onOpenTrack({
      trainNo: item.train_no,
      trainName: item.train_name,
      date: isFuture ? today : parsedIso,
      stationCode: item.boarding_code || item.source_code || "",
      toStation: item.reservation_upto || item.dest_code || "",
      fallbackLastRun: isFuture,
    });
  };

  const openCoachForItem = (item) => {
    const { coach, berth } = getPrimarySeat(item);
    setCoachModalTarget({
      trainNo: item.train_no,
      highlightCoach: coach,
      highlightBerth: berth,
    });
  };

  const confirmDeletePnr = () => {
    if (!deleteTargetPnr) return;
    const updated = storage.removeRecentPnr(deleteTargetPnr);
    setRecents(updated);
    if (activeResult?.pnr === deleteTargetPnr) {
      setActiveResult(null);
    }
    setDeleteTargetPnr(null);
    onToast?.("PNR removed");
  };

  return (
    <div className="flex-1 flex flex-col">
      <AppHeader title={t(lang, "pnrStatus")} onBack={onBack} />

      <main className="flex-1 pb-10">
        <CardHero title={t(lang, "heroPnr")} />

        <div className="rd-container px-4 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.15fr] gap-5 items-start">
            {/* Left Column: PNR Input + Active Result */}
            <div className="space-y-4">
              <div className="rd-card p-4 sm:p-5 space-y-3">
                <div className="rd-input-box flex items-center gap-2 px-3 py-2.5">
                  <Ticket className="w-4 h-4 text-[var(--maroon-800)] shrink-0" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    value={pnrInput}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, "").slice(0, 10);
                      setPnrInput(digits);
                      if (error) setError("");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") fetchPnr(pnrInput, false);
                    }}
                    placeholder="Enter 10-Digit PNR Number"
                    className="w-full bg-transparent outline-none font-mono-num text-[length:calc(15px*var(--rd-fs))] font-bold tracking-[0.06em] text-[var(--text-primary)] placeholder:font-sans placeholder:tracking-normal placeholder:font-normal placeholder:text-[var(--text-muted)] min-w-0"
                  />

                  {pnrInput ? (
                    <button
                      type="button"
                      onClick={() => setPnrInput("")}
                      aria-label="Clear PNR"
                      className="w-7 h-7 rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handlePaste}
                      className="px-2.5 py-1 rounded-[6px] bg-[var(--maroon-100)] text-[var(--maroon-800)] hover:brightness-95 text-[length:calc(12px*var(--rd-fs))] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      <span>Paste</span>
                    </button>
                  )}
                </div>

                {error && (
                  <div className="px-3 py-2 rounded-[7px] bg-[var(--crimson-100)] text-[var(--crimson-700)] text-[length:calc(12px*var(--rd-fs))] font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => fetchPnr(pnrInput, false)}
                  className="rd-btn-primary w-full py-3 text-[length:calc(14px*var(--rd-fs))] flex items-center justify-center gap-2"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Checking PNR...</span>
                    </>
                  ) : (
                    <>
                      <Search className="w-4 h-4" />
                      <span>Check Status</span>
                    </>
                  )}
                </button>
              </div>

              {activeResult && (
                <section className="rd-card overflow-hidden">
                  <div className="rd-header-shine px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[length:calc(11px*var(--rd-fs))] text-white/75 font-bold uppercase tracking-wider">
                        PNR {activeResult.pnr}
                      </div>
                      <div className="text-[length:calc(14.5px*var(--rd-fs))] font-extrabold truncate">
                        {activeResult.train_no} - {activeResult.train_name}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => fetchPnr(activeResult.pnr, true)}
                      disabled={refreshingPnr === activeResult.pnr}
                      title="Refresh PNR"
                      className="w-8 h-8 rounded-[7px] bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-4 h-4 ${
                          refreshingPnr === activeResult.pnr ? "animate-spin" : ""
                        }`}
                      />
                    </button>
                  </div>

                  <div className="p-4 space-y-3">
                    {activeResult.train_cancel_status && (
                      <div className="px-3 py-2 rounded-[7px] bg-[var(--crimson-100)] text-[var(--crimson-700)] text-[length:calc(12px*var(--rd-fs))] font-bold">
                        Alert: {activeResult.train_cancel_status}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2 text-center rd-subcard p-2.5">
                      <div>
                        <div className="text-[length:calc(10px*var(--rd-fs))] uppercase font-bold text-[var(--text-muted)]">
                          From
                        </div>
                        <div className="font-mono-num text-[length:calc(14px*var(--rd-fs))] font-extrabold text-[var(--maroon-800)]">
                          {activeResult.boarding_code || activeResult.source_code || "--"}
                        </div>
                        {activeResult.departure_time && (
                          <div className="font-mono-num text-[length:calc(11px*var(--rd-fs))] text-[var(--text-secondary)]">
                            {activeResult.departure_time}
                          </div>
                        )}
                      </div>

                      <div className="border-x border-[var(--border-soft)] px-1">
                        <div className="text-[length:calc(10px*var(--rd-fs))] uppercase font-bold text-[var(--text-muted)]">
                          Journey Date
                        </div>
                        <div className="text-[length:calc(12px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] mt-0.5">
                          {activeResult.date_of_journey || "--"}
                        </div>
                        <div className="text-[length:calc(10.5px*var(--rd-fs))] font-bold text-[var(--gold-600)]">
                          {[activeResult.journey_class, activeResult.quota]
                            .filter(Boolean)
                            .join(" • ") || "--"}
                        </div>
                      </div>

                      <div>
                        <div className="text-[length:calc(10px*var(--rd-fs))] uppercase font-bold text-[var(--text-muted)]">
                          To
                        </div>
                        <div className="font-mono-num text-[length:calc(14px*var(--rd-fs))] font-extrabold text-[var(--maroon-800)]">
                          {activeResult.reservation_upto || activeResult.dest_code || "--"}
                        </div>
                        {activeResult.arrival_time && (
                          <div className="font-mono-num text-[length:calc(11px*var(--rd-fs))] text-[var(--text-secondary)]">
                            {activeResult.arrival_time}
                          </div>
                        )}
                      </div>
                    </div>

                    {activeResult.boarding_code &&
                      activeResult.source_code &&
                      activeResult.boarding_code !== activeResult.source_code && (
                        <div className="text-[length:calc(11.5px*var(--rd-fs))] font-semibold text-[var(--text-secondary)]">
                          Booked from{" "}
                          <span className="font-mono-num font-bold">
                            {activeResult.source_code}
                          </span>{" "}
                          • Boarding at{" "}
                          <span className="font-mono-num font-bold text-[var(--maroon-800)]">
                            {activeResult.boarding_code}
                          </span>
                        </div>
                      )}

                    <div className="flex items-center justify-between text-[length:calc(12px*var(--rd-fs))]">
                      <span className="inline-flex items-center gap-1 font-bold text-[var(--text-primary)]">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--emerald-700)]" />
                        {activeResult.chart_status || "Chart Not Prepared"}
                      </span>
                      <span className="text-[length:calc(11px*var(--rd-fs))] font-semibold text-[var(--text-muted)]">
                        Updated {formatRelativeTime(activeResult.fetched_at)}
                      </span>
                    </div>

                    <div className="border border-[var(--border-soft)] rounded-[8px] overflow-hidden">
                      <table className="w-full text-left border-collapse text-[length:calc(12px*var(--rd-fs))]">
                        <thead>
                          <tr className="bg-[var(--bg-subtle)] text-[length:calc(10.5px*var(--rd-fs))] uppercase text-[var(--text-muted)] border-b border-[var(--border-soft)]">
                            <th className="py-2 px-3 font-bold">Pax</th>
                            <th className="py-2 px-2 font-bold">Booking</th>
                            <th className="py-2 px-3 font-bold text-right">Current Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-soft)]">
                          {(activeResult.passengers || []).map((p) => {
                            const kind = pnrBadgeKind(p.current_status);
                            const st = getBadgeStyles(kind);
                            return (
                              <tr key={p.number}>
                                <td className="py-2 px-3 font-mono-num font-bold text-[var(--text-secondary)]">
                                  P{p.number}
                                </td>
                                <td className="py-2 px-2 font-mono-num text-[var(--text-secondary)]">
                                  {p.booking_status}
                                </td>
                                <td className="py-2 px-3 text-right">
                                  <span
                                    className="inline-block font-mono-num text-[length:calc(11.5px*var(--rd-fs))] font-extrabold px-2 py-0.5 rounded-[5px]"
                                    style={{ background: st.bg, color: st.text }}
                                  >
                                    {summarizePassenger(p)}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openCoachForItem(activeResult)}
                        className="rd-btn-secondary py-2 text-[length:calc(12px*var(--rd-fs))] inline-flex items-center justify-center gap-1.5"
                      >
                        <Armchair className="w-3.5 h-3.5 text-[var(--maroon-800)]" />
                        <span>Coach</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTrackFromPnr(activeResult)}
                        className="rd-btn-secondary py-2 text-[length:calc(12px*var(--rd-fs))] inline-flex items-center justify-center gap-1.5"
                      >
                        <MapPin className="w-3.5 h-3.5 text-[var(--teal-700)]" />
                        <span>Track</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSharePnr(activeResult)}
                        className="rd-btn-secondary py-2 text-[length:calc(12px*var(--rd-fs))] inline-flex items-center justify-center gap-1.5"
                      >
                        <Share2 className="w-3.5 h-3.5 text-[var(--gold-600)]" />
                        <span>Share</span>
                      </button>
                    </div>
                  </div>
                </section>
              )}
            </div>

            {/* Right Column on Desktop / Below on Mobile: Recent PNRs */}
            <section className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-[length:calc(12px*var(--rd-fs))] font-extrabold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                <History className="w-3.5 h-3.5" />
                <span>{t(lang, "recentSearches")}</span>
              </div>

              {recents.length === 0 ? (
                <div className="rd-subcard p-6 text-center text-[length:calc(13px*var(--rd-fs))] text-[var(--text-muted)]">
                  Saved PNR cards will appear here for one-tap refresh and tracking.
                </div>
              ) : (
                <div className="space-y-3">
                  {recents.map((item) => {
                    const firstPax = (item.passengers || [])[0];
                    const kind = pnrBadgeKind(firstPax?.current_status || "");
                    const style = getBadgeStyles(kind);
                    const isRefreshing = refreshingPnr === item.pnr;

                    return (
                      <div
                        key={item.pnr}
                        onClick={() => {
                          setPnrInput(item.pnr);
                          setActiveResult(null);
                          setError("");
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                        className="rd-card overflow-hidden cursor-pointer hover:border-[var(--maroon-800)] transition"
                      >
                        <div className="rd-header-shine px-3.5 py-1.5 flex items-center justify-between text-[length:calc(12px*var(--rd-fs))] font-bold">
                          <span className="font-mono-num">
                            {item.boarding_code || item.source_code || "--"}
                          </span>
                          <span className="text-white/90 text-[length:calc(11.5px*var(--rd-fs))] truncate px-2">
                            {item.date_of_journey || "--"}
                            {item.departure_time ? ` • ${item.departure_time}` : ""}
                          </span>
                          <span className="font-mono-num">
                            {item.reservation_upto || item.dest_code || "--"}
                          </span>
                        </div>

                        <div className="relative flex">
                          <span className="w-[4px] shrink-0" style={{ background: style.bar }} />

                          <div className="flex-1 p-3.5 min-w-0 space-y-1.5">
                            <div className="text-[length:calc(14px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] truncate">
                              {item.train_no} - {item.train_name}
                            </div>
                            <div className="font-mono-num text-[length:calc(12px*var(--rd-fs))] font-bold text-[var(--text-secondary)]">
                              PNR {item.pnr}
                            </div>
                            <div className="text-[length:calc(12px*var(--rd-fs))] text-[var(--text-secondary)]">
                              {item.chart_status || "Chart Not Prepared"}
                            </div>
                            <div
                              className="text-[length:calc(11.5px*var(--rd-fs))] font-semibold"
                              style={{ color: style.text }}
                            >
                              Updated {formatRelativeTime(item.fetched_at)}
                            </div>

                            <div className="pt-1 flex flex-wrap gap-1.5">
                              {(item.passengers || []).slice(0, 3).map((p) => {
                                const pStyle = getBadgeStyles(pnrBadgeKind(p.current_status));
                                return (
                                  <span
                                    key={p.number}
                                    className="font-mono-num text-[length:calc(11px*var(--rd-fs))] font-extrabold px-2 py-0.5 rounded-[5px]"
                                    style={{ background: pStyle.bg, color: pStyle.text }}
                                  >
                                    {summarizePassenger(p)}
                                  </span>
                                );
                              })}
                              {(item.passengers || []).length > 3 && (
                                <span className="text-[length:calc(11px*var(--rd-fs))] font-bold px-2 py-0.5 rounded-[5px] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                                  +{item.passengers.length - 3} more
                                </span>
                              )}
                            </div>
                          </div>

                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="px-2 py-2.5 border-l border-[var(--border-soft)] bg-[var(--bg-elevated)] flex flex-col items-center justify-between gap-1 shrink-0"
                          >
                            <button
                              type="button"
                              title="Refresh PNR"
                              disabled={isRefreshing}
                              onClick={() => fetchPnr(item.pnr, true)}
                              className="w-7 h-7 rounded-[6px] text-[var(--maroon-800)] hover:bg-[var(--maroon-100)] flex items-center justify-center cursor-pointer"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                              />
                            </button>

                            <button
                              type="button"
                              title="Coach & Seat Layout"
                              onClick={() => openCoachForItem(item)}
                              className="w-7 h-7 rounded-[6px] text-[var(--maroon-800)] hover:bg-[var(--maroon-100)] flex items-center justify-center cursor-pointer"
                            >
                              <Armchair className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              title="Track Train"
                              onClick={() => handleTrackFromPnr(item)}
                              className="w-7 h-7 rounded-[6px] text-[var(--teal-700)] hover:bg-[var(--teal-100)] flex items-center justify-center cursor-pointer"
                            >
                              <MapPin className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              title="Share PNR"
                              onClick={() => handleSharePnr(item)}
                              className="w-7 h-7 rounded-[6px] text-[var(--gold-600)] hover:bg-[var(--gold-100)] flex items-center justify-center cursor-pointer"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              title="Remove PNR"
                              onClick={() => setDeleteTargetPnr(item.pnr)}
                              className="w-7 h-7 rounded-[6px] text-[var(--crimson-700)] hover:bg-[var(--crimson-100)] flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </main>

      {coachModalTarget && (
        <CoachModal
          trainNo={coachModalTarget.trainNo}
          highlightCoach={coachModalTarget.highlightCoach}
          highlightBerth={coachModalTarget.highlightBerth}
          onClose={() => setCoachModalTarget(null)}
        />
      )}

      {deleteTargetPnr && (
        <ConfirmModal
          title="Remove saved PNR?"
          message={`Remove PNR ${deleteTargetPnr} from your recent searches?`}
          confirmLabel="Delete"
          danger
          onConfirm={confirmDeletePnr}
          onCancel={() => setDeleteTargetPnr(null)}
        />
      )}
    </div>
  );
}