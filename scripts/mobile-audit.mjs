#!/usr/bin/env node
/**
 * Mobile-browser audit: drives the game in the bundled Chromium
 * (@sparticuz/chromium + playwright-core) across phone viewports, captures
 * screenshots to audit/, and reports layout/UX findings as JSON.
 *
 * Usage:  npm run audit:mobile        (dev server must be running)
 * Env:    AUDIT_URL   base URL        (default http://127.0.0.1:5173)
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import chromium, { inflate } from "@sparticuz/chromium";
import { chromium as pw } from "playwright-core";

const BASE = process.env.AUDIT_URL ?? "http://127.0.0.1:5173";
const OUT = join(process.cwd(), "audit");

const PIXEL_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";

const PASSES = [
  { name: "portrait", width: 412, height: 915, dsf: 2.625 },
  { name: "small", width: 360, height: 640, dsf: 3 },
  { name: "landscape", width: 844, height: 390, dsf: 2.625 },
];

/** Launch the packaged Chromium (runtime libs extracted manually off-AWS). */
async function launch() {
  const binDir = join(process.cwd(), "node_modules", "@sparticuz", "chromium", "bin");
  if (!existsSync("/tmp/al2023/lib")) await inflate(join(binDir, "al2023.tar.br"));
  process.env.LD_LIBRARY_PATH = ["/tmp/al2023/lib", process.env.LD_LIBRARY_PATH].filter(Boolean).join(":");
  process.env.FONTCONFIG_PATH ??= "/tmp/fonts";
  const executablePath = await chromium.executablePath();
  return pw.launch({ executablePath, args: chromium.args, headless: true });
}

/** Collect viewport/layout health for the current screen. */
async function layoutChecks(page) {
  return page.evaluate(() => {
    // Playwright taps scroll elements into view; reset first so metrics
    // describe the layout at the natural scroll position.
    window.scrollTo(0, 0);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      if (b.width === 0 && b.height === 0) return null;
      return {
        sel,
        x: Math.round(b.x),
        y: Math.round(b.y),
        w: Math.round(b.width),
        h: Math.round(b.height),
        right: Math.round(b.right),
        bottom: Math.round(b.bottom),
      };
    };
    const els = [".topbar", ".brand", ".mission-panel", ".command-dock", ".field-controls"].map(box).filter(Boolean);
    const mp = box(".mission-panel");
    const dock = box(".command-dock");
    const topbar = box(".topbar");
    const overlap = (a, b) => {
      if (!a || !b) return 0;
      const ox = Math.min(a.right, b.right) - Math.max(a.x, b.x);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
      return ox > 0 && oy > 0 ? Math.round(ox * oy) : 0;
    };
    const small = [];
    for (const btn of document.querySelectorAll("button")) {
      const r = btn.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.height < 40 || r.width < 40) {
        small.push({
          label: (btn.getAttribute("aria-label") || btn.textContent || "").trim().replace(/\s+/g, " ").slice(0, 44),
          w: Math.round(r.width),
          h: Math.round(r.height),
        });
      }
    }
    const overflowing = [];
    for (const el of document.querySelectorAll("main *")) {
      const b = el.getBoundingClientRect();
      if (b.width > 0 && b.height > 0 && (b.right > vw + 1 || b.left < -1)) {
        overflowing.push({
          cls: String(el.className || "").slice(0, 70),
          left: Math.round(b.left),
          right: Math.round(b.right),
        });
      }
    }
    return {
      vw,
      vh,
      clientH: document.documentElement.clientHeight,
      scrollW: document.documentElement.scrollWidth,
      overflowX: document.documentElement.scrollWidth - vw,
      boxes: els,
      overlapPanelDock: overlap(mp, dock),
      overlapTopbarPanel: overlap(topbar, mp),
      panelBehindDock: mp && dock ? Math.max(0, mp.bottom - dock.y) : 0,
      dockBelowFold: dock ? Math.max(0, dock.bottom - vh) : 0,
      small,
      overflowing: overflowing.slice(0, 10),
      fonts: document.fonts.status,
    };
  });
}

async function shot(page, name) {
  await page.screenshot({ path: join(OUT, `${name}.png`) });
}

const step = async (findings, label, fn) => {
  try {
    await fn();
  } catch (error) {
    findings.push({ type: "step-failed", step: label, error: String(error).slice(0, 300) });
  }
};

/** Turn layout-check numbers into typed findings (empty when healthy). */
function layoutFindings(label, L) {
  const out = [];
  if (L.overflowX > 0) out.push({ type: "layout", text: `${label}: horizontal overflow of ${L.overflowX}px` });
  if (L.dockBelowFold > 0) out.push({ type: "layout", text: `${label}: command dock extends ${L.dockBelowFold}px below the fold` });
  if (L.panelBehindDock > 0) out.push({ type: "layout", text: `${label}: mission panel extends ${L.panelBehindDock}px behind the command dock` });
  if (L.overlapTopbarPanel > 0) out.push({ type: "layout", text: `${label}: topbar overlaps mission panel by ${L.overlapTopbarPanel}px` });
  if (L.small.length > 0) {
    out.push({
      type: "touch",
      text: `${label}: ${L.small.length} touch target(s) under 40px — ${L.small.slice(0, 6).map((s) => `${s.label} ${s.w}x${s.h}`).join(", ")}`,
    });
  }
  return out;
}

async function runPass(browser, pass) {
  const ctx = await browser.newContext({
    viewport: { width: pass.width, height: pass.height },
    deviceScaleFactor: pass.dsf,
    isMobile: true,
    hasTouch: true,
    userAgent: PIXEL_UA,
  });
  const page = await ctx.newPage();
  const findings = [];
  const envNoise = [];
  const classify = (text) =>
    /fonts\.googleapis|fonts\.gstatic|favicon/i.test(text) ? envNoise : findings;
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const loc = msg.location()?.url ?? "";
    classify(`console: ${msg.text()} ${loc}`).push({
      type: "console-error",
      text: `${msg.text()}${loc ? ` (${loc})` : ""}`.slice(0, 300),
    });
  });
  page.on("pageerror", (err) => findings.push({ type: "pageerror", text: String(err).slice(0, 300) }));
  page.on("requestfailed", (req) =>
    classify(`req: ${req.url()}`).push({ type: "request-failed", url: req.url().slice(0, 200) }),
  );

  const p = `${pass.name}`;
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForSelector(".brand", { timeout: 15000 });
  await page.waitForTimeout(1500); // entry animations

  const webgl = await page.evaluate(() => {
    const c = document.createElement("canvas");
    return { webgl2: !!c.getContext("webgl2") };
  });
  if (!webgl.webgl2) findings.push({ type: "webgl", text: "WebGL2 unavailable — 3D scene cannot render" });

  const layout = await layoutChecks(page);
  findings.push(...layoutFindings(`${p} initial`, layout));
  await shot(page, `${p}-01-initial`);

  // --- drive the game -----------------------------------------------------
  await step(findings, "select-operative", async () => {
    await page.locator(".squad-member").nth(1).tap();
    await page.waitForTimeout(250);
    const active = await page.locator(".squad-member").nth(1).evaluate((el) => el.classList.contains("active"));
    if (!active) findings.push({ type: "drive", text: "squad portrait tap did not select the operative" });
  });

  await step(findings, "move-order", async () => {
    await page.touchscreen.tap(Math.round(pass.width * 0.62), Math.round(pass.height * 0.42));
    await page.waitForTimeout(1400);
    await shot(page, `${p}-02-move`);
  });

  await step(findings, "vision-toggle", async () => {
    await page.locator('button[aria-label*="sightlines"]').first().tap();
    await page.waitForTimeout(200);
    await page.locator('button[aria-label*="sightlines"]').first().tap();
  });

  await step(findings, "zoom-buttons", async () => {
    await page.locator('button[aria-label="Zoom in"]').tap();
    await page.locator('button[aria-label="Zoom out"]').tap();
  });

  await step(findings, "help-panel", async () => {
    await page.locator('button[aria-label="How to play"]').tap();
    await page.waitForSelector('section[aria-label="How to play"]', { timeout: 4000 });
    await page.waitForTimeout(450);
    await shot(page, `${p}-03-help`);
    await page.locator('section[aria-label="How to play"] .modal-close').tap();
  });

  await step(findings, "operations-panel", async () => {
    await page.locator('button[aria-label="Open operations"]').tap();
    await page.waitForSelector('section[aria-label="Choose an operation"]', { timeout: 4000 });
    await page.waitForTimeout(450);
    await shot(page, `${p}-04-operations`);
    await page.locator(".archive-link").tap();
    await page.waitForTimeout(350);
    await shot(page, `${p}-05-archive`);
    await page.locator(".archive-back").tap();
    await page.locator('section[aria-label="Choose an operation"] .modal-close').tap();
  });

  let storeLayout = null;
  await step(findings, "pause-and-store", async () => {
    await page.locator('button[aria-label="Pause game"]').tap();
    await page.waitForSelector('section[aria-label="Game paused"]', { timeout: 4000 });
    await page.waitForTimeout(450);
    await shot(page, `${p}-06-pause`);
    await page.getByRole("button", { name: /FIELD ARMORY/ }).tap();
    await page.waitForSelector('section[aria-label="Field armory"]', { timeout: 4000 });
    await page.waitForTimeout(450);
    await shot(page, `${p}-07-store`);
    storeLayout = await layoutChecks(page);
    await page.locator('section[aria-label="Field armory"] .modal-close').tap();
    await page.waitForTimeout(300);
    // Closing the store must return to the pause menu, not dismiss it.
    const backOnPause = await page.locator('section[aria-label="Game paused"]').isVisible();
    if (!backOnPause) {
      findings.push({ type: "ux", text: "closing the store dismissed the pause menu instead of returning to it" });
    }
  });
  if (storeLayout) findings.push(...layoutFindings(`${p} store`, storeLayout));

  await step(findings, "watch-ad-toast", async () => {
    // Still inside the pause menu: web build should surface feedback.
    await page.getByRole("button", { name: /WATCH AD/ }).tap();
    await page.waitForTimeout(600);
    const toast = page.locator(".game-toast");
    const visible = (await toast.count()) > 0 && (await toast.first().isVisible());
    await shot(page, `${p}-08-watch-ad`);
    if (!visible) {
      findings.push({
        type: "ux",
        text: "watch-ad feedback toast is not visible while a panel is open (toast renders only when panel === 'none' and sits below the overlay z-index)",
      });
    }
    await page.keyboard.press("Escape"); // close pause menu
    await page.waitForTimeout(350);
  });

  await step(findings, "tool-instruction", async () => {
    await page.locator(".ability-button").first().tap();
    await page.waitForSelector(".tool-instruction", { timeout: 3000 });
    await page.waitForTimeout(300);
    await shot(page, `${p}-09-tool`);
    await page.locator(".tool-instruction button").tap();
  });

  await step(findings, "mission-action", async () => {
    await page.locator(".mission-action > button").tap();
    await page.waitForTimeout(900);
    await shot(page, `${p}-10-action`);
  });

  const finalLayout = await layoutChecks(page);
  findings.push(...layoutFindings(`${p} final`, finalLayout));
  await shot(page, `${p}-11-final`);
  await ctx.close();
  return { pass: p, webgl, layout, finalLayout, findings, envNoise };
}

const main = async () => {
  mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const results = [];
  for (const pass of PASSES) {
    console.log(`▶ pass ${pass.name} (${pass.width}×${pass.height})`);
    results.push(await runPass(browser, pass));
  }
  await browser.close();

  const report = { generatedAt: new Date().toISOString(), base: BASE, results };
  writeFileSync(join(OUT, "report.json"), JSON.stringify(report, null, 2));

  let total = 0;
  for (const r of results) {
    console.log(`\n== ${r.pass} == webgl2:${r.webgl.webgl2} overflowX:${r.layout.overflowX}px ` +
      `panelBehindDock:${r.finalLayout.panelBehindDock}px dockBelowFold:${r.finalLayout.dockBelowFold}px ` +
      `smallTargets:${r.layout.small.length} envNoise:${r.envNoise.length}`);
    for (const f of r.findings) {
      total++;
      console.log(`  [${f.type}] ${f.text ?? f.step ?? ""} ${f.error ?? ""}`);
    }
  }
  console.log(`\n${total} finding(s) · screenshots + report.json in audit/`);
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
