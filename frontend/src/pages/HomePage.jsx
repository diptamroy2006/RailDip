import { useEffect, useState } from "react";
import {
  Armchair,
  Building2,
  CalendarClock,
  ClipboardList,
  Compass,
  MapPinned,
  Radio,
  Search,
  Ticket,
  X,
} from "lucide-react";
import journeyImg from "../assets/journey_planner.jpg";
import innerHeaderImg from "../assets/inner_header.jpg";
import pnrImg from "../assets/pnr_status.jpg";
import searchImg from "../assets/search_trains.jpg";
import trackImg from "../assets/track_your_train.jpg";
import AppHeader from "../components/AppHeader";
import ChartVacancyModal from "../components/ChartVacancyModal";
import { CoachModal, ScheduleModal } from "../components/Modals";
import { QuickLookupModal, StationMapModal } from "../components/OfferingModals";
import { getIstDateIso } from "../utils/format";
import { getTimeGreeting, t } from "../utils/i18n";
import { storage } from "../utils/storage";

export default function HomePage({
  lang,
  onNavigate,
  onOpenSidebar,
  onOpenLiveStation,
  onOpenRecentItem,
  onOpenTrack,
}) {
  const [recents, setRecents] = useState(() => storage.getCombinedRecents());
  const [offeringModal, setOfferingModal] = useState(null); // "live_station" | "coach" | "schedule" | "map" | null
  const [coachTrainNo, setCoachTrainNo] = useState("");
  const [scheduleTrainNo, setScheduleTrainNo] = useState("");

  useEffect(() => {
    setRecents(storage.getCombinedRecents());
  }, []);

  useEffect(() => {
    const onBack = (e) => {
      if (coachTrainNo) {
        e.preventDefault();
        setCoachTrainNo("");
      } else if (scheduleTrainNo) {
        e.preventDefault();
        setScheduleTrainNo("");
      } else if (offeringModal && offeringModal !== "chart_vacancy") {
        e.preventDefault();
        setOfferingModal(null);
      }
    };
    const onRecentsUpdated = () => setRecents(storage.getCombinedRecents());
    window.addEventListener("raildip:recents-updated", onRecentsUpdated);
    window.addEventListener("raildip:back", onBack);
    return () => {
      window.removeEventListener("raildip:recents-updated", onRecentsUpdated);
      window.removeEventListener("raildip:back", onBack);
    };
  }, [offeringModal, coachTrainNo, scheduleTrainNo]);

  const cards = [
    { id: "journey", title: t(lang, "journeyPlanner"), image: journeyImg },
    { id: "search", title: t(lang, "searchTrains"), image: searchImg },
    { id: "pnr", title: t(lang, "pnrStatus"), image: pnrImg },
    { id: "track", title: t(lang, "trackTrain"), image: trackImg },
  ];

  const offerings = [
    {
      id: "live_station",
      label: t(lang, "liveStation"),
      icon: Building2,
      bg: "var(--maroon-100)",
      color: "var(--maroon-800)",
      border: "var(--maroon-200)",
    },
    {
      id: "chart_vacancy",
      label: t(lang, "chartVacancy"),
      icon: ClipboardList,
      bg: "var(--teal-100)",
      color: "var(--teal-700)",
      border: "color-mix(in srgb, var(--teal-700) 24%, transparent)",
    },
    {
      id: "coach",
      label: t(lang, "coachPosition"),
      icon: Armchair,
      bg: "var(--gold-100)",
      color: "var(--gold-600)",
      border: "color-mix(in srgb, var(--gold-500) 35%, transparent)",
    },
    {
      id: "schedule",
      label: t(lang, "trainSchedule"),
      icon: CalendarClock,
      bg: "var(--emerald-100)",
      color: "var(--emerald-700)",
      border: "color-mix(in srgb, var(--emerald-700) 24%, transparent)",
    },
    {
      id: "map",
      label: t(lang, "stationMap"),
      icon: MapPinned,
      bg: "var(--plum-100)",
      color: "var(--plum-700)",
      border: "color-mix(in srgb, var(--plum-700) 24%, transparent)",
    },
  ];

  const handleDeleteRecent = (e, item) => {
    e.stopPropagation();
    if (item.kind === "journey") {
      storage.removeRecentJourney(item.data.fromCode, item.data.toCode);
    } else if (item.kind === "search") {
      storage.removeRecentSearch(item.data.key);
    } else if (item.kind === "pnr") {
      storage.removeRecentPnr(item.data.pnr);
    } else if (item.kind === "track") {
      storage.removeRecentTrack(item.data.trainNo);
    }
    setRecents(storage.getCombinedRecents());
  };

  const recentIcon = (kind) => {
    if (kind === "journey") return <Compass className="w-3.5 h-3.5 text-[var(--maroon-800)]" />;
    if (kind === "pnr") return <Ticket className="w-3.5 h-3.5 text-[var(--gold-600)]" />;
    if (kind === "track") return <Radio className="w-3.5 h-3.5 text-[var(--slate-700)]" />;
    return <Search className="w-3.5 h-3.5 text-[var(--teal-700)]" />;
  };

  return (
    <div className="flex-1 flex flex-col">
      <AppHeader isHome onOpenSidebar={onOpenSidebar} />

      <main className="flex-1 rd-container px-4 pt-5 pb-10 sm:pt-7">
        {/* Time-based Greeting with Blended Train Artwork */}
        <section className="relative overflow-hidden -mx-4 px-4 mb-4 sm:mb-6">
          <div className="relative min-h-[108px] sm:min-h-[140px] flex items-end pb-2 pt-2">
            <div className="absolute right-0 top-0 bottom-0 w-[64%] sm:w-[58%] pointer-events-none select-none overflow-hidden">
              <img
                src={innerHeaderImg}
                alt=""
                aria-hidden="true"
                className="w-full h-full object-cover object-right rd-hero-blend"
              />
            </div>
            <div className="relative z-10 max-w-[60%] sm:max-w-[54%]">
              <h1 className="text-[length:calc(26px*var(--rd-fs))] sm:text-[length:calc(32px*var(--rd-fs))] font-extrabold leading-[1.08] tracking-[-0.025em] text-[var(--maroon-900)] dark:text-[var(--text-primary)]">
                {getTimeGreeting(lang)}
              </h1>
              <p className="text-[length:calc(14px*var(--rd-fs))] sm:text-[length:calc(15.5px*var(--rd-fs))] font-medium text-[var(--text-secondary)] mt-1">
                {t(lang, "subtitle")}
              </p>
            </div>
          </div>
        </section>

        {/* Responsive Grid: Stacked on Mobile, Wide 2-Column Workspace on Desktop */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] gap-6 lg:gap-8 items-start">
          {/* 2x2 Illustrated Feature Cards (Titles Only) */}
          <section className="grid grid-cols-2 gap-3.5 sm:gap-5">
            {cards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => onNavigate(card.id)}
                className="rd-card group p-2 sm:p-2.5 text-center hover:border-[var(--maroon-800)] hover:-translate-y-0.5 transition-all duration-150 cursor-pointer flex flex-col"
              >
                <div className="w-full aspect-[16/10] rounded-[9px] overflow-hidden bg-[var(--bg-subtle)]">
                  <img
                    src={card.image}
                    alt={card.title}
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                </div>
                <div className="pt-2.5 pb-1 px-1 text-[length:calc(14.5px*var(--rd-fs))] sm:text-[length:calc(16px*var(--rd-fs))] font-extrabold tracking-[-0.01em] text-[var(--text-primary)] group-hover:text-[var(--maroon-800)] transition">
                  {card.title}
                </div>
              </button>
            ))}
          </section>

          {/* Right Column on Desktop / Stacked Below on Mobile */}
          <div className="space-y-6">
            {/* More Offerings (4 Quick Tools) */}
            <section className="space-y-3">
              <h2 className="text-[length:calc(16px*var(--rd-fs))] sm:text-[length:calc(17px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                {t(lang, "moreOfferings")}
              </h2>

              <div className="grid grid-cols-5 lg:grid-cols-2 gap-1.5 sm:gap-2.5">
                {offerings.map((item, idx) => {
                  const Icon = item.icon;
                  const isLastDesktop = idx === offerings.length - 1;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setOfferingModal(item.id)}
                      className={`rounded-[11px] px-1 py-2.5 sm:p-2.5 flex flex-col lg:flex-row items-center lg:justify-start justify-center gap-1.5 lg:gap-3 text-center lg:text-left border transition hover:brightness-95 active:scale-[0.97] cursor-pointer ${
                        isLastDesktop ? "lg:col-span-2" : ""
                      }`}
                      style={{
                        background: item.bg,
                        borderColor: item.border,
                      }}
                    >
                      <Icon
                        className="w-5 h-5 shrink-0"
                        style={{ color: item.color }}
                      />
                      <span className="text-[length:calc(10px*var(--rd-fs))] sm:text-[length:calc(11.5px*var(--rd-fs))] lg:text-[length:calc(13px*var(--rd-fs))] font-bold leading-[1.15] text-[var(--text-primary)]">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Combined Recent Searches (All 4 Cards) with Individual Delete X */}
            <section className="space-y-3">
              <h2 className="text-[length:calc(16px*var(--rd-fs))] sm:text-[length:calc(17px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                {t(lang, "recentSearches")}
              </h2>

              {recents.length === 0 ? (
                <div className="rd-subcard px-4 py-5 text-[length:calc(12.5px*var(--rd-fs))] text-[var(--text-muted)] text-center">
                  {t(lang, "noRecent")}
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {recents.map((item) => (
                    <div
                      key={item.uid}
                      onClick={() => onOpenRecentItem(item)}
                      className="rd-card inline-flex items-center gap-2 pl-3 pr-1.5 py-2 hover:border-[var(--maroon-800)] transition cursor-pointer max-w-full"
                    >
                      <span className="shrink-0">{recentIcon(item.kind)}</span>
                      <span className="text-[length:calc(12.5px*var(--rd-fs))] font-bold text-[var(--text-primary)] truncate max-w-[190px]">
                        {item.label}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${item.label}`}
                        onClick={(e) => handleDeleteRecent(e, item)}
                        className="w-6 h-6 rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--crimson-100)] hover:text-[var(--crimson-700)] flex items-center justify-center shrink-0 cursor-pointer transition"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </main>

      {(offeringModal === "live_station" ||
        offeringModal === "coach" ||
        offeringModal === "schedule") && (
        <QuickLookupModal
          kind={offeringModal}
          onClose={() => setOfferingModal(null)}
          onPickStation={(st) => {
            setOfferingModal(null);
            onOpenLiveStation(st);
          }}
          onPickTrain={(tr) => {
            const kind = offeringModal;
            setOfferingModal(null);
            if (kind === "coach") setCoachTrainNo(tr.train_no);
            else setScheduleTrainNo(tr.train_no);
          }}
        />
      )}

      {offeringModal === "chart_vacancy" && (
        <ChartVacancyModal onClose={() => setOfferingModal(null)} />
      )}

      {offeringModal === "map" && (
        <StationMapModal
          onClose={() => setOfferingModal(null)}
          onOpenLiveStation={onOpenLiveStation}
        />
      )}

      {coachTrainNo && (
        <CoachModal trainNo={coachTrainNo} onClose={() => setCoachTrainNo("")} />
      )}

      {scheduleTrainNo && (
        <ScheduleModal
          trainNo={scheduleTrainNo}
          onClose={() => setScheduleTrainNo("")}
          onTrackLive={(tNo) =>
            onOpenTrack({
              trainNo: tNo,
              date: getIstDateIso(0),
              fallbackLastRun: true,
            })
          }
        />
      )}
    </div>
  );
}