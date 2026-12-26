import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Globe,
  Headphones,
  HelpCircle,
  Info,
  Moon,
  Share2,
  Sun,
  X,
} from "lucide-react";
import logoImg from "../assets/logo.png";
import { LANGUAGES, getTimeGreeting, t } from "../utils/i18n";
import { shareText } from "../utils/format";

const FAQ_ITEMS = [
  {
    q: "How does Break Journey planning work?",
    a: "When no direct train fits your schedule, Journey Planner finds 1, 2, or 3-break connections with configurable minimum halt times (1 to 48 hours) and optional preferred junction stations.",
  },
  {
    q: "Why does Today's tracking sometimes show an earlier date?",
    a: "If a train does not operate on today's weekday, RailDip automatically shows its most recent actual journey instead of an empty timetable. Pick any future date to view the scheduled timetable.",
  },
  {
    q: "How do I view non-stopping stations between two stops?",
    a: "On the Track Your Train timeline, tap the intermediate connector between any two stops to expand the pass-through stations from NTES.",
  },
  {
    q: "Where is my search history stored?",
    a: "All recent routes, PNR cards, and tracked trains stay locally on your device. You can delete any individual entry anytime with the X button beside it.",
  },
];

function InfoDialog({ title, onClose, children }) {
  return (
    <div
      className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[460px] max-h-[84dvh] rd-card rounded-b-none sm:rounded-b-[12px] overflow-hidden flex flex-col"
        style={{ boxShadow: "var(--shadow-pop)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rd-header-shine px-4 py-3 flex items-center justify-between">
          <span className="text-[15px] font-bold">{title}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-[7px] bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto space-y-3 text-[13px] text-[var(--text-secondary)]">
          {children}
        </div>
      </div>
    </div>
  );
}

export default function SidebarDrawer({
  open,
  onClose,
  theme,
  onToggleTheme,
  lang,
  onChangeLang,
  onToast,
}) {
  const [modal, setModal] = useState(null); // "faqs" | "help" | "about" | null
  const [openFaq, setOpenFaq] = useState(0);

  if (!open && !modal) return null;

  const handleShare = async () => {
    const res = await shareText(
      "RailDip — Indian Railways Helper",
      "Check live train running status, PNR updates, and multi-break train routes on RailDip."
    );
    if (res === "copied") onToast?.("Share link copied to clipboard");
    onClose();
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex justify-end"
          onClick={onClose}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="w-[82%] max-w-[330px] h-full bg-[var(--bg-surface)] border-l border-[var(--border-soft)] flex flex-col overflow-hidden"
            style={{ boxShadow: "var(--shadow-pop)" }}
          >
            {/* Top Greeting Banner */}
            <div className="rd-header-shine px-5 pt-6 pb-5 relative">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close menu"
                className="absolute top-3.5 right-3.5 w-8 h-8 rounded-[7px] bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex flex-col items-center text-center pt-1">
                <div className="w-16 h-16 rounded-[14px] bg-white/14 border border-white/25 flex items-center justify-center mb-3 shadow-inner">
                  <img
                    src={logoImg}
                    alt="RailDip"
                    className="w-11 h-11 object-contain drop-shadow-[0_3px_8px_rgba(253,230,138,0.5)]"
                  />
                </div>
                <div className="text-[19px] font-extrabold tracking-[-0.01em] text-[#fffaf4]">
                  {getTimeGreeting(lang)}
                </div>
                <div className="text-[12px] text-white/75 mt-0.5 font-medium">
                  RailDip • Indian Railways Helper
                </div>
              </div>
            </div>

            {/* Menu Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {/* Theme Switch Row */}
              <div className="rd-subcard px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-[7px] bg-[var(--gold-100)] text-[var(--gold-600)] flex items-center justify-center">
                    {theme === "dark" ? (
                      <Moon className="w-4 h-4" />
                    ) : (
                      <Sun className="w-4 h-4" />
                    )}
                  </div>
                  <span className="text-[13.5px] font-bold text-[var(--text-primary)]">
                    {t(lang, "darkTheme")}
                  </span>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={theme === "dark"}
                  onClick={onToggleTheme}
                  className={`w-11 h-6 rounded-[6px] p-0.5 transition flex items-center cursor-pointer border ${
                    theme === "dark"
                      ? "bg-[var(--maroon-800)] border-[var(--maroon-900)] justify-end"
                      : "bg-[var(--bg-surface)] border-[var(--border-strong)] justify-start"
                  }`}
                >
                  <span className="w-4 h-4 rounded-[4px] bg-white shadow-sm block" />
                </button>
              </div>

              {/* Language Switcher */}
              <div className="rd-subcard p-3 space-y-2">
                <div className="flex items-center gap-2 text-[12px] font-bold text-[var(--text-secondary)]">
                  <Globe className="w-4 h-4 text-[var(--maroon-800)]" />
                  <span>{t(lang, "language")}</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {LANGUAGES.map((item) => (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => onChangeLang(item.code)}
                      className={`py-1.5 px-1 text-[12px] ${
                        lang === item.code ? "rd-chip rd-chip-active" : "rd-chip"
                      }`}
                    >
                      {item.native}
                    </button>
                  ))}
                </div>
              </div>

              <div className="h-px bg-[var(--border-soft)] my-1" />

              {/* Navigation Items */}
              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setModal("faqs");
                  }}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--maroon-100)] text-[var(--maroon-800)] flex items-center justify-center">
                      <HelpCircle className="w-4 h-4" />
                    </span>
                    <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                      {t(lang, "faqs")}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setModal("help");
                  }}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--teal-100)] text-[var(--teal-700)] flex items-center justify-center">
                      <Headphones className="w-4 h-4" />
                    </span>
                    <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                      {t(lang, "helpSupport")}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setModal("about");
                  }}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--slate-100)] text-[var(--slate-700)] flex items-center justify-center">
                      <Info className="w-4 h-4" />
                    </span>
                    <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                      {t(lang, "about")}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                <button
                  type="button"
                  onClick={handleShare}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--plum-100)] text-[var(--plum-700)] flex items-center justify-center">
                      <Share2 className="w-4 h-4" />
                    </span>
                    <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                      {t(lang, "shareApp")}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>
              </nav>
            </div>

            {/* Version Footer */}
            <div className="px-4 py-3 border-t border-[var(--border-soft)] text-center">
              <span className="font-mono-num text-[11.5px] font-semibold text-[var(--text-muted)]">
                RailDip v1.0.0
              </span>
            </div>
          </aside>
        </div>
      )}

      {modal === "faqs" && (
        <InfoDialog title={t(lang, "faqs")} onClose={() => setModal(null)}>
          {FAQ_ITEMS.map((item, i) => {
            const expanded = openFaq === i;
            return (
              <div
                key={i}
                className="border border-[var(--border-soft)] rounded-[9px] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(expanded ? -1 : i)}
                  className="w-full px-3.5 py-2.5 bg-[var(--bg-subtle)] flex items-center justify-between gap-2 text-left font-bold text-[var(--text-primary)] cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition ${expanded ? "rotate-180" : ""}`}
                  />
                </button>
                {expanded && (
                  <div className="px-3.5 py-2.5 bg-[var(--bg-surface)] leading-relaxed">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </InfoDialog>
      )}

      {modal === "help" && (
        <InfoDialog title={t(lang, "helpSupport")} onClose={() => setModal(null)}>
          <p className="leading-relaxed">
            Having trouble finding a train, live location, or PNR update? Here are quick checks:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Type at least 2 characters in station or train search and press Enter to pick the top result.</li>
            <li>For GPS nearest station on mobile, allow Location access when prompted over HTTPS.</li>
            <li>Live train and PNR feeds rely on Indian Railways NTES servers and may briefly slow down during peak maintenance hours (11:30 PM – 12:30 AM IST).</li>
          </ul>
          <div className="rd-subcard p-3 mt-2">
            <div className="text-[11px] font-bold uppercase text-[var(--text-muted)]">
              Railway Helplines (India)
            </div>
            <div className="font-mono-num text-[13px] font-bold text-[var(--text-primary)] mt-1">
              RailMadad / Enquiry: 139 • Security (RPF): 182
            </div>
          </div>
        </InfoDialog>
      )}

      {modal === "about" && (
        <InfoDialog title={t(lang, "about")} onClose={() => setModal(null)}>
          <div className="flex items-center gap-3 pb-2 border-b border-[var(--border-soft)]">
            <img src={logoImg} alt="RailDip" className="w-10 h-10 object-contain" />
            <div>
              <div className="text-[15px] font-extrabold text-[var(--text-primary)]">
                RailDip
              </div>
              <div className="text-[11.5px] font-mono-num text-[var(--text-muted)]">
                Version 1.0.0
              </div>
            </div>
          </div>
          <p className="leading-relaxed">
            RailDip is a fast, lightweight Indian Railways companion built for multi-break journey
            planning, direct train search, live station boards, PNR updates, and real-time train
            tracking with zero login required.
          </p>
          <p className="text-[12px] text-[var(--text-muted)]">
            Timetable and station data are indexed locally for instant search, paired with live NTES
            updates and OpenStreetMap routing.
          </p>
        </InfoDialog>
      )}
    </>
  );
}