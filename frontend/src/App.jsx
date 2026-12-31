import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { ScheduleModal } from "./components/Modals";
import { LiveStationModal } from "./components/OfferingModals";
import SidebarDrawer from "./components/SidebarDrawer";
import HomePage from "./pages/HomePage";
import JourneyPlannerPage from "./pages/JourneyPlannerPage";
import PnrStatusPage from "./pages/PnrStatusPage";
import SearchTrainsPage from "./pages/SearchTrainsPage";
import TrackTrainPage from "./pages/TrackTrainPage";
import { getIstDateIso } from "./utils/format";
import {
  clearPageState,
  getInitialNavState,
  pushNavHistory,
  replaceNavHistory,
  savePageState,
} from "./utils/session";
import { storage } from "./utils/storage";

const PAGE_SESSION_KEYS = {
  journey: "journey_page",
  search: "search_page",
  pnr: "pnr_page",
  track: "track_page",
};

export default function App() {
  const [theme, setTheme] = useState(() => storage.getTheme());
  const [lang, setLang] = useState(() => storage.getLang());
  const [fontScale, setFontScale] = useState(() => storage.getFontScale());
  const [nav, setNav] = useState(() => getInitialNavState());
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [liveStationModal, setLiveStationModal] = useState(null);
  const [quickScheduleTrain, setQuickScheduleTrain] = useState("");
  const [toast, setToast] = useState("");
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== "undefined" ? navigator.onLine : true));

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    storage.setTheme(theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", theme === "dark" ? "#7F1D32" : "#7A1B2F");
    }
    try {
      window.RailDipNative?.setDarkMode?.(theme === "dark");
    } catch {}
  }, [theme]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    window.__raildipCloseOverlay = () => {
      const ev = new CustomEvent("raildip:back", { cancelable: true });
      window.dispatchEvent(ev);
      if (ev.defaultPrevented) return true;
      if (quickScheduleTrain) {
        setQuickScheduleTrain("");
        return true;
      }
      if (liveStationModal) {
        setLiveStationModal(null);
        return true;
      }
      if (sidebarOpen) {
        setSidebarOpen(false);
        return true;
      }
      return false;
    };
    return () => {
      delete window.__raildipCloseOverlay;
    };
  }, [sidebarOpen, liveStationModal, quickScheduleTrain]);

  useEffect(() => {
    storage.setLang(lang);
  }, [lang]);

  useEffect(() => {
    document.documentElement.style.setProperty("--rd-fs", String(fontScale));
    storage.setFontScale(fontScale);
  }, [fontScale]);

  useEffect(() => {
    replaceNavHistory(nav);
    const onPopState = (e) => {
      setSidebarOpen(false);
      setLiveStationModal(null);
      if (e.state && e.state.page) {
        setNav(e.state);
        savePageState("nav", e.state);
      } else {
        const homeNav = {
          page: "home",
          subview: "input",
          trackParams: null,
          launchPreset: null,
        };
        setNav(homeNav);
        savePageState("nav", homeNav);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? "" : curr));
    }, 2600);
  };

  // Fresh open from Homepage clears previous form inputs; history stays in localStorage
  const navigateFreshFromHome = (nextPage) => {
    const key = PAGE_SESSION_KEYS[nextPage];
    if (key) clearPageState(key);
    const nextNav = {
      page: nextPage,
      subview: "input",
      trackParams: null,
      launchPreset: null,
      _freshTs: Date.now(),
    };
    setNav(nextNav);
    pushNavHistory(nextNav);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const navigateTo = (nextPage, extra = {}) => {
    const nextNav = {
      page: nextPage,
      subview: extra.subview || "input",
      trackParams: nextPage === "track" ? extra.trackParams || null : null,
      launchPreset: extra.launchPreset || null,
    };
    setNav(nextNav);
    pushNavHistory(nextNav);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  // Push subview transitions (e.g., input -> results / live) onto browser history
  const handleSubviewChange = (nextSubview) => {
    setNav((prev) => {
      if (prev.subview === nextSubview) return prev;
      const nextNav = {
        ...prev,
        subview: nextSubview,
        trackParams: nextSubview === "input" ? null : prev.trackParams,
        launchPreset: null,
      };
      pushNavHistory(nextNav);
      return nextNav;
    });
  };

  const goBack = () => {
    if (window.history.length > 1 && nav.page !== "home") {
      window.history.back();
    } else {
      navigateTo("home");
    }
  };

  const openTrackFromAnyCard = (params) => {
    clearPageState("track_page");
    navigateTo("track", {
      subview: "live",
      trackParams: { ...params, _ts: Date.now() },
    });
  };

  const handleOpenRecentFromHome = (item) => {
    if (item.kind === "journey") {
      clearPageState("journey_page");
      navigateTo("journey", {
        subview: "input",
        launchPreset: { ...item.data, _ts: Date.now() },
      });
      return;
    }
    if (item.kind === "search") {
      clearPageState("search_page");
      navigateTo("search", {
        subview: "input",
        launchPreset: { ...item.data, _ts: Date.now() },
      });
      return;
    }
    if (item.kind === "pnr") {
      clearPageState("pnr_page");
      navigateTo("pnr", {
        subview: "input",
        launchPreset: { pnr: item.data.pnr, _ts: Date.now() },
      });
      return;
    }
    if (item.kind === "track") {
      clearPageState("track_page");
      navigateTo("track", {
        subview: "input",
        launchPreset: { ...item.data, _ts: Date.now() },
      });
    }
  };

  return (
    <div className="rd-shell">
      {!isOnline && (
        <div className="bg-[var(--amber-100)] text-[var(--amber-700)] px-3 py-1.5 text-[length:calc(11.5px*var(--rd-fs))] font-bold flex items-center justify-center gap-1.5 border-b border-[var(--border-soft)]">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Offline mode — timetables & routes work, live updates paused</span>
        </div>
      )}
      <div key={nav.page} className={`${nav.page === "home" ? "rd-page-home" : "rd-page-enter"} flex-1 flex flex-col`}>
      {nav.page === "home" && (
        <HomePage
          lang={lang}
          onNavigate={navigateFreshFromHome}
          onOpenSidebar={() => setSidebarOpen(true)}
          onOpenLiveStation={(st) => setLiveStationModal(st)}
          onOpenRecentItem={handleOpenRecentFromHome}
          onOpenTrack={openTrackFromAnyCard}
        />
      )}

      {nav.page === "journey" && (
        <JourneyPlannerPage
          key={nav._freshTs || "journey"}
          lang={lang}
          activeSubview={nav.subview}
          onSubviewChange={handleSubviewChange}
          launchPreset={nav.launchPreset}
          onBack={goBack}
          onOpenTrack={openTrackFromAnyCard}
          onToast={showToast}
        />
      )}

      {nav.page === "search" && (
        <SearchTrainsPage
          key={nav._freshTs || "search"}
          lang={lang}
          activeSubview={nav.subview}
          onSubviewChange={handleSubviewChange}
          launchPreset={nav.launchPreset}
          onBack={goBack}
          onOpenTrack={openTrackFromAnyCard}
          onToast={showToast}
        />
      )}

      {nav.page === "pnr" && (
        <PnrStatusPage
          key={nav._freshTs || "pnr"}
          lang={lang}
          launchPreset={nav.launchPreset}
          onBack={goBack}
          onOpenTrack={openTrackFromAnyCard}
          onToast={showToast}
        />
      )}

      {nav.page === "track" && (
        <TrackTrainPage
          key={nav.trackParams?._ts || nav._freshTs || "track"}
          lang={lang}
          activeSubview={nav.subview}
          onSubviewChange={handleSubviewChange}
          initialParams={nav.trackParams}
          launchPreset={nav.launchPreset}
          onBack={goBack}
          onToast={showToast}
        />
      )}

      </div>

      <SidebarDrawer
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        theme={theme}
        onToggleTheme={() => setTheme((p) => (p === "dark" ? "light" : "dark"))}
        lang={lang}
        onChangeLang={setLang}
        fontScale={fontScale}
        onChangeFontScale={setFontScale}
        onOpenRecentItem={handleOpenRecentFromHome}
        onToast={showToast}
      />

      {liveStationModal && (
        <LiveStationModal
          station={liveStationModal}
          onClose={() => setLiveStationModal(null)}
          onTrackTrain={openTrackFromAnyCard}
          onOpenSchedule={(tNo) => setQuickScheduleTrain(tNo)}
        />
      )}

      {quickScheduleTrain && (
        <ScheduleModal
          trainNo={quickScheduleTrain}
          onClose={() => setQuickScheduleTrain("")}
          onTrackLive={(tNo) =>
            openTrackFromAnyCard({
              trainNo: tNo,
              date: getIstDateIso(0),
              fallbackLastRun: true,
            })
          }
        />
      )}

      {toast && (
        <div
          className="rd-toast-pop fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-[8px] text-[length:calc(12.5px*var(--rd-fs))] font-bold text-[#fffaf4]"
          style={{
            background: "rgba(38, 20, 24, 0.94)",
            boxShadow: "var(--shadow-pop)",
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}