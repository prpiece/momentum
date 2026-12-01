// Screenshots any views from the browser build with the dev seed, for side-by-side checks against the mock.
// Usage: node scripts/shot-views.mjs <outDir> today calendar list:<id> settings ... [--dark] [--phone]
// Uses the installed Microsoft Edge, like scripts/screenshots.mjs.
import { mkdirSync } from "node:fs";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const args = process.argv.slice(2);
const out = args.shift();
const theme = args.includes("--dark") ? "dark" : "light";
const phone = args.includes("--phone");
const views = args.filter((a) => !a.startsWith("--"));
mkdirSync(out, { recursive: true });

const PORT = 1432;
const server = await createServer({ server: { port: PORT, strictPort: true }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 } });
  page.on("pageerror", (e) => console.error("pageerror:", e.message));
  await page.goto(`http://localhost:${PORT}/`, { timeout: 180_000 });
  await page.waitForSelector("main", { timeout: 180_000 });
  for (const v of views) {
    const target = v.startsWith("list:first") ? null : v;
    await page.evaluate(
      async ({ target, theme }) => {
        const { useSettings } = await import("/src/stores/settings.ts");
        const ui = await import("/src/stores/ui.ts");
        const { useData } = await import("/src/stores/data.ts");
        useSettings.getState().update({ onboarded: true, theme });
        const first = Object.values(useData.getState().lists).find((l) => l.id !== "inbox");
        ui.go(target ?? `list:${first?.id}`);
        ui.useUi.setState({ toasts: [] });
      },
      { target, theme },
    );
    await page.mouse.move(0, 799);
    await page.waitForTimeout(1200);
    const file = `${out}/${v.replace(/[^a-z0-9]+/gi, "-")}${phone ? "-phone" : ""}${theme === "dark" ? "-dark" : ""}.png`;
    await page.screenshot({ path: file });
    console.log(file);
  }
} finally {
  await browser.close();
  await server.close();
}
