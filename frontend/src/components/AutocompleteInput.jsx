import { useEffect, useRef, useState } from "react";
import { Crosshair, Loader2, TrainFront, X } from "lucide-react";
import { api } from "../api";

export default function AutocompleteInput({
  mode = "station", // "station" | "train"
  label,
  placeholder,
  value,
  onSelect,
  onClear,
  onBlurWithoutSelect,
  disabled = false,
  showGps = false,
  gpsLoading = false,
  onGpsClick,
  icon,
}) {
  const formatVal = (v) => {
    if (!v) return "";
    if (mode === "train") return v.train_name ? `${v.train_no} - ${v.train_name}` : v.train_no;
    return v.name ? `${v.code} - ${v.name}` : v.code;
  };

  const [text, setText] = useState(formatVal(value));
  const [items, setItems] = useState([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef(null);
  const timerRef = useRef(null);
  const abortRef = useRef(null);
  const lastPropStr = useRef(formatVal(value));

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  useEffect(() => {
    const nextStr = formatVal(value);
    if (nextStr !== lastPropStr.current) {
      lastPropStr.current = nextStr;
      setText(nextStr);
    }
  }, [value, mode]);

  useEffect(() => {
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const fetchMatches = async (q, signal) => {
    if (mode === "train") {
      const res = await api.searchTrainsAutocomplete(q, 15, signal);
      return res.trains || [];
    }
    const res = await api.searchStations(q, 15, signal);
    return res.stations || [];
  };

  const handleChange = (e) => {
    const q = e.target.value;
    setText(q);
    setActiveIdx(0);
    if (timerRef.current) clearTimeout(timerRef.current);
    if (abortRef.current) abortRef.current.abort();

    if (q.trim().length < 2) {
      setItems([]);
      setOpen(false);
      setLoading(false);
      if (q.trim() === "" && value) onClear?.();
      return;
    }

    setLoading(true);
    timerRef.current = setTimeout(async () => {
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        const list = await fetchMatches(q.trim(), ctrl.signal);
        if (ctrl.signal.aborted) return;
        setItems(list);
        setActiveIdx(0);
        setOpen(list.length > 0);
      } catch (err) {
        if (err?.name === "AbortError") return;
        setItems([]);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 160);
  };

  const handlePick = (item) => {
    if (!item) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    setOpen(false);
    setItems([]);
    setActiveIdx(0);
    const formatted =
      mode === "train"
        ? `${item.train_no} - ${item.train_name}`
        : `${item.code} - ${item.name}`;
    lastPropStr.current = formatted;
    setText(formatted);
    onSelect(item);
  };

  const handleKeyDown = async (e) => {
    if (e.key === "ArrowDown") {
      if (items.length > 0) {
        e.preventDefault();
        setOpen(true);
        setActiveIdx((i) => (i + 1) % items.length);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      if (items.length > 0) {
        e.preventDefault();
        setOpen(true);
        setActiveIdx((i) => (i - 1 + items.length) % items.length);
      }
      return;
    }
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (items.length > 0) {
        handlePick(items[activeIdx] || items[0]);
        return;
      }
      const q = text.trim();
      if (q.length >= 2) {
        if (timerRef.current) clearTimeout(timerRef.current);
        setLoading(true);
        try {
          const list = await fetchMatches(q);
          if (list.length > 0) {
            handlePick(list[0]);
          }
        } catch {
          // Ignore network errors on quick enter
        } finally {
          setLoading(false);
        }
      }
    }
  };

  const handleClear = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setText("");
    setItems([]);
    setActiveIdx(0);
    setOpen(false);
    lastPropStr.current = "";
    onClear?.();
  };

  return (
    <div ref={wrapRef} className="relative">
      {label && (
        <label className="block text-[length:calc(11px*var(--rd-fs))] font-bold uppercase tracking-[0.06em] text-[var(--text-muted)] mb-1">
          {label}
        </label>
      )}

      <div
        className={`rd-input-box flex items-center gap-2 px-3 py-2.5 ${
          disabled ? "opacity-55 pointer-events-none" : ""
        }`}
      >
        <div className="text-[var(--maroon-800)] shrink-0">
          {icon || <TrainFront className="w-4 h-4" />}
        </div>

        <input
          type="text"
          value={text}
          disabled={disabled}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (items.length > 0) setOpen(true);
          }}
          onBlur={() => {
            setTimeout(() => {
              onBlurWithoutSelect?.(text);
            }, 150);
          }}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full bg-transparent outline-none text-[length:calc(14px*var(--rd-fs))] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] placeholder:font-normal min-w-0"
        />

        {loading && (
          <Loader2 className="w-4 h-4 animate-spin text-[var(--maroon-800)] shrink-0" />
        )}

        {showGps && (
          <button
            type="button"
            onClick={onGpsClick}
            disabled={gpsLoading}
            title="Use current GPS location"
            className="w-7 h-7 rounded-[6px] bg-[var(--teal-100)] text-[var(--teal-700)] hover:brightness-95 flex items-center justify-center shrink-0 cursor-pointer"
          >
            {gpsLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Crosshair className="w-3.5 h-3.5" />
            )}
          </button>
        )}

        {text && (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear field"
            className="w-7 h-7 rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {open && items.length > 0 && (
        <div
          className="absolute left-0 right-0 mt-1 rd-card max-h-64 overflow-y-auto z-50 divide-y divide-[var(--border-soft)]"
          style={{ boxShadow: "var(--shadow-pop)" }}
        >
          {items.map((item, idx) => {
            const highlighted = idx === activeIdx;
            return mode === "train" ? (
              <button
                key={item.train_no}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => handlePick(item)}
                className={`w-full px-3 py-2.5 text-left transition flex items-center justify-between gap-2 cursor-pointer ${
                  highlighted ? "bg-[var(--maroon-100)]" : "hover:bg-[var(--maroon-100)]/60"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[length:calc(13px*var(--rd-fs))] font-bold text-[var(--text-primary)] truncate">
                    <span className="font-mono-num text-[var(--maroon-800)] mr-1.5">
                      {item.train_no}
                    </span>
                    {item.train_name}
                  </div>
                  <div className="text-[length:calc(11px*var(--rd-fs))] text-[var(--text-muted)] truncate">
                    {item.source_code} → {item.dest_code} • {item.category}
                  </div>
                </div>
                <span className="text-[length:calc(10px*var(--rd-fs))] font-bold px-1.5 py-0.5 rounded-[5px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] shrink-0">
                  {item.train_type || "EXP"}
                </span>
              </button>
            ) : (
              <button
                key={item.code}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => handlePick(item)}
                className={`w-full px-3 py-2.5 text-left transition flex items-center justify-between gap-2 cursor-pointer ${
                  highlighted ? "bg-[var(--maroon-100)]" : "hover:bg-[var(--maroon-100)]/60"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[length:calc(13px*var(--rd-fs))] font-bold text-[var(--text-primary)] truncate">
                    {item.name}
                  </div>
                  <div className="text-[length:calc(11px*var(--rd-fs))] text-[var(--text-muted)]">
                    {item.train_count ? `${item.train_count} trains` : "Railway Station"}
                  </div>
                </div>
                <span className="font-mono-num text-[length:calc(12px*var(--rd-fs))] font-extrabold px-2 py-0.5 rounded-[6px] bg-[var(--maroon-100)] text-[var(--maroon-800)] shrink-0">
                  {item.code}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}