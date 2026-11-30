// Reads the AION 2 gathering popup from screen frames, by its colors alone: whether the popup is up, how
// far the Success and Fail bars have filled, the grade from the title color, and the x2 orb that
// replaces the (i) icon on a double harvest. Frames are read in this browser and never sent anywhere.
(function (root) {
  'use strict';
  // Positions on a 380x110 box around the popup (from "Professional Lv." down to the Fail bar).
  const REF_W = 380, REF_H = 110;
  const L = {
    sRow: 76, fRow: 93, barX0: 62, barX1: 362, scanX0: 116,
    sLabel: [64, 72, 110, 80], fLabel: [64, 89, 86, 97],
    // x2 stops short of the Fine panel's bright right edge, and below the (i) icon's stem.
    title: [18, 45, 230, 59], icon: [344, 40, 376, 66], x2: [360, 57, 373, 67],
    // When two procs show at once (Plentiful Harvest and Ore Appraiser), their icons stack: the second
    // sits 26 pixels higher, and either one can be the x2 orb.
    iconHi: [344, 14, 376, 40], x2Hi: [360, 31, 373, 41],
    // Appraiser's icon flashes a white ring as it appears, which reaches into the x2 box; its left edge
    // runs through here. Plentiful Harvest's x2 is white only at the icon's lower right.
    ring: [350, 48, 356, 62], ringHi: [350, 22, 356, 36],
    // Lady Luck's badge (a proc that raises the success chance) takes the orb's spot: a blue strip with
    // white text from about x 312, whose "ck" falls in the x2 box. This is the "Lady" part.
    luck: [318, 49, 342, 61],
    item: [25, 72, 50, 96],        // the item's own icon, left of the bars
    slot: [20, 67.5, 35],          // the square the icon art fills: left, top, size
    slotTop: [[21, 68], [22, 69], [52, 68], [53, 69]], slotBottom: [[21, 100], [22, 101], [52, 100], [53, 101]]
  };
  // Known item icons (data/gather-icons.json): each an 8x8 grid of premultiplied color and coverage.
  // The art is laid over the popup's own slot background before comparing, since the slot is tinted by
  // grade. A match closer than MATCH_MAX, and clearly closer than the next best, names the item.
  let ICONS = null;
  const MATCH_MAX = 11, MATCH_GAP = 3;
  // Icons on Pure panels read 13 to 14 from their own art, so up to MATCH_TITLE counts when the title's
  // color gives the same grade.
  const MATCH_TITLE = 15;
  const NEAR = { near: true };
  function useIcons(data) {
    if (!data || !Array.isArray(data.icons) || data.size !== 8) return;
    ICONS = data.icons.map(i => ({
      names: i.names, grade: i.grade, family: String(i.names[0]).replace(/^(Fresh|Fine|Pure|Radiant) /, ''),
      g: Array.from({ length: 64 }, (_, k) => [i.g[k * 4], i.g[k * 4 + 1], i.g[k * 4 + 2], i.g[k * 4 + 3] / 255])
    }));
  }
  // The icon is only about 35 pixels, so a box a pixel or two off would spoil the match: each frame tries
  // the square at small shifts and sizes and keeps the best fit. Summed-area tables of the area around
  // the slot make each try a few lookups.
  const WIN = [12, 60, 64, 109];
  function matchItem(px, titleGrade) {
    if (!ICONS) return null;
    const ww = WIN[2] - WIN[0] + 1, wh = WIN[3] - WIN[1] + 1, W1 = ww + 1;
    const sat = [new Float64Array(W1 * (wh + 1)), new Float64Array(W1 * (wh + 1)), new Float64Array(W1 * (wh + 1))];
    for (let y = 0; y < wh; y++) {
      const run = [0, 0, 0];
      for (let x = 0; x < ww; x++) {
        const c = px(WIN[0] + x, WIN[1] + y);
        for (let k = 0; k < 3; k++) { run[k] += c[k]; sat[k][(y + 1) * W1 + x + 1] = sat[k][y * W1 + x + 1] + run[k]; }
      }
    }
    // Average color of box pixels [x0, x1) x [y0, y1), clipped to the window.
    const mean = (x0, y0, x1, y1) => {
      x0 = Math.max(0, Math.min(ww, Math.round(x0 - WIN[0]))); x1 = Math.max(x0 + 1, Math.min(ww, Math.round(x1 - WIN[0])));
      y0 = Math.max(0, Math.min(wh, Math.round(y0 - WIN[1]))); y1 = Math.max(y0 + 1, Math.min(wh, Math.round(y1 - WIN[1])));
      const n = (x1 - x0) * (y1 - y0);
      return sat.map(s => (s[y1 * W1 + x1] - s[y0 * W1 + x1] - s[y1 * W1 + x0] + s[y0 * W1 + x0]) / n);
    };
    const avg = (pts, dx, dy) => { const s = [0, 0, 0]; for (const p of pts) { const c = mean(p[0] + dx, p[1] + dy, p[0] + dx + 1, p[1] + dy + 1); s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; } return s.map(v => v / pts.length); };
    let best = null;
    for (let ds = -0.5; ds <= 0.5; ds += 0.5) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const ox = L.slot[0] + dx, oy = L.slot[1] + dy, cell = (L.slot[2] + ds) / 8, pop = [];
      for (let gy = 0; gy < 8; gy++) for (let gx = 0; gx < 8; gx++) pop.push(mean(ox + gx * cell, oy + gy * cell, ox + (gx + 1) * cell, oy + (gy + 1) * cell));
      const top = avg(L.slotTop, dx, dy), bot = avg(L.slotBottom, dx, dy);
      const ds2 = ICONS.map(ic => {
        const g = ic.g;
        let s = 0;
        for (let i = 0; i < 64; i++) {
          const f = ((i >> 3) + 0.5) / 8, ref = g[i], p = pop[i], a = 1 - ref[3];
          s += Math.abs(p[0] - (ref[0] + a * (top[0] + (bot[0] - top[0]) * f))) + Math.abs(p[1] - (ref[1] + a * (top[1] + (bot[1] - top[1]) * f))) + Math.abs(p[2] - (ref[2] + a * (top[2] + (bot[2] - top[2]) * f)));
        }
        return s / 192;
      });
      let bi = 0;
      for (let n = 1; n < ds2.length; n++) if (ds2[n] < ds2[bi]) bi = n;
      if (!best || ds2[bi] < best.d) best = { i: bi, d: ds2[bi], all: ds2 };
    }
    if (!best || best.d > (ICONS[best.i].grade === titleGrade ? MATCH_TITLE : MATCH_MAX)) return null;
    // Sure of the item when it beats every other icon by a margin; sure of just the material when it beats
    // every other material's icons, though another grade of the same material comes close.
    let other = Infinity, otherFamily = Infinity;
    best.all.forEach((v, n) => {
      if (n === best.i) return;
      if (v < other) other = v;
      if (ICONS[n].family !== ICONS[best.i].family && v < otherFamily) otherFamily = v;
    });
    // Two materials' icons alike (Aria and Azpha differ only in tint, which the game's lighting shifts):
    // known to be one of them, but not which.
    if (otherFamily - best.d < MATCH_GAP) return best.d <= MATCH_MAX ? NEAR : null;
    return { i: best.i, d: best.d, sure: other - best.d >= MATCH_GAP };
  }
  // Two item icons closer than this (average difference per color channel, 0-255) are the same item.
  // The same icon reads within about 1 between frames; Fine and Common Orichalcum Ore differ by about 30.
  const ICON_SAME = 14;
  // Title colors, used when the item icon doesn't settle it. Common is plain white; Fine and Radiant are
  // measured from popups, Pure is the wiki's grade color. Radiant reads as a pale gold on some screens and
  // an olive gold (about 160/155/90) on others, so it has both. Each also needs its hue, so greyish edges
  // of white text don't count toward a color.
  const TITLE = [['Fine', [[40, 190, 98]], c => c[1] > c[0] + 30 && c[1] > c[2] + 20], ['Pure', [[66, 169, 223]], c => c[2] > c[0] + 40],
    ['Radiant', [[212, 196, 124], [160, 155, 90]], c => c[0] > c[2] + 45 && c[1] > c[2] + 30]];

  function reader(f) {
    const ch = f.ch || 4, sx = f.w / REF_W, sy = f.h / REF_H;
    return (x, y) => {
      const i = (Math.min(f.h - 1, Math.round(y * sy)) * f.w + Math.min(f.w - 1, Math.round(x * sx))) * ch;
      return [f.data[i], f.data[i + 1], f.data[i + 2]];
    };
  }
  // The empty bar track is see-through, so bright ground behind it (sand under a Fine panel) lifts it to
  // about 70.
  const dark = c => Math.max(c[0], c[1], c[2]) < 100;
  // Success fill: blue while filling; when it jumps or completes, white, then lilac, then purple (about
  // 135/95/220) back to blue; cyan when complete. A purple frame missed between two others at 1.5 frames a
  // second made the popup look closed and split a craft in two.
  const sFill = c => (c[2] > 200 && c[1] > 120 && c[0] < 140) || (c[1] > 200 && c[2] > 200) || (c[0] > 150 && c[2] > 180 && c[1] > 140) ||
    (c[2] > 180 && c[2] - c[1] > 60 && c[0] > 100);
  const sDone = c => c[1] > 220 && c[2] > 220 && c[0] < 170;
  // Fail fill: orange while filling, yellow when complete. The orange is brighter on some screens
  // (230/141/14 against 204/103/0), so it's told by red well above green.
  const fFill = c => c[0] > 170 && c[1] > 70 && c[1] < 175 && c[2] < 70 && c[0] - c[1] > 50;
  const fDone = c => c[0] > 190 && c[1] > 190 && c[2] < 130;
  // How far a bar has filled, 0..1, reading right from its label until the fill stops. clean is the share
  // of the row that looks like a bar at all: fill, its finished color, or the dark track.
  function bar(px, row, isFill, isDone) {
    let filled = 0, ok = 0, n = 0;
    for (let x = L.scanX0; x <= L.barX1 - 2; x += 2) {
      const c = px(x, row);
      n++;
      if (isFill(c)) { ok++; if (filled === x - 2 || (filled === 0 && x === L.scanX0)) filled = x; }
      else if (isDone(c) || dark(c)) ok++;
    }
    return { frac: filled ? Math.min(1, (filled - L.barX0) / (L.barX1 - L.barX0)) : 0, clean: ok / n };
  }
  function count(px, box, test) {
    let k = 0;
    for (let y = box[1]; y <= box[3]; y++) for (let x = box[0]; x <= box[2]; x++) if (test(px(x, y))) k++;
    return k;
  }
  // The title's grade: each pixel votes for the grade color it's close to (white for Common), and the
  // most votes win. Averaging the bright pixels instead let a see-through panel over bright ground pull
  // a Fine title toward Pure. rgb is the bright pixels' average, to report a color that matched none.
  // Only the letters vote: they have a dark outline, so each has a much darker pixel (by GLYPH) within 2
  // pixels. Bright ground seen through the panel has none: a white mount standing behind a Radiant
  // popup turned the blue panel Pure's color and outvoted the title.
  const VOTE_NEAR = 55, GLYPH = 60;
  function grade(px) {
    const votes = { Common: 0, Fine: 0, Pure: 0, Radiant: 0 };
    let r = 0, g = 0, b = 0, k = 0;
    // Brightness around the title box, then its darkest within 2 pixels across and then down.
    const T = L.title, x0 = T[0] - 2, y0 = T[1] - 2, w = T[2] - T[0] + 5, h = T[3] - T[1] + 5;
    const lum = new Uint8Array(w * h), across = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = px(x0 + x, y0 + y); lum[y * w + x] = Math.max(c[0], c[1], c[2]); }
    for (let y = 0; y < h; y++) for (let x = 2; x < w - 2; x++) { let m = 255; for (let d = -2; d <= 2; d++) m = Math.min(m, lum[y * w + x + d]); across[y * w + x] = m; }
    for (let y = T[1]; y <= T[3]; y++) for (let x = T[0]; x <= T[2]; x++) {
      const c = px(x, y), hi = Math.max(c[0], c[1], c[2]), lo = Math.min(c[0], c[1], c[2]);
      if (hi > 140) { r += c[0]; g += c[1]; b += c[2]; k++; }
      let m = 255;
      for (let d = -2; d <= 2; d++) m = Math.min(m, across[(y - y0 + d) * w + x - x0]);
      if (hi - m < GLYPH) continue;
      if (lo > 165 && hi - lo < 40) { votes.Common++; continue; }
      let best = null, bd = VOTE_NEAR;
      for (const [name, refs, hue] of TITLE) for (const ref of refs) { const d = Math.hypot(c[0] - ref[0], c[1] - ref[1], c[2] - ref[2]); if (d < bd && hue(c)) { bd = d; best = name; } }
      if (best) votes[best]++;
    }
    let name = null;
    for (const n in votes) if (votes[n] >= 12 && (!name || votes[n] > votes[name])) name = n;
    return { name: name, rgb: k >= 12 ? [r / k, g / k, b / k] : null };
  }
  // The item icon as 4x4 cells of average color: 48 numbers.
  function itemIcon(px) {
    const b = L.item, cw = (b[2] - b[0] + 1) / 4, ch = (b[3] - b[1] + 1) / 4, out = [];
    for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) {
      let r = 0, g = 0, bl = 0, k = 0;
      for (let y = Math.floor(b[1] + gy * ch); y < b[1] + (gy + 1) * ch; y++) for (let x = Math.floor(b[0] + gx * cw); x < b[0] + (gx + 1) * cw; x++) {
        const c = px(x, y); r += c[0]; g += c[1]; bl += c[2]; k++;
      }
      out.push(Math.round(r / k), Math.round(g / k), Math.round(bl / k));
    }
    return out;
  }
  function iconDist(a, b) {
    if (!a || !b || a.length !== b.length) return Infinity;
    let s = 0;
    for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
    return s / a.length;
  }
  function medianIcon(list) {
    if (!list.length) return null;
    return list[0].map((_, i) => { const v = list.map(x => x[i]).sort((p, q) => p - q); return v[v.length >> 1]; });
  }
  // One frame of the popup box: { w, h, ch, data } with RGB (ch 3) or RGBA (ch 4) bytes.
  // The panel turns blue for a Splendent craft (and a Fine gathering node). It's see-through, so it's
  // sampled at several empty spots.
  const PANEL = [[150, 38], [250, 38], [300, 38], [320, 50], [320, 63]]; // inside the panel, clear of text, on both popups
  function panelBlue(px) {
    let n = 0;
    for (const p of PANEL) { const c = px(p[0], p[1]); if (c[2] >= 90 && c[2] - c[0] >= 45 && c[1] >= 60) n++; }
    return n >= 3;
  }
  // opts.items false skips naming the item from its icon (crafting has no icons to match).
  function read(f, opts) {
    const px = reader(f), white = c => Math.min(c[0], c[1], c[2]) > 190, green = c => c[1] > 120 && c[1] > c[0] + 35 && c[1] > c[2] + 25;
    const s = bar(px, L.sRow, sFill, sDone), fl = bar(px, L.fRow, fFill, fDone);
    if (!(count(px, L.sLabel, white) >= 6 && count(px, L.fLabel, white) >= 3 && s.clean > 0.8 && fl.clean > 0.8)) return { present: false };
    const g = grade(px), span = (L.barX1 - L.scanX0) * 2;
    const luck = count(px, L.luck, white) >= 30 && count(px, L.luck, c => c[2] > 90 && c[2] > c[0] + 40 && !white(c)) >= 60;
    const m = opts && opts.items === false ? null : matchItem(px, g.name), x2At = (box, ok) => ok && count(px, box, c => Math.min(c[0], c[1], c[2]) > 150) >= 8;
    // The green icons fill 100 or more pixels; plants seen through a Fine panel can reach about 30.
    // The upper slot is above the panel, where plants behind it show through, so a stacked icon there
    // counts only with one below it and when it's as solid as one (they give 170 or more).
    const orbLo = count(px, L.icon, green) >= 60, orbHi = orbLo && count(px, L.iconHi, green) >= 150;
    const x2Lo = x2At(L.x2, orbLo && !luck), x2Up = x2At(L.x2Hi, orbHi), pale = c => Math.min(c[0], c[1], c[2]) > 150;
    return {
      present: true, s: s.frac, f: fl.frac, grade: g.name, gradeRgb: g.rgb, icon: itemIcon(px), item: m && !m.near ? m : null, near: !!(m && m.near), blue: panelBlue(px),
      orb: orbLo || orbHi,
      // The white "x2" on the Plentiful Harvest orb, in whichever slot has a green icon. The Ore Appraiser
      // icon shows in the same spot without it, and Lady Luck's text runs through the lower one.
      luck: luck, x2: x2Lo || x2Up,
      // The x2 came with Appraiser's white ring, so it may be the ring alone.
      ring: (x2Lo && count(px, L.ring, pale) >= 4) || (x2Up && count(px, L.ringHi, pale) >= 4),
      sDone: count(px, [L.scanX0, L.sRow - 2, L.barX1 - 4, L.sRow + 2], sDone) > span,
      fDone: count(px, [L.scanX0, L.fRow - 2, L.barX1 - 4, L.fRow + 2], fDone) > span
    };
  }

  // Grades low to high, as the popup title shows them.
  const RANK = { Common: 0, Fine: 1, Pure: 2, Radiant: 3 };
  // How long the popup takes to settle on the grade it opens at: it shows Common first, then flashes to
  // the grade the node rolled.
  const REVEAL = 0.8;
  // How long the x2 must stay to count as a double. On a double it shows for over a second; the Ore
  // Appraiser icon can flash white in its spot for a frame as it appears. When the popup closes soon after
  // (a node's last extraction) at 2 or 3 frames a second, the x2 may be caught in one frame only: that
  // counts when it came without Appraiser's ring and the icon wasn't then seen without it.
  const X2_HOLD = 0.3;
  // The pickup popup shows 0.4 to 1.7 seconds after its success (PICK_AFTER allows for slow tracking) and
  // stays about 2. A success waits PICK_WAIT seconds for it; a gap of PICK_GAP ends one.
  const PICK_AFTER = 3.5, PICK_WAIT = 5, PICK_GAP = 0.8;
  // Reasons kept only to confirm by eye, which an agreeing pickup popup confirms.
  const CONFIRMED = /^(tier-up|Pure grade|Radiant grade|green icon without x2|grade not recognized)$/;

  // Turns readings into extractions, grouped into nodes of up to three. feed(seconds, reading).
  // opts.onDone(extraction) is called as each one finishes. Each extraction has:
  //   openGrade  the grade it opened at (random per extraction), which sets its odds of success
  //   grade      the grade it ended at; higher than openGrade when Ore Appraiser procs on a success
  //   tierUp     whether Appraiser raised it; qty 2 when Plentiful Harvest's x2 orb shows, else 1
  //   item       when its icon matched a known one, the item's names (icons shared by two items list both);
  //              openItem likewise for the grade it opened at; material, names of any grade of the same
  //              material, when only that much was sure
  //   luck       whether Lady Luck's badge showed (a proc that raises the success chance)
  //   odd        reasons it's worth a second look, for a problem report
  //   pickup     with the pickup popup read too (opts.pickup), what it said on a success ({ grade, qty }),
  //              or null when it wasn't seen; read, what the gathering popup said when the pickup popup
  //              disagreed and was taken instead
  // opts.mode 'craft' reads the crafting popup, which has no item to name: only a craft cut short is odd.
  // pickup(seconds, readPickup result) feeds the pickup popup; wantsPickup() says when it's worth reading.
  function tracker(opts) {
    opts = Object.assign({ nodeGap: 3, full: 0.97, lost: 0.6, goneAfter: 2 }, opts || {});
    const ex = [], nodes = [];
    let cur = null, lastSeen = -Infinity;
    // Each success waits for its pickup popup (up to PICK_WAIT seconds after it) before it goes out, and
    // what finished after it waits its turn. now is the latest time fed.
    let pickOn = !!opts.pickup && opts.mode !== 'craft', now = -Infinity, toast = null, lastSuccess = -Infinity;
    const out = [];
    const mode = list => {
      const m = new Map(); let best = null;
      for (const v of list) { m.set(v, (m.get(v) || 0) + 1); if (!best || m.get(v) > m.get(best)) best = v; }
      return best;
    };
    function close(t, how) {
      if (!cur) return;
      // Seen in one frame and never finished: the scenery passed for the popup (a white streak of light
      // across the labels did once). Nothing to count.
      if (!cur.result && cur.seen.length < 2) { cur = null; return; }
      cur.closedBy = how;
      cur.blue = cur.blues * 2 > cur.seen.length;
      cur.luck = cur.lucks >= 2;
      delete cur.blues; delete cur.lucks; delete cur.nears; delete cur.settled;
      cur.end = cur.result ? cur.resultAt : t;
      if (!cur.result) cur.result = 'interrupted';
      const before = cur.result === 'interrupted' ? cur.seen : cur.seen.filter(s => s.t < cur.resultAt);
      const settled = before.filter(s => s.t >= cur.start + REVEAL && s.g);
      cur.openGrade = mode((settled.length ? settled : before.filter(s => s.g)).map(s => s.g)) || cur.firstGrade;
      const after = cur.result === 'success' ? cur.seen.filter(s => s.t >= cur.resultAt && s.g) : [];
      cur.grade = after.length ? after[after.length - 1].g : cur.openGrade;
      // The item icon names the item outright when it matches a known one, and that beats the title color.
      // When it's only sure of the material (two grades of it look alike), the grade stays with the title.
      if (ICONS) {
        const open = before.filter(s => s.t >= cur.start + REVEAL && s.item != null), fin = cur.result === 'success' ? cur.seen.filter(s => s.t >= cur.resultAt && s.item != null) : [];
        const openSure = mode(open.filter(s => s.sure).map(s => s.item)), lastSure = fin.filter(s => s.sure).pop(), lastTitle = after[after.length - 1];
        // A title read after the last sure icon wins when they disagree: Ore Appraiser can raise the grade
        // after it, and the new grade's icon may only match loosely.
        const finSure = lastSure && !(lastTitle && lastTitle.t > lastSure.t && lastTitle.g !== ICONS[lastSure.item].grade) ? lastSure.item : undefined;
        const any = mode(open.map(s => s.item)) != null ? mode(open.map(s => s.item)) : fin.map(s => s.item).pop();
        if (any != null) cur.material = ICONS[any].names;
        if (openSure != null) { cur.openItem = ICONS[openSure].names; cur.openGrade = ICONS[openSure].grade; }
        if (finSure != null) { cur.item = ICONS[finSure].names; cur.grade = ICONS[finSure].grade; }
        else if (openSure != null && (cur.result !== 'success' || !after.length || cur.grade === ICONS[openSure].grade)) { cur.item = ICONS[openSure].names; if (cur.result === 'success') cur.grade = ICONS[openSure].grade; }
      }
      cur.tierUp = cur.result === 'success' && cur.grade in RANK && cur.openGrade in RANK && RANK[cur.grade] > RANK[cur.openGrade];
      const held = cur.x2 >= 2 && cur.x2Last - cur.x2First >= X2_HOLD, glimpsed = cur.x2 >= 1 && !cur.x2Ring && !cur.orbAfter;
      cur.qty = cur.result === 'success' ? (held || glimpsed ? 2 : 1) : 0;
      delete cur.x2First; delete cur.x2Last; delete cur.x2Ring; delete cur.orbAfter;
      // A title color that matched no grade, as hex, so it can be added.
      if (!cur.grade && cur.oddRgb) cur.titleColor = '#' + cur.oddRgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
      delete cur.oddRgb;
      // Anything worth a second look, for a problem report: misreads, and rare cases to confirm.
      cur.odd = [];
      if (opts.mode === 'craft') { if (cur.result === 'interrupted') cur.odd.push('popup closed before a result'); }
      else {
        // Not when its icon was one of two look-alikes: the page names it from the node.
        if (ICONS && !cur.material && cur.nears * 2 < cur.seen.length) cur.odd.push('item not recognized');
        if (!cur.openGrade || (cur.result === 'success' && !cur.grade)) cur.odd.push('grade not recognized');
        if (cur.result === 'interrupted') cur.odd.push('popup closed before a result');
        if (cur.orb && cur.qty < 2 && !cur.tierUp) cur.odd.push('green icon without x2');
        // Not seen yet: how the badge and a green icon share the spot.
        if (cur.luck && cur.orb) cur.odd.push('Lady Luck with a green icon');
        if (cur.tierUp) cur.odd.push('tier-up');
        if (/^(Pure|Radiant)$/.test(cur.grade) || /^(Pure|Radiant)$/.test(cur.openGrade)) cur.odd.push((RANK[cur.grade] > RANK[cur.openGrade] ? cur.grade : cur.openGrade) + ' grade');
      }
      // Which item this node gives: its icon while the popup still shows Common, since the icon changes
      // with the grade.
      cur.icon = medianIcon(cur.iconCommon.length ? cur.iconCommon : cur.iconOther);
      delete cur.seen; delete cur.iconCommon; delete cur.iconOther;
      ex.push(cur);
      const node = nodes[nodes.length - 1];
      if (node && cur.start - node.lastEnd <= opts.nodeGap && node.ex.length < 3) { node.ex.push(cur); node.lastEnd = cur.end; }
      else nodes.push({ start: cur.start, lastEnd: cur.end, ex: [cur] });
      cur.node = nodes.length;
      if (cur.result === 'success') { lastSuccess = cur.resultAt; if (pickOn) cur._wait = cur.resultAt + PICK_WAIT; }
      out.push(cur);
      cur = null;
      release(false);
    }
    // Sends out what's done, in order: a success once its pickup popup has been read or it's waited long
    // enough. force sends everything.
    function release(force) {
      if (toast && (force || now - toast.last > PICK_GAP)) endToast();
      while (out.length) {
        const e = out[0];
        if (!force && e._wait != null && !(e._pick && e._pick.sure) && now < e._wait) break;
        // Its popup may still be showing as the wait ends: take what's been read of it.
        if (e._wait != null && !(e._pick && e._pick.sure) && toast) endToast();
        out.shift();
        if (e._wait != null) settlePick(e);
        delete e._wait; delete e._pick;
        if (opts.onDone) opts.onDone(e);
      }
    }
    // One pickup popup, from its first frame to its last: what most of its settled frames said, given to the
    // latest success before it that has none yet, or only a weaker one (fewer frames: scenery that passed for
    // the popup once, before it came). It shows within 2 seconds of its success, before the next one can
    // finish, so a missed popup doesn't pass its place to the next. It's sure with two frames agreeing.
    function endToast() {
      const tt = toast; toast = null;
      if (!tt || !tt.reads.length) return;
      const n = new Map(); let best = null;
      for (const r of tt.reads) { const k = r.g + ' ' + r.c; n.set(k, (n.get(k) || 0) + 1); if (!best || n.get(k) > n.get(best)) best = k; }
      const sp = best.indexOf(' '), v = { grade: best.slice(0, sp), qty: +best.slice(sp + 1), n: n.get(best), of: tt.reads.length };
      v.sure = v.n >= 2 && v.n >= 0.6 * v.of;
      let e = null;
      for (const x of out.concat(cur && cur.result === 'success' ? [cur] : [])) {
        if (x.result === 'success' && (!x._pick || x._pick.n < v.n) && x.resultAt <= tt.start + 0.8 && tt.start - x.resultAt <= PICK_AFTER) e = x;
      }
      if (e) e._pick = v;
    }
    // Compares a success with its pickup popup. The popup's text is the game's own word on the grade and
    // count, so when it disagrees it's taken, and the extraction is reported. When it agrees, the rare
    // cases kept to confirm by eye are confirmed.
    function settlePick(e) {
      const p = e._pick;
      if (!p) { e.pickup = null; return; }
      e.pickup = { grade: p.grade, qty: p.qty, frames: p.n + '/' + p.of };
      if (!p.sure) { e.pickup.unsure = true; return; }
      const gradeOff = p.grade !== e.grade, qtyOff = p.qty !== e.qty;
      if (!gradeOff && !qtyOff) { e.odd = e.odd.filter(r => !CONFIRMED.test(r)); return; }
      e.read = { grade: e.grade || null, qty: e.qty };
      if (gradeOff) {
        // The same icon in the new grade, when it's known.
        const regrade = names => {
          if (!names || !ICONS) return null;
          const i = ICONS.findIndex(ic => ic.names[0] === names[0]);
          const j = i < 0 ? -1 : ICONS.findIndex(ic => ic.family === ICONS[i].family && ic.grade === p.grade);
          return j < 0 ? null : ICONS[j].names;
        };
        // Without a tier-up seen, the title was misread from the start, so the grade it opened at goes too.
        if (!e.tierUp) {
          e.openGrade = p.grade;
          if (e.openItem) { const o = regrade(e.openItem); if (o) e.openItem = o; else delete e.openItem; }
        }
        if (e.item) { const it = regrade(e.item); if (it) e.item = it; else delete e.item; }
        e.grade = p.grade;
        e.tierUp = e.openGrade in RANK && RANK[e.grade] > RANK[e.openGrade];
      }
      e.qty = p.qty;
      e.odd.push('pickup popup disagrees');
    }
    // The pickup popup's reading. A popup is one run of frames that show it; a gap ends it.
    function pickup(t, p) {
      now = Math.max(now, t);
      if (pickOn && p && p.present) {
        if (toast && t - toast.last > PICK_GAP) endToast();
        if (!toast) toast = { start: t, last: t, reads: [] };
        toast.last = t;
        if (p.settled && p.count != null) toast.reads.push({ g: p.grade, c: p.count });
      }
      release(false);
    }
    // Worth reading the pickup popup: a success is showing, waiting for its popup, or one is being read.
    function wantsPickup() { return pickOn && (!!toast || !!(cur && cur.result === 'success') || out.some(e => e._wait != null && !(e._pick && e._pick.sure))); }
    function setPickup(on) { pickOn = !!on && opts.mode !== 'craft'; if (!pickOn) { for (const e of out) delete e._wait; release(true); } }
    function lastSuccessAt() { return cur && cur.result === 'success' ? cur.resultAt : lastSuccess; }
    // The popup counts as gone after lost seconds unseen, and at least two frames in a row unless it's been
    // longer than goneAfter: at 1.5 frames a second, one frame that didn't read (an animation, a flash)
    // is already more than lost, and it would split a craft or an extraction in two.
    let misses = 0, lastBars = 0;
    function feed(t, r) {
      now = Math.max(now, t);
      if (!r.present) {
        misses++;
        if (cur && t - lastSeen > opts.lost && (misses >= 2 || t - lastSeen > opts.goneAfter)) close(lastSeen, 'gone');
        release(false);
        return;
      }
      // Bars lower than before an unread frame, with no result yet, mean a new popup.
      if (cur && misses && !cur.result && r.s + r.f < lastBars - 0.15) close(lastSeen, 'gone');
      misses = 0; lastBars = r.s + r.f;
      lastSeen = t;
      // Empty bars after a result: the next extraction at the same node has started. Empty means none of
      // either bar shows past its label, so one misread frame of a full bar doesn't end it.
      if (cur && cur.result && r.s < 0.1 && r.f < 0.1 && !r.sDone && !r.fDone) close(t, 'reset');
      if (!cur) cur = { start: t, firstGrade: r.grade, seen: [], iconCommon: [], iconOther: [], x2: 0, orb: false, blues: 0, lucks: 0, nears: 0, result: null, resultAt: null };
      if (!cur.firstGrade && r.grade) cur.firstGrade = r.grade;
      cur.seen.push({ t: t, g: r.grade, item: r.item ? r.item.i : null, sure: !!(r.item && r.item.sure) });
      if (r.blue) cur.blues++;
      if (r.luck) cur.lucks++;
      if (r.near) cur.nears++;
      if (!r.grade && r.gradeRgb) cur.oddRgb = r.gradeRgb;
      const icons = r.grade === 'Common' ? cur.iconCommon : cur.iconOther;
      if (r.icon && icons.length < 40) icons.push(r.icon);
      // A bar in its finished color (cyan or yellow) settles the result. One that's nearly full only
      // suggests it: a Success bar can wait at 98% for seconds while Fail keeps filling.
      if (r.sDone || r.fDone) {
        const res = r.sDone ? 'success' : 'fail';
        if (!cur.settled) { if (cur.result !== res) { cur.result = res; cur.resultAt = t; } cur.settled = true; }
      } else if (!cur.result && r.s >= opts.full) { cur.result = 'success'; cur.resultAt = t; }
      else if (!cur.result && r.f >= opts.full) { cur.result = 'fail'; cur.resultAt = t; }
      // A double needs the green orb and its x2 together: Ore Appraiser's icon is green without the x2,
      // and the edge of a Fine panel can read as white without any green.
      if (cur.result === 'success') {
        if (r.x2 && r.orb) { cur.x2++; if (cur.x2First == null) cur.x2First = t; cur.x2Last = t; if (r.ring) cur.x2Ring = true; }
        else if (r.orb && cur.x2First != null) cur.orbAfter = true;
        if (r.orb) cur.orb = true;
      }
      release(false);
    }
    function finish(t) { close(t, 'end'); release(true); return { extractions: ex, nodes: nodes }; }
    return { feed: feed, finish: finish, pickup: pickup, wantsPickup: wantsPickup, setPickup: setPickup, lastSuccessAt: lastSuccessAt };
  }

  // Totals for a set of extractions. byOpen counts attempts and successes by the grade each opened at,
  // since that sets the odds; d (doubles) and u (Appraiser tier-ups) both happen on successes.
  function summarize(res, seconds) {
    const done = res.extractions.filter(e => e.result !== 'interrupted');
    const ok = done.filter(e => e.result === 'success');
    const byGrade = {}, byOpen = {};
    for (const e of ok) { const g = e.grade || '?'; byGrade[g] = (byGrade[g] || 0) + e.qty; }
    for (const e of done) {
      const g = e.openGrade || '?', o = byOpen[g] || (byOpen[g] = { x: 0, ok: 0 });
      o.x++; if (e.result === 'success') o.ok++;
    }
    return {
      seconds: seconds, nodes: res.nodes.length, x: done.length, ok: ok.length, fail: done.length - ok.length,
      d: ok.filter(e => e.qty > 1).length, u: ok.filter(e => e.tierUp).length,
      sec: done.reduce((s, e) => s + (e.end - e.start), 0), items: ok.reduce((s, e) => s + e.qty, 0), byGrade: byGrade, byOpen: byOpen,
      interrupted: res.extractions.length - done.length
    };
  }

  // The white text of the "Success" and "Fail" labels, read from a recording. Each starts at the given
  // point on the 380x110 box; '#' is label text.
  const LABELS = [
    [60, 70, [
      '.......................................................', '.......................................................',
      '......####.............................................', '......#................................................',
      '......#......#..##...###....##.....##....###...##......', '......##.....#..##..##.#...##.#..##.##..####..##.#.....',
      '........##...#..##.##.....##.....##.###.##....##.......', '.........##..#..##.##.....##.....######..###...###.....',
      '..........#..#..##..#.....##.....#.........#.....#.....', '.....###.##..#####..####...####...####..####..####.....',
      '.......##.....#..#....#.....##.....##.....#.....#......', '.......................................................',
      '.......................................................']],
    [60, 87, [
      '...............................', '...............................', '......####.........#..#........',
      '......#...............#........', '......#.......#....#..#........', '......#........##..#..#........',
      '......####....###..#..#........', '......#......####..#..#........', '......#.....#...#..#..#........',
      '......#......#.##..#..#........', '......#.......#.#..#...#.......', '...............................',
      '...............................']],
    // The (i) icon at the top right, and the green word "Professional" above the title. Being far from
    // the labels, they pin down the popup's size.
    [346, 44, [
      '.........................', '...........##............', '........#......#.........', '.........................',
      '.........................', '...........##............', '.........................', '...........##............',
      '...........##............', '...........##............', '...........##............', '...........##............',
      '.........................', '.........................', '.........................'], 'white', 'gather'],
    [128, 8, [
      '.............................................................................................',
      '.............................................................................................',
      '........####..................##......................#.........................##......#....',
      '........#..##.................#.................................................##......#....',
      '............#..##.#...###...####....##.....##....##...#....##.....#.##.....##...##......#....',
      '............#..####...####...###...####...####..###...#...#####...#####...####..##......#....',
      '........#####...#....#...#....#...##..##..#.....#.....#..#....#..##...#.....###.##......#....',
      '........###.....#...##....#...#...######..###...##....#..#....##.##...#...#####.##......#....',
      '....................##...##...#...##........##....##..#..#....##..#...#..#...##.##......#....',
      '.....................#...#....#...##.........#.....#..#..#....#...#...#..#...##.##......#....',
      '......................####....#.....###...####..####..#...####....#...#...#####..#......#####',
      '.......................#.............#...........#....#...............#....#.#..........#####',
      '.............................................................................................'], 'green', 'gather'],
    // The crafting popup's close button, where the gathering popup has its (i) icon.
    [330, 42, [
      '............#..................', '.............#............#....', '..............#..........#.....', '..............##.......##......',
      '...............##.....##.......', '................##..###........', '.................######........', '..................####.........',
      '.................#####.........', '................###.###........', '................##....##.......', '...............##......##......',
      '..............#.........##.....', '.............#...........#.....', '............#.............#....'], 'white', 'craft']
  ];
  const INK = {
    white: (d, i) => d[i] > 170 && d[i + 1] > 170 && d[i + 2] > 170,
    green: (d, i) => d[i + 1] > 150 && d[i + 1] > d[i] + 60 && d[i + 1] > d[i + 2] + 40
  };
  // Each anchor's text pixels and a sample of the pixels around them: a light set for the first, wide
  // search and a full one to settle the exact spot.
  const MASKS = LABELS.map(([x0, y0, rows, ink, mode]) => {
    const on = [], off = [];
    rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) (row[x] === '#' ? on : off).push([x0 + x, y0 + y]); });
    return {
      ink: INK[ink || 'white'], label: !ink, far: x0 > 300 || y0 < 30, mode: mode || null,
      coarse: { on: on.filter((_, i) => i % 2 === 0), off: off.filter((_, i) => i % 6 === 0) },
      fine: { on: on, off: off.filter((_, i) => i % 2 === 0) }
    };
  });
  // The point between the two bar labels: the size search scales around it, so the labels stay put while
  // the far anchors (the (i) icon and "Professional") settle the size.
  const PIVOT = [86, 84];
  // Finds the popup in a frame near a rough box someone drew around it ({ x, y, w, h } in the frame's
  // pixels) by matching its fixed text: the bar labels, then the (i) icon and "Professional" on the
  // gathering popup, or the close button on the crafting popup (mode 'craft'). Returns the exact box in
  // pixels and how well the bar labels matched (0.8 to 1 when found, under 0.3 when not).
  function locate(f, rough, mode) {
    const masks = MASKS.filter(m => !m.mode || m.mode === (mode || 'gather'));
    const ch = f.ch || 4, d = f.data;
    const hit = (ink, x, y) => {
      x = Math.round(x); y = Math.round(y);
      return x >= 0 && y >= 0 && x < f.w && y < f.h && ink(d, (y * f.w + x) * ch);
    };
    // Within a pixel: the far anchors' thin strokes would otherwise only count at the exact size.
    const near = (ink, x, y) => {
      x = Math.round(x); y = Math.round(y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (hit(ink, x + dx, y + dy)) return true;
      return false;
    };
    const score = (ox, oy, s, set, labelsOnly) => {
      let total = 0, n = 0;
      for (const m of masks) {
        if (labelsOnly && !m.label) continue;
        const pts = m[set], on = m.far && set === 'fine' ? near : hit;
        let a = 0, b = 0;
        for (const p of pts.on) if (on(m.ink, ox + p[0] * s, oy + p[1] * s)) a++;
        for (const p of pts.off) if (hit(m.ink, ox + p[0] * s, oy + p[1] * s)) b++;
        total += a / pts.on.length - b / pts.off.length; n++;
      }
      return total / n;
    };
    const s0 = (rough.w / 370 + rough.h / 105) / 2;
    let best = [];
    const keep = (ox, oy, s, v) => { best.push({ ox: ox, oy: oy, s: s, v: v }); best.sort((p, q) => q.v - p.v); if (best.length > 4) best.pop(); };
    for (let s = s0 * 0.7; s <= s0 * 1.35; s *= 1.03) {
      const step = Math.max(1, Math.round(2 * s));
      // The box may leave out the "Professional Lv." line above the popup, so look further up than down.
      for (let oy = rough.y - 0.6 * rough.h; oy <= rough.y + 0.35 * rough.h; oy += step) {
        for (let ox = rough.x - 0.25 * rough.w; ox <= rough.x + 0.25 * rough.w; ox += step) keep(ox, oy, s, score(ox, oy, s, 'coarse'));
      }
    }
    // Settle the position on the labels, then the size by scaling around them in small steps.
    let top = null;
    for (const c of best.slice()) {
      const r = Math.max(2, Math.round(2 * c.s));
      let pin = null;
      for (let oy = c.oy - r; oy <= c.oy + r; oy++) for (let ox = c.ox - r; ox <= c.ox + r; ox++) {
        const v = score(ox, oy, c.s, 'fine', true);
        if (!pin || v > pin.v) pin = { x: ox + PIVOT[0] * c.s, y: oy + PIVOT[1] * c.s, v: v };
      }
      for (let s = c.s * 0.88; s <= c.s * 1.12; s *= 1.0025) {
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const ox = pin.x + dx - PIVOT[0] * s, oy = pin.y + dy - PIVOT[1] * s, v = score(ox, oy, s, 'fine');
          if (!top || v > top.v) top = { ox: ox, oy: oy, s: s, v: v };
        }
      }
    }
    return { x: top.ox, y: top.oy, w: REF_W * top.s, h: REF_H * top.s, match: score(top.ox, top.oy, top.s, 'fine', true) };
  }

  // Crafting uses the same popup: each run of the bars is one craft. When a successful craft procs its
  // combo, the bars start again at once for the Splendent craft, without the popup closing, and its panel
  // turns blue or its title changes color. That run is the craft's combo, not a new craft. A new craft in a
  // batch always closes the popup for a moment first.
  function crafts(list) {
    const out = [];
    for (const e of list) {
      const prev = out[out.length - 1];
      if (prev && prev.combo == null && prev.result === 'success' && prev.closedBy === 'reset' && ((e.blue && !prev.blue) || (e.openGrade && e.openGrade !== prev.openGrade))) {
        prev.combo = e.result; prev.comboEnd = e.end; prev.kind2 = e.kind; continue;
      }
      out.push({ start: e.start, end: e.end, result: e.result, closedBy: e.closedBy, blue: e.blue, openGrade: e.openGrade, combo: null, kind: e.kind, icon: e.icon });
    }
    return out;
  }
  // Totals for crafts: attempts, successes, combo procs (cp) and combo crafts that landed (cok), which
  // give a Splendent instead of the normal item, and seconds per craft from one craft's start to the next.
  function craftSummary(items) {
    const done = items.filter(c => c.result !== 'interrupted'), ok = done.filter(c => c.result === 'success');
    const procs = ok.filter(c => c.combo != null), landed = procs.filter(c => c.combo === 'success');
    let sec = 0, n = 0;
    for (let i = 0; i + 1 < items.length; i++) { const d = items[i + 1].start - items[i].start; if (d > 0 && d < 120) { sec += d; n++; } }
    return { x: done.length, ok: ok.length, fail: done.length - ok.length, cp: procs.length, cok: landed.length, normal: ok.length - landed.length, splendent: landed.length, perCraft: n ? sec / n : NaN };
  }
  function iconName(i) { return ICONS && ICONS[i] ? ICONS[i].names[0] : null; }

  // The pickup popup. After a successful gather the game shows what it gave: the item's icon, then its
  // name in its grade's color and the count ("Fine Orichalcum Ore x2"). It slides in from the right,
  // settles in the same place every time, and stays about 2 seconds. The text is about 7 pixels tall at a
  // UI scale (s) of 1, where the gathering popup is 380 pixels wide. Frames are read at the screen's own
  // size, since the text is so small. geo is where the text sits in the box, from setup: left, the first
  // letter's column, and top and bot, the text's rows.
  const PICK_COLOR = {
    Common: c => Math.min(c[0], c[1], c[2]) > 120 && Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) < 45,
    Fine: c => c[1] > 110 && c[1] > c[0] + 45 && c[1] > c[2] + 35,
    // Sky blue, with plenty of green: purple flowers have the blue but not the green.
    Pure: c => c[2] > 140 && c[2] > c[0] + 60 && c[1] > 100,
    Radiant: c => c[0] > 130 && c[0] > c[2] + 45 && c[1] > c[2] + 30
  };
  // Looser, for telling the text's own columns from scenery: thin strokes come out dimmer.
  const PICK_LOOSE = {
    Common: c => Math.min(c[0], c[1], c[2]) > 90 && Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) < 50,
    Fine: c => c[1] > 90 && c[1] > c[0] + 30 && c[1] > c[2] + 20,
    Pure: c => c[2] > 110 && c[2] > c[0] + 40 && c[1] > 80,
    Radiant: c => c[0] > 110 && c[0] > c[2] + 35 && c[1] > c[2] + 20
  };
  // Letters: pixels brighter by 45 than the darkest within R (the text has a dark outline), in rows
  // y0..y1. Returns a lookup by (x, y).
  function pickInk(f, y0, y1, R) {
    const W = f.w, ch = f.ch || 4, d = f.data, ya = Math.max(0, y0 - R), yb = Math.min(f.h - 1, y1 + R), h = yb - ya + 1;
    const lum = new Uint8Array(W * h), across = new Uint8Array(W * h), ink = new Uint8Array(W * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) { const k = ((ya + y) * W + x) * ch; lum[y * W + x] = Math.max(d[k], d[k + 1], d[k + 2]); }
    for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) { let m = 255; for (let dx = -R; dx <= R; dx++) { const xx = x + dx; if (xx >= 0 && xx < W) m = Math.min(m, lum[y * W + xx]); } across[y * W + x] = m; }
    for (let y = Math.max(0, y0 - ya); y <= Math.min(h - 1, y1 - ya); y++) for (let x = R; x < W - R; x++) {
      const v = lum[y * W + x];
      if (v < 70) continue;
      let m = 255; for (let dy = -R; dy <= R; dy++) { const yy = y + dy; if (yy >= 0 && yy < h) m = Math.min(m, across[yy * W + x]); }
      if (v - m >= 45) ink[y * W + x] = 1;
    }
    return (x, y) => x >= 0 && x < W && y >= ya && y <= yb ? ink[(y - ya) * W + x] === 1 : false;
  }
  function readPickup(f, geo) {
    const W = f.w, ch = f.ch || 4, d = f.data, s = geo.s || 1, R = Math.max(1, Math.round(2 * s));
    if (!(geo.top >= 0 && geo.bot < f.h && geo.bot > geo.top && geo.left > 0 && geo.left < W)) return { present: false };
    const px = (x, y) => { const k = (y * W + x) * ch; return [d[k], d[k + 1], d[k + 2]]; };
    // The text's rows, give or take 2: each frame finds them again from its first letters. Letters are
    // found 2 rows further out, to see what's around the text.
    const y0 = Math.max(0, Math.round(geo.top - 2 * s)), y1 = Math.min(f.h - 1, Math.round(geo.bot + 2 * s));
    const ink = pickInk(f, Math.max(0, Math.round(geo.top - 4 * s)), Math.min(f.h - 1, Math.round(geo.bot + 4 * s)), R);
    let top = geo.top, bot = geo.bot;
    const inCol = x => { let n = 0; for (let y = top; y <= bot; y++) if (ink(x, y)) n++; return n; };
    // Settled: the first letter starts where it did at setup, give or take its faint edge. Sliding in, it
    // starts tens of pixels further right.
    let a = -1;
    for (let x = Math.max(R, Math.round(geo.left - 3 * s)); x <= geo.left + 6 * s && x < W - R; x++) if (inCol(x) >= 2) { a = x; break; }
    if (a < 0) return { present: false };
    // The grade: the first letters' color.
    const votes = {};
    for (let y = top; y <= bot; y++) for (let x = a; x < Math.min(W, a + 25 * s); x++) {
      if (!ink(x, y)) continue;
      const c = px(x, y);
      for (const g in PICK_COLOR) if (PICK_COLOR[g](c)) { votes[g] = (votes[g] || 0) + 1; break; }
    }
    let g = null;
    for (const k in votes) if (!g || votes[k] > votes[g]) g = k;
    if (!g || votes[g] < 12 * s) return { present: false };
    // The rows the first letters fill, in their color, within the wider window.
    const rowN = y => { let n = 0; for (let x = a; x < Math.min(W, a + 25 * s); x++) if (ink(x, y) && PICK_LOOSE[g](px(x, y))) n++; return n; };
    const mid = Math.round((geo.top + geo.bot) / 2);
    if (rowN(mid) >= 2 || rowN(mid - 1) >= 2 || rowN(mid + 1) >= 2) {
      top = mid; while (top > y0 && rowN(top - 1) >= 2) top--;
      bot = mid; while (bot < y1 && rowN(bot + 1) >= 2) bot++;
      while (top < bot && rowN(top) < 2) top++;
      while (bot > top && rowN(bot) < 2) bot--;
    }
    // The text's own columns run to its end, across the gaps between words.
    const ownAt = (x, y) => ink(x, y) && PICK_LOOSE[g](px(x, y));
    const own = x => { for (let y = top; y <= bot; y++) if (ownAt(x, y)) return true; return false; };
    let e = a, gap = 0;
    for (let x = a; x < W - R; x++) { if (own(x)) { e = x; gap = 0; } else if (++gap > 4 * s) break; }
    // The digit: back from the end to the first gap. Blur can join it to the x (green text in a video):
    // then it's split at the faintest column between them.
    let dg = e; while (dg > a && own(dg - 1)) dg--;
    if (e - dg + 1 > 5 * s) {
      const n = x => { let k = 0; for (let y = top; y <= bot; y++) if (ownAt(x, y)) k++; return k; };
      let cut = -1, low = Infinity;
      for (let x = Math.round(dg + 3 * s); x <= e - Math.round(1.5 * s); x++) if (n(x) <= low) { low = n(x); cut = x; }
      if (cut > 0) dg = cut + 1;
    }
    // Before the digit, the x, and before that a space. Scenery that passed the color test rarely has both,
    // nor the length of a name.
    let space = false;
    for (let x = Math.round(dg - 9 * s); x <= dg - 3 * s && !space; x++) if (x > a && !own(x) && !own(x + 1)) space = true;
    if (!space || e - a + 1 < 25 * s) return { present: false };
    // A real popup sits on its own dark bar, so the rows just above and below its text are clear. Scenery
    // that passed for letters (purple flowers, sand) carries on there just the same: popups measured
    // 0.18 at most, scenery 0.27 and up.
    let inN = 0, inT = 0, outN = 0, outT = 0;
    const m2 = Math.max(1, Math.round(2 * s));
    for (let x = a; x <= e; x++) {
      for (let y = top; y <= bot; y++) { inT++; if (ink(x, y)) inN++; }
      for (let k = 1; k <= m2; k++) for (const y of [top - k, bot + k]) if (y >= 0 && y < f.h) { outT++; if (ink(x, y)) outN++; }
    }
    const inD = inN / Math.max(1, inT), outD = outN / Math.max(1, outT);
    if (outD > 0.25 || outD > 0.5 * inD) return { present: false };
    // A 2 has a foot along the bottom; a 1 is a single stroke. Its lowest rows decide.
    let base = -1;
    for (let y = bot; y >= top && base < 0; y--) for (let x = dg; x <= e; x++) if (ownAt(x, y)) { base = y; break; }
    let foot = 0;
    for (const y of [base - 1, base]) { let n = 0; for (let x = dg; x <= e; x++) if (ownAt(x, y)) n++; foot = Math.max(foot, n); }
    const w = e - dg + 1, cut = e >= W - R - 2;
    return { present: true, settled: Math.abs(a - geo.left) <= 3 * s, grade: g, count: cut || w > 6 * s ? null : foot >= 2.5 * s || w >= 3.5 * s ? 2 : 1, start: a, end: e };
  }
  // Finds the pickup popup's text in an area someone drew a box around (a frame cut to that area), at UI
  // scale s. Returns where its text sits (geo, in the area's pixels) and what it read, or null.
  function locatePickup(f, s) {
    s = s || 1;
    const W = f.w, H = f.h, ch = f.ch || 4, d = f.data, R = Math.max(1, Math.round(2 * s));
    const ink = pickInk(f, 0, H - 1, R), px = (x, y) => { const k = (y * W + x) * ch; return [d[k], d[k + 1], d[k + 2]]; };
    const colorAt = (x, y) => { if (!ink(x, y)) return null; const c = px(x, y); for (const g in PICK_COLOR) if (PICK_COLOR[g](c)) return g; return null; };
    const grid = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) grid.push(colorAt(x, y));
    // The text line: the color, and band of rows as tall as the text, that lights the most columns, less
    // the columns lit just above and below it. A line of text spreads across its columns with its dark
    // shadow around it; the icon and scenery carry on above and below. Only bands with room to look above
    // and below count. The reader checks whatever is found.
    const hb = Math.max(4, Math.round(7 * s)), m3 = Math.round(3 * s);
    const anyIn = (x, y0, y1) => { for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) if (ink(x, y)) return true; return false; };
    let g = null, band = -1, most = 0;
    for (let y = m3; y + hb + m3 <= H; y++) {
      let edge = 0;
      for (let x = 0; x < W; x++) { if (anyIn(x, y - m3, y - 1)) edge++; if (anyIn(x, y + hb, y + hb + m3 - 1)) edge++; }
      for (const k of Object.keys(PICK_COLOR)) {
        let n = 0;
        for (let x = 0; x < W; x++) for (let yy = y; yy < y + hb; yy++) if (grid[yy * W + x] === k) { n++; break; }
        if (n - edge / 2 > most) { most = n - edge / 2; band = y; g = k; }
      }
    }
    if (!g || most < 8 * s) return null;
    const rowN = y => { let n = 0; for (let x = 0; x < W; x++) if (grid[y * W + x] === g) n++; return n; };
    let peak = 0; for (let y = band; y < band + hb; y++) peak = Math.max(peak, rowN(y));
    const keep = y => y >= 0 && y < H && rowN(y) >= Math.max(2, peak * 0.2);
    let top = band, bot = band + hb - 1;
    while (keep(top - 1) && band - top < 2 * s) top--;
    while (!keep(top) && top < bot) top++;
    while (keep(bot + 1) && bot - (band + hb - 1) < 3 * s) bot++;
    while (!keep(bot) && bot > top) bot--;
    // Its start: the longest run of lettered columns in those rows, joined across the gaps between words
    // (4 columns at scale 1). The icon, 5 columns before the text, is told by its height: it reaches well
    // above and below the text.
    const lit = x => { for (let y = top; y <= bot; y++) if (grid[y * W + x] === g) return true; return false; };
    const tall = x => { for (let y = 0; y < H; y++) if ((y < top - 3 * s || y > bot + 3 * s) && ink(x, y)) return true; return false; };
    let best = null, st = -1, last = -1;
    const end = () => { if (st >= 0 && (!best || last - st > best[1] - best[0])) best = [st, last]; };
    for (let x = 0; x < W; x++) {
      if (!lit(x)) continue;
      if (st < 0 || x - last - 1 > 4.5 * s) { end(); st = x; }
      last = x;
    }
    end();
    if (!best) return null;
    // A first stretch up to the first 3-column gap that's mostly tall is the icon: start after it.
    let gapAt = -1, run = 0;
    for (let x = best[0]; x <= Math.min(best[1], best[0] + 36 * s); x++) { if (lit(x)) run = 0; else if (++run >= 3 * s) { gapAt = x; break; } }
    if (gapAt > 0) {
      let t = 0, n = 0; for (let x = best[0]; x < gapAt; x++) { n++; if (tall(x)) t++; }
      if (t >= 0.6 * n) { let x = gapAt; while (x <= best[1] && !lit(x)) x++; best = [x, best[1]]; }
    }
    if (best[1] - best[0] < 25 * s) return null;
    // The reader finds the first letter's edge itself (the strict colors can miss it); that's the start.
    const first = readPickup(f, { left: best[0], top: top, bot: bot, s: s });
    if (!first.present) return null;
    const geo = { left: first.start, top: top, bot: bot, s: s }, r = readPickup(f, geo);
    // Not one still sliding in: its end would be cut off by the box's right edge.
    return r.present && r.settled && r.count != null ? { geo: geo, reading: r } : null;
  }

  const api = { read: read, tracker: tracker, summarize: summarize, crafts: crafts, craftSummary: craftSummary, locate: locate, useIcons: useIcons, iconName: iconName, iconDist: iconDist, ICON_SAME: ICON_SAME, ITEM_BOX: L.item, REF_W: REF_W, REF_H: REF_H,
    readPickup: readPickup, locatePickup: locatePickup };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GatherReader = api;
})(this);
