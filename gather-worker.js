// Live gathering and crafting tracker. Reads screen-share frames in the background, so tracking keeps going
// while the game covers the page. Messages in: start { readable, box, pick, version, mode }, box { box },
// snapshot, locate { rough }, pick-box { pick }, pick-snap { cancel }, pick-locate { rough }, pause { on },
// report. Messages out: snapshot { bitmap, w, h, purpose }, located { box, match, reading }, pick-located
// { pick, reading }, reading { r }, extraction { ex, icon }, problem { reasons, ex, sheet }, ended.
'use strict';
importScripts('gather-reader.js');
const R = self.GatherReader, W = R.REF_W, H = R.REF_H;
// Known item icons, to name the item and its grade. Tracking works without them, from the title color.
fetch('data/gather-icons.json').then(r => r.ok ? r.json() : null).then(d => { if (d) R.useIcons(d); }).catch(() => {});
const cv = new OffscreenCanvas(W, H), ctx = cv.getContext('2d', { willReadFrequently: true });
// mode 'craft' reads the crafting popup: no item icons, and combos to confirm.
// pick is the pickup popup's box (gathering only): { x, y, w, h } as fractions of the frame, fw and fh the
// frame's size when it was set up, and geo where its text sits, in pixels of the box at that size.
let pick = null, pickCv = null, pickCtx = null;
let box = null, tr = null, paused = false, wantSnap = false, snap = null, lastPost = 0, lastT = 0, itemPx = null, version = '', mode = 'gather', runs = [];
// What reading costs, measured over 5-second windows: frames read a second and milliseconds each.
let perfWin = { at: 0, frames: 0, work: 0 }, perf = null, lastKept = -1, lastRead = -1, sizeW = 0, sizeH = 0;

// Problem reports. The last 20 seconds of the popup box are kept as small JPEGs; an odd extraction, or
// the player's own report, turns its frames into one picture. Only the popup box is kept, never the rest
// of the screen. At most two pictures per reason and six in all per session.
const KEEP = 20, MAX_FRAMES = 32, recent = [], perReason = {};
let problems = 0, reported = 0;
function keepFrame(t, r) {
  const info = r.present ? { s: r.s, f: r.f, grade: r.grade, orb: r.orb, x2: r.x2, luck: r.luck, blue: r.blue, item: r.item ? R.iconName(r.item.i) + (r.item.sure ? '' : '?') : null } : null;
  cv.convertToBlob({ type: 'image/jpeg', quality: 0.85 }).then(blob => {
    recent.push({ t: t, blob: blob, info: info });
    while (recent.length && recent[0].t < lastT - KEEP) recent.shift();
  }, () => {});
}
// The pickup popup, while it's read: a few crops a second, for a report when it disagrees.
const pickRecent = [];
let lastPickKept = -1;
function keepPick(t, p) {
  if (!pickCv) return;
  pickCv.convertToBlob({ type: 'image/jpeg', quality: 0.9 }).then(blob => {
    pickRecent.push({ t: t, blob: blob, pick: true, info: { grade: p.grade, count: p.count, settled: p.settled } });
    while (pickRecent.length && pickRecent[0].t < lastT - KEEP) pickRecent.shift();
  }, () => {});
}
const pct = v => Math.round(v * 100) + '%';
// One picture: a header saying what happened, then each frame with what was read from it.
async function sheet(frames, lines) {
  const cols = 4, capH = 18, headH = 18 * lines.length + 12, rows = Math.ceil(frames.length / cols);
  const c = new OffscreenCanvas(cols * W, headH + rows * (H + capH)), g = c.getContext('2d');
  g.fillStyle = '#10141c'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#e8e2d0'; g.font = '14px sans-serif';
  lines.forEach((l, i) => g.fillText(l, 8, 18 + i * 18));
  const t0 = frames.length ? frames[0].t : 0;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i], x = (i % cols) * W, y = headH + Math.floor(i / cols) * (H + capH);
    try {
      const bmp = await createImageBitmap(f.blob);
      // A pickup popup crop, scaled to fit its cell.
      if (f.pick) { const k = Math.min(W / bmp.width, H / bmp.height); g.drawImage(bmp, x, y, bmp.width * k, bmp.height * k); }
      else g.drawImage(bmp, x, y);
      bmp.close();
    } catch (_) {}
    const n = f.info;
    g.fillStyle = '#c8cbd2'; g.font = '12px sans-serif';
    g.fillText((f.t - t0).toFixed(1) + 's  ' + (f.pick ? 'pickup popup: ' + n.grade + ' x' + (n.count == null ? '?' : n.count) + (n.settled ? '' : ' (sliding in)')
      : n ? 'S ' + pct(n.s) + ' F ' + pct(n.f) + ' ' + (n.grade || 'grade?') + (mode === 'craft' ? (n.blue ? ' blue' : '') : ' ' + (n.item || 'item?') + (n.orb ? ' orb' : '') + (n.x2 ? ' x2' : '') + (n.luck ? ' luck' : '')) : 'no popup'), x + 4, y + H + 13);
  }
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.72 });
}
// Frames between two times, thinned evenly to fit the picture.
function framesBetween(from, to) {
  const list = recent.filter(f => f.t >= from && f.t <= to);
  if (list.length <= MAX_FRAMES) return list;
  return Array.from({ length: MAX_FRAMES }, (_, i) => list[Math.round(i * (list.length - 1) / (MAX_FRAMES - 1))]);
}
function summary(ex) {
  if (!ex) return null;
  const o = {};
  for (const k of mode === 'craft' ? ['result', 'openGrade', 'blue', 'closedBy'] : ['result', 'openGrade', 'grade', 'qty', 'tierUp', 'titleColor', 'x2', 'orb', 'luck', 'pickup', 'read']) if (ex[k] !== undefined) o[k] = ex[k];
  if (ex.item) o.item = ex.item[0]; else if (ex.material) o.material = ex.material[0];
  o.seconds = +(ex.end - ex.start).toFixed(1);
  return o;
}
// Reports the player asks for have their own allowance of five, so automatic pictures never use it up.
function problem(reasons, from, ex, byPlayer) {
  if (byPlayer) {
    if (reported >= 5) { postMessage({ type: 'report-full' }); return; }
    reported++;
  } else {
    if (problems >= 6) return;
    const fresh = reasons.filter(r => (perReason[r] || 0) < 2);
    if (!fresh.length) return;
    problems++;
    for (const r of fresh) perReason[r] = (perReason[r] || 0) + 1;
  }
  // Wait a moment so the frames just after it are kept too.
  setTimeout(async () => {
    let frames = framesBetween(from, lastT);
    const s = summary(ex);
    // With the pickup popup's crops from after the success, when it was read.
    if (ex && ex.pickup && ex.resultAt != null) {
      const pk = pickRecent.filter(f => f.t >= ex.resultAt && f.t <= ex.resultAt + 6);
      const few = pk.length <= 8 ? pk : Array.from({ length: 8 }, (_, i) => pk[Math.round(i * (pk.length - 1) / 7)]);
      if (few.length) frames = frames.slice(0, MAX_FRAMES - few.length).concat(few);
    }
    const lines = ['Kina Ledger ' + (mode === 'craft' ? 'crafting' : 'gathering') + ' tracker · ' + version + ' · ' + reasons.join(', '),
      s ? 'Read as: ' + JSON.stringify(s) : 'Reported by the player: the last ' + Math.round(lastT - from) + ' seconds',
      'Box ' + (box ? [box.x, box.y, box.w, box.h].map(v => v.toFixed(4)).join(', ') : 'none') + (pick ? ' · pickup box ' + [pick.x, pick.y, pick.w, pick.h].map(v => v.toFixed(4)).join(', ') : '') + ' · ' + frames.length + ' frames, ' + (frames.length ? (frames[frames.length - 1].t - frames[0].t).toFixed(1) : 0) + ' s'];
    try { postMessage({ type: 'problem', reasons: reasons, ex: s, sheet: await sheet(frames, lines), byPlayer: !!byPlayer }); } catch (_) {}
  }, 1500);
}

// Each finished extraction goes out with a picture of its item icon, taken while it was still Common.
// Crafting has no icon; its combo crafts are kept as pictures to confirm, like gathering's tier-ups.
function newTracker() {
  runs = [];
  tr = R.tracker({ mode: mode, pickup: !!pick && mode !== 'craft', onDone: ex => {
    postMessage({ type: 'extraction', ex: ex, icon: mode === 'craft' ? null : itemPx });
    const odd = (ex.odd || []).slice();
    let from = ex.start;
    if (mode === 'craft') {
      // A run that joins the craft before it is that craft's combo.
      const before = R.crafts(runs).length, list = R.crafts(runs.concat(ex));
      runs.push(ex);
      if (list.length === before) { odd.push('combo craft'); from = list[list.length - 1].start; }
      else if (ex.blue) odd.push('blue panel without a combo');
    }
    if (odd.length) problem(odd, from - 1, ex);
  } });
}
// Reads the popup box (fractions of the frame) from a frame or bitmap.
function readBox(src, w, h, b) {
  ctx.drawImage(src, b.x * w, b.y * h, b.w * w, b.h * h, 0, 0, W, H);
  const r = R.read({ w: W, h: H, ch: 4, data: ctx.getImageData(0, 0, W, H).data }, { items: mode !== 'craft' });
  if (mode !== 'craft' && r.present && r.grade === 'Common') {
    const [x0, y0, x1, y1] = R.ITEM_BOX;
    const img = ctx.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    itemPx = { w: img.width, h: img.height, data: img.data };
  }
  return r;
}
// Reads the pickup popup's box at the screen's own size: its text is only 7 pixels tall at 1080p.
function pickCrop(src, w, h, p) {
  const sx = Math.round(p.x * w), sy = Math.round(p.y * h), sw = Math.max(1, Math.round(p.w * w)), sh = Math.max(1, Math.round(p.h * h));
  if (!pickCv || pickCv.width !== sw || pickCv.height !== sh) { pickCv = new OffscreenCanvas(sw, sh); pickCtx = pickCv.getContext('2d', { willReadFrequently: true }); }
  pickCtx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
  return { w: sw, h: sh, ch: 4, data: pickCtx.getImageData(0, 0, sw, sh).data };
}
function setPick(p) {
  pick = p && p.geo && mode !== 'craft' ? p : null;
  if (tr) tr.setPickup(!!pick);
}
// Setting up the pickup check: snapshots 2, 2.3 and 2.6 seconds after the next success, when its pickup
// popup has settled. The middle one is shown; finding the popup tries all three.
let pickSnap = null, pickSnaps = [];
async function pickSnapshots(frame, t) {
  const at = tr ? tr.lastSuccessAt() : -Infinity;
  if (!(at > pickSnap.since)) return;
  if (t < at + 2 + 0.3 * pickSnap.taken.length) return;
  // Too late for this one (the page was paused, say): wait for the next success.
  if (t > at + 3.2 && !pickSnap.taken.length) { pickSnap.since = at; return; }
  const job = pickSnap;
  job.taken.push(await createImageBitmap(frame));
  if (job !== pickSnap || (job.taken.length < 3 && t <= at + 3.2)) return;
  for (const b of pickSnaps) b.close();
  pickSnaps = job.taken; pickSnap = null;
  const show = pickSnaps[Math.floor((pickSnaps.length - 1) / 2)], copy = await createImageBitmap(show);
  postMessage({ type: 'snapshot', bitmap: copy, w: show.width, h: show.height, purpose: 'pick' }, [copy]);
}
function dropPickSnaps() { for (const b of pickSnaps) b.close(); pickSnaps = []; }
// Finds the pickup popup's text near a box someone drew around it on the shown snapshot, in each of the
// snapshots, and keeps the place most of them agree on (the leftmost, if it's a tie: one still sliding
// in sits further right). The box kept starts just left of the text and leaves room for longer names.
function pickLocate(rough) {
  const snaps = pickSnaps;
  if (!snaps.length || !box) return postMessage({ type: 'pick-located', pick: null });
  const fw = snaps[0].width, fh = snaps[0].height, s = box.w * fw / W;
  const x0 = Math.max(0, Math.floor(rough.x - 12 * s)), y0 = Math.max(0, Math.floor(rough.y - 8 * s));
  const x1 = Math.min(fw, Math.ceil(rough.x + rough.w + 12 * s)), y1 = Math.min(fh, Math.ceil(rough.y + rough.h + 8 * s));
  const area = { x: x0 / fw, y: y0 / fh, w: (x1 - x0) / fw, h: (y1 - y0) / fh }, found = [];
  for (const b of snaps) { const L = R.locatePickup(pickCrop(b, fw, fh, area), s); if (L) found.push(L); }
  if (!found.length) return postMessage({ type: 'pick-located', pick: null });
  const near = (a, b) => Math.abs(a.geo.left - b.geo.left) <= 3 * s, votes = a => found.filter(o => near(o, a)).length;
  found.sort((a, b) => votes(b) - votes(a) || a.geo.left - b.geo.left);
  const g = found[0].geo;
  const bx0 = Math.max(0, Math.round(x0 + g.left - 10 * s)), by0 = Math.max(0, Math.round(y0 + g.top - 6 * s));
  const bx1 = Math.min(fw, Math.round(x0 + g.left + 175 * s)), by1 = Math.min(fh, Math.round(y0 + g.bot + 6 * s));
  const p = { x: bx0 / fw, y: by0 / fh, w: (bx1 - bx0) / fw, h: (by1 - by0) / fh, fw: fw, fh: fh,
    geo: { left: x0 + g.left - bx0, top: y0 + g.top - by0, bot: y0 + g.bot - by0, s: s } };
  // Check it reads from the box as it will be read while tracking.
  let r = null;
  for (const b of snaps) { const q = R.readPickup(pickCrop(b, fw, fh, p), p.geo); if (q.present && q.settled && q.count != null) { r = q; break; } }
  postMessage({ type: 'pick-located', pick: r ? p : null, reading: r ? { grade: r.grade, count: r.count } : null });
}
async function pump(readable) {
  const reader = readable.getReader();
  for (;;) {
    const got = await reader.read();
    if (got.done) break;
    const frame = got.value, w = frame.displayWidth, h = frame.displayHeight;
    try {
      if (w !== sizeW || h !== sizeH) { sizeW = w; sizeH = h; postMessage({ type: 'size', w: w, h: h }); }
      if (wantSnap) {
        wantSnap = false;
        if (snap) snap.close();
        snap = await createImageBitmap(frame);
        const copy = await createImageBitmap(snap);
        postMessage({ type: 'snapshot', bitmap: copy, w: w, h: h }, [copy]);
      }
      // At most 10 frames a second, whatever the browser sends: getting a frame's pixels off the graphics
      // card is nearly all the cost, and the tracker reads as well at 5.
      if (box && tr && !paused && frame.timestamp / 1e6 - lastRead >= 0.095) {
        const t0 = performance.now(), t = frame.timestamp / 1e6, r = readBox(frame, w, h, box);
        lastRead = t;
        lastT = t;
        // Pictures for problem reports: five a second is plenty, since a report shows 32 frames at most.
        if (t - lastKept >= 0.2) { lastKept = t; keepFrame(t, r); }
        tr.feed(t, r);
        // The pickup popup, only in the few seconds after a success: no extra work the rest of the time.
        if (pick && w === pick.fw && h === pick.fh && tr.wantsPickup()) {
          const p = R.readPickup(pickCrop(frame, w, h, pick), pick.geo);
          tr.pickup(t, p);
          if (p.present && t - lastPickKept >= 0.3) { lastPickKept = t; keepPick(t, p); }
        }
        if (pickSnap) await pickSnapshots(frame, t);
        const now = performance.now();
        perfWin.frames++; perfWin.work += now - t0;
        if (!perfWin.at) perfWin.at = now;
        else if (now - perfWin.at >= 5000) { perf = { fps: perfWin.frames * 1000 / (now - perfWin.at), ms: perfWin.work / perfWin.frames }; perfWin = { at: now, frames: 0, work: 0 }; }
        if (t - lastPost >= 0.5) { lastPost = t; postMessage({ type: 'reading', r: { present: r.present, s: r.s, f: r.f, grade: r.grade, orb: r.orb, blue: r.blue }, perf: perf }); }
      }
    } finally { frame.close(); }
  }
  if (tr) tr.finish(lastT);
  // Give a last problem picture time to finish before saying so.
  setTimeout(() => postMessage({ type: 'ended' }), recent.length && (problems || reported) ? 1700 : 0);
}
// Finds the popup near a rough box (pixels of the last snapshot), reading only the area around it.
function locate(rough) {
  if (!snap) return postMessage({ type: 'located', box: null, match: 0 });
  const pad = { x: rough.w * 0.5, y: rough.h * 0.6 };
  const x0 = Math.max(0, Math.floor(rough.x - pad.x)), y0 = Math.max(0, Math.floor(rough.y - pad.y));
  const x1 = Math.min(snap.width, Math.ceil(rough.x + rough.w + pad.x)), y1 = Math.min(snap.height, Math.ceil(rough.y + rough.h + pad.y));
  const area = new OffscreenCanvas(x1 - x0, y1 - y0), actx = area.getContext('2d', { willReadFrequently: true });
  actx.drawImage(snap, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
  const f = { w: x1 - x0, h: y1 - y0, ch: 4, data: actx.getImageData(0, 0, x1 - x0, y1 - y0).data };
  const b = R.locate(f, { x: rough.x - x0, y: rough.y - y0, w: rough.w, h: rough.h }, mode);
  const frac = { x: (b.x + x0) / snap.width, y: (b.y + y0) / snap.height, w: b.w / snap.width, h: b.h / snap.height };
  const r = readBox(snap, snap.width, snap.height, frac);
  postMessage({ type: 'located', box: frac, match: b.match, reading: { present: r.present, s: r.s, f: r.f, grade: r.grade, orb: r.orb, blue: r.blue } });
}
onmessage = e => {
  const m = e.data;
  if (m.type === 'start') { box = m.box || null; version = m.version || ''; mode = m.mode === 'craft' ? 'craft' : 'gather'; setPick(m.pick); newTracker(); pump(m.readable); }
  else if (m.type === 'box') { box = m.box; newTracker(); }
  else if (m.type === 'snapshot') wantSnap = true;
  else if (m.type === 'locate') locate(m.rough);
  else if (m.type === 'pick-box') { setPick(m.pick); dropPickSnaps(); }
  else if (m.type === 'pick-snap') {
    if (pickSnap) for (const b of pickSnap.taken) b.close();
    if (m.cancel) dropPickSnaps();
    pickSnap = m.cancel ? null : { since: tr ? tr.lastSuccessAt() : -Infinity, taken: [] };
  }
  else if (m.type === 'pick-locate') pickLocate(m.rough);
  else if (m.type === 'pause') { paused = !!m.on; perfWin = { at: 0, frames: 0, work: 0 }; }
  else if (m.type === 'report') problem(['reported by the player'], lastT - 15, null, true);
};
