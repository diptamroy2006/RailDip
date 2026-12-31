import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ClipboardList,
  Loader2,
  MapPin,
  Search,
  TrainFront,
  X,
} from "lucide-react";
import { api } from "../api";
import { getIstDateIso } from "../utils/format";
import AutocompleteInput from "./AutocompleteInput";
import DateRow from "./DateRow";

const BERTH_LABELS = {
  LB: "Lower",
  MB: "Middle",
  UB: "Upper",
  SL: "Side Lower",
  SU: "Side Upper",
  SM: "Side Middle",
  WS: "Window",
  NC: "No Choice",
  CB: "Cabin",
  CP: "Coupe",
};

export default function ChartVacancyModal({ onClose }) {
  const [selectedTrain, setSelectedTrain] = useState(null);
  const [stops, setStops] = useState([]);
  const [stopsLoading, setStopsLoading] = useState(false);
  const [boardingStation, setBoardingStation] = useState("");
  const [date, setDate] = useState(() => getIstDateIso(0));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [selectedClass, setSelectedClass] = useState("ALL");

  useEffect(() => {
    const onBack = (e) => {
      e.preventDefault();
      onClose();
    };
    window.addEventListener("raildip:back", onBack);
    return () => window.removeEventListener("raildip:back", onBack);
  }, [onClose]);

  const loadStops = async (trainObj) => {
    if (!trainObj?.train_no) {
      setStops([]);
      setBoardingStation("");
      return;
    }
    setStopsLoading(true);
    try {
      const sched = await api.trainSchedule(trainObj.train_no);
      const list = sched?.stops || [];
      setStops(list);
      setBoardingStation(list[0]?.code || "");
    } catch {
      setStops([]);
      setBoardingStation("");
    } finally {
      setStopsLoading(false);
    }
  };

  const handleCheck = async () => {
    setError("");
    if (!selectedTrain?.train_no) {
      setError("Select a train first.");
      return;
    }
    const cleanStation = boardingStation.trim().toUpperCase();
    if (!cleanStation) {
      setError("Select or enter a boarding station code.");
      return;
    }

    setLoading(true);
    setResult(null);
    setSelectedClass("ALL");
    try {
      const res = await api.chartVacancy({
        train: selectedTrain.train_no,
        station: cleanStation,
        date,
      });
      setResult(res);
    } catch (err) {
      setError(err?.message || "Unable to fetch chart vacancy.");
    } finally {
      setLoading(false);
    }
  };

  const filteredBerths = useMemo(() => {
    if (!result?.berths) return [];
    if (selectedClass === "ALL") return result.berths;
    return result.berths.filter((b) => b.class_code === selectedClass);
  }, [result, selectedClass]);

  return (
    <div
      className="rd-backdrop-in fixed inset-0 z-[55] bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="rd-sheet-up w-full max-w-[540px] max-h-[88dvh] rd-card rounded-b-none sm:rounded-b-[12px] overflow-hidden flex flex-col"
        style={{ boxShadow: "var(--shadow-pop)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="rd-header-shine px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ClipboardList className="w-4 h-4 shrink-0" />
            <div className="min-w-0">
              <div className="text-[length:calc(15px*var(--rd-fs))] font-bold leading-tight">Chart Vacancy</div>
              <div className="text-[length:calc(11px*var(--rd-fs))] text-white/80 truncate">
                Live vacant berths after reservation chart preparation
              </div>
            </div>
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

        {/* Body */}
        <div className="p-4 overflow-y-auto overscroll-contain space-y-3.5">
          <div
            className="space-y-3"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.defaultPrevented) handleCheck();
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
                setResult(null);
                setError("");
                loadStops(tr);
              }}
              onClear={() => {
                setSelectedTrain(null);
                setStops([]);
                setBoardingStation("");
                setResult(null);
              }}
            />

            <div>
              <label className="block text-[length:calc(11px*var(--rd-fs))] font-bold uppercase tracking-[0.06em] text-[var(--text-muted)] mb-1">
                Boarding Station
              </label>
              <div className="rd-input-box px-2.5 py-2.5 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[var(--maroon-800)] shrink-0" />
                {stopsLoading ? (
                  <span className="text-[length:calc(13px*var(--rd-fs))] text-[var(--text-muted)] inline-flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Loading route stations...
                  </span>
                ) : stops.length > 0 ? (
                  <select
                    value={boardingStation}
                    onChange={(e) => {
                      setBoardingStation(e.target.value);
                      setError("");
                    }}
                    className="w-full bg-transparent outline-none text-[length:calc(13.5px*var(--rd-fs))] font-bold text-[var(--text-primary)] cursor-pointer"
                  >
                    {stops.map((st) => (
                      <option key={st.seq} value={st.code}>
                        {st.code} - {st.name} (Day {st.day})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    maxLength={10}
                    value={boardingStation}
                    onChange={(e) => setBoardingStation(e.target.value.toUpperCase())}
                    placeholder="Select a train or type code (e.g., HWH)"
                    className="w-full bg-transparent outline-none text-[length:calc(13.5px*var(--rd-fs))] font-bold text-[var(--text-primary)] uppercase"
                  />
                )}
              </div>
            </div>

            <DateRow
              label="Journey Date"
              value={date}
              onChange={(d) => setDate(d || getIstDateIso(0))}
              minOffset={-2}
              maxOffset={2}
              quickButtons={["today", "yesterday"]}
            />

            {error && (
              <div className="px-3 py-2 rounded-[7px] bg-[var(--crimson-100)] text-[var(--crimson-700)] text-[length:calc(12px*var(--rd-fs))] font-semibold flex items-start gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={handleCheck}
              className="rd-btn-primary w-full py-2.5 text-[length:calc(13.5px*var(--rd-fs))] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Fetching Reservation Chart...</span>
                </>
              ) : (
                <>
                  <Search className="w-4 h-4" />
                  <span>Check Vacant Berths</span>
                </>
              )}
            </button>
          </div>

          {result && (
            <div className="space-y-3 pt-1 border-t border-[var(--border-soft)]">
              {/* Summary Card */}
              <div className="rd-subcard p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[length:calc(13.5px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] truncate">
                    {result.train_no} - {result.train_name || selectedTrain?.train_name || ""}
                  </div>
                  <span className="px-2 py-0.5 rounded-[6px] bg-[var(--emerald-100)] text-[var(--emerald-700)] font-mono-num text-[length:calc(11.5px*var(--rd-fs))] font-extrabold shrink-0">
                    {result.total_vacant} Vacant
                  </span>
                </div>
                <div className="text-[length:calc(11.5px*var(--rd-fs))] text-[var(--text-secondary)] flex flex-wrap gap-x-3 gap-y-0.5">
                  <span>
                    Route: <strong className="font-mono-num">{result.from} → {result.to}</strong>
                  </span>
                  <span>
                    Boarding: <strong className="font-mono-num">{result.boarding_station}</strong>
                  </span>
                  {result.remote_station && (
                    <span>
                      Charting: <strong className="font-mono-num">{result.remote_station}</strong>
                    </span>
                  )}
                </div>
                {(result.chart_one_date || result.chart_two_date) && (
                  <div className="text-[length:calc(11px*var(--rd-fs))] text-[var(--text-muted)]">
                    {result.chart_two_date
                      ? `2nd Chart: ${result.chart_two_date}`
                      : `1st Chart: ${result.chart_one_date}`}
                  </div>
                )}
              </div>

              {/* Class Filter Chips */}
              {result.classes?.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedClass("ALL")}
                    className={`px-2.5 py-1 text-[length:calc(11.5px*var(--rd-fs))] font-bold ${
                      selectedClass === "ALL" ? "rd-chip rd-chip-active" : "rd-chip"
                    }`}
                  >
                    All ({result.total_vacant})
                  </button>
                  {result.classes.map((cls) => (
                    <button
                      key={cls.class_code}
                      type="button"
                      onClick={() => setSelectedClass(cls.class_code)}
                      className={`px-2.5 py-1 text-[length:calc(11.5px*var(--rd-fs))] font-bold ${
                        selectedClass === cls.class_code ? "rd-chip rd-chip-active" : "rd-chip"
                      }`}
                    >
                      {cls.class_code} ({cls.vacant_count})
                    </button>
                  ))}
                </div>
              )}

              {/* Vacant Berths Table */}
              {filteredBerths.length === 0 ? (
                <div className="rd-subcard px-4 py-5 text-center text-[length:calc(12.5px*var(--rd-fs))] text-[var(--text-muted)]">
                  No vacant berths reported in{" "}
                  {selectedClass === "ALL" ? "this chart" : `class ${selectedClass}`}.
                </div>
              ) : (
                <div className="border border-[var(--border-soft)] rounded-[9px] overflow-hidden">
                  <table className="w-full text-left border-collapse text-[length:calc(12px*var(--rd-fs))]">
                    <thead>
                      <tr className="bg-[var(--bg-subtle)] text-[length:calc(10.5px*var(--rd-fs))] uppercase text-[var(--text-muted)] border-b border-[var(--border-soft)]">
                        <th className="py-2 px-2.5 font-bold">Coach</th>
                        <th className="py-2 px-2 font-bold">Berth</th>
                        <th className="py-2 px-2 font-bold">Type</th>
                        <th className="py-2 px-2.5 font-bold text-right">Vacant Between</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-soft)]">
                      {filteredBerths.map((b, idx) => (
                        <tr key={`${b.coach}-${b.berth_no}-${b.from_station}-${idx}`}>
                          <td className="py-2 px-2.5 font-mono-num font-extrabold text-[var(--maroon-800)]">
                            {b.coach}
                            <span className="ml-1 text-[length:calc(10px*var(--rd-fs))] font-bold text-[var(--text-muted)]">
                              {b.class_code}
                            </span>
                          </td>
                          <td className="py-2 px-2 font-mono-num font-bold text-[var(--text-primary)]">
                            #{b.berth_no}
                          </td>
                          <td className="py-2 px-2 text-[var(--text-secondary)]">
                            <span className="font-mono-num font-bold">{b.berth_code || "--"}</span>
                            {BERTH_LABELS[b.berth_code] && (
                              <span className="text-[length:calc(10.5px*var(--rd-fs))] text-[var(--text-muted)] ml-1">
                                ({BERTH_LABELS[b.berth_code]})
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono-num font-bold text-[var(--emerald-700)]">
                            {b.from_station || result.boarding_station} → {b.to_station || result.to}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Coach Composition Strip */}
              {result.coaches?.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[length:calc(11px*var(--rd-fs))] font-bold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                    Charted Coaches ({result.coaches.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {result.coaches.map((c, i) => (
                      <span
                        key={`${c.coach}-${i}`}
                        className="px-2 py-0.5 rounded-[5px] bg-[var(--bg-subtle)] border border-[var(--border-soft)] font-mono-num text-[length:calc(11px*var(--rd-fs))] font-bold text-[var(--text-primary)]"
                      >
                        {c.coach}
                        {c.class_code ? `·${c.class_code}` : ""}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
