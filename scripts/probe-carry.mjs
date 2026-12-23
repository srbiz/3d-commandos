#!/usr/bin/env node
/** One-off verification probe: knife kill -> T pickup -> drop, plus mute toggle. */
import { inflate } from "@sparticuz/chromium";
import { chromium as pw } from "playwright-core";
import { join } from "node:path";

const BASE = process.env.AUDIT_URL ?? "http://127.0.0.1:5173";
const W = 412, H = 915;

async function launch() {
  const binDir = join(process.cwd(), "node_modules", "@sparticuz", "chromium", "bin");
  try { await inflate(join(binDir, "al2023.tar.br")); } catch { /* already extracted */ }
  process.env.LD_LIBRARY_PATH = ["/tmp/al2023/lib", process.env.LD_LIBRARY_PATH].filter(Boolean).join(":");
  process.env.FONTCONFIG_PATH ??= "/tmp/fonts";
  const mod = await import("@sparticuz/chromium");
  return pw.launch({ executablePath: await mod.default.executablePath(), args: mod.default.args, headless: true });
}

const fail = (msg) => { console.error("PROBE_FAIL:", msg); process.exit(1); };

const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on("pageerror", (err) => pageErrors.push(String(err).slice(0, 300)));

await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 30000 });
await page.waitForSelector(".brand", { timeout: 15000 });
await page.waitForTimeout(1500);

const lastToast = async () => {
  const toasts = page.locator(".game-toast");
  if ((await toasts.count()) === 0) return "";
  return ((await toasts.last().textContent({ timeout: 1500 }).catch(() => "")) ?? "").trim();
};
const state = () =>
  page.evaluate(() => {
    const g = window.__game;
    if (!g) return null;
    const u = g.units[0];
    return { pending: u.pending ? u.pending.type : null, carrying: !!u.carrying, unitAlive: u.alive, dead: g.guards.filter((x) => !x.alive).length };
  });

// 1. Activate the knife (Tiny slot Q) and tap a live sentry. The dev hook
//    projects guard positions; pending tells us instantly whether the tap
//    actually engaged a guard (vs. plain ground) so misses fail fast.
await page.locator(".ability-button").nth(0).tap();
await page.waitForTimeout(200);
let kill = false;
for (let attempt = 0; attempt < 6 && !kill; attempt++) {
  const points = await page.evaluate(() => {
    const g = window.__game;
    if (!g) return null;
    return g.guards
      .filter((x) => x.alive)
      .map((x) => {
        const v = x.rig.group.position.clone().project(g.camera);
        return { x: v.x * 0.5 + 0.5, y: -v.y * 0.5 + 0.5, z: v.z };
      })
      .filter((p) => p.z < 1 && p.y > 0.18 && p.y < 0.75 && (p.x > 0.68 || p.y > 0.64) && !(p.x > 0.83 && p.y < 0.33))
      .sort((a, b) => b.x - a.x); // rightmost first: furthest from the mission panel
  });
  if (!points || points.length === 0) { console.log("attempt", attempt, "no tappable guards"); await page.waitForTimeout(700); continue; }
  let engaged = false;
  for (const p of points) {
    await page.touchscreen.tap(Math.round(W * p.x), Math.round(H * p.y - 18));
    await page.waitForTimeout(400);
    const s = await state();
    if (s && s.pending === "attack") { engaged = true; break; }
  }
  if (!engaged) { console.log("attempt", attempt, "no guard engaged"); continue; }
  console.log("attempt", attempt, "attack engaged, waiting for takedown...");
  for (let i = 0; i < 70; i++) {
    await page.waitForTimeout(500);
    const s = await state();
    if (!s) break;
    if (s.dead > 0) { kill = true; break; }
    if (s.pending !== "attack") { console.log("attack cleared without kill at", i * 0.5, "s"); break; }
    if (pageErrors.length) break;
  }
}
if (pageErrors.length) fail(`page errors after hunt: ${pageErrors.join(" | ")}`);
if (!kill) fail(`never achieved a silent takedown — last toast: "${await lastToast()}"`);
console.log("kill OK —", await lastToast());

// 2. Switch to TAKE (T) and tap the corpse (re-projected each attempt).
await page.keyboard.press("t");
await page.waitForTimeout(250);
const activeTake = await page.locator(".ability-button").nth(3).evaluate((el) => el.classList.contains("active"));
if (!activeTake) fail("T did not activate the take tool");
let pickedUp = false;
for (let attempt = 0; attempt < 5 && !pickedUp; attempt++) {
  const corpse = await page.evaluate(() => {
    const g = window.__game;
    if (!g) return null;
    const c = g.guards.find((x) => !x.alive);
    if (!c) return null;
    const v = c.rig.group.position.clone().project(g.camera);
    return { x: v.x * 0.5 + 0.5, y: -v.y * 0.5 + 0.5, z: v.z };
  });
  if (!corpse || corpse.z >= 1 || corpse.y <= 0.18 || corpse.y >= 0.75 || !((corpse.x > 0.67 || corpse.y > 0.64) && !(corpse.x > 0.83 && corpse.y < 0.33))) {
    fail(`corpse not tappable: ${JSON.stringify(corpse)}`);
  }
  await page.touchscreen.tap(Math.round(W * corpse.x), Math.round(H * corpse.y));
  await page.waitForTimeout(400);
  const s = await state();
  if (!s || s.pending !== "pickup") { console.log("pickup attempt", attempt, "not engaged:", JSON.stringify(corpse), "pending:", s && s.pending, "toast:", await lastToast()); continue; }
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(500);
    const t = await state();
    if (t && t.carrying) { pickedUp = true; break; }
    if (t && t.pending !== "pickup") break;
    if (pageErrors.length) break;
  }
}
if (!pickedUp) fail(`pickup did not complete — last toast: "${await lastToast()}"`);
console.log("pickup OK —", await lastToast());
const instr = await page.locator(".tool-instruction span").textContent({ timeout: 3000 }).catch(() => "");
if (!instr?.includes("lay the body down")) fail(`instruction not dynamic: "${instr}"`);

// 3. Tap open ground to walk there and drop the body.
// Short hop a little away from where the bearer stands (minimizes exposure
// while carrying under alarm fire).
const hop = await page.evaluate(() => {
  const g = window.__game;
  if (!g) return null;
  const v = g.units[0].rig.group.position.clone().project(g.camera);
  return { x: v.x * 0.5 + 0.5, y: -v.y * 0.5 + 0.5 };
});
if (!hop) fail("no unit projection");
const candidates = [
  [hop.x - 0.1, hop.y + 0.05],
  [hop.x + 0.08, hop.y + 0.05],
  [hop.x - 0.05, hop.y - 0.06],
  [hop.x + 0.05, hop.y + 0.09],
  [0.75, 0.7],
].map(([x, y]) => [Math.min(0.92, Math.max(0.68, x)), Math.min(0.74, Math.max(0.4, y))]);
let queuedDrop = false;
for (const [dx, dy] of candidates) {
  await page.touchscreen.tap(Math.round(W * dx), Math.round(H * dy));
  await page.waitForTimeout(400);
  const q = await state();
  if (q?.pending === "drop") { queuedDrop = true; break; }
  if (q && !q.carrying) { queuedDrop = true; break; } // dropped instantly (unreachable point)
}
if (!queuedDrop) fail(`could not queue a drop — state: ${JSON.stringify(await state())} toast: "${await lastToast()}"`);
let dropped = false;
for (let i = 0; i < 60; i++) {
  await page.waitForTimeout(500);
  const t = await state();
  if (t && !t.carrying && t.pending !== "drop") { dropped = true; break; }
  if (t && !t.unitAlive) fail(`bearer died mid-drop — state: ${JSON.stringify(t)} toast: "${await lastToast()}"`);
  if (pageErrors.length) break;
}
if (!dropped) fail(`drop did not complete — state: ${JSON.stringify(await state())} toast: "${await lastToast()}"`);
console.log("drop OK —", await lastToast());

// 4. Mute toggle round-trip (audio engine + persistence).
await page.keyboard.press("m");
await page.waitForTimeout(200);
if ((await page.locator('button[aria-label="Unmute sound"]').count()) !== 1) fail("M did not mute");
await page.keyboard.press("m");
await page.waitForTimeout(200);
if ((await page.locator('button[aria-label="Mute sound"]').count()) !== 1) fail("M did not unmute");
console.log("mute toggle OK");

if (pageErrors.length) fail(`page errors: ${pageErrors.join(" | ")}`);
await page.screenshot({ path: "audit/probe-carry.png" });
console.log("PROBE_OK kill + pickup + drop + mute, zero page errors");
await browser.close();
