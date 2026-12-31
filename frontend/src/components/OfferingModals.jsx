import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import {
  Building2,
  Crosshair,
  Loader2,
  MapPin,
  Navigation,
  Radio,
  Route,
  TrainFront,
  X,
} from "lucide-react";
import { api } from "../api";
import AutocompleteInput from "./AutocompleteInput";
import DateRow from "./DateRow";
import { getIstDateIso, openDirectionsUrl } from "../utils/format";

export function QuickLookupModal({ kind, onClose, onPickTrain, onPickStation }) {
  const isStation = kind === "live_station";
  const title =
    kind === "coach"
      ? "Coach Position"
      : kind === "schedule"
        ? "Train Schedule"
        : "Live Station";
  const subtitle = isStation
    ? "Search any station to open its live arrival & departure board"
    : kind === "coach"
      ? "Search a train to inspect its rake & seat layout"
      : "Search a train to open its full timetable & route";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-start justify-center pt-16 sm:pt-24 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[460px] rd-card overflow-visible"
        style={{ boxShadow: "var(--shadow-pop)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rd-header-shine px-4 py-3 rounded-t-[12px] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[length:calc(15px*var(--rd-fs))] font-bold">{title}</div>
            <div className="text-[length:calc(11.5px*var(--rd-fs))] text-white/80 truncate">{subtitle}</div>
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

        <div className="p-4 pb-6">
          <AutocompleteInput
            mode={isStation ? "station" : "train"}
            label={isStation ? "Station Name / Code" : "Train Number / Name"}
            placeholder={
              isStation
                ? "Type station name or code (e.g., PRR, HWH)"
                : "Type train number or name (e.g., 12828)"
            }
            icon={
              isStation ? (
                <Building2 className="w-4 h-4" />
              ) : (
                <TrainFront className="w-4 h-4" />
              )
            }
            onSelect={(item) => {
              if (isStation) onPickStation(item);
              else onPickTrain(item);
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function LiveStationModal({ station, onClose, onTrackTrain, onOpenSchedule }) {
  const [tab, setTab] = useState("live"); // "live" | "schedule"
  const [hours, setHours] = useState(2);
  const [date, setDate] = useState(getIstDateIso(0));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!station?.code) return;
    let active = true;
    setLoading(true);
    setErr("");

    const req =
      tab === "live"
        ? api.stationLive(station.code, hours)
        : api.stationSchedule(station.code, date || undefined);

    req
      .then((res) => {
        if (active) setData(res);
      })
      .catch((e) => {
        if (active) {
          setData(null);
          setErr(e.message || "Unable to fetch station board.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [station?.code, tab, hours, date]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[560px] max-h-[86dvh] rd-card flex flex-col overflow-hidden"
        style={{ boxShadow: "var(--shadow-pop)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rd-header-shine px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-[length:calc(15px*var(--rd-fs))] font-bold truncate">
              {station.name} ({station.code})
            </div>
            <div className="text-[length:calc(11.5px*var(--rd-fs))] text-white/80">
              {tab === "live" ? `Live arrivals & departures • Next ${hours} hrs` : "Station Timetable"}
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

        <div className="p-3 bg-[var(--bg-surface)] border-b border-[var(--border-soft)] space-y-2.5 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[8px] bg-[var(--bg-subtle)] border border-[var(--border-soft)]">
            <button
              type="button"
              onClick={() => setTab("live")}
              className={`py-1.5 rounded-[6px] text-[length:calc(12.5px*var(--rd-fs))] font-bold cursor-pointer ${
                tab === "live"
                  ? "bg-[var(--bg-surface)] text-[var(--teal-700)] shadow-sm"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              Live Arrivals / Deps
            </button>
            <button
              type="button"
              onClick={() => setTab("schedule")}
              className={`py-1.5 rounded-[6px] text-[length:calc(12.5px*var(--rd-fs))] font-bold cursor-pointer ${
                tab === "schedule"
                  ? "bg-[var(--bg-surface)] text-[var(--maroon-800)] shadow-sm"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              Full Schedule
            </button>
          </div>

          {tab === "live" ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[length:calc(11px*var(--rd-fs))] font-bold uppercase text-[var(--text-muted)] mr-1">
                Window:
              </span>
              {[2, 4, 8].map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setHours(h)}
                  className={`px-3 py-1 ${hours === h ? "rd-chip rd-chip-active" : "rd-chip"}`}
                >
                  Next {h} Hrs
                </button>
              ))}
            </div>
          ) : (
            <DateRow
              label=""
              value={date}
              onChange={(d) => setDate(d)}
              minOffset={0}
              maxOffset={60}
              quickButtons={["today", "tomorrow"]}
              clearable
            />
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
          {loading && (
            <div className="py-12 flex flex-col items-center gap-2 text-[var(--text-muted)]">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--maroon-800)]" />
              <span className="text-[length:calc(13px*var(--rd-fs))] font-semibold">Loading station trains...</span>
            </div>
          )}

          {!loading && err && (
            <div className="p-4 text-[length:calc(13px*var(--rd-fs))] font-semibold text-[var(--crimson-700)]">{err}</div>
          )}

          {!loading && data && (
            <>
              <div className="flex items-center justify-between text-[length:calc(12px*var(--rd-fs))] font-bold text-[var(--text-muted)]">
                <span>{data.count} Trains found</span>
                {tab === "live" && (
                  <span
                    className={`px-2 py-0.5 rounded-[5px] text-[length:calc(10.5px*var(--rd-fs))] ${
                      data.source === "ntes"
                        ? "bg-[var(--emerald-100)] text-[var(--emerald-700)]"
                        : "bg-[var(--amber-100)] text-[var(--amber-700)]"
                    }`}
                  >
                    {data.source === "ntes" ? "NTES Live" : "Timetable Fallback"}
                  </span>
                )}
              </div>

              {(data.trains || []).length === 0 && (
                <div className="rd-subcard p-6 text-center text-[length:calc(13px*var(--rd-fs))] text-[var(--text-muted)]">
                  No trains found in this window. Try switching to Next 8 Hrs or Full Schedule.
                </div>
              )}

              {(data.trains || []).map((t) => (
                <div
                  key={`${t.train_no}-${t.std || t.dep_time}`}
                  className="rd-subcard p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[length:calc(13.5px*var(--rd-fs))] font-extrabold text-[var(--text-primary)] truncate">
                        <span className="font-mono-num text-[var(--maroon-800)] mr-1.5">
                          {t.train_no}
                        </span>
                        {t.train_name}
                      </div>
                      <div className="text-[length:calc(11px*var(--rd-fs))] font-semibold text-[var(--text-secondary)] truncate">
                        {t.source_name} → {t.dest_name}
                      </div>
                    </div>
                    {onOpenSchedule && (
                      <button
                        type="button"
                        title="View schedule"
                        onClick={() => onOpenSchedule(t.train_no)}
                        className="w-7 h-7 rounded-[6px] bg-[var(--maroon-100)] text-[var(--maroon-800)] flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Route className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-soft)]">
                    <div className="flex items-center gap-4 text-[length:calc(12px*var(--rd-fs))]">
                      <div>
                        <div className="text-[length:calc(10px*var(--rd-fs))] uppercase font-bold text-[var(--text-muted)]">
                          Arr
                        </div>
                        <div className="font-mono-num font-extrabold text-[var(--text-primary)]">
                          {tab === "live" ? t.eta || t.sta : t.arr_time}
                        </div>
                      </div>
                      <div>
                        <div className="text-[length:calc(10px*var(--rd-fs))] uppercase font-bold text-[var(--text-muted)]">
                          Dep
                        </div>
                        <div className="font-mono-num font-extrabold text-[var(--text-primary)]">
                          {tab === "live" ? t.etd || t.std : t.dep_time}
                        </div>
                      </div>
                      {t.platform && (
                        <span className="px-2 py-0.5 rounded-[5px] bg-[var(--slate-100)] text-[var(--slate-700)] font-mono-num text-[length:calc(11px*var(--rd-fs))] font-extrabold">
                          PF {t.platform}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onTrackTrain({
                          trainNo: t.train_no,
                          trainName: t.train_name,
                          date: getIstDateIso(0),
                          stationCode: station.code,
                          fallbackLastRun: true,
                        });
                      }}
                      className="rd-btn-primary px-3 py-1.5 text-[length:calc(11.5px*var(--rd-fs))] inline-flex items-center gap-1"
                    >
                      <Radio className="w-3 h-3" />
                      <span>Track</span>
                    </button>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function StationMapModal({ onClose, onOpenLiveStation }) {
  const [selected, setSelected] = useState(null);
  const [nearby, setNearby] = useState([]);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsErr, setGpsErr] = useState("");
  const mapElRef = useRef(null);
  const mapRef = useRef(null);

  const locateNearby = () => {
    if (!navigator.geolocation) {
      setGpsErr("GPS not supported in this browser.");
      return;
    }
    setGpsLoading(true);
    setGpsErr("");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await api.nearestStations(pos.coords.latitude, pos.coords.longitude, 5);
          const list = res.stations || [];
          setNearby(list);
          if (list[0]) setSelected(list[0]);
        } catch (e) {
          setGpsErr(e.message || "Unable to fetch nearby stations.");
        } finally {
          setGpsLoading(false);
        }
      },
      (err) => {
        setGpsErr(err.message || "Location permission denied.");
        setGpsLoading(false);
      },
      { enableHighAccuracy: false, timeout: 9000 }
    );
  };

  useEffect(() => {
    if (!mapElRef.current || !selected || selected.lat == null || selected.lng == null) return;
    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const map = L.map(mapElRef.current, { zoomControl: true }).setView(
      [selected.lat, selected.lng],
      14
    );
    mapRef.current = map;

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: "&copy; OpenStreetMap",
    }).addTo(map);

    L.circleMarker([selected.lat, selected.lng], {
      radius: 9,
      fillColor: "#7a1b2f",
      color: "#ffffff",
      weight: 2.5,
      fillOpacity: 1,
    })
      .addTo(map)
      .bindPopup(`<strong>${selected.name} (${selected.code})</strong>`)
      .openPopup();

    const tId = setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      clearTimeout(tId);
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, [selected?.code]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-start justify-center pt-12 sm:pt-16 px-3 sm:px-4 pb-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[540px] rd-card overflow-visible flex flex-col"
        style={{ boxShadow: "var(--shadow-pop)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rd-header-shine px-4 py-3 rounded-t-[12px] flex items-center justify-between gap-2">
          <div>
            <div className="text-[length:calc(15px*var(--rd-fs))] font-bold">Station Map</div>
            <div className="text-[length:calc(11.5px*var(--rd-fs))] text-white/80">
              Locate any railway station or find stations near you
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

        <div className="p-4 space-y-3">
          <AutocompleteInput
            mode="station"
            placeholder="Search station name or code..."
            value={selected}
            showGps
            gpsLoading={gpsLoading}
            onGpsClick={locateNearby}
            onSelect={(st) => setSelected(st)}
            onClear={() => setSelected(null)}
          />

          {gpsErr && (
            <div className="text-[length:calc(12px*var(--rd-fs))] font-semibold text-[var(--amber-700)]">{gpsErr}</div>
          )}

          {nearby.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {nearby.map((st) => (
                <button
                  key={st.code}
                  type="button"
                  onClick={() => setSelected(st)}
                  className={`px-2.5 py-1.5 shrink-0 ${
                    selected?.code === st.code ? "rd-chip rd-chip-active" : "rd-chip"
                  }`}
                >
                  {st.code} • {st.air_distance_km} km
                </button>
              ))}
            </div>
          )}

          {selected && selected.lat != null ? (
            <>
              <div
                ref={mapElRef}
                className="w-full h-[270px] rounded-[10px] overflow-hidden border border-[var(--border-soft)]"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openDirectionsUrl(selected.lat, selected.lng, selected.name)}
                  className="rd-btn-primary flex-1 py-2.5 text-[length:calc(13px*var(--rd-fs))] flex items-center justify-center gap-1.5"
                >
                  <Navigation className="w-4 h-4" />
                  <span>Directions</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenLiveStation(selected);
                  }}
                  className="rd-btn-secondary flex-1 py-2.5 text-[length:calc(13px*var(--rd-fs))] flex items-center justify-center gap-1.5"
                >
                  <Building2 className="w-4 h-4 text-[var(--teal-700)]" />
                  <span>Live Board</span>
                </button>
              </div>
            </>
          ) : (
            <div className="rd-subcard py-9 px-4 text-center space-y-2.5">
              <MapPin className="w-7 h-7 mx-auto text-[var(--maroon-800)] opacity-80" />
              <div className="text-[length:calc(13px*var(--rd-fs))] font-semibold text-[var(--text-secondary)]">
                Search a station above or tap GPS to view nearby stations on the map.
              </div>
              <button
                type="button"
                disabled={gpsLoading}
                onClick={locateNearby}
                className="rd-btn-secondary px-4 py-2 text-[length:calc(12.5px*var(--rd-fs))] inline-flex items-center gap-1.5"
              >
                {gpsLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Crosshair className="w-4 h-4 text-[var(--teal-700)]" />
                )}
                <span>Find Nearest Stations</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}