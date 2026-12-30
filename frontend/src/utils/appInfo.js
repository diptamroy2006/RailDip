export const SUPPORT_EMAIL = "raildip.support@gmail.com";
export const GITHUB_REPO = "diptamroy2006/RailDip";
export const LATEST_RELEASE_PAGE = `https://github.com/${GITHUB_REPO}/releases/latest`;
export const LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
export const ALLOWED_DOWNLOAD_PREFIX = `https://github.com/${GITHUB_REPO}/releases/download/`;

export const SUPPORT_SCRIPT_URL = (import.meta.env.VITE_SUPPORT_SCRIPT_URL || "").trim();
export const SUPPORT_SCRIPT_TOKEN = (import.meta.env.VITE_SUPPORT_SCRIPT_TOKEN || "").trim();

export function getAppVersion() {
  try {
    const nativeVer = window.RailDipNative?.getAppVersion?.();
    if (nativeVer && String(nativeVer).trim()) {
      return String(nativeVer).trim().replace(/^v/i, "");
    }
  } catch {}
  try {
    if (typeof __APP_VERSION__ !== "undefined" && __APP_VERSION__) {
      return String(__APP_VERSION__).replace(/^v/i, "");
    }
  } catch {}
  return "1.0.0";
}

export function isAndroidApp() {
  return typeof window !== "undefined" && Boolean(window.RailDipNative?.getAppVersion);
}

export function compareVersions(a, b) {
  const pa = String(a || "0").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function openSafeExternalUrl(url) {
  if (!url) return;
  const clean = String(url).trim();
  if (!/^(https:\/\/|mailto:)/i.test(clean)) return;
  try {
    if (window.RailDipNative?.openExternalUrl) {
      window.RailDipNative.openExternalUrl(clean);
      return;
    }
  } catch {}
  window.open(clean, "_blank", "noopener,noreferrer");
}
