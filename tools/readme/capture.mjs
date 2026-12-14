// Records the README screenshots and GIF frames from the real PulseBudget UI.
//
// Drives headless Microsoft Edge (or Chrome) over the DevTools protocol against the running dev UI and backend.
// No npm dependencies: Node 22+ (global fetch and WebSocket).
//
//   node tools/readme/capture.mjs                 # stills + hero and presets GIFs  (never starts an experiment)
//   node tools/readme/capture.mjs live            # ALSO starts one real 5 s experiment on the QNX guest
//   node tools/readme/capture.mjs stills,hero     # only some scenes
//
// Scenes: stills, hero, presets, live.  Stills go to docs/media/, GIF frames to $TEMP/pulsebudget-readme/.
// PB_RUN_ID picks the experiment shown in the Analytics and result stills (default: latest completed real-QNX run).
// Then run tools/readme/encode.py to turn the frames into GIFs.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MEDIA = join(ROOT, 'docs', 'media');
const WORK = join(tmpdir(), 'pulsebudget-readme');
const UI = process.env.PB_UI_URL || 'http://127.0.0.1:5173';
const API = process.env.PB_API_URL || 'http://127.0.0.1:8000';
const arg = process.argv[2];
const SCENES = arg === 'live' ? ['stills', 'hero', 'presets', 'live'] : (arg || 'stills,hero,presets').split(',');
const BROWSER = process.env.PB_BROWSER || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find(existsSync);
const PORT = 9333;
const PRESET = 'Robotics control notifications'; // constant 2,000 pulses/s for 5 s
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!BROWSER) throw new Error('No Edge/Chrome found: set PB_BROWSER to its executable');
const health = await (await fetch(`${API}/api/health`)).json().catch(() => null);
if (!health) throw new Error(`Backend not reachable at ${API}`);
mkdirSync(MEDIA, { recursive: true }); mkdirSync(WORK, { recursive: true });

// --- browser + CDP -------------------------------------------------------------------------------------------------
const profile = join(WORK, 'browser-profile');
rmSync(profile, { recursive: true, force: true });
const browser = spawn(BROWSER, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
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
  if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.text}: ${expression.slice(0, 120)}`);
  return r.result.value;
};
await send('Page.enable'); await send('Runtime.enable');

const viewport = (width, height, dpr = 1, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
async function go(url, settle = 2500) {
  const loaded = once('Page.loadEventFired'); await send('Page.navigate', { url }); await loaded;
  await evaluate('document.fonts.ready.then(() => true)'); await sleep(settle);
}
async function shot(file, clip) {
  const params = { format: 'png' };
  if (clip) Object.assign(params, { captureBeyondViewport: true, clip: { ...clip, scale: 1 } });
  const { data } = await send('Page.captureScreenshot', params);
  writeFileSync(join(MEDIA, file), Buffer.from(data, 'base64')); console.log('  saved docs/media/' + file);
}
const rectOf = (sel) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null;
  const r = e.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }; })()`);
async function shotOf(sel, file) { await waitFor(sel, 8000).catch(() => {}); const r = await rectOf(sel); if (r) await shot(file, r); else console.warn(`  missing ${sel}, skipped ${file}`); }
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
const pinTop = (sel) => evaluate(`(() => { document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'start' }); window.scrollBy(0, -12); return true; })()`);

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

// Page.startScreencast: smooth, but always at 1x and only when pixels change.
async function screencast(name, maxMs, { during, until } = {}) {
  const d = freshDir(name); const frames = [];
  const onFrame = (m) => {
    if (m.method !== 'Page.screencastFrame') return;
    const f = `f_${String(frames.length).padStart(4, '0')}.png`;
    writeFileSync(join(d, f), Buffer.from(m.params.data, 'base64')); frames.push({ f, ts: m.params.metadata.timestamp * 1000 });
    send('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {});
  };
  listeners.push(onFrame);
  await send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  const t0 = Date.now(); if (during) during().catch((e) => console.error('  ', e.message));
  while (Date.now() - t0 < maxMs && !(until && (await until()))) await sleep(150);
  await send('Page.stopScreencast'); listeners.splice(listeners.indexOf(onFrame), 1);
  writeList(d, frames, 1800); console.log(`  ${name}: ${frames.length} frames`);
  return d;
}

const latestQnxRun = async () => {
  const { items } = await (await fetch(`${API}/api/tests`)).json();
  return items.find((e) => e.status === 'completed' && e.data_source === 'qnx_native_engine')?.id;
};

try {
  if (SCENES.includes('live')) {
    // Starts ONE real experiment on the QNX guest (constant 2,000 pulses/s, 5 s) and records the run panel.
    console.log('live: starting a real QNX experiment');
    if (health.active_experiment_id) throw new Error('An experiment is already running');
    if (!health.qnx_configured) throw new Error('QNX is not configured; the live scene needs a real guest');
    await viewport(1440, 1100, 1);
    await go(`${UI}/lab`, 1000);
    await waitFor('[aria-label="Run controls"]'); await sleep(2000);
    if (!(await clickIn('[aria-label="Scenario presets"]', PRESET))) throw new Error(`preset not found: ${PRESET}`);
    await sleep(1200); await evaluate('window.scrollTo(0, 0); true'); await sleep(600);
    const active = async () => (await (await fetch(`${API}/api/health`)).json()).active_experiment_id;
    let seen = false; let doneAt = 0;
    const d = await screencast('live', 60000, {
      during: async () => { await sleep(1000); if (!(await clickIn('[aria-label="Run controls"]', 'Start Experiment'))) throw new Error('Start button not found'); },
      until: async () => { const a = await active(); if (a) seen = true; if (seen && !a && !doneAt) doneAt = Date.now(); return doneAt && Date.now() - doneAt > 3500; },
    });
    // The run panel (and, in older layouts, a separate live-monitoring card), viewport-relative.
    const crop = await evaluate(`(() => { const rs = ['[aria-label="Run controls"]', '[aria-label="Live monitoring"]']
      .map((s) => document.querySelector(s)).filter(Boolean).map((e) => e.getBoundingClientRect());
      const l = Math.min(...rs.map((r) => r.left)), t = Math.min(...rs.map((r) => r.top));
      const R = Math.max(...rs.map((r) => r.right)), B = Math.min(innerHeight, Math.max(...rs.map((r) => r.bottom)));
      return { x: Math.max(0, l - 12), y: Math.max(0, t - 12), width: R - l + 24, height: B - t + 24 }; })()`);
    writeFileSync(join(d, 'crop.json'), JSON.stringify(crop));
    console.log('  run', await evaluate('new URLSearchParams(location.search).get("run")'));
  }
  if (SCENES.includes('hero')) {
    console.log('hero');
    await viewport(1440, 540, 1);
    await go('about:blank', 0);
    await screencast('hero', 6500, { during: () => send('Page.navigate', { url: `${UI}/` }) });
  }
  if (SCENES.includes('presets')) {
    console.log('presets');
    await viewport(1440, 2000, 2); // tall enough for the whole form plus the pattern preview
    await go(`${UI}/lab`, 1000);
    await waitFor('[aria-label="Experiment configuration"]'); await sleep(2000);
    const order = [PRESET, 'Automotive sensor notification bursts', 'High-load pulse communication', 'Periodic timer-style notifications', 'Private pulse pool isolation'];
    let k = 0; let last = 0;
    await pinTop('[aria-label="Experiment configuration"]'); await sleep(500);
    await recordClip('presets', 20000, () => unionRect(['[aria-label="Experiment configuration"]', '[aria-label="Stress pattern preview"]'], 12), async () => {
      if (Date.now() - last > 2600) {
        if (k >= order.length) return true;
        await clickIn('[aria-label="Scenario presets"]', order[k++]); last = Date.now();
        await pinTop('[aria-label="Experiment configuration"]');
      }
      return false;
    }, 10);
  }
  if (SCENES.includes('stills')) {
    // One framing for every screen: a 1440 x 900 viewport at 2x.
    console.log('stills');
    const run = process.env.PB_RUN_ID || (await latestQnxRun());
    await viewport(1440, 900, 2);
    await go(`${UI}/`, 4000);
    await shot('command-centre.png');
    await go(`${UI}/lab`, 1000);
    await waitFor('[aria-label="Scenario presets"]'); await sleep(2000);
    await clickIn('[aria-label="Scenario presets"]', PRESET); await sleep(1500);
    await evaluate('window.scrollTo(0, 0); true'); await sleep(300);
    await shot('experiment-lab.png');
    if (run) {
      await go(`${UI}/analytics?id=${run}`, 1000);
      await waitFor('[aria-label="Key measurements"]').catch(() => {}); await sleep(3000);
      await shot('analytics.png');
      await go(`${UI}/lab?run=${run}`, 1000);
      await waitFor('[aria-label="Experiment result"]').catch(() => {}); await sleep(3000);
      await shotOf('[aria-label="Experiment result"]', 'result.png');
    } else console.warn('  no completed real-QNX run: skipped analytics and result stills');
    await go(`${UI}/vault`, 1000);
    await waitFor('[aria-label="Experiments"]').catch(() => {}); await sleep(2500);
    await shot('vault.png');
  }
} finally {
  ws.close(); browser.kill();
}
