import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  Download,
  FileText,
  Globe,
  Headphones,
  HelpCircle,
  History,
  ImagePlus,
  Info,
  Loader2,
  Mail,
  MessageSquare,
  Moon,
  Paperclip,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Share2,
  Sun,
  Ticket,
  Type,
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
import { LANGUAGES, t } from "../utils/i18n";
import {
  DEFAULT_FONT_SCALE,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  storage,
} from "../utils/storage";

const MAX_FILES = 5;
const MAX_ISSUE_BYTES = 5 * 1024 * 1024;
const MAX_FEEDBACK_BYTES = 15 * 1024 * 1024;

const ALLOWED_ISSUE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);
const ALLOWED_FEEDBACK_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const EXT_TO_MIME = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  pdf: "application/pdf",
  txt: "text/plain",
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const FAQ_ITEMS = [
  {
    q: "How does Break Journey planning work?",
    a: "When no direct train fits your schedule, Journey Planner calculates 1, 2, or 3-break connecting routes using major railway junctions. You can set minimum halt times between 1 and 48 hours and optionally pick preferred interchange stations.",
  },
  {
    q: "What is Chart Vacancy and when does it become available?",
    a: "Chart Vacancy shows vacant seats and berths after Indian Railways prepares the reservation chart. The first chart is usually prepared about 4 hours before train departure (or the previous evening for early-morning trains), and a second chart about 30 minutes before departure.",
  },
  {
    q: "Why does Chart Vacancy sometimes say the chart is not prepared yet?",
    a: "IRCTC only publishes vacant berths after charting is completed for your selected boarding station's remote charting location. If your train departs later in the day or tomorrow, check again closer to departure.",
  },
  {
    q: "Why does Today's train tracking sometimes show an earlier date?",
    a: "If a train does not run on today's weekday, RailDip automatically shows its most recent completed or active run instead of an empty screen. Pick any future date to inspect the scheduled timetable.",
  },
  {
    q: "How do I view non-stopping stations between two halts?",
    a: "On the Track Your Train live timeline, tap the intermediate connector between any two scheduled stops to expand pass-through stations directly from NTES.",
  },
  {
    q: "Does RailDip work without an internet connection?",
    a: "Yes for core planning. The station index, train schedules, coach compositions, and multi-break journey planner run directly from an offline database stored on your device. Live train running status, PNR status, Live Station boards, and Chart Vacancy require internet access.",
  },
  {
    q: "Where is my search history and PNR data stored?",
    a: "Everything stays strictly on your device—RailDip has no user accounts or cloud tracking. Recent searches are retained for up to 30 days even across app updates, and saved PNR history is encrypted on Android via Android Keystore (AES-256-GCM).",
  },
  {
    q: "How does Nearest Station and Station Map work?",
    a: "Using your device GPS (only when you tap the location button), RailDip finds nearby railway stations from its local database and estimates road distance and travel time via OpenStreetMap routing.",
  },
  {
    q: "Can I check coach sequence and seat layout before boarding?",
    a: "Yes. Open Coach Position from More Offerings (or from inside any train card or PNR view) to see coach ordering from the locomotive along with class and berth layouts.",
  },
  {
    q: "How do I switch between Dark Theme, Light Theme, or change language?",
    a: "Open the side menu and tap Settings to toggle Dark Theme or switch between English, Hindi, and Bengali.",
  },
  {
    q: "How do I update RailDip to the latest version?",
    a: "Open the side menu, tap Settings, and choose Check for Updates. If a newer official APK release is available, you can download and install it directly without losing your saved history.",
  },
  {
    q: "How can I report a bug or suggest a new feature?",
    a: "Use Report Issue in the side menu to report bugs with up to 5 screenshots (under 5 MB), or use Send Feedback to share ideas and attach supporting files (up to 5 files, 15 MB total). You can also email raildip.support@gmail.com directly.",
  },
];

const TERMS_CLAUSES = [
  {
    title: "1. Independent Passenger Utility",
    body: "RailDip is an independently built Indian Railways travel companion. It is not affiliated with, endorsed by, sponsored by, or officially connected to Indian Railways, IRCTC, CRIS, or the Ministry of Railways.",
  },
  {
    title: "2. Accuracy of Live & Scheduled Data",
    body: "Offline timetables, station lists, and route combinations are compiled for convenience and may change due to railway rescheduling, diversions, or special trains. Live running status, PNR updates, Live Station boards, and Chart Vacancy data are fetched on a best-effort basis from public railway feeds. Always verify final platform numbers, departure timings, and coach positions at the station.",
  },
  {
    title: "3. No Ticket Booking or Financial Transactions",
    body: "RailDip does not book, cancel, or modify train tickets and never asks for IRCTC login credentials, UPI PINs, bank details, or payment information. All bookings must be completed through official Indian Railways / IRCTC channels.",
  },
  {
    title: "4. Privacy & Local-Only Storage",
    body: "RailDip requires no registration or sign-in. Your recent searches (retained for up to 30 days), tracked trains, language, and theme preferences remain locally on your device. On Android, saved PNR records are encrypted locally using Android Keystore. Uninstalling the app clears local app storage.",
  },
  {
    title: "5. Location & Device Permissions",
    body: "Location access is optional and requested only when you use Nearest Station or Station Map features. Coordinates are rounded before external road-distance estimation and are not stored on any RailDip server.",
  },
  {
    title: "6. Issue Reports, Feedback & File Attachments",
    body: "When you voluntarily submit a Report Issue or Send Feedback form, your email address, message, app version, and any files you attach are transmitted to RailDip Support strictly to investigate bugs or review your suggestions. Do not upload sensitive financial or personal identity documents.",
  },
  {
    title: "7. Acceptable Use",
    body: "RailDip is intended solely for personal, non-commercial travel planning. Automated scraping, abusing third-party railway endpoints through the app, spamming support forms, or attempting to reverse-engineer or tamper with app security controls is prohibited.",
  },
  {
    title: "8. Third-Party Services & External Links",
    body: "Certain features rely on external public services such as NTES, IRCTC chart endpoints, OpenStreetMap routing, and GitHub Releases for official updates. Availability and response speed of those services are outside RailDip's control.",
  },
  {
    title: "9. App Distribution & Updates",
    body: "Official Android APK releases are published through the official RailDip GitHub Releases page and signed with the RailDip release key. You are responsible for installing updates only from trusted official sources.",
  },
  {
    title: "10. Limitation of Liability & Updates to Terms",
    body: "RailDip is provided on an 'as-is' and 'as-available' basis without warranties of any kind. The developer is not liable for missed trains, travel delays, or losses arising from reliance on displayed information. These terms may be updated in future versions of the app; continued use indicates acceptance of the latest terms.",
  },
];

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || "").trim()) && email.length <= 120;
}

function resolveMimeType(file) {
  const raw = String(file?.type || "").toLowerCase().trim();
  if (raw) return raw;
  const name = String(file?.name || "");
  const dot = name.lastIndexOf(".");
  if (dot >= 0) {
    const ext = name.slice(dot + 1).toLowerCase();
    if (EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  }
  return "";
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

function formatRecentDate(ts) {
  if (!ts) return "Saved";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "Saved";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return `Today, ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  }
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (
    d.getFullYear() === yest.getFullYear() &&
    d.getMonth() === yest.getMonth() &&
    d.getDate() === yest.getDate()
  ) {
    return "Yesterday";
  }
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
}

function recentKindIcon(kind) {
  if (kind === "journey") return <Compass className="w-4 h-4 text-[var(--maroon-800)]" />;
  if (kind === "pnr") return <Ticket className="w-4 h-4 text-[var(--gold-600)]" />;
  if (kind === "track") return <Radio className="w-4 h-4 text-[var(--slate-700)]" />;
  return <Search className="w-4 h-4 text-[var(--teal-700)]" />;
}

function InfoDialog({ title, onClose, onBack, children }) {
  const [closing, setClosing] = useState(false);

  const handleClose = () => {
    if (closing) return;
    setClosing(true);
    setTimeout(() => {
      onClose?.();
    }, 220);
  };

  return (
    <div
      className={`${closing ? "rd-backdrop-out" : "rd-backdrop-in"} fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4`}
      onClick={handleClose}
    >
      <div
        className={`${closing ? "rd-sheet-down" : "rd-sheet-up"} w-full max-w-[460px] max-h-[86dvh] rd-card rounded-b-none sm:rounded-b-[12px] overflow-hidden flex flex-col`}
        style={{ boxShadow: "var(--shadow-pop)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rd-header-shine px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Back"
                className="w-8 h-8 rounded-[7px] bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer shrink-0 transition active:scale-95"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <span className="text-[length:calc(15px*var(--rd-fs))] font-bold truncate">{title}</span>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            className="w-8 h-8 rounded-[7px] bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer shrink-0 transition active:scale-95"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto overscroll-contain space-y-3 text-[length:calc(13px*var(--rd-fs))] text-[var(--text-secondary)]">
          {children}
        </div>
      </div>
    </div>
  );
}

function SupportForm({ mode, appVersion, onClose, onToast }) {
  const isIssue = mode === "issue";
  const maxBytes = isIssue ? MAX_ISSUE_BYTES : MAX_FEEDBACK_BYTES;
  const maxMbLabel = isIssue ? "5" : "15";
  const allowedMimes = isIssue ? ALLOWED_ISSUE_MIMES : ALLOWED_FEEDBACK_MIMES;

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
      if (next.length >= MAX_FILES) {
        setFormError(`Maximum ${MAX_FILES} files allowed.`);
        break;
      }
      const mime = resolveMimeType(file);
      if (!allowedMimes.has(mime)) {
        setFormError(
          isIssue
            ? "Only PNG, JPEG, and WEBP screenshots are allowed."
            : "Allowed formats: PNG, JPEG, WEBP, PDF, TXT, CSV, DOC, DOCX."
        );
        continue;
      }
      if (runningBytes + file.size > maxBytes) {
        setFormError(`Total attachment size must stay within ${maxMbLabel} MB.`);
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
    if (files.length > MAX_FILES || totalBytes > maxBytes) {
      setFormError(`Attachments must be at most ${MAX_FILES} files and within ${maxMbLabel} MB total.`);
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
      for (const f of files) {
        const base64 = await fileToBase64(f);
        encodedFiles.push({
          name: f.name,
          mime: resolveMimeType(f),
          base64,
        });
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
      {!isIssue && (
        <div className="px-3 py-2.5 rounded-[9px] bg-[var(--gold-100)] border border-[color-mix(in_srgb,var(--gold-500)_30%,transparent)] text-[length:calc(12.5px*var(--rd-fs))] leading-relaxed text-[var(--text-primary)]">
          We would be really glad to hear your ideas! Share any suggestion, mockup, or feature request
          to help us make RailDip better for every traveller.
        </div>
      )}

      <div>
        <label className="block text-[length:calc(11.5px*var(--rd-fs))] font-bold uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">
          Name (Optional)
        </label>
        <input
          type="text"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          className="rd-input-box w-full px-3 py-2 text-[length:calc(13.5px*var(--rd-fs))] text-[var(--text-primary)] outline-none"
        />
      </div>

      <div>
        <label className="block text-[length:calc(11.5px*var(--rd-fs))] font-bold uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">
          Email ID <span className="text-[var(--crimson-700)]">*</span>
        </label>
        <input
          type="email"
          required
          maxLength={120}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="rd-input-box w-full px-3 py-2 text-[length:calc(13.5px*var(--rd-fs))] text-[var(--text-primary)] outline-none"
        />
      </div>

      <div>
        <label className="block text-[length:calc(11.5px*var(--rd-fs))] font-bold uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">
          {isIssue ? "Describe the Issue" : "Your Feedback / Suggestion"}{" "}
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
              : "Tell us what you like, what can be improved, or any new feature you want..."
          }
          className="rd-input-box w-full px-3 py-2 text-[length:calc(13.5px*var(--rd-fs))] text-[var(--text-primary)] outline-none resize-y"
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[length:calc(11px*var(--rd-fs))] font-bold uppercase tracking-[0.05em] text-[var(--text-muted)]">
            {isIssue
              ? "Screenshots (Optional, max 5 • 5 MB)"
              : "Attach Files (Optional, max 5 • 15 MB)"}
          </label>
          <span className="font-mono-num text-[length:calc(11px*var(--rd-fs))] font-bold text-[var(--text-muted)] shrink-0">
            {files.length}/{MAX_FILES} • {formatMb(totalBytes)}/{maxMbLabel}.00 MB
          </span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept={
            isIssue
              ? "image/png,image/jpeg,image/webp"
              : "image/png,image/jpeg,image/webp,application/pdf,text/plain,text/csv,.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          }
          multiple
          onChange={handleFilePick}
          className="hidden"
        />

        <button
          type="button"
          disabled={files.length >= MAX_FILES || sending}
          onClick={() => fileInputRef.current?.click()}
          className="rd-btn-secondary w-full py-2 text-[length:calc(12.5px*var(--rd-fs))] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {isIssue ? (
            <ImagePlus className="w-4 h-4 text-[var(--maroon-800)]" />
          ) : (
            <Paperclip className="w-4 h-4 text-[var(--maroon-800)]" />
          )}
          <span>{isIssue ? "Upload Screenshots" : "Upload Files (Images, PDF, Docs)"}</span>
        </button>

        {files.length > 0 && (
          <div className="space-y-1.5">
            {files.map((f, idx) => (
              <div
                key={`${f.name}-${idx}`}
                className="rd-subcard px-2.5 py-1.5 flex items-center justify-between gap-2 text-[length:calc(12px*var(--rd-fs))]"
              >
                <span className="truncate font-semibold text-[var(--text-primary)]">{f.name}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono-num text-[length:calc(11px*var(--rd-fs))] text-[var(--text-muted)]">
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

      {formError && (
        <div className="px-3 py-2 rounded-[7px] bg-[var(--crimson-100)] text-[var(--crimson-700)] text-[length:calc(12px*var(--rd-fs))] font-semibold">
          {formError}
        </div>
      )}

      <p className="text-[length:calc(11px*var(--rd-fs))] text-[var(--text-muted)] leading-snug">
        Your email and any attached files are sent directly to RailDip Support and used solely to
        review and respond to your submission.
      </p>

      <button
        type="submit"
        disabled={sending}
        className="rd-btn-primary w-full py-2.5 text-[length:calc(13.5px*var(--rd-fs))] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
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
  onOpenRecentItem,
  fontScale = DEFAULT_FONT_SCALE,
  onChangeFontScale,
  onToast,
}) {
  // "recents" | "settings" | "faqs" | "help" | "terms" | "about" | "update" | "issue" | "feedback" | null
  const [modal, setModal] = useState(null);
  const [openFaq, setOpenFaq] = useState(0);
  const [updateState, setUpdateState] = useState({ status: "idle" });
  const [allRecents, setAllRecents] = useState([]);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [drawerMounted, setDrawerMounted] = useState(open);
  const [drawerShown, setDrawerShown] = useState(false);

  useEffect(() => {
    if (open) {
      setDrawerMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setDrawerShown(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setDrawerShown(false);
    const timer = setTimeout(() => setDrawerMounted(false), 320);
    return () => clearTimeout(timer);
  }, [open]);

  const appVersion = getAppVersion();
  const fontPct = Math.round(fontScale * 100);
  const sliderFillPct = Math.max(0, Math.min(100, ((fontScale - MIN_FONT_SCALE) / (MAX_FONT_SCALE - MIN_FONT_SCALE)) * 100));

  useEffect(() => {
    if (modal === "recents") {
      setAllRecents(storage.getAllRecents30Days());
    }
  }, [modal]);

  useEffect(() => {
    const onBack = (e) => {
      if (pendingDelete) {
        e.preventDefault();
        setPendingDelete(null);
      } else if (modal === "terms" || modal === "update") {
        e.preventDefault();
        setModal("settings");
      } else if (modal) {
        e.preventDefault();
        setModal(null);
      }
    };
    window.addEventListener("raildip:back", onBack);
    return () => window.removeEventListener("raildip:back", onBack);
  }, [modal, pendingDelete]);

  if (!drawerMounted && !modal) return null;

  const handleConfirmDeleteRecent = () => {
    if (!pendingDelete) return;
    storage.removeRecentItem(pendingDelete);
    setAllRecents(storage.getAllRecents30Days());
    setPendingDelete(null);
    window.dispatchEvent(new CustomEvent("raildip:recents-updated"));
    onToast?.("Search removed from history");
  };

  const handleShare = async () => {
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
    setModal("update");
    setUpdateState({ status: "checking" });

    try {
      const res = await fetch(LATEST_RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" },
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error("Could not check for updates right now.");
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
      {drawerMounted && (
        <div
          className={`fixed inset-0 z-50 bg-black/45 flex justify-end transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            drawerShown ? "opacity-100" : "opacity-0 pointer-events-none"
          }`}
          onClick={onClose}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className={` w-[82%] max-w-[330px] h-full bg-[var(--bg-surface)] border-l border-[var(--border-soft)] flex flex-col overflow-hidden transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
              drawerShown ? "translate-x-0" : "translate-x-full"
            }`}
            style={{ boxShadow: "var(--shadow-pop)" }}
          >
            {/* Original Maroon Shine Top Header */}
            <div className="rd-header-shine px-4 py-4 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[10px] bg-white/15 border border-white/20 flex items-center justify-center">
                  <img
                    src={logoImg}
                    alt="RailDip"
                    className="w-7 h-7 object-contain drop-shadow-[0_2px_6px_rgba(253,230,138,0.45)]"
                  />
                </div>
                <div>
                  <div className="text-[length:calc(17px*var(--rd-fs))] font-extrabold leading-tight">RailDip</div>
                  <div className="text-[length:calc(11px*var(--rd-fs))] text-[#f4d7dd]">Indian Railways Helper</div>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close menu"
                className="w-8 h-8 rounded-[7px] bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Menu Body */}
            <div className="flex-1 overflow-y-auto p-3.5">
              <nav className="space-y-1">
                {/* Recent Searches (30-Day Dedicated Tab) */}
                <button
                  type="button"
                  onClick={() => setModal("recents")}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--amber-100)] text-[var(--amber-700)] flex items-center justify-center">
                      <History className="w-4 h-4" />
                    </span>
                    <span className="text-[length:calc(14px*var(--rd-fs))] font-semibold text-[var(--text-primary)]">
                      {t(lang, "recentSearches")}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                {/* Settings */}
                <button
                  type="button"
                  onClick={() => setModal("settings")}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--gold-100)] text-[var(--gold-600)] flex items-center justify-center">
                      <Settings className="w-4 h-4" />
                    </span>
                    <span className="text-[length:calc(14px*var(--rd-fs))] font-semibold text-[var(--text-primary)]">
                      {t(lang, "settings")}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                <button
                  type="button"
                  onClick={() => setModal("faqs")}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--maroon-100)] text-[var(--maroon-800)] flex items-center justify-center">
                      <HelpCircle className="w-4 h-4" />
                    </span>
                    <span className="text-[length:calc(14px*var(--rd-fs))] font-semibold text-[var(--text-primary)]">
                      {t(lang, "faqs")}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                <button
                  type="button"
                  onClick={() => setModal("help")}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--teal-100)] text-[var(--teal-700)] flex items-center justify-center">
                      <Headphones className="w-4 h-4" />
                    </span>
                    <span className="text-[length:calc(14px*var(--rd-fs))] font-semibold text-[var(--text-primary)]">
                      {t(lang, "helpSupport")}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                <button
                  type="button"
                  onClick={() => setModal("about")}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--slate-100)] text-[var(--slate-700)] flex items-center justify-center">
                      <Info className="w-4 h-4" />
                    </span>
                    <span className="text-[length:calc(14px*var(--rd-fs))] font-semibold text-[var(--text-primary)]">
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
                    <span className="text-[length:calc(14px*var(--rd-fs))] font-semibold text-[var(--text-primary)]">
                      {t(lang, "shareApp")}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                <div className="h-px bg-[var(--border-soft)] my-2" />

                {/* Report Issue */}
                <button
                  type="button"
                  onClick={() => setModal("issue")}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--crimson-100)] text-[var(--crimson-700)] flex items-center justify-center">
                      <Bug className="w-4 h-4" />
                    </span>
                    <span className="text-[length:calc(14px*var(--rd-fs))] font-semibold text-[var(--text-primary)]">
                      Report Issue
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                {/* Send Feedback */}
                <button
                  type="button"
                  onClick={() => setModal("feedback")}
                  className="w-full px-3 py-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-[7px] bg-[var(--emerald-100)] text-[var(--emerald-700)] flex items-center justify-center">
                      <MessageSquare className="w-4 h-4" />
                    </span>
                    <span className="text-[length:calc(14px*var(--rd-fs))] font-semibold text-[var(--text-primary)]">
                      Send Feedback
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>
              </nav>
            </div>

            {/* Dynamic Version Footer */}
            <div className="px-4 py-3 border-t border-[var(--border-soft)] text-center">
              <span className="font-mono-num text-[length:calc(11.5px*var(--rd-fs))] font-semibold text-[var(--text-muted)]">
                RailDip v{appVersion}
              </span>
            </div>
          </aside>
        </div>
      )}

      {/* Dedicated 30-Day Recent Searches Tab */}
      {modal === "recents" && (
        <InfoDialog title={t(lang, "recentSearches")} onClose={() => setModal(null)}>
          <div className="flex items-center justify-between text-[length:calc(11.5px*var(--rd-fs))] text-[var(--text-muted)] pb-1">
            <span>Saved locally for up to 30 days</span>
            <span className="font-mono-num font-bold">{allRecents.length} saved</span>
          </div>

          {allRecents.length === 0 ? (
            <div className="rd-subcard px-4 py-8 text-center space-y-1.5">
              <History className="w-7 h-7 mx-auto text-[var(--text-muted)] opacity-60" />
              <div className="text-[length:calc(13.5px*var(--rd-fs))] font-bold text-[var(--text-primary)]">
                No recent searches yet
              </div>
              <p className="text-[length:calc(12px*var(--rd-fs))] text-[var(--text-muted)]">{t(lang, "noRecent")}</p>
            </div>
          ) : (
            <div className="space-y-2">
              {allRecents.map((item) => (
                <div
                  key={item.uid}
                  onClick={() => {
                    setModal(null);
                    onClose();
                    onOpenRecentItem?.(item);
                  }}
                  className="rd-subcard px-3 py-2.5 hover:border-[var(--maroon-800)] flex items-center justify-between gap-2.5 transition cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-soft)] flex items-center justify-center shrink-0">
                      {recentKindIcon(item.kind)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[length:calc(13.5px*var(--rd-fs))] font-bold text-[var(--text-primary)] truncate">
                        {item.label}
                      </div>
                      <div className="text-[length:calc(11px*var(--rd-fs))] text-[var(--text-muted)] flex items-center gap-1.5">
                        <span className="font-semibold">{item.sub}</span>
                        <span>•</span>
                        <span>{formatRecentDate(item.ts)}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete ${item.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPendingDelete(item);
                    }}
                    className="w-8 h-8 rounded-[7px] text-[var(--text-muted)] hover:bg-[var(--crimson-100)] hover:text-[var(--crimson-700)] flex items-center justify-center shrink-0 cursor-pointer transition"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </InfoDialog>
      )}

      {/* Delete Confirmation Popup for Recent Search */}
      {pendingDelete && (
        <div
          className="rd-backdrop-in fixed inset-0 z-[75] bg-black/60 flex items-center justify-center p-4"
          onClick={() => setPendingDelete(null)}
        >
          <div
            className="rd-sheet-up w-full max-w-[360px] rd-card p-5 space-y-4"
            style={{ boxShadow: "var(--shadow-pop)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-[9px] bg-[var(--crimson-100)] text-[var(--crimson-700)] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-[length:calc(15px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                  Delete Recent Search?
                </div>
                <p className="text-[length:calc(12.5px*var(--rd-fs))] text-[var(--text-secondary)] mt-1 leading-relaxed">
                  Remove <strong className="text-[var(--text-primary)]">{pendingDelete.label}</strong>{" "}
                  from your saved search history?
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="rd-btn-secondary py-2 text-[length:calc(13px*var(--rd-fs))] font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteRecent}
                className="py-2 rounded-[9px] bg-[var(--crimson-700)] text-white text-[length:calc(13px*var(--rd-fs))] font-bold hover:brightness-110 transition cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dedicated Settings Tab (Language, Theme, Check Updates, Terms) */}
      {modal === "settings" && (
        <InfoDialog title={t(lang, "settings")} onClose={() => setModal(null)}>
          <div className="space-y-2.5">
            {/* Language Switcher */}
            <div className="rd-subcard p-3.5 space-y-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-[8px] bg-[var(--maroon-100)] text-[var(--maroon-800)] flex items-center justify-center shrink-0">
                  <Globe className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-[length:calc(13.5px*var(--rd-fs))] font-bold text-[var(--text-primary)]">
                    {t(lang, "language")}
                  </div>
                  <div className="text-[length:calc(11.5px*var(--rd-fs))] text-[var(--text-muted)]">
                    Choose your preferred app language
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {LANGUAGES.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => onChangeLang(item.code)}
                    className={`py-1.5 px-1 text-[length:calc(12px*var(--rd-fs))] ${
                      lang === item.code ? "rd-chip rd-chip-active" : "rd-chip"
                    }`}
                  >
                    {item.native}
                  </button>
                ))}
              </div>
            </div>

            {/* Theme Toggle */}
            <div className="rd-subcard px-3.5 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-[8px] bg-[var(--gold-100)] text-[var(--gold-600)] flex items-center justify-center shrink-0">
                  {theme === "dark" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                </div>
                <div>
                  <div className="text-[length:calc(13.5px*var(--rd-fs))] font-bold text-[var(--text-primary)]">
                    {t(lang, "darkTheme")}
                  </div>
                  <div className="text-[length:calc(11.5px*var(--rd-fs))] text-[var(--text-muted)]">
                    {theme === "dark" ? "Dark appearance enabled" : "Light appearance enabled"}
                  </div>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={theme === "dark"}
                onClick={onToggleTheme}
                className={`w-11 h-6 rounded-[6px] p-0.5 transition flex items-center cursor-pointer border shrink-0 ${
                  theme === "dark"
                    ? "bg-[var(--maroon-800)] border-[var(--maroon-900)] justify-end"
                    : "bg-[var(--bg-surface)] border-[var(--border-strong)] justify-start"
                }`}
              >
                <span className="w-4 h-4 rounded-[4px] bg-white shadow-sm block" />
              </button>
            </div>

            {/* Font Size Slider */}
            <div className="rd-subcard p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-[8px] bg-[var(--slate-100)] text-[var(--slate-700)] flex items-center justify-center shrink-0">
                    <Type className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-[length:calc(13.5px*var(--rd-fs))] font-bold text-[var(--text-primary)]">
                      Font Size
                    </div>
                    <div className="text-[length:calc(11.5px*var(--rd-fs))] text-[var(--text-muted)]">
                      Adjust text size across the app
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {Math.abs(fontScale - DEFAULT_FONT_SCALE) > 0.005 && (
                    <button
                      type="button"
                      onClick={() => onChangeFontScale?.(DEFAULT_FONT_SCALE)}
                      aria-label="Reset font size"
                      title="Reset to default"
                      className="w-7 h-7 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-soft)] text-[var(--text-secondary)] hover:border-[var(--maroon-800)] hover:text-[var(--maroon-800)] flex items-center justify-center cursor-pointer transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <span className="font-mono-num px-2 py-0.5 rounded-[6px] bg-[var(--maroon-100)] text-[var(--maroon-800)] text-[length:calc(12px*var(--rd-fs))] font-bold">
                    {fontPct}%
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3 px-0.5">
                <span style={{ fontSize: "12px" }} className="font-bold text-[var(--text-muted)] select-none">
                  A
                </span>
                <input
                  type="range"
                  min={MIN_FONT_SCALE}
                  max={MAX_FONT_SCALE}
                  step={0.05}
                  value={fontScale}
                  aria-label="Font size"
                  onChange={(e) => onChangeFontScale?.(parseFloat(e.target.value))}
                  className="rd-slider flex-1"
                  style={{
                    background: `linear-gradient(to right, var(--maroon-800) 0%, var(--maroon-800) ${sliderFillPct}%, var(--border-strong) ${sliderFillPct}%, var(--border-strong) 100%)`,
                  }}
                />
                <span style={{ fontSize: "20px" }} className="font-bold text-[var(--text-primary)] select-none">
                  A
                </span>
              </div>

              <div className="px-3 py-2 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-soft)] text-[length:calc(13px*var(--rd-fs))] text-[var(--text-primary)]">
                12884 Rupashi Bangla • PNR 1007878423
              </div>
            </div>

            {/* Check for Updates */}
            <button
              type="button"
              onClick={handleCheckUpdates}
              className="w-full rd-subcard px-3.5 py-3 hover:border-[var(--maroon-800)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
            >
              <span className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-[8px] bg-[var(--emerald-100)] text-[var(--emerald-700)] flex items-center justify-center shrink-0">
                  <RefreshCw className="w-4 h-4" />
                </span>
                <span>
                  <span className="block text-[length:calc(13.5px*var(--rd-fs))] font-bold text-[var(--text-primary)]">
                    Check for Updates
                  </span>
                  <span className="block text-[length:calc(11.5px*var(--rd-fs))] text-[var(--text-muted)] font-mono-num">
                    Current version: v{appVersion}
                  </span>
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
            </button>

            {/* View Terms & Conditions */}
            <button
              type="button"
              onClick={() => setModal("terms")}
              className="w-full rd-subcard px-3.5 py-3 hover:border-[var(--maroon-800)] flex items-center justify-between gap-3 transition cursor-pointer text-left"
            >
              <span className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-[8px] bg-[var(--amber-100)] text-[var(--amber-700)] flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </span>
                <span>
                  <span className="block text-[length:calc(13.5px*var(--rd-fs))] font-bold text-[var(--text-primary)]">
                    View Terms & Conditions
                  </span>
                  <span className="block text-[length:calc(11.5px*var(--rd-fs))] text-[var(--text-muted)]">
                    Usage rules, data sources & privacy notice
                  </span>
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
            </button>
          </div>
        </InfoDialog>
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
            Having trouble finding a train, live location, chart vacancy, or PNR update? Reach out
            to our support team anytime or try these quick checks:
          </p>

          <div className="rd-subcard p-3 space-y-2">
            <div className="text-[length:calc(11px*var(--rd-fs))] font-bold uppercase text-[var(--text-muted)]">
              RailDip Official Support Email
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-num text-[length:calc(13px*var(--rd-fs))] font-bold text-[var(--maroon-800)] truncate">
                {SUPPORT_EMAIL}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopySupportEmail}
                  className="px-2.5 py-1 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-soft)] text-[length:calc(11.5px*var(--rd-fs))] font-bold text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  onClick={() => openSafeExternalUrl(`mailto:${SUPPORT_EMAIL}?subject=RailDip%20Support`)}
                  className="px-2.5 py-1 rounded-[6px] bg-[var(--maroon-800)] text-white text-[length:calc(11.5px*var(--rd-fs))] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Mail className="w-3 h-3" />
                  <span>Email</span>
                </button>
              </div>
            </div>
          </div>

          <ul className="list-disc pl-5 space-y-1.5">
            <li>Type at least 2 characters in station or train search and tap a result or press Enter.</li>
            <li>For GPS nearest station on mobile, allow Location access when prompted.</li>
            <li>Live train, PNR, and chart vacancy feeds rely on Indian Railways NTES/IRCTC servers and may briefly slow down during nightly maintenance (11:30 PM – 12:30 AM IST).</li>
          </ul>

          <div className="rd-subcard p-3">
            <div className="text-[length:calc(11px*var(--rd-fs))] font-bold uppercase text-[var(--text-muted)]">
              Railway Helplines (India)
            </div>
            <div className="font-mono-num text-[length:calc(13px*var(--rd-fs))] font-bold text-[var(--text-primary)] mt-1">
              RailMadad / Enquiry: 139 • Security (RPF): 182
            </div>
          </div>
        </InfoDialog>
      )}

      {modal === "terms" && (
        <InfoDialog
          title="Terms & Conditions"
          onBack={() => setModal("settings")}
          onClose={() => setModal(null)}
        >
          <div className="space-y-3 leading-relaxed">
            <p className="text-[length:calc(12px*var(--rd-fs))] text-[var(--text-muted)]">
              Please review the following terms governing your use of RailDip:
            </p>
            {TERMS_CLAUSES.map((clause, i) => (
              <div key={i}>
                <div className="font-bold text-[var(--text-primary)]">{clause.title}</div>
                <p className="mt-0.5">{clause.body}</p>
              </div>
            ))}
          </div>
        </InfoDialog>
      )}

      {modal === "about" && (
        <InfoDialog title={t(lang, "about")} onClose={() => setModal(null)}>
          <div className="flex items-center gap-3 pb-2.5 border-b border-[var(--border-soft)]">
            <div className="w-12 h-12 rounded-[11px] bg-[var(--maroon-800)] flex items-center justify-center shrink-0">
              <img src={logoImg} alt="RailDip" className="w-8 h-8 object-contain" />
            </div>
            <div>
              <div className="text-[length:calc(16px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">RailDip</div>
              <div className="text-[length:calc(11.5px*var(--rd-fs))] font-mono-num text-[var(--text-muted)]">
                Version {appVersion} • Indian Railways Companion
              </div>
            </div>
          </div>

          <p className="leading-relaxed">
            RailDip is a fast, ad-free, privacy-first Indian Railways companion built to make daily
            commuting and long-distance train planning effortless—with zero account creation or
            login required.
          </p>

          <div className="rd-subcard p-3 space-y-1.5">
            <div className="text-[length:calc(11px*var(--rd-fs))] font-bold uppercase tracking-[0.05em] text-[var(--text-muted)]">
              What You Can Do in RailDip
            </div>
            <ul className="list-disc pl-4 space-y-1 text-[length:calc(12.5px*var(--rd-fs))] leading-snug">
              <li>
                <strong className="text-[var(--text-primary)]">Multi-Break Journey Planner:</strong>{" "}
                Find direct or 1, 2, and 3-break train combinations with customizable halt durations
                and preferred junctions.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Direct Trains & Schedules:</strong>{" "}
                Instant offline search across Indian Railways stations, trains, running days, and
                full stop-by-stop timetables.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Track Your Train:</strong> Real-time
                running status, delay estimates, platform updates, and expandable non-stopping
                pass-through stations via NTES.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">PNR Status:</strong> Check passenger
                booking status quickly with local history encrypted on Android via Android Keystore.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Chart Vacancy & Coach Position:</strong>{" "}
                Inspect vacant berths after chart preparation and preview coach sequences before
                boarding.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Live Station & Station Map:</strong>{" "}
                View live arrival/departure boards and locate the nearest railway station with road
                distance routing.
              </li>
            </ul>
          </div>

          <div className="rd-subcard p-3 space-y-1.5 text-[length:calc(12.5px*var(--rd-fs))]">
            <div className="text-[length:calc(11px*var(--rd-fs))] font-bold uppercase tracking-[0.05em] text-[var(--text-muted)]">
              Built for Speed, Privacy & Everyday Use
            </div>
            <p className="leading-relaxed">
              Station and timetable indexes run directly on your device so route searches work even
              on weak mobile networks. RailDip supports English, Hindi, and Bengali, includes Light
              and Dark themes, and keeps your search history strictly on your phone.
            </p>
          </div>

          <p className="text-[length:calc(11.5px*var(--rd-fs))] text-[var(--text-muted)] leading-relaxed">
            RailDip is an independent utility and is not affiliated with Indian Railways, IRCTC, or
            CRIS. Need help or want to suggest an improvement? Write to{" "}
            <strong className="font-mono-num text-[var(--text-secondary)]">{SUPPORT_EMAIL}</strong>.
          </p>
        </InfoDialog>
      )}

      {modal === "update" && (
        <InfoDialog
          title="Check for Updates"
          onBack={() => setModal("settings")}
          onClose={() => setModal(null)}
        >
          <div className="rd-subcard p-3 flex items-center justify-between">
            <span className="text-[length:calc(12.5px*var(--rd-fs))] font-semibold">Installed Version</span>
            <span className="font-mono-num text-[length:calc(13px*var(--rd-fs))] font-extrabold text-[var(--maroon-800)]">
              v{appVersion}
            </span>
          </div>

          {updateState.status === "checking" && (
            <div className="py-6 flex flex-col items-center gap-2 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--maroon-800)]" />
              <span className="text-[length:calc(13px*var(--rd-fs))] font-semibold">Checking for updates...</span>
            </div>
          )}

          {updateState.status === "uptodate" && (
            <div className="py-4 flex flex-col items-center gap-2 text-center">
              <CheckCircle2 className="w-9 h-9 text-[var(--emerald-700)]" />
              <div className="text-[length:calc(14.5px*var(--rd-fs))] font-extrabold text-[var(--text-primary)]">
                You are up to date!
              </div>
              <p className="text-[length:calc(12.5px*var(--rd-fs))]">
                RailDip v{appVersion} is the latest available release.
              </p>
            </div>
          )}

          {updateState.status === "available" && (
            <div className="space-y-3 py-2">
              <div className="px-3 py-2.5 rounded-[9px] bg-[var(--emerald-100)] text-[var(--emerald-700)] font-bold text-[length:calc(13px*var(--rd-fs))]">
                New update available: RailDip v{updateState.latestVer}
              </div>
              <p className="text-[length:calc(13px*var(--rd-fs))] leading-relaxed">
                Click <strong className="text-[var(--text-primary)]">Download v{updateState.latestVer}</strong> to download the new version.
              </p>
              <button
                type="button"
                onClick={() => openSafeExternalUrl(updateState.downloadUrl)}
                className="rd-btn-primary w-full py-2.5 text-[length:calc(13.5px*var(--rd-fs))] font-bold inline-flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Download v{updateState.latestVer}</span>
              </button>
            </div>
          )}

          {updateState.status === "error" && (
            <div className="space-y-3">
              <div className="px-3 py-2 rounded-[7px] bg-[var(--crimson-100)] text-[var(--crimson-700)] text-[length:calc(12px*var(--rd-fs))] font-semibold">
                {updateState.error}
              </div>
              <button
                type="button"
                onClick={handleCheckUpdates}
                className="rd-btn-secondary w-full py-2 text-[length:calc(13px*var(--rd-fs))] font-bold"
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
