import { useRef, useState } from "react";
import { Calendar, X } from "lucide-react";
import { formatShortDate, getIstDateIso } from "../utils/format";
import CalendarPopover from "./CalendarPopover";

const QUICK_MAP = {
  yesterday: { label: "Yesterday", offset: -1 },
  today: { label: "Today", offset: 0 },
  tomorrow: { label: "Tomorrow", offset: 1 },
};

export default function DateRow({
  label = "Date of Journey",
  value = "",
  onChange,
  minOffset = 0,
  maxOffset = 60,
  quickButtons = ["today", "tomorrow"],
  clearable = false,
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const minDate = getIstDateIso(minOffset);
  const maxDate = getIstDateIso(maxOffset);

  return (
    <div>
      {label && (
        <label className="block text-[length:calc(11px*var(--rd-fs))] font-bold uppercase tracking-[0.06em] text-[var(--text-muted)] mb-1">
          {label}
        </label>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <div
          ref={triggerRef}
          className="relative flex-1 min-w-[160px] rd-input-box flex items-center"
        >
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex-1 px-3 py-2.5 flex items-center gap-2 text-left cursor-pointer min-w-0"
          >
            <Calendar className="w-4 h-4 text-[var(--maroon-800)] shrink-0" />
            <span
              className={`text-[length:calc(13.5px*var(--rd-fs))] font-bold truncate ${
                value ? "text-[var(--text-primary)]" : "text-[var(--text-muted)] font-normal"
              }`}
            >
              {value ? formatShortDate(value) : "All Days"}
            </span>
          </button>

          {clearable && value && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                onChange?.("");
              }}
              aria-label="Clear date"
              className="mr-1.5 w-7 h-7 rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {quickButtons.length > 0 && (
          <div className="flex items-center gap-1.5 shrink-0">
            {quickButtons.map((key) => {
              const cfg = QUICK_MAP[key];
              if (!cfg) return null;
              const iso = getIstDateIso(cfg.offset);
              const active = value === iso;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onChange?.(iso);
                  }}
                  className={`px-2.5 py-2.5 ${active ? "rd-chip rd-chip-active" : "rd-chip"}`}
                >
                  {cfg.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <CalendarPopover
        open={open}
        anchorRef={triggerRef}
        value={value}
        minDate={minDate}
        maxDate={maxDate}
        onSelect={(iso) => onChange?.(iso)}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}