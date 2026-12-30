import { useEffect, useRef, useState } from "react";
import {
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Globe,
  Headphones,
  HelpCircle,
  ImagePlus,
  Info,
  Loader2,
  Mail,
  MessageSquare,
  Moon,
  RefreshCw,
  Send,
  Share2,
  Sun,
  X,
} from "lucide-react";
import logoImg from "../assets/logo.png";
import {
  ALLOWED_DOWNLOAD_PREFIX,
  LATEST_RELEASE_API,
  LATEST_RELEASE_PAGE,
  SUPPORT_EMAIL,
  SUPPORT_SCRIPT_TOKEN,
  SUPPORT_SCRIPT_URL,
  compareVersions,
  getAppVersion,
  isAndroidApp,
  openSafeExternalUrl,
} from "../utils/appInfo";
import { shareText } from "../utils/format";
import { LANGUAGES, getTimeGreeting, t } from "../utils/i18n";

const MAX_ISSUE_FILES = 5;
const MAX_TOTAL_BYTES = 5 * 1024 * 1024; // Strictly under 5 MB
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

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
    a: "All recent routes, PNR cards, and tracked trains stay locally on your device. PNR records on Android are encrypted using Android Keystore, and you can delete any entry anytime with the X button beside it.",
  },
];

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || "").trim()) && email.length <= 120;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

function formatMb(bytes) {
  return (bytes / (1024 * 1024)).toFixed(2);
}

function InfoDialog({ title, onClose, children }) {
  return (
    <div
      className="rd-backdrop-in fixed inset-0 z-[60] bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="rd-sheet-up w-full max-w-[460px] max-h-[86dvh] rd-card rounded-b-none sm:rounded-b-[12px] overflow-hidden flex flex-col"
        style={{ boxShadow: "var(--shadow-pop)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rd-header-shine px-4 py-3 flex items-center justify-between shrink-0">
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
        <div className="p-4 overflow-y-auto overscroll-contain space-y-3 text-[13px] text-[var(--text-secondary)]">
          {children}
        </div>
      </div>
    </div>
  );
}

function SupportForm({ mode, appVersion, onClose, onToast }) {
  const isIssue = mode === "issue";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState([]);
  const [formError, setFormError] = useState("");
  const [sending, setSending] = useState(false);
  const fileInputRef = useRef(null);

  const totalBytes = files.reduce((acc, f) => acc + (f.size || 0), 0);

  const handleFilePick = (e) => {
    setFormError("");
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    if (!picked.length) return;

    const next = [...files];
    let runningBytes = totalBytes;

    for (const file of picked) {
      if (next.length >= MAX_ISSUE_FILES) {
        setFormError(`Maximum ${MAX_ISSUE_FILES} screenshots allowed.`);
        break;
      }
      if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        setFormError("Only PNG, JPEG, and WEBP screenshots are allowed.");
        continue;
      }
      if (runningBytes + file.size >= MAX_TOTAL_BYTES) {
        setFormError("Total screenshot size must be under 5 MB.");
        continue;
      }
      runningBytes += file.size;
      next.push(file);
    }
    setFiles(next);
  };

  const removeFile = (idx) => {
    setFormError("");
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError("");

    const cleanEmail = email.trim();
    const cleanMsg = message.trim();

    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      setFormError("Please enter a valid email address.");
      return;
    }
    if (cleanMsg.length < 5) {
      setFormError(
        isIssue
          ? "Please describe the issue (at least 5 characters)."
          : "Please write your feedback (at least 5 characters)."
      );
      return;
    }
    if (isIssue && (files.length > MAX_ISSUE_FILES || totalBytes >= MAX_TOTAL_BYTES)) {
      setFormError("Screenshots must be at most 5 images and under 5 MB total.");
      return;
    }

    if (!SUPPORT_SCRIPT_URL || !SUPPORT_SCRIPT_TOKEN) {
      setFormError(
        `Support bridge is not connected yet. You can email us directly at ${SUPPORT_EMAIL}.`
      );
      return;
    }

    setSending(true);
    try {
      const encodedFiles = [];
      if (isIssue) {
        for (const f of files) {
          const base64 = await fileToBase64(f);
          encodedFiles.push({
            name: f.name,
            mime: f.type,
            base64,
          });
        }
      }

      const payload = {
        token: SUPPORT_SCRIPT_TOKEN,
        type: isIssue ? "issue" : "feedback",
        name: name.trim(),
        email: cleanEmail,
        message: cleanMsg,
        appVersion: `v${appVersion}`,
        platform: isAndroidApp() ? "Android" : "Desktop/Web",
        files: encodedFiles,
      };

      const res = await fetch(SUPPORT_SCRIPT_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
      });

      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }

      if (!res.ok || (data && data.ok === false)) {
        throw new Error((data && data.error) || "Unable to send right now. Please try again.");
      }

      onToast?.(isIssue ? "Issue report sent to RailDip Support" : "Thank you! Feedback sent");
      onClose();
    } catch (err) {
      setFormError(err?.message || "Failed to send. Please check your internet connection.");
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div>
        <label className="block text-[11.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">
          Name (Optional)
        </label>
        <input
          type="text"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          className="rd-input-box w-full px-3 py-2 text-[13.5px] text-[var(--text-primary)] outline-none"
        />
      </div>

      <div>
        <label className="block text-[11.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">
          Email ID <span className="text-[var(--crimson-700)]">*</span>
        </label>
        <input
          type="email"
          required
          maxLength={120}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="rd-input-box w-full px-3 py-2 text-[13.5px] text-[var(--text-primary)] outline-none"
        />
      </div>

      <div>
        <label className="block text-[11.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">
          {isIssue ? "Describe the Issue" : "Your Feedback"}{" "}
          <span className="text-[var(--crimson-700)]">*</span>
        </label>
        <textarea
          required
          rows={4}
          maxLength={3000}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={
            isIssue
              ? "Tell us what happened, train/station involved, and steps to reproduce..."
              : "Share suggestions, feature requests, or what you like about RailDip..."
          }
          className="rd-input-box w-full px-3 py-2 text-[13.5px] text-[var(--text-primary)] outline-none resize-y"
        />
      </div>

      {isIssue && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-muted)]">
              Screenshots (Optional, max 5 • under 5 MB)
            </label>
            <span className="font-mono-num text-[11px] font-bold text-[var(--text-muted)]">
              {files.length}/{MAX_ISSUE_FILES} • {formatMb(totalBytes)}/5.00 MB
            </span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            onChange={handleFilePick}
            className="hidden"
          />

          <button
            type="button"
            disabled={files.length >= MAX_ISSUE_FILES || sending}
            onClick={() => fileInputRef.current?.click()}
            className="rd-btn-secondary w-full py-2 text-[12.5px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <ImagePlus className="w-4 h-4 text-[var(--maroon-800)]" />
            <span>Upload Screenshots</span>
          </button>

          {files.length > 0 && (
            <div className="space-y-1.5">
              {files.map((f, idx) => (
                <div
                  key={`${f.name}-${idx}`}
                  className="rd-subcard px-2.5 py-1.5 flex items-center justify-between gap-2 text-[12px]"
                >
                  <span className="truncate font-semibold text-[var(--text-primary)]">
                    {f.name}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                      {formatMb(f.size)} MB
                    </span>
                    <button
                      type="button"
                      onClick={() => removeFile(idx)}
                      aria-label={`Remove ${f.name}`}
                      className="w-6 h-6 rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--crimson-100)] hover:text-[var(--crimson-700)] flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {formError && (
        <div className="px-3 py-2 rounded-[7px] bg-[var(--crimson-100)] text-[var(--crimson-700)] text-[12px] font-semibold">
          {formError}
        </div>
      )}

      <p className="text-[11px] text-[var(--text-muted)] leading-snug">
        Your email{isIssue ? " and screenshots are" : " is"} sent directly to RailDip Support and
        used solely to respond to your request.
      </p>

      <button
        type="submit"
        disabled={sending}
        className="rd-btn-primary w-full py-2.5 text-[13.5px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
      >
        {sending ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Sending...</span>
          </>
        ) : (
          <>
            <Send className="w-4 h-4" />
            <span>Send</span>
          </>
        )}
      </button>
    </form>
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
  const [modal, setModal] = useState(null); // "faqs" | "help" | "terms" | "about" | "update" | "issue" | "feedback" | null
  const [openFaq, setOpenFaq] = useState(0);
  const [updateState, setUpdateState] = useState({ status: "idle" });

  const appVersion = getAppVersion();

  useEffect(() => {
    const onBack = (e) => {
      if (modal) {
        e.preventDefault();
        setModal(null);
      }
    };
    window.addEventListener("raildip:back", onBack);
    return () => window.removeEventListener("raildip:back", onBack);
  }, [modal]);

  if (!open && !modal) return null;

  const handleShare = async () => {
    onClose();
    if (window.RailDipNative?.shareApk) {
      window.RailDipNative.shareApk();
      return;
    }
    const res = await shareText(
      "RailDip — Indian Railways Helper",
      `Download RailDip (Indian Railways live tracker, PNR & multi-break planner): ${LATEST_RELEASE_PAGE}`
    );
    if (res === "copied") onToast?.("Download link copied to clipboard");
  };

  const handleCheckUpdates = async () => {
    onClose();
    setModal("update");
    setUpdateState({ status: "checking" });

    try {
      const res = await fetch(LATEST_RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" },
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error("Could not reach GitHub Releases right now.");
      }
      const release = await res.json();
      const latestVer = String(release?.tag_name || "").replace(/^v/i, "");
      if (!latestVer) {
        throw new Error("No published release version found yet.");
      }

      const apkAsset = (release.assets || []).find(
        (a) =>
          typeof a?.browser_download_url === "string" &&
          a.browser_download_url.startsWith(ALLOWED_DOWNLOAD_PREFIX) &&
          a.name?.toLowerCase().endsWith(".apk")
      );
      const downloadUrl = apkAsset ? apkAsset.browser_download_url : LATEST_RELEASE_PAGE;
      const isNewer = compareVersions(latestVer, appVersion) > 0;

      setUpdateState({
        status: isNewer ? "available" : "uptodate",
        latestVer,
        downloadUrl,
        notes: release.body || "",
      });
    } catch (err) {
      setUpdateState({
        status: "error",
        error: err?.message || "Unable to check for updates. Check your internet connection.",
      });
    }
  };

  const handleCopySupportEmail = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(SUPPORT_EMAIL);
        onToast?.("Support email copied");
        return;
      }
    } catch {}
    onToast?.(SUPPORT_EMAIL);
  };

  return (
    <>
      {open && (
        <div
          className="rd-backdrop-in fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex justify-end"
          onClick={onClose}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="rd-drawer-in w-[82%] max-w-[330px] h-full bg-[var(--bg-surface)] border-l border-[var(--border-soft)] flex flex-col overflow-hidden"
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
                    setModal("terms");
                  }}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--amber-100)] text-[var(--amber-700)] flex items-center justify-center">
                      <FileText className="w-4 h-4" />
                    </span>
                    <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                      Terms & Conditions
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
                  onClick={handleCheckUpdates}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--emerald-100)] text-[var(--emerald-700)] flex items-center justify-center">
                      <RefreshCw className="w-4 h-4" />
                    </span>
                    <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                      Check for Updates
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

                {/* Report Issue — right below Share RailDip */}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setModal("issue");
                  }}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--crimson-100)] text-[var(--crimson-700)] flex items-center justify-center">
                      <Bug className="w-4 h-4" />
                    </span>
                    <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                      Report Issue
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                {/* Send Feedback — right below Report Issue */}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setModal("feedback");
                  }}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--gold-100)] text-[var(--gold-600)] flex items-center justify-center">
                      <MessageSquare className="w-4 h-4" />
                    </span>
                    <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                      Send Feedback
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>
              </nav>
            </div>

            {/* Dynamic Version Footer */}
            <div className="px-4 py-3 border-t border-[var(--border-soft)] text-center">
              <span className="font-mono-num text-[11.5px] font-semibold text-[var(--text-muted)]">
                RailDip v{appVersion}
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
            Having trouble finding a train, live location, or PNR update? Reach out to our support
            team anytime or try these quick checks:
          </p>

          <div className="rd-subcard p-3 space-y-2">
            <div className="text-[11px] font-bold uppercase text-[var(--text-muted)]">
              RailDip Official Support Email
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-num text-[13px] font-bold text-[var(--maroon-800)] truncate">
                {SUPPORT_EMAIL}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopySupportEmail}
                  className="px-2.5 py-1 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-soft)] text-[11.5px] font-bold text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  onClick={() => openSafeExternalUrl(`mailto:${SUPPORT_EMAIL}?subject=RailDip%20Support`)}
                  className="px-2.5 py-1 rounded-[6px] bg-[var(--maroon-800)] text-white text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Mail className="w-3 h-3" />
                  <span>Email</span>
                </button>
              </div>
            </div>
          </div>

          <ul className="list-disc pl-5 space-y-1.5">
            <li>Type at least 2 characters in station or train search and press Enter to pick the top result.</li>
            <li>For GPS nearest station on mobile, allow Location access when prompted.</li>
            <li>Live train and PNR feeds rely on Indian Railways NTES servers and may briefly slow down during maintenance hours (11:30 PM – 12:30 AM IST).</li>
          </ul>

          <div className="rd-subcard p-3">
            <div className="text-[11px] font-bold uppercase text-[var(--text-muted)]">
              Railway Helplines (India)
            </div>
            <div className="font-mono-num text-[13px] font-bold text-[var(--text-primary)] mt-1">
              RailMadad / Enquiry: 139 • Security (RPF): 182
            </div>
          </div>
        </InfoDialog>
      )}

      {modal === "terms" && (
        <InfoDialog title="Terms & Conditions" onClose={() => setModal(null)}>
          <div className="space-y-3 leading-relaxed">
            <p className="text-[12px] text-[var(--text-muted)]">
              By using RailDip, you agree to the following basic terms:
            </p>
            <div>
              <div className="font-bold text-[var(--text-primary)]">1. Independent Utility</div>
              <p className="mt-0.5">
                RailDip is an independent passenger helper app and is not affiliated with, endorsed
                by, or officially connected to Indian Railways, IRCTC, or CRIS.
              </p>
            </div>
            <div>
              <div className="font-bold text-[var(--text-primary)]">2. Live Data Disclaimer</div>
              <p className="mt-0.5">
                Train schedules, live running status, PNR updates, and chart vacancy data are
                fetched from public sources on a best-effort basis. Always verify critical boarding
                times and platform numbers at the station.
              </p>
            </div>
            <div>
              <div className="font-bold text-[var(--text-primary)]">3. Privacy & Local Storage</div>
              <p className="mt-0.5">
                RailDip requires no account or login. Your search history and PNR cards remain
                locally on your device. If you submit a Report Issue or Send Feedback form, your
                email and any attached screenshots are used only to respond to your request.
              </p>
            </div>
            <div>
              <div className="font-bold text-[var(--text-primary)]">4. Responsible Use</div>
              <p className="mt-0.5">
                The app is provided as-is for personal travel planning. Automated scraping, abuse of
                support forms, or misuse is not permitted.
              </p>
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
                Version {appVersion}
              </div>
            </div>
          </div>
          <p className="leading-relaxed">
            RailDip is a fast, lightweight Indian Railways companion built for multi-break journey
            planning, direct train search, live station boards, chart vacancy, PNR updates, and
            real-time train tracking with zero login required.
          </p>
          <p className="text-[12px] text-[var(--text-muted)]">
            Timetable and station data are indexed locally for instant search, paired with live
            public railway updates and OpenStreetMap routing.
          </p>
        </InfoDialog>
      )}

      {modal === "update" && (
        <InfoDialog title="Check for Updates" onClose={() => setModal(null)}>
          <div className="rd-subcard p-3 flex items-center justify-between">
            <span className="text-[12.5px] font-semibold">Installed Version</span>
            <span className="font-mono-num text-[13px] font-extrabold text-[var(--maroon-800)]">
              v{appVersion}
            </span>
          </div>

          {updateState.status === "checking" && (
            <div className="py-6 flex flex-col items-center gap-2 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--maroon-800)]" />
              <span className="text-[13px] font-semibold">Checking GitHub Releases...</span>
            </div>
          )}

          {updateState.status === "uptodate" && (
            <div className="py-4 flex flex-col items-center gap-2 text-center">
              <CheckCircle2 className="w-9 h-9 text-[var(--emerald-700)]" />
              <div className="text-[14.5px] font-extrabold text-[var(--text-primary)]">
                You are up to date!
              </div>
              <p className="text-[12.5px]">
                RailDip v{appVersion} is the latest available release.
              </p>
            </div>
          )}

          {updateState.status === "available" && (
            <div className="space-y-3 py-2">
              <div className="px-3 py-2.5 rounded-[9px] bg-[var(--emerald-100)] text-[var(--emerald-700)] font-bold text-[13px]">
                New update available: RailDip v{updateState.latestVer}
              </div>
              {updateState.notes && (
                <p className="text-[12.5px] leading-relaxed whitespace-pre-line">
                  {updateState.notes}
                </p>
              )}
              <button
                type="button"
                onClick={() => openSafeExternalUrl(updateState.downloadUrl)}
                className="rd-btn-primary w-full py-2.5 text-[13.5px] font-bold inline-flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Download v{updateState.latestVer} APK</span>
              </button>
            </div>
          )}

          {updateState.status === "error" && (
            <div className="space-y-3">
              <div className="px-3 py-2 rounded-[7px] bg-[var(--crimson-100)] text-[var(--crimson-700)] text-[12px] font-semibold">
                {updateState.error}
              </div>
              <button
                type="button"
                onClick={handleCheckUpdates}
                className="rd-btn-secondary w-full py-2 text-[13px] font-bold"
              >
                Try Again
              </button>
            </div>
          )}
        </InfoDialog>
      )}

      {modal === "issue" && (
        <InfoDialog title="Report Issue" onClose={() => setModal(null)}>
          <SupportForm
            mode="issue"
            appVersion={appVersion}
            onClose={() => setModal(null)}
            onToast={onToast}
          />
        </InfoDialog>
      )}

      {modal === "feedback" && (
        <InfoDialog title="Send Feedback" onClose={() => setModal(null)}>
          <SupportForm
            mode="feedback"
            appVersion={appVersion}
            onClose={() => setModal(null)}
            onToast={onToast}
          />
        </InfoDialog>
      )}
    </>
  );
}
