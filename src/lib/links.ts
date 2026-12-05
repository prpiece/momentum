import { isTauri } from "../db/client";

/** Public pages (PLAN D186). The opener scope in capabilities/default.json allows any http(s) URL, so every open goes through `openExternal`, which checks `webUrl`. */
export const SITE = "https://prpiece.github.io/momentum/";
export type SitePage = "terms.html" | "privacy.html";

/** Opens a public page in the system browser. */
export const openSite = (page: SitePage) => openExternal(SITE + page);

/** Opens an http(s) URL in the system browser (a new tab in the browser build); anything else is refused. */
export async function openExternal(href: string) {
  const url = webUrl(href);
  const how = linkDecision(href);
  if (!url || how === "refuse") throw new Error("Only http(s) links can be opened.");
  if (how === "ask") {
    const { confirm } = await import("../stores/ui");
    if (!(await confirm("Open this link?", "This link isn't secure (http). Open it anyway?", "Open"))) return;
  }
  if (!isTauri) return void window.open(url, "_blank", "noopener");
  const { openUrl } = await import("@tauri-apps/plugin-opener");
  await openUrl(url);
}

/** https opens directly, plain http asks first, anything else is refused. */
export function linkDecision(href: string | null | undefined): "open" | "ask" | "refuse" {
  const u = webUrl(href);
  return !u ? "refuse" : u.startsWith("http:") ? "ask" : "open";
}

/** The URL if it is plain http(s); anything else (javascript:, file:, custom schemes) is refused (RUST-01). */
export function webUrl(href: string | null | undefined): string | null {
  if (!href) return null;
  try {
    const u = new URL(href);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** Sends clicks (including middle-click) on external links (notes, What's new, update notes) to the system browser instead of navigating the app window. */
export function installLinkGuard() {
  const handle = (e: MouseEvent) => {
    if (e.defaultPrevented) return;
    if (e.type === "click" && e.button !== 0) return;
    if (e.type === "auxclick" && e.button !== 1) return;
    const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
    const href = a?.getAttribute("href");
    if (!a || !href || href.startsWith("#")) return;
    e.preventDefault();
    void openExternal(a.href).catch(() => {});
  };
  document.addEventListener("click", handle);
  document.addEventListener("auxclick", handle);
}
