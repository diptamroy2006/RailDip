import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getIstDateIso } from "../utils/format";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function parseIso(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]) - 1, day: Number(m[3]) };
}

function toIso(year, month, day) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export default function CalendarPopover({
  open,
  anchorRef,
  value = "",
  minDate = "",
  maxDate = "",
  onSelect,
  onClose,
}) {
  const popRef = useRef(null);
  const todayIso = getIstDateIso(0);

  const initialParts = parseIso(value) || parseIso(todayIso);
  const [viewYear, setViewYear] = useState(initialParts.year);
  const [viewMonth, setViewMonth] = useState(initialParts.month);
  const [pos, setPos] = useState({ top: 0, left: 0, ready: false });

  useEffect(() => {
    if (!open) return;
    const p = parseIso(value) || parseIso(todayIso);
    setViewYear(p.year);
    setViewMonth(p.month);
  }, [open, value, todayIso]);

  useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const anchor = anchorRef?.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const popW = 286;
      const popH = 332;
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      let left = rect.left;
      if (left + popW > vw - 12) {
        left = Math.max(12, vw - popW - 12);
      }

      let top = rect.bottom + 6;
      if (top + popH > vh - 12 && rect.top > popH + 12) {
        top = rect.top - popH - 6;
      } else if (top + popH > vh - 12) {
        top = Math.max(12, vh - popH - 12);
      }

      setPos({ top, left, ready: true });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e) => {
      if (
        popRef.current?.contains(e.target) ||
        anchorRef?.current?.contains(e.target)
      ) {
        return;
      }
      onClose?.();
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, anchorRef, onClose]);

  if (!open) return null;

  const minParts = parseIso(minDate);
  const maxParts = parseIso(maxDate);

  const canPrev =
    !minParts ||
    viewYear > minParts.year ||
    (viewYear === minParts.year && viewMonth > minParts.month);
  const canNext =
    !maxParts ||
    viewYear < maxParts.year ||
    (viewYear === maxParts.year && viewMonth < maxParts.month);

  const goPrevMonth = () => {
    if (!canPrev) return;
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (!canNext) return;
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const firstWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();

  const cells = [];
  for (let i = 0; i < firstWeekday; i += 1) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push(d);
  }

  const todayAllowed =
    (!minDate || todayIso >= minDate) && (!maxDate || todayIso <= maxDate);

  return createPortal(
    <div
      ref={popRef}
      style={{
        position: "fixed",
        top: pos.top,
        left: pos.left,
        width: 286,
        zIndex: 80,
        opacity: pos.ready ? 1 : 0,
        boxShadow: "var(--shadow-pop)",
      }}
      className="rd-card p-3 select-none"
    >
      {/* Month navigation */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-soft)]">
        <button
          type="button"
          disabled={!canPrev}
          onClick={goPrevMonth}
          aria-label="Previous month"
          className="w-8 h-8 rounded-[7px] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] disabled:opacity-30 flex items-center justify-center cursor-pointer transition"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="text-[length:calc(13.5px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
          {MONTH_NAMES[viewMonth]} {viewYear}
        </div>

        <button
          type="button"
          disabled={!canNext}
          onClick={goNextMonth}
          aria-label="Next month"
          className="w-8 h-8 rounded-[7px] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] disabled:opacity-30 flex items-center justify-center cursor-pointer transition"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Weekday headers */}
      <div className="grid grid-cols-7 gap-1 pt-2.5 pb-1 text-center">
        {WEEKDAYS.map((w) => (
          <div
            key={w}
            className="text-[length:calc(10.5px*var(--rd-fs))] font-extrabold uppercase text-[var(--text-muted)]"
          >
            {w}
          </div>
        ))}
      </div>

      {/* Date cells */}
      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, idx) => {
          if (day === null) {
            return <div key={`empty-${idx}`} className="h-8" />;
          }
          const iso = toIso(viewYear, viewMonth, day);
          const disabled =
            (minDate && iso < minDate) || (maxDate && iso > maxDate);
          const isSelected = iso === value;
          const isToday = iso === todayIso;

          return (
            <button
              key={iso}
              type="button"
              disabled={disabled}
              onClick={() => {
                onSelect?.(iso);
                onClose?.();
              }}
              className={`h-8 rounded-[7px] font-mono-num text-[length:calc(12.5px*var(--rd-fs))] transition flex items-center justify-center ${
                disabled
                  ? "text-[var(--text-muted)] opacity-30 cursor-not-allowed"
                  : isSelected
                    ? "bg-[var(--maroon-800)] text-[#fffaf4] font-extrabold shadow-xs cursor-pointer"
                    : isToday
                      ? "border border-[var(--maroon-800)] text-[var(--maroon-800)] font-extrabold hover:bg-[var(--maroon-100)] cursor-pointer"
                      : "text-[var(--text-primary)] font-semibold hover:bg-[var(--maroon-100)] hover:text-[var(--maroon-800)] cursor-pointer"
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>

      {/* Footer actions */}
      <div className="mt-2.5 pt-2 border-t border-[var(--border-soft)] flex items-center justify-between">
        {todayAllowed ? (
          <button
            type="button"
            onClick={() => {
              onSelect?.(todayIso);
              onClose?.();
            }}
            className="text-[length:calc(12px*var(--rd-fs))] font-extrabold text-[var(--maroon-800)] hover:underline cursor-pointer"
          >
            Today
          </button>
        ) : (
          <span />
        )}

        <button
          type="button"
          onClick={onClose}
          className="text-[length:calc(12px*var(--rd-fs))] font-bold text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          Close
        </button>
      </div>
    </div>,
    document.body
  );
}