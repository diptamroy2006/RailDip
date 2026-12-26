import { useEffect, useState } from "react";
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
  const [nav, setNav] = useState(() => getInitialNavState());
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [liveStationModal, setLiveStationModal] = useState(null);
  const [quickScheduleTrain, setQuickScheduleTrain] = useState("");
  const [toast, setToast] = useState("");

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    storage.setTheme(theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", theme === "dark" ? "#7F1D32" : "#7A1B2F");
    }
  }, [theme]);

  useEffect(() => {
    storage.setLang(lang);
  }, [lang]);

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
        subview: "results",
        launchPreset: { ...item.data, _ts: Date.now() },
      });
      return;
    }
    if (item.kind === "search") {
      if (item.data.type === "train") {
        setQuickScheduleTrain(item.data.trainNo);
        return;
      }
      if (item.data.type === "station") {
        setLiveStationModal({
          code: item.data.stationCode,
          name: item.data.stationName,
        });
        return;
      }
      clearPageState("search_page");
      navigateTo("search", {
        subview: "results",
        launchPreset: { ...item.data, _ts: Date.now() },
      });
      return;
    }
    if (item.kind === "pnr") {
      clearPageState("pnr_page");
      navigateTo("pnr", { launchPreset: { pnr: item.data.pnr, _ts: Date.now() } });
      return;
    }
    if (item.kind === "track") {
      openTrackFromAnyCard({
        trainNo: item.data.trainNo,
        trainName: item.data.trainName,
        date: getIstDateIso(0),
        fallbackLastRun: true,
      });
    }
  };

  return (
    <div className="rd-shell">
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
          onBack={goBack}
          onToast={showToast}
        />
      )}

      <SidebarDrawer
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        theme={theme}
        onToggleTheme={() => setTheme((p) => (p === "dark" ? "light" : "dark"))}
        lang={lang}
        onChangeLang={setLang}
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
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-[8px] text-[12.5px] font-bold text-[#fffaf4]"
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