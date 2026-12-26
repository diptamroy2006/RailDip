export const DAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

export function getIstDateIso(offsetDays = 0) {
  const now = new Date();
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const ist = new Date(utcMs + 5.5 * 3600000 + offsetDays * 86400000);
  const y = ist.getFullYear();
  const m = String(ist.getMonth() + 1).padStart(2, "0");
  const d = String(ist.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isExpiredDate(isoDate) {
  if (!isoDate) return false;
  return isoDate < getIstDateIso(0);
}

export function formatShortDate(isoDate) {
  if (!isoDate) return "All Days";
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const wdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${wdays[dt.getUTCDay()]}, ${String(dt.getUTCDate()).padStart(2, "0")} ${months[dt.getUTCMonth()]}`;
}

export function formatDuration(totalMinutes) {
  if (totalMinutes === null || totalMinutes === undefined || Number.isNaN(Number(totalMinutes))) {
    return "--";
  }
  const mins = Math.max(0, Math.round(Number(totalMinutes)));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

export function formatRelativeTime(unixSec) {
  if (!unixSec) return "Just now";
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(unixSec));
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function buildDateRange(minOffset = -15, maxOffset = 60) {
  const out = [];
  for (let i = minOffset; i <= maxOffset; i += 1) {
    const iso = getIstDateIso(i);
    let tag = "";
    if (i === 0) tag = "Today";
    else if (i === 1) tag = "Tomorrow";
    else if (i === -1) tag = "Yesterday";
    out.push({ iso, offset: i, label: formatShortDate(iso), tag });
  }
  return out;
}

export function openDirectionsUrl(lat, lng, stationName = "") {
  if (lat != null && lng != null) {
    window.open(
      `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`,
      "_blank",
      "noopener,noreferrer"
    );
    return;
  }
  if (stationName) {
    window.open(
      `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${stationName} Railway Station`)}`,
      "_blank",
      "noopener,noreferrer"
    );
  }
}

export async function shareText(title, text) {
  if (navigator.share) {
    try {
      await navigator.share({ title, text });
      return "shared";
    } catch {
      // Fall through to clipboard
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}

export function pnrBadgeKind(statusText = "") {
  const u = statusText.toUpperCase();
  if (u.includes("CNF") || u.includes("CONFIRM")) return "cnf";
  if (u.includes("RAC")) return "rac";
  if (u.includes("CAN")) return "can";
  return "wl";
}