#!/usr/bin/env node
// Development tool: runs the gathering popup reader over a local screen recording and prints every
// extraction it found, to tune gather-reader.js against new cases. Recordings stay on your machine.
//
//   node tools/read-recording.js <video> [--box x,y,w,h] [--pickup x,y,w,h] [--ffmpeg path] [--fps 10] [--trace]
//
// --box is the popup's box in the video's pixels (default 770,805,380,110). --pickup is a box around the
// pickup popup that shows after each success; its text is found in it the first time one shows, as setup
// does in the app, and each success is then checked against it. ffmpeg comes from --ffmpeg, the FFMPEG
// environment variable, or PATH.
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const R = require(path.join(__dirname, '..', 'gather-reader.js'));
try { R.useIcons(require(path.join(__dirname, '..', 'data', 'gather-icons.json'))); } catch (_) {}

const args = process.argv.slice(2);
const VALUED = ['--box', '--pickup', '--ffmpeg', '--fps'];
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const video = args.find((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
if (!video) { console.error('usage: node tools/read-recording.js <video> [--box x,y,w,h] [--pickup x,y,w,h] [--ffmpeg path] [--fps 10] [--trace]'); process.exit(1); }
const [bx, by, bw, bh] = (opt('--box') || '770,805,380,110').split(',').map(Number);
const pick = opt('--pickup') ? opt('--pickup').split(',').map(Number) : null;
const ffmpeg = opt('--ffmpeg') || process.env.FFMPEG || 'ffmpeg';
const fps = +(opt('--fps') || 10), trace = args.includes('--trace');
const W = R.REF_W, H = R.REF_H, SIZE = W * H * 3, PSIZE = pick ? pick[2] * pick[3] * 3 : 0, scale = bw / W;

const tr = R.tracker({ pickup: !!pick });
// The popup box scaled to the reader's size on stdout; the pickup box at the video's own size on pipe 3.
const vf = pick ? `[0:v]fps=${fps},split=2[a][b];[a]crop=${bw}:${bh}:${bx}:${by},scale=${W}:${H}[pop];[b]crop=${pick[2]}:${pick[3]}:${pick[0]}:${pick[1]}[pk]`
  : `fps=${fps},crop=${bw}:${bh}:${bx}:${by},scale=${W}:${H}`;
const out = pick ? ['-filter_complex', vf, '-map', '[pop]', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1', '-map', '[pk]', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:3']
  : ['-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'];
const p = spawn(ffmpeg, ['-v', 'error', '-i', video].concat(out), { stdio: ['ignore', 'pipe', 'pipe'].concat(pick ? ['pipe'] : []) });
let buf = Buffer.alloc(0), pbuf = Buffer.alloc(0), i = 0, geo = null, ended = 0;
function step() {
  while (buf.length >= SIZE && (!pick || pbuf.length >= PSIZE)) {
    const t = i / fps, r = R.read({ w: W, h: H, ch: 3, data: buf.subarray(0, SIZE) });
    if (trace) console.log(t.toFixed(1), r.present ? `s=${r.s.toFixed(2)} f=${r.f.toFixed(2)} ${r.grade || '?'}${r.orb ? ' orb' : ''}${r.sDone ? ' s-done' : ''}${r.fDone ? ' f-done' : ''}${r.gradeRgb ? ' title ' + r.gradeRgb.map(Math.round).join('/') : ''}` : '-');
    tr.feed(t, r);
    if (pick) {
      if (tr.wantsPickup()) {
        const f = { w: pick[2], h: pick[3], ch: 3, data: pbuf.subarray(0, PSIZE) };
        // Like setup in the app: once it has settled, 2 seconds or more after the success.
        if (!geo && t >= tr.lastSuccessAt() + 2) { const L = R.locatePickup(f, scale); if (L) { geo = L.geo; console.log(`pickup popup's text found at ${t.toFixed(1)}s: ${JSON.stringify(geo)}`); } }
        const q = geo ? R.readPickup(f, geo) : { present: false };
        if (trace && q.present) console.log(t.toFixed(1), `pickup ${q.grade} x${q.count}${q.settled ? '' : ' (sliding in)'}`);
        tr.pickup(t, q);
      }
      pbuf = Buffer.from(pbuf.subarray(PSIZE));
    }
    buf = Buffer.from(buf.subarray(SIZE)); i++;
  }
}
p.stdout.on('data', d => { buf = Buffer.concat([buf, d]); step(); });
if (pick) p.stdio[3].on('data', d => { pbuf = Buffer.concat([pbuf, d]); step(); });
p.stderr.on('data', d => process.stderr.write(d));
p.on('close', () => {
  const res = tr.finish(i / fps), sum = R.summarize(res, i / fps);
  res.extractions.forEach((e, k) => console.log(`#${k + 1} node ${e.node} ${e.start.toFixed(1)}–${e.end.toFixed(1)}s ${e.item ? e.item.join(' / ') + ': ' : ''}${e.result} opened ${e.openGrade || '?'}` +
    `${e.tierUp ? ', Appraiser to ' + e.grade : ''}${e.qty ? ' x' + e.qty : ''}${e.orb && e.qty < 2 ? ' (icon without x2)' : ''}` +
    (e.pickup ? ` · pickup ${e.pickup.grade} x${e.pickup.qty} (${e.pickup.frames}${e.pickup.unsure ? ', unsure' : ''})` : e.pickup === null ? ' · no pickup popup seen' : '') +
    (e.read ? ` · taken over the popup's ${e.read.grade || '?'} x${e.read.qty}` : '') + (e.odd && e.odd.length ? ` [${e.odd.join(', ')}]` : '')));
  console.log(JSON.stringify(sum));
});
