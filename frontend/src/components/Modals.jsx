import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import {
  AlertTriangle,
  Info,
  Loader2,
  MapPin,
  Navigation,
  Radio,
  X,
} from "lucide-react";
import { api } from "../api";
import { DAY_LABELS, formatDuration, openDirectionsUrl } from "../utils/format";

function ModalFrame({ title, subtitle, onClose, children, footer, maxWidth = "540px" }) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-h-[88dvh] rd-card flex flex-col overflow-hidden"
        style={{ maxWidth, boxShadow: "var(--shadow-pop)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rd-header-shine px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-[length:calc(15px*var(--rd-fs))] font-bold truncate">{title}</div>
            {subtitle && (
              <div className="text-[length:calc(12px*var(--rd-fs))] text-white/80 truncate">{subtitle}</div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-[7px] bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">{children}</div>

        {footer && (
          <div className="p-3 border-t border-[var(--border-soft)] bg-[var(--bg-surface)] shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- 1. Train Schedule & Route Modal ---------- */
export function ScheduleModal({ trainNo, highlightFrom, highlightTo, onClose, onTrackLive }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErr("");
    api
      .trainSchedule(trainNo)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((e) => {
        if (active) setErr(e.message || "Failed to load schedule");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [trainNo]);

  return (
    <ModalFrame
      title={data ? `${data.train_no} • ${data.train_name}` : `Schedule • ${trainNo}`}
      subtitle={
        data
          ? `${data.source_name} → ${data.dest_name} (${formatDuration(data.total_duration_min)} • ${data.total_distance_km} km)`
          : "Loading full timetable..."
      }
      onClose={onClose}
      footer={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onTrackLive(trainNo);
            }}
            className="rd-btn-primary flex-1 py-2.5 text-[length:calc(13px*var(--rd-fs))] flex items-center justify-center gap-2"
          >
            <Radio className="w-4 h-4" />
            <span>Track Live Status</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rd-btn-secondary px-4 py-2.5 text-[length:calc(13px*var(--rd-fs))]"
          >
            Close
          </button>
        </div>
      }
    >
      {loading && (
        <div className="p-10 flex flex-col items-center gap-2 text-[var(--text-muted)]">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--maroon-800)]" />
          <span className="text-[length:calc(13px*var(--rd-fs))]">Loading schedule...</span>
        </div>
      )}

      {err && <div className="p-5 text-[length:calc(13px*var(--rd-fs))] text-[var(--crimson-700)] font-semibold">{err}</div>}

      {data && (
        <div>
          <div className="px-4 py-2.5 bg-[var(--bg-subtle)] border-b border-[var(--border-soft)] flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1">
              {DAY_LABELS.map((d, i) => (
                <span
                  key={i}
                  className={`w-5 h-5 rounded-[4px] text-[length:calc(10px*var(--rd-fs))] font-extrabold flex items-center justify-center ${
                    data.runs_days[i]
                      ? "bg-[var(--emerald-100)] text-[var(--emerald-700)]"
                      : "bg-[var(--bg-surface)] text-[var(--text-muted)] opacity-50"
                  }`}
                >
                  {d}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-1 flex-wrap">
              {(data.classes || []).map((c) => (
                <span
                  key={c}
                  className="text-[length:calc(10px*var(--rd-fs))] font-bold px-1.5 py-0.5 rounded-[4px] bg-[var(--maroon-100)] text-[var(--maroon-800)]"
                >
                  {c}
                </span>
              ))}
            </div>
          </div>

          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="text-[length:calc(11px*var(--rd-fs))] uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border-soft)] bg-[var(--bg-elevated)]">
                <th className="py-2 pl-3 pr-1.5 font-bold">#</th>
                <th className="py-2 px-1.5 font-bold">Station</th>
                <th className="py-2 px-1.5 font-bold text-center">Day</th>
                <th className="py-2 px-1.5 font-bold text-right">Arr / Dep</th>
                <th className="py-2 px-1.5 font-bold text-right">Halt</th>
                <th className="py-2 pl-1.5 pr-3 font-bold text-right">Dist</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-soft)] text-[length:calc(12px*var(--rd-fs))]">
              {data.stops.map((st) => {
                const isMark = st.code === highlightFrom || st.code === highlightTo;
                return (
                  <tr
                    key={st.seq}
                    className={isMark ? "bg-[var(--gold-100)]" : "hover:bg-[var(--bg-subtle)]/50"}
                  >
                    <td className="py-2 pl-3 pr-1.5 font-mono-num text-[var(--text-muted)]">
                      {st.seq}
                    </td>
                    <td className="py-2 px-1.5">
                      <div className="font-bold text-[var(--text-primary)] leading-tight">
                        {st.name}
                      </div>
                      <div className="font-mono-num text-[length:calc(11px*var(--rd-fs))] text-[var(--maroon-800)] font-semibold">
                        {st.code}
                      </div>
                    </td>
                    <td className="py-2 px-1.5 text-center font-mono-num text-[var(--text-secondary)]">
                      {st.day}
                    </td>
                    <td className="py-2 px-1.5 text-right font-mono-num">
                      <div className="text-[var(--text-secondary)]">{st.arr_time}</div>
                      <div className="font-bold text-[var(--text-primary)]">{st.dep_time}</div>
                    </td>
                    <td className="py-2 px-1.5 text-right font-mono-num text-[var(--text-muted)]">
                      {st.halt_min > 0 ? `${st.halt_min}m` : "-"}
                    </td>
                    <td className="py-2 pl-1.5 pr-3 text-right font-mono-num text-[var(--text-secondary)]">
                      {st.distance_km} km
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </ModalFrame>
  );
}

/* ---------- 2. Coach Position + Interactive Seat/Berth Layout Modal ---------- */

const RAKE_STRIPE = {
  ENG: "#5c1222",
  "1A": "#b57e22",
  "2A": "#1d4ed8",
  "3A": "#0f766e",
  "3E": "#4338ca",
  SL: "#95243c",
  CC: "#15803d",
  EC: "#b45309",
  EV: "#7e22ce",
  "2S": "#0369a1",
  PC: "#c2410c",
  GN: "#64748b",
  SLR: "#52525b",
  EOG: "#52525b",
};

function SeatTile({ num, label, isMine }) {
  return (
    <div
      className={`rounded-[7px] border px-1.5 py-1.5 text-center min-w-[48px] flex-1 transition ${
        isMine
          ? "bg-[var(--emerald-100)] border-[var(--emerald-700)] ring-2 ring-[var(--emerald-700)]/40"
          : "bg-[var(--bg-surface)] border-[var(--border-strong)]"
      }`}
    >
      <div
        className={`font-mono-num text-[length:calc(14px*var(--rd-fs))] font-extrabold leading-none ${
          isMine ? "text-[var(--emerald-700)]" : "text-[var(--text-primary)]"
        }`}
      >
        {num}
      </div>
      <div
        className={`text-[length:calc(9px*var(--rd-fs))] font-bold uppercase tracking-wider mt-1 ${
          isMine ? "text-[var(--emerald-700)]" : "text-[var(--text-muted)]"
        }`}
      >
        {label}
      </div>
    </div>
  );
}

function BerthCoachLayout({ type, highlightBerth }) {
  // SL / 3A: 9 bays of 8 (72), 3E: 10 bays of 8 + 3 (83), 2A: 8 bays of 6 (48), 1A: 6 cabins of 4 (24)
  if (type === "1A") {
    const cabins = ["A", "B", "C", "D", "E", "F"];
    return (
      <div className="space-y-2.5">
        {cabins.map((cab, idx) => {
          const base = idx * 4;
          return (
            <div
              key={cab}
              className="rd-subcard p-2.5 space-y-2 border-l-4 border-l-[var(--gold-600)]"
            >
              <div className="flex items-center justify-between text-[length:calc(10.5px*var(--rd-fs))] font-extrabold uppercase tracking-wider text-[var(--gold-600)]">
                <span>Cabin {cab}</span>
                <span className="text-[var(--text-muted)]">Corridor →</span>
              </div>
              <div className="grid grid-cols-[1fr_24px] gap-2 items-center">
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <SeatTile num={base + 1} label="Lower" isMine={highlightBerth === base + 1} />
                    <SeatTile num={base + 2} label="Upper" isMine={highlightBerth === base + 2} />
                  </div>
                  <div className="flex gap-2">
                    <SeatTile num={base + 3} label="Lower" isMine={highlightBerth === base + 3} />
                    <SeatTile num={base + 4} label="Upper" isMine={highlightBerth === base + 4} />
                  </div>
                </div>
                <div className="h-full border-l border-dashed border-[var(--border-strong)]" />
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  if (type === "2A") {
    const bays = Array.from({ length: 8 }, (_, i) => i);
    return (
      <div className="space-y-2.5">
        {bays.map((b) => {
          const n = b * 6;
          return (
            <div key={b} className="rd-subcard p-2.5 space-y-2">
              <div className="grid grid-cols-[1fr_18px_72px] items-center gap-1.5">
                <div className="flex gap-1.5">
                  <SeatTile num={n + 1} label="LB" isMine={highlightBerth === n + 1} />
                  <SeatTile num={n + 2} label="UB" isMine={highlightBerth === n + 2} />
                </div>
                <div className="text-center text-[length:calc(9px*var(--rd-fs))] text-[var(--text-muted)]">│</div>
                <SeatTile num={n + 5} label="SL" isMine={highlightBerth === n + 5} />
              </div>
              <div className="grid grid-cols-[1fr_18px_72px] items-center gap-1.5">
                <div className="flex gap-1.5">
                  <SeatTile num={n + 3} label="LB" isMine={highlightBerth === n + 3} />
                  <SeatTile num={n + 4} label="UB" isMine={highlightBerth === n + 4} />
                </div>
                <div className="text-center text-[length:calc(9px*var(--rd-fs))] text-[var(--text-muted)]">│</div>
                <SeatTile num={n + 6} label="SU" isMine={highlightBerth === n + 6} />
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // SL (72), 3A (72), 3E (83)
  const bayCount = type === "3E" ? 10 : 9;
  const bays = Array.from({ length: bayCount }, (_, i) => i);
  return (
    <div className="space-y-2.5">
      {bays.map((b) => {
        const n = b * 8;
        return (
          <div key={b} className="rd-subcard p-2.5 space-y-2">
            <div className="grid grid-cols-[1fr_14px_64px] items-center gap-1.5">
              <div className="flex gap-1.5">
                <SeatTile num={n + 1} label="LB" isMine={highlightBerth === n + 1} />
                <SeatTile num={n + 2} label="MB" isMine={highlightBerth === n + 2} />
                <SeatTile num={n + 3} label="UB" isMine={highlightBerth === n + 3} />
              </div>
              <div className="text-center text-[length:calc(9px*var(--rd-fs))] text-[var(--text-muted)]">│</div>
              <SeatTile num={n + 7} label="SL" isMine={highlightBerth === n + 7} />
            </div>
            <div className="grid grid-cols-[1fr_14px_64px] items-center gap-1.5">
              <div className="flex gap-1.5">
                <SeatTile num={n + 4} label="LB" isMine={highlightBerth === n + 4} />
                <SeatTile num={n + 5} label="MB" isMine={highlightBerth === n + 5} />
                <SeatTile num={n + 6} label="UB" isMine={highlightBerth === n + 6} />
              </div>
              <div className="text-center text-[length:calc(9px*var(--rd-fs))] text-[var(--text-muted)]">│</div>
              <SeatTile num={n + 8} label="SU" isMine={highlightBerth === n + 8} />
            </div>
          </div>
        );
      })}
      {type === "3E" && (
        <div className="rd-subcard p-2.5">
          <div className="text-[length:calc(10px*var(--rd-fs))] font-bold uppercase text-[var(--text-muted)] mb-1.5">
            Extra Bay (3E)
          </div>
          <div className="flex gap-1.5 max-w-[75%]">
            <SeatTile num={81} label="LB" isMine={highlightBerth === 81} />
            <SeatTile num={82} label="MB" isMine={highlightBerth === 82} />
            <SeatTile num={83} label="UB" isMine={highlightBerth === 83} />
          </div>
        </div>
      )}
    </div>
  );
}

function ChairCoachLayout({ type, highlightBerth }) {
  // CC: 78 seats (Row 1 = 2+2, Rows 2..15 = 3+2, Row 16 = 2+2, mid split at row 8)
  // EC / EV: 56 seats (14 rows of 2+2)
  // 2S: 108 seats (18 rows of 3+3)
  const rows = [];
  if (type === "EC" || type === "EV") {
    let s = 1;
    for (let r = 0; r < 14; r += 1) {
      rows.push({
        left: [
          { num: s++, label: "Window" },
          { num: s++, label: "Aisle" },
        ],
        right: [
          { num: s++, label: "Aisle" },
          { num: s++, label: "Window" },
        ],
        splitAfter: r === 6,
      });
    }
  } else if (type === "2S") {
    let s = 1;
    for (let r = 0; r < 18; r += 1) {
      rows.push({
        left: [
          { num: s++, label: "Window" },
          { num: s++, label: "Middle" },
          { num: s++, label: "Aisle" },
        ],
        right: [
          { num: s++, label: "Aisle" },
          { num: s++, label: "Middle" },
          { num: s++, label: "Window" },
        ],
        splitAfter: r % 2 === 1 && r < 17,
      });
    }
  } else {
    // CC (78 seats)
    let s = 1;
    rows.push({
      left: [
        { num: s++, label: "Window" },
        { num: s++, label: "Aisle" },
      ],
      right: [
        { num: s++, label: "Aisle" },
        { num: s++, label: "Window" },
      ],
      splitAfter: false,
    });
    for (let r = 0; r < 14; r += 1) {
      rows.push({
        left: [
          { num: s++, label: "Window" },
          { num: s++, label: "Middle" },
          { num: s++, label: "Aisle" },
        ],
        right: [
          { num: s++, label: "Aisle" },
          { num: s++, label: "Window" },
        ],
        splitAfter: r === 6,
      });
    }
    rows.push({
      left: [
        { num: s++, label: "Window" },
        { num: s++, label: "Aisle" },
      ],
      right: [
        { num: s++, label: "Aisle" },
        { num: s++, label: "Window" },
      ],
      splitAfter: false,
    });
  }

  return (
    <div className="space-y-2">
      {rows.map((row, idx) => (
        <div key={idx}>
          <div className="grid grid-cols-[1.35fr_24px_1fr] items-center gap-1.5">
            <div className="rd-subcard p-1.5 flex gap-1">
              {row.left.map((seat) => (
                <SeatTile
                  key={seat.num}
                  num={seat.num}
                  label={seat.label}
                  isMine={highlightBerth === seat.num}
                />
              ))}
            </div>
            <div className="text-center text-[length:calc(9px*var(--rd-fs))] font-bold text-[var(--text-muted)]">│</div>
            <div className="rd-subcard p-1.5 flex gap-1">
              {row.right.map((seat) => (
                <SeatTile
                  key={seat.num}
                  num={seat.num}
                  label={seat.label}
                  isMine={highlightBerth === seat.num}
                />
              ))}
            </div>
          </div>

          {row.splitAfter && (
            <div className="my-2.5 flex items-center gap-2 text-[length:calc(10px*var(--rd-fs))] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <div className="h-px flex-1 bg-[var(--border-soft)]" />
              <span>{type === "2S" ? "Next Bay" : "Facing Direction Changes"}</span>
              <div className="h-px flex-1 bg-[var(--border-soft)]" />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function CoachModal({ trainNo, highlightCoach, highlightBerth, onClose }) {
  const [data, setData] = useState(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const targetCoach = (highlightCoach || "").trim().toUpperCase();
  const targetBerthNum = highlightBerth ? Number(String(highlightBerth).replace(/\D/g, "")) : 0;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErr("");
    api
      .coaches(trainNo)
      .then((res) => {
        if (!active) return;
        setData(res);
        const list = res.coaches || [];
        let initial = -1;
        if (targetCoach) {
          initial = list.findIndex((c) => c.code.toUpperCase() === targetCoach);
        }
        if (initial === -1) {
          initial = list.findIndex((c) =>
            ["SL", "3A", "3E", "2A", "1A", "CC", "EC", "EV", "2S"].includes(c.type)
          );
        }
        setSelectedIdx(initial >= 0 ? initial : 0);
      })
      .catch((e) => {
        if (active) setErr(e.message || "Coach position unavailable");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [trainNo, targetCoach]);

  const coaches = data?.coaches || [];
  const activeCoach = coaches[selectedIdx] || null;
  const activeType = activeCoach?.type || "";
  const isBerthClass = ["SL", "3A", "3E", "2A", "1A"].includes(activeType);
  const isChairClass = ["CC", "EC", "EV", "2S"].includes(activeType);
  const activeMatchesMine =
    Boolean(targetCoach) && activeCoach?.code?.toUpperCase() === targetCoach;

  return (
    <ModalFrame
      title={
        activeCoach
          ? `${activeCoach.code} - ${activeCoach.label}`
          : `Coach Position • ${trainNo}`
      }
      subtitle={`Train ${trainNo}${data?.estimated ? " • Standard rake order" : " • Live NTES rake order"}`}
      onClose={onClose}
      maxWidth="580px"
    >
      {loading && (
        <div className="p-10 flex flex-col items-center gap-2 text-[var(--text-muted)]">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--maroon-800)]" />
          <span className="text-[length:calc(13px*var(--rd-fs))]">Loading coaches & seat map...</span>
        </div>
      )}

      {err && <div className="p-5 text-[length:calc(13px*var(--rd-fs))] text-[var(--crimson-700)] font-semibold">{err}</div>}

      {data && coaches.length > 0 && (
        <div>
          {/* Horizontal Scrollable Train Rake Strip */}
          <div className="px-3.5 pt-3 pb-2.5 bg-[var(--bg-subtle)] border-b border-[var(--border-soft)]">
            <div className="flex items-end gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {coaches.map((c, idx) => {
                const isSelected = idx === selectedIdx;
                const isEngine = c.type === "ENG";
                const stripe = RAKE_STRIPE[c.type] || "#64748b";
                const isMine = targetCoach && c.code.toUpperCase() === targetCoach;

                return (
                  <button
                    key={`${c.code}-${idx}`}
                    type="button"
                    onClick={() => setSelectedIdx(idx)}
                    className="flex flex-col items-center shrink-0 cursor-pointer group"
                  >
                    <span
                      className={`font-mono-num text-[length:calc(11px*var(--rd-fs))] font-extrabold mb-1 ${
                        isSelected
                          ? "text-[var(--maroon-800)]"
                          : isMine
                            ? "text-[var(--emerald-700)]"
                            : "text-[var(--text-secondary)]"
                      }`}
                    >
                      {c.code}
                    </span>

                    {/* Coach / Engine graphic */}
                    {isEngine ? (
                      <div
                        className={`w-[54px] h-[28px] rounded-l-[12px] rounded-r-[4px] relative flex items-center justify-center border-2 transition ${
                          isSelected
                            ? "ring-2 ring-[var(--gold-500)] border-[var(--gold-500)]"
                            : "border-transparent"
                        }`}
                        style={{ background: "#5c1222" }}
                      >
                        <div className="w-3 h-2.5 rounded-[2px] bg-[#fff5e4]/90 mr-1" />
                        <div className="w-2.5 h-2 rounded-[2px] bg-[#fde68a]" />
                        <div className="absolute bottom-0 left-1 right-1 h-[3px] bg-[#d19a38]" />
                      </div>
                    ) : (
                      <div
                        className={`w-[52px] h-[26px] rounded-[5px] relative flex items-center justify-around px-1.5 border-2 transition ${
                          isSelected
                            ? "border-[var(--maroon-800)] shadow-md -translate-y-0.5"
                            : isMine
                              ? "border-[var(--emerald-700)]"
                              : "border-[var(--border-strong)] opacity-85 group-hover:opacity-100"
                        }`}
                        style={{ background: "var(--bg-surface)" }}
                      >
                        <span
                          className="absolute inset-x-0 top-0 h-[5px] rounded-t-[3px]"
                          style={{ background: stripe }}
                        />
                        <span className="w-2 h-2 rounded-[1px] bg-[var(--text-muted)]/35 mt-1" />
                        <span className="w-2 h-2 rounded-[1px] bg-[var(--text-muted)]/35 mt-1" />
                        <span className="w-2 h-2 rounded-[1px] bg-[var(--text-muted)]/35 mt-1" />
                        <span className="w-2 h-2 rounded-[1px] bg-[var(--text-muted)]/35 mt-1" />
                      </div>
                    )}

                    {/* Position number pill below */}
                    <span
                      className={`mt-1.5 w-6 h-6 rounded-full font-mono-num text-[length:calc(11px*var(--rd-fs))] font-extrabold flex items-center justify-center transition ${
                        isSelected
                          ? "bg-[var(--maroon-800)] text-[#fffaf4]"
                          : "text-[var(--text-muted)]"
                      }`}
                    >
                      {isEngine ? "E" : idx}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Warning Banner */}
          <div className="px-4 py-2 bg-[var(--crimson-100)] text-[var(--crimson-700)] border-b border-[var(--border-soft)] text-[length:calc(11.5px*var(--rd-fs))] font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Coach position may vary for certain trains. Please verify on the platform indicator
              board at the station.
            </span>
          </div>

          {/* Interactive Seat / Berth Map */}
          <div className="p-4">
            {activeMatchesMine && targetBerthNum > 0 && (
              <div className="mb-3 px-3 py-2 rounded-[8px] bg-[var(--emerald-100)] text-[var(--emerald-700)] text-[length:calc(12px*var(--rd-fs))] font-bold">
                Your seat/berth <span className="font-mono-num">#{targetBerthNum}</span> is
                highlighted in green.
              </div>
            )}

            {isBerthClass && (
              <BerthCoachLayout
                type={activeType}
                highlightBerth={activeMatchesMine ? targetBerthNum : 0}
              />
            )}

            {isChairClass && (
              <ChairCoachLayout
                type={activeType}
                highlightBerth={activeMatchesMine ? targetBerthNum : 0}
              />
            )}

            {!isBerthClass && !isChairClass && activeCoach && (
              <div className="rd-subcard p-6 text-center space-y-2">
                <Info className="w-7 h-7 mx-auto text-[var(--maroon-800)]" />
                <div className="text-[length:calc(15px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                  {activeCoach.code} • {activeCoach.label}
                </div>
                <p className="text-[length:calc(12.5px*var(--rd-fs))] text-[var(--text-secondary)] max-w-[340px] mx-auto">
                  {activeType === "GN"
                    ? "Unreserved General seating coach — seats are first-come, first-served. Tap any reserved coach above to view its seat map."
                    : activeType === "PC"
                      ? "Onboard Pantry Car for catering services. Tap any passenger coach above to view its seat layout."
                      : "Non-passenger utility unit (Engine / Luggage / Generator). Tap a passenger coach in the train bar above to view its seat map."}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </ModalFrame>
  );
}

/* ---------- 3. Live Route Map Modal (Leaflet 1.9.4 + OSM) ---------- */
export function RouteMapModal({ trainNo, trainName, stations, activeStationCode, onClose }) {
  const mapElRef = useRef(null);
  const mapObjRef = useRef(null);

  const validStops = (stations || []).filter(
    (s) => s.lat !== null && s.lat !== undefined && s.lng !== null && s.lng !== undefined
  );

  useEffect(() => {
    if (!mapElRef.current || validStops.length === 0) return;

    const map = L.map(mapElRef.current, { zoomControl: true });
    mapObjRef.current = map;

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);

    const coords = validStops.map((s) => [s.lat, s.lng]);
    L.polyline(coords, { color: "#7a1b2f", weight: 4, opacity: 0.9 }).addTo(map);

    validStops.forEach((s, idx) => {
      const isActive = activeStationCode && s.code === activeStationCode;
      const isEnd = idx === 0 || idx === validStops.length - 1;
      const marker = L.circleMarker([s.lat, s.lng], {
        radius: isActive ? 8 : isEnd ? 6.5 : 4.5,
        fillColor: isActive ? "#15803d" : isEnd ? "#d19a38" : "#95243c",
        color: "#ffffff",
        weight: 2,
        fillOpacity: 1,
      }).addTo(map);

      marker.bindPopup(
        `<strong>${s.name} (${s.code})</strong><br/>` +
          `Dist: ${s.distance_km ?? 0} km` +
          (s.eta || s.sta ? `<br/>Time: ${s.eta || s.sta}` : "")
      );
      if (isActive) marker.openPopup();
    });

    map.fitBounds(L.latLngBounds(coords), { padding: [28, 28] });
    const tId = setTimeout(() => map.invalidateSize(), 160);

    return () => {
      clearTimeout(tId);
      map.remove();
      mapObjRef.current = null;
    };
  }, [trainNo]);

  const activeStop = validStops.find((s) => s.code === activeStationCode) || validStops[0];

  return (
    <ModalFrame
      title={`Route Map • ${trainNo}`}
      subtitle={trainName || `${validStops.length} mapped stations`}
      onClose={onClose}
      maxWidth="620px"
      footer={
        activeStop && (
          <button
            type="button"
            onClick={() => openDirectionsUrl(activeStop.lat, activeStop.lng, activeStop.name)}
            className="rd-btn-primary w-full py-2.5 text-[length:calc(13px*var(--rd-fs))] flex items-center justify-center gap-2"
          >
            <Navigation className="w-4 h-4" />
            <span>Directions to {activeStop.name}</span>
          </button>
        )
      }
    >
      {validStops.length === 0 ? (
        <div className="p-8 text-center text-[length:calc(13px*var(--rd-fs))] text-[var(--text-muted)]">
          <MapPin className="w-6 h-6 mx-auto mb-2 text-[var(--maroon-800)]" />
          Coordinates are not available for this route yet.
        </div>
      ) : (
        <div ref={mapElRef} className="w-full h-[60dvh] min-h-[340px]" />
      )}
    </ModalFrame>
  );
}

/* ---------- 4. Confirmation Popup Modal ---------- */
export function ConfirmModal({
  title,
  message,
  confirmLabel = "Delete",
  danger = true,
  onConfirm,
  onCancel,
}) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-[360px] rd-card p-5"
        style={{ boxShadow: "var(--shadow-pop)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-[8px] flex items-center justify-center shrink-0 ${
              danger
                ? "bg-[var(--crimson-100)] text-[var(--crimson-700)]"
                : "bg-[var(--maroon-100)] text-[var(--maroon-800)]"
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[length:calc(15px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">{title}</div>
            <p className="text-[length:calc(13px*var(--rd-fs))] text-[var(--text-secondary)] mt-1 leading-relaxed">
              {message}
            </p>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rd-btn-secondary px-4 py-2 text-[length:calc(13px*var(--rd-fs))]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-4 py-2 rounded-[8px] text-[length:calc(13px*var(--rd-fs))] font-bold text-white cursor-pointer"
            style={{
              background: danger ? "var(--crimson-700)" : "var(--maroon-800)",
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}