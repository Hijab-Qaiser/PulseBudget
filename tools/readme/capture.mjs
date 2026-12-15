// Records the README screenshots and GIF frames from the real PulseBudget UI.
//
// Drives headless Microsoft Edge (or Chrome) over the DevTools protocol against a running UI and backend.
// No npm dependencies: Node 22+ (global fetch and WebSocket). Every image shows the real application and the
// experiments stored by the backend; nothing is mocked. The interactive GIFs add a drawn pointer (an overlay that
// follows the real mouse events) so viewers can see what is being clicked.
//
//   node tools/readme/capture.mjs                    # every scene except "live" (never starts an experiment)
//   node tools/readme/capture.mjs live               # ALSO starts one real 5 s experiment on the QNX guest
//   node tools/readme/capture.mjs stills,safety      # only the listed scenes
//
// Scenes
//   stills       command-centre, experiment-lab, analytics, result, vault             (PNG, 1600 x 1000 at 2x;
//                result panels at 1440 px wide)
//   compare      comparison workspace for PB_COMPARE_IDS                                (PNG)
//   safety       a safety-stopped run (default: the first one stored)                   (PNG)
//   pool         a private-pool run with rejected sends (default: the first one stored) (PNG)
//   drawer       the Vault drawer for PB_DRAWER_ID                                      (PNG, pack only)
//   report       the Export menu (HTML report, JSON, CSV) for PB_RUN_ID                 (PNG, pack only)
//   walkthrough  navigation through the four screens                                    (GIF frames)
//   presets      scenario presets updating the configuration and schedule preview       (GIF frames)
//   analytics    histogram hover, then a comparison chosen and run in the workspace     (GIF frames)
//   vault        search, open a run, replay its recorded timeline                       (GIF frames)
//   live         one real experiment on the QNX guest, then its result                  (GIF frames + PNG)
//
// Environment (ids may be unique prefixes)
//   PB_UI_URL        UI to record (default http://127.0.0.1:4173, the production build served by `npm run preview`)
//   PB_API_URL       backend (default http://127.0.0.1:8000)
//   PB_RUN_ID        run for the analytics, result and report stills (default: latest completed real-QNX run)
//   PB_COMPARE_IDS   baseline,candidate,... for the comparison scenes (compare scenes are skipped when unset)
//   PB_SAFETY_ID, PB_POOL_ID, PB_DRAWER_ID, PB_VAULT_QUERY, PB_VAULT_RUN_ID   overrides for those scenes
//   PB_MEDIA_DIR     README media folder (default docs/media)
//   PB_PACK_DIR      optional second folder for a numbered presentation pack
//
// GIF scenes pause the backdrop's slow ambient colour drift so the GIFs stay small; everything else is as rendered.
//
// Stills are written directly. GIF frames go to $TEMP/pulsebudget-readme/frames; run tools/readme/encode.py next.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MEDIA = process.env.PB_MEDIA_DIR || join(ROOT, 'docs', 'media');
const PACK = process.env.PB_PACK_DIR || null;
const WORK = join(tmpdir(), 'pulsebudget-readme');
const UI = process.env.PB_UI_URL || 'http://127.0.0.1:4173';
const API = process.env.PB_API_URL || 'http://127.0.0.1:8000';
const DEFAULT_SCENES = ['stills', 'compare', 'safety', 'pool', 'drawer', 'report', 'walkthrough', 'presets', 'analytics', 'vault'];
const arg = process.argv[2];
const SCENES = arg === 'live' ? ['live', ...DEFAULT_SCENES] : arg ? arg.split(',') : DEFAULT_SCENES;
const BROWSER = process.env.PB_BROWSER || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find(existsSync);
const PORT = 9333;
const [W, H] = [1600, 1000]; // every still and GIF uses this viewport (the Vault table fits without clipping) ...
const RESULT_W = 1440; // ... except result-panel shots: at 1600 px the Lab adds a log column and the panel narrows
const PRESET = 'Robotics control notifications'; // constant 2,000 pulses/s for 5 s
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!BROWSER) throw new Error('No Edge/Chrome found: set PB_BROWSER to its executable');
const health = await (await fetch(`${API}/api/health`)).json().catch(() => null);
if (!health) throw new Error(`Backend not reachable at ${API}`);
mkdirSync(MEDIA, { recursive: true }); mkdirSync(WORK, { recursive: true });
if (PACK) mkdirSync(PACK, { recursive: true });

// --- stored runs ------------------------------------------------------------------------------------------------
async function realRuns() {
  const { items } = await (await fetch(`${API}/api/tests?limit=500`)).json();
  return items.filter((e) => e.data_source === 'qnx_native_engine' && e.has_result);
}
let runs = await realRuns();
const pick = (value, fallback) => {
  if (!value) return fallback ?? null;
  const hit = runs.filter((e) => e.id.startsWith(value));
  if (hit.length !== 1) throw new Error(`id "${value}" matches ${hit.length} stored real-QNX runs`);
  return hit[0].id;
};
const nameOf = (id) => runs.find((e) => e.id === id)?.name ?? id;

// --- browser + CDP -------------------------------------------------------------------------------------------------
const profile = join(WORK, 'browser-profile');
rmSync(profile, { recursive: true, force: true });
const browser = spawn(BROWSER, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
let targets = [];
for (let i = 0; i < 50 && !targets.some((t) => t.type === 'page'); i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch { await sleep(200); }
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0; const pending = new Map(); const listeners = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
  else if (m.method) [...listeners].forEach((l) => l(m));
});
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
const once = (method) => new Promise((r) => { const l = (m) => { if (m.method === method) { listeners.splice(listeners.indexOf(l), 1); r(m.params); } }; listeners.push(l); });
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.text}: ${expression.slice(0, 160)}`);
  return r.result.value;
};
await send('Page.enable'); await send('Runtime.enable');

const viewport = (width, height, dpr = 1, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
async function go(url, settle = 2500) {
  // Re-navigating to the URL already shown may not fire a load event, so never wait for one indefinitely.
  const loaded = once('Page.loadEventFired'); await send('Page.navigate', { url });
  await Promise.race([loaded, sleep(15000)]);
  await evaluate('document.fonts.ready.then(() => true)'); await sleep(settle);
}
function save(data, media, pack) {
  const buf = Buffer.from(data, 'base64');
  if (media) { writeFileSync(join(MEDIA, media), buf); console.log('  saved ' + join(MEDIA, media)); }
  if (pack && PACK) { writeFileSync(join(PACK, pack), buf); console.log('  saved ' + join(PACK, pack)); }
}
async function shot(media, pack, clip, beyond = true) {
  if (!media && !(pack && PACK)) return;
  const params = { format: 'png' };
  // captureBeyondViewport re-lays out the page, which restarts chart entrance animations: pass beyond=false for
  // charts and make the viewport tall enough instead.
  if (clip) Object.assign(params, { captureBeyondViewport: beyond, clip: { ...clip, scale: 1 } });
  const { data } = await send('Page.captureScreenshot', params);
  save(data, media, pack);
}
const rectOf = (sel, pad = 0) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null;
  const r = e.getBoundingClientRect(); return { x: r.left + scrollX - ${pad}, y: r.top + scrollY - ${pad}, width: r.width + ${2 * pad}, height: r.height + ${2 * pad} }; })()`);
// The result panel down to (not including) its Smart Advisor card.
async function shotResultTop(media, pack) {
  await waitFor('[aria-label="Experiment result"]', 8000).catch(() => {});
  const r = await evaluate(`(() => { const e = document.querySelector('[aria-label="Experiment result"]'); if (!e) return null;
    const a = e.querySelector('[aria-label="Smart Advisor"]'); const r = e.getBoundingClientRect();
    const bottom = a ? a.getBoundingClientRect().top - 8 : r.bottom;
    return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: bottom - r.top }; })()`);
  if (r) await shot(media, pack, r); else console.warn(`  missing result panel, skipped ${media || pack}`);
}
async function shotOf(sel, media, pack, pad = 0) {
  await waitFor(sel, 8000).catch(() => {});
  const r = await rectOf(sel, pad);
  if (r) await shot(media, pack, r); else console.warn(`  missing ${sel}, skipped ${media || pack}`);
}
const unionRect = (sels, pad) => evaluate(`(() => { const rs = ${JSON.stringify(sels)}.map((s) => document.querySelector(s)).filter(Boolean).map((e) => e.getBoundingClientRect());
  const l = Math.min(...rs.map((r) => r.left)), t = Math.min(...rs.map((r) => r.top)), R = Math.max(...rs.map((r) => r.right)), B = Math.max(...rs.map((r) => r.bottom));
  return { x: l + scrollX - ${pad}, y: t + scrollY - ${pad}, width: R - l + ${2 * pad}, height: B - t + ${2 * pad} }; })()`);
const clickIn = (scope, text) => evaluate(`(() => { const root = document.querySelector(${JSON.stringify(scope)}); if (!root) return false;
  const b = [...root.querySelectorAll('button')].find((x) => x.innerText.replace(/\\s+/g, ' ').includes(${JSON.stringify(text)}) && !x.disabled);
  if (!b) return false; b.click(); return true; })()`);
async function waitFor(sel, ms = 20000) {
  const t0 = Date.now();
  while (!(await evaluate(`!!document.querySelector(${JSON.stringify(sel)})`))) {
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${sel}`);
    await sleep(250);
  }
}
const pinTop = (sel, offset = 12) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false;
  window.scrollTo(0, e.getBoundingClientRect().top + scrollY - ${offset}); return true; })()`);

// --- pointer, clicks and typing (interactive GIFs) ----------------------------------------------------------------
// A drawn pointer and click ripple that follow the real mouse events dispatched below. Overlay only: the
// application itself is not modified.
const POINTER_JS = `(() => { if (document.getElementById('__pb_pointer')) return true;
  const p = document.createElement('div'); p.id = '__pb_pointer';
  p.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M5 2.8 19.2 12l-6.3 1.3 3.7 7.1-2.7 1.4-3.7-7.2L5 19.1z" fill="#2a1f3d" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  Object.assign(p.style, { position: 'fixed', left: '0', top: '0', zIndex: '2147483647', pointerEvents: 'none', transform: 'translate(-80px,-80px)', filter: 'drop-shadow(0 2px 3px rgb(42 31 61 / .3))' });
  const ring = document.createElement('div'); ring.id = '__pb_ring';
  Object.assign(ring.style, { position: 'fixed', left: '0', top: '0', width: '36px', height: '36px', margin: '-18px 0 0 -18px', borderRadius: '50%',
    background: 'rgb(232 87 126 / .32)', boxShadow: '0 0 0 2px rgb(232 87 126 / .45)', zIndex: '2147483646', pointerEvents: 'none', opacity: '0' });
  document.documentElement.append(ring, p);
  addEventListener('mousemove', (e) => { p.style.transform = 'translate(' + (e.clientX - 5) + 'px,' + (e.clientY - 3) + 'px)'; }, true);
  addEventListener('mousedown', (e) => {
    ring.style.left = e.clientX + 'px'; ring.style.top = e.clientY + 'px';
    ring.animate([{ opacity: 1, transform: 'scale(.35)' }, { opacity: 0, transform: 'scale(1.5)' }], { duration: 550, easing: 'ease-out' });
  }, true);
  return true; })()`;
// The backdrop's colour fields drift continuously (34-47 s cycles), so every frame differs everywhere and GIFs
// balloon. GIF scenes pause that slow drift (page-change lighting transitions still play); stills are unaffected.
const CALM_JS = `(() => { if (!document.getElementById('__pb_calm')) { const s = document.createElement('style'); s.id = '__pb_calm';
  s.textContent = '.pb-field > span { animation-play-state: paused !important; }'; document.head.append(s); } return true; })()`;
const calm = () => evaluate(CALM_JS);
let mouse = { x: 1100, y: 160 };
const pointer = async () => { await calm(); await evaluate(POINTER_JS); await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mouse.x, y: mouse.y }); };
// Time-based easing: the move lasts `ms` however long each dispatched event takes to round-trip.
async function moveTo(x, y, ms = 750) {
  const { x: x0, y: y0 } = mouse; const t0 = Date.now();
  for (;;) {
    const t = Math.min(1, (Date.now() - t0) / ms); const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + (x - x0) * e, y: y0 + (y - y0) * e });
    if (t >= 1) break;
    await sleep(12);
  }
  mouse = { x, y };
}
async function click(x, y, ms) {
  await moveTo(x, y, ms); await sleep(180);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await sleep(90);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}
// `find` is a JS expression yielding an element. It is scrolled into view (smoothly) if it is off screen.
async function centerOf(find, label) {
  const p = await evaluate(`(async () => { const e = ${find}; if (!e) return null;
    let r = e.getBoundingClientRect();
    if (r.top < 70 || r.bottom > innerHeight - 30) { e.scrollIntoView({ behavior: 'smooth', block: 'center' }); await new Promise((ok) => setTimeout(ok, 900)); r = e.getBoundingClientRect(); }
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!p) throw new Error(`element not found: ${label}`);
  return p;
}
async function clickOn(find, label, ms) { const p = await centerOf(find, label); await click(p.x, p.y, ms); }
async function hoverOn(find, label, ms) { const p = await centerOf(find, label); await moveTo(p.x, p.y, ms); }
async function type(text, perChar = 110) { for (const ch of text) { await send('Input.insertText', { text: ch }); await sleep(perChar); } }
async function smoothScrollTo(find, offset = 16, settle = 1100) {
  await evaluate(`(() => { const e = ${find}; if (!e) return false; window.scrollTo({ top: e.getBoundingClientRect().top + scrollY - ${offset}, behavior: 'smooth' }); return true; })()`);
  await sleep(settle);
}
const smoothScrollBy = async (dy, settle = 1100) => { await evaluate(`window.scrollBy({ top: ${dy}, behavior: 'smooth' }); true`); await sleep(settle); };
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const withText = (sel, text, scope = 'document') =>
  `[...${scope}.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.innerText.replace(/\\s+/g, ' ').includes(${JSON.stringify(text)}))`;

// --- frame recording -----------------------------------------------------------------------------------------------
function writeList(dir, frames, holdLastMs) {
  let list = '';
  frames.forEach((fr, k) => { const next = frames[k + 1]?.ts ?? fr.ts + holdLastMs; list += `file '${fr.f}'\nduration ${Math.max(0.02, (next - fr.ts) / 1000).toFixed(3)}\n`; });
  writeFileSync(join(dir, 'list.txt'), list + `file '${frames.at(-1).f}'\n`);
}
const freshDir = (name) => { const d = join(WORK, 'frames', name); rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true }); return d; };

// Screenshot loop over a (possibly moving) document-space clip. `step()` runs after each frame; return true to stop.
async function recordClip(name, maxMs, getClip, step, fps = 10) {
  const d = freshDir(name); const frames = []; const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    const ts = Date.now();
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { ...(await getClip()), scale: 1 } });
    const f = `f_${String(frames.length).padStart(4, '0')}.png`; writeFileSync(join(d, f), Buffer.from(data, 'base64')); frames.push({ f, ts });
    if (await step()) break;
    const wait = 1000 / fps - (Date.now() - ts); if (wait > 0) await sleep(wait);
  }
  writeList(d, frames, 1500); console.log(`  ${name}: ${frames.length} frames`);
}

// Page.startScreencast: smooth, at 1x, and only when pixels change. Runs `script`, then keeps recording `tailMs`.
async function screencast(name, script, { tailMs = 1800, holdLastMs = 2200 } = {}) {
  const d = freshDir(name); const frames = [];
  const onFrame = (m) => {
    if (m.method !== 'Page.screencastFrame') return;
    const f = `f_${String(frames.length).padStart(4, '0')}.png`;
    writeFileSync(join(d, f), Buffer.from(m.params.data, 'base64')); frames.push({ f, ts: m.params.metadata.timestamp * 1000 });
    send('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {});
  };
  listeners.push(onFrame);
  await send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  try { await script(); await sleep(tailMs); } finally {
    await send('Page.stopScreencast'); listeners.splice(listeners.indexOf(onFrame), 1);
  }
  writeList(d, frames, holdLastMs); console.log(`  ${name}: ${frames.length} frames`);
  return d;
}

// --- scenes --------------------------------------------------------------------------------------------------------
const RUN = pick(process.env.PB_RUN_ID, runs.find((e) => e.status === 'completed')?.id);
const COMPARE = (process.env.PB_COMPARE_IDS || '').split(',').filter(Boolean).map((v) => pick(v));
const SAFETY = pick(process.env.PB_SAFETY_ID, runs.find((e) => e.status === 'safety_stopped')?.id);
const POOL = pick(process.env.PB_POOL_ID, runs.find((e) => e.status === 'completed' && e.config?.pool_size && e.summary?.send_failed > 0)?.id);
const DRAWER = pick(process.env.PB_DRAWER_ID, RUN);
const VAULT_RUN = pick(process.env.PB_VAULT_RUN_ID, POOL);
const VAULT_QUERY = process.env.PB_VAULT_QUERY || 'pool';

try {
  if (SCENES.includes('live')) {
    // Starts ONE real experiment on the QNX guest (constant 2,000 pulses/s, 5 s) and records the Lab.
    console.log('live: starting a real QNX experiment');
    const h = await (await fetch(`${API}/api/health`)).json();
    if (h.active_experiment_id) throw new Error('An experiment is already running');
    if (!h.qnx_configured) throw new Error('QNX is not configured; the live scene needs a real guest');
    await viewport(W, 1320, 1); // tall enough for the whole run panel, including the live Pulse activity chart
    await go(`${UI}/lab`, 1000);
    await waitFor('[aria-label="Run controls"]'); await sleep(2000);
    await evaluate('window.scrollTo(0, 0); true'); await pointer();
    const active = async () => (await (await fetch(`${API}/api/health`)).json()).active_experiment_id;
    let seen = false; let doneAt = 0;
    const d = await screencast('live', async () => {
      await sleep(600);
      await clickOn(withText(`[aria-label="Scenario presets"] button`, PRESET), 'preset'); await sleep(1400);
      await clickOn(withText(`[aria-label="Run controls"] button`, 'Start Experiment'), 'Start Experiment', 900);
      await moveTo(mouse.x + 260, mouse.y + 120, 900);
      for (const t0 = Date.now(); Date.now() - t0 < 60000;) {
        const a = await active(); if (a) seen = true;
        if (seen && !a) { doneAt = Date.now(); break; }
        await sleep(200);
      }
      if (!doneAt) throw new Error('the live experiment did not finish within 60 s');
    }, { tailMs: 3500, holdLastMs: 3000 });
    // The run panel, viewport-relative, for the README crop.
    const crop = await evaluate(`(() => { const rs = ['[aria-label="Run controls"]', '[aria-label="Live monitoring"]']
      .map((s) => document.querySelector(s)).filter(Boolean).map((e) => e.getBoundingClientRect());
      const l = Math.min(...rs.map((r) => r.left)), t = Math.min(...rs.map((r) => r.top));
      const R = Math.max(...rs.map((r) => r.right)), B = Math.min(innerHeight, Math.max(...rs.map((r) => r.bottom)));
      return { x: Math.max(0, l - 12), y: Math.max(0, t - 12), width: R - l + 24, height: B - t + 24 }; })()`);
    writeFileSync(join(d, 'crop.json'), JSON.stringify(crop));
    const liveId = await evaluate('new URLSearchParams(location.search).get("run")');
    console.log('  run', liveId);
    runs = await realRuns();
    if (liveId) {
      await viewport(W, H, 2);
      await go(`${UI}/lab?run=${liveId}`, 1000);
      await waitFor('[aria-label="Experiment result"]').catch(() => {}); await sleep(3000);
      await pinTop('[aria-label="Experiment result"]', 24); await sleep(500);
      await shot(null, '03-live-qnx-run-result.png');
    }
  }
  if (SCENES.includes('stills')) {
    // One framing for every screen: a 1600 x 1000 viewport at 2x.
    console.log('stills');
    await viewport(W, H, 2);
    await go(`${UI}/`, 4500);
    await shot('command-centre.png', '01-command-centre.png');
    await go(`${UI}/lab`, 1000);
    await waitFor('[aria-label="Scenario presets"]'); await sleep(2000);
    await clickIn('[aria-label="Scenario presets"]', PRESET); await sleep(1500);
    await evaluate('window.scrollTo(0, 0); true'); await sleep(300);
    await shot('experiment-lab.png', '02-experiment-lab.png');
    if (RUN) {
      console.log('  run', nameOf(RUN));
      await go(`${UI}/analytics?id=${RUN}`, 1000);
      await waitFor('[aria-label="Key measurements"]').catch(() => {}); await sleep(3000);
      await shot('analytics.png', '04-intelligence-analytics.png');
      await viewport(RESULT_W, 900, 2);
      await go(`${UI}/lab?run=${RUN}`, 1000);
      await waitFor('[aria-label="Experiment result"]').catch(() => {}); await sleep(3000);
      await shotOf('[aria-label="Experiment result"]', 'result.png', null);
      await viewport(W, H, 2);
    } else console.warn('  no completed real-QNX run: skipped analytics and result stills');
    await go(`${UI}/vault`, 1000);
    await waitFor('[aria-label="Experiments"]').catch(() => {}); await sleep(2500);
    await shot('vault.png', '06-experiment-vault.png');
  }
  if (SCENES.includes('compare') && COMPARE.length > 1) {
    console.log('compare:', COMPARE.map(nameOf).join(' | '));
    await viewport(W, 1500, 2); // tall enough to hold the whole workspace (see shot())
    await go(`${UI}/analytics?id=${COMPARE[0]}&compare=${COMPARE.slice(1).join(',')}`, 1500);
    await waitFor('#compare table', 20000).catch(() => {}); await sleep(2000); // the page scrolls the workspace into view
    await pinTop('#compare', 16); await sleep(3000);
    const r = await evaluate(`(() => { const r = document.querySelector('#compare').getBoundingClientRect();
      return { x: r.left + scrollX - 12, y: r.top + scrollY - 12, width: r.width + 24, height: Math.min(r.height + 24, innerHeight - r.top + 12) }; })()`);
    await shot('comparison.png', '05-analytics-comparison.png', r, false);
  }
  if (SCENES.includes('safety') && SAFETY) {
    console.log('safety:', nameOf(SAFETY));
    await viewport(RESULT_W, 900, 2);
    await go(`${UI}/lab?run=${SAFETY}`, 1000);
    await waitFor('[aria-label="Experiment result"]').catch(() => {}); await sleep(3000);
    await shotResultTop('safety-stop.png', '08-safety-stop-classification.png');
  }
  if (SCENES.includes('pool') && POOL) {
    console.log('pool:', nameOf(POOL));
    await viewport(RESULT_W, 900, 2);
    await go(`${UI}/lab?run=${POOL}`, 1000);
    await waitFor('[aria-label="Experiment result"]').catch(() => {}); await sleep(3000);
    await shotResultTop('pool-exhaustion.png', '09-private-pulse-pool-exhaustion.png');
  }
  if (SCENES.includes('drawer') && DRAWER) {
    console.log('drawer:', nameOf(DRAWER));
    await viewport(W, H, 2);
    await go(`${UI}/vault`, 1000);
    await waitFor('[aria-label="Experiments"] table').catch(() => {}); await sleep(2000);
    await evaluate(`(() => { const i = document.querySelector('input[type=search]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      set.call(i, ${JSON.stringify(DRAWER.slice(0, 8))}); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(1200);
    await evaluate(`(() => { const b = ${withText('[aria-label="Experiments"] td button', nameOf(DRAWER))}; b.click(); return true; })()`);
    await sleep(2500);
    await shot(null, '07-vault-experiment-drawer.png');
  }
  if (SCENES.includes('report') && RUN) {
    console.log('report:', nameOf(RUN));
    await viewport(W, H, 2);
    await go(`${UI}/analytics?id=${RUN}`, 1000);
    await waitFor('[aria-label="Key measurements"]').catch(() => {}); await sleep(2500);
    await evaluate(`(() => { const b = ${withText('header button', 'Export')}; b.click(); return true; })()`);
    await sleep(2000);
    await shot(null, '10-report-and-data-export.png');
  }
  if (SCENES.includes('walkthrough')) {
    console.log('walkthrough');
    await viewport(W, H, 1);
    await go(`${UI}/`, 4500); await pointer();
    const nav = (label) => withText('[aria-label="Main navigation"] a', label);
    await screencast('walkthrough', async () => {
      await sleep(1200);
      await hoverOn(q('[aria-label="Performance overview"] .recharts-surface'), 'overview chart', 900); await sleep(400);
      await moveTo(mouse.x + 140, mouse.y, 1100); await sleep(700);
      await clickOn(nav('Experiment Lab'), 'Lab link', 1000); await sleep(2600);
      await clickOn(withText('[aria-label="Scenario presets"] button', 'Automotive sensor notification bursts'), 'preset', 900); await sleep(2200);
      await clickOn(nav('Intelligence'), 'Analytics link', 1000); await sleep(2800);
      await hoverOn(q('[aria-label="Latency histogram"] .recharts-surface'), 'histogram', 900); await sleep(400);
      await moveTo(mouse.x + 160, mouse.y + 10, 1200); await sleep(800);
      await clickOn(nav('Experiment Vault'), 'Vault link', 1000); await sleep(2600);
      await moveTo(760, 640, 1000);
    }, { tailMs: 1200 });
  }
  if (SCENES.includes('presets')) {
    console.log('presets');
    await viewport(W, 1900, 1); // tall enough for the tallest form plus the pattern preview
    await go(`${UI}/lab`, 1000);
    await waitFor('[aria-label="Experiment configuration"]'); await sleep(2000);
    // Room below the page so every preset's form can be pinned to the same spot (the space is outside the crop).
    await evaluate(`document.body.style.paddingBottom = '1200px'; true`);
    await calm(); await clickIn('[aria-label="Scenario presets"]', PRESET); await sleep(800);
    await pinTop('[aria-label="Experiment configuration"]'); await sleep(800);
    const order = ['Automotive sensor notification bursts', 'High-load pulse communication', 'Periodic timer-style notifications', 'Private pulse pool isolation', PRESET];
    const box = () => evaluate(`(() => { const a = document.querySelector('[aria-label="Experiment configuration"]').getBoundingClientRect();
      const b = document.querySelector('[aria-label="Stress pattern preview"]').getBoundingClientRect();
      return { l: Math.min(a.left, b.left), t: Math.min(a.top, b.top), r: Math.max(a.right, b.right), b: Math.max(a.bottom, b.bottom) }; })()`);
    let crop = await box();
    const grow = (c) => { crop = { l: Math.min(crop.l, c.l), t: Math.min(crop.t, c.t), r: Math.max(crop.r, c.r), b: Math.max(crop.b, c.b) }; };
    const d = await screencast('presets', async () => {
      await sleep(1500);
      for (const name of order) {
        await clickIn('[aria-label="Scenario presets"]', name); await sleep(150);
        await pinTop('[aria-label="Experiment configuration"]'); await sleep(700); grow(await box()); await sleep(2000);
      }
    }, { tailMs: 200, holdLastMs: 1500 });
    const vh = await evaluate('innerHeight');
    const t = Math.max(0, crop.t - 12);
    writeFileSync(join(d, 'crop.json'), JSON.stringify({ x: crop.l - 12, y: t, width: crop.r - crop.l + 24, height: Math.min(vh, crop.b + 12) - t }));
  }
  if (SCENES.includes('analytics') && COMPARE.length > 1) {
    console.log('analytics:', nameOf(COMPARE[0]));
    await viewport(W, H, 1);
    await go(`${UI}/analytics?id=${COMPARE[0]}`, 1500);
    await waitFor('[aria-label="Latency histogram"]').catch(() => {}); await sleep(2000); await pointer();
    await screencast('analytics', async () => {
      await sleep(900);
      await smoothScrollTo(q('[aria-label="Latency histogram"]'), 120);
      const box = await evaluate(`(() => { const r = ${q('[aria-label="Latency histogram"] .recharts-surface')}.getBoundingClientRect(); return { l: r.left, r: r.right, y: r.top + r.height * 0.55 }; })()`);
      await moveTo(box.l + 40, box.y, 900);
      await moveTo(box.l + (box.r - box.l) * 0.18, box.y, 1300); await sleep(700);
      await moveTo(box.l + (box.r - box.l) * 0.45, box.y, 1500); await sleep(900);
      await evaluate('window.scrollTo({ top: 0, behavior: "smooth" }); true'); await sleep(900);
      await clickOn(withText('header button, main button', 'Compare'), 'Compare button', 900); await sleep(1600);
      for (const id of COMPARE.slice(1)) {
        await clickOn(`(() => { const li = ${withText('[aria-label="Candidate runs"] li', nameOf(id).slice(0, 40))}; return li && (li.querySelector('input,button,label') || li); })()`, nameOf(id), 650);
        await sleep(450);
      }
      await clickOn(withText('#compare button', 'Compare'), 'run comparison', 800);
      await waitFor('#compare table', 20000); await sleep(1400);
      await smoothScrollTo(q('#compare'), 16, 1600); await sleep(1800);
      await smoothScrollBy(520, 1600); await sleep(1600);
    }, { tailMs: 1200 });
  }
  if (SCENES.includes('vault') && VAULT_RUN) {
    console.log('vault:', nameOf(VAULT_RUN));
    await viewport(W, H, 1);
    await go(`${UI}/vault`, 1500);
    await waitFor('[aria-label="Experiments"] table').catch(() => {}); await sleep(1500); await pointer();
    await screencast('vault', async () => {
      await sleep(900);
      await clickOn(q('input[type=search]'), 'search', 900); await sleep(300);
      await type(VAULT_QUERY, 140); await sleep(1300);
      await clickOn(withText('[aria-label="Experiments"] td button', nameOf(VAULT_RUN)), 'run row', 1000); await sleep(2200);
      await clickOn(withText('[role="dialog"] button', 'Replay recorded timeline'), 'replay toggle', 1000); await sleep(1800);
      await clickOn(q('[aria-label="Play back the recording"]'), 'play', 900);
      await moveTo(mouse.x + 120, mouse.y + 60, 800);
      await sleep(4500);
    }, { tailMs: 1500 });
  }
} finally {
  ws.close(); browser.kill();
}
