/* 계산과 그리기. build/calc.py와 같은 방식이라 지도 색과 상세 결과가 일치한다. 좌표는 EPSG:5186(m), 각도는 도. */
'use strict';
const RAD = Math.PI / 180, RE = 6371000 / (1 - .13), EYE = 1.6, SD = .2709;
const A0 = 113, AS = .05, NA = 520, T0 = 460, TS = .5, NT = 221, NEAR = 3000, TALL = 30, FAR = 25000;

/* ---------- 자료 읽기: d/<key>.js 가 GOT(key, base64 gzip)을 부른다 ---------- */
const store = {}, wait = {};
window.GOT = (k, b) => wait[k].ok(b);
function load(key, kind = 'json') {
  if (store[key]) return store[key];
  return store[key] = new Promise((ok, no) => {
    wait[key] = { ok }; const s = document.createElement('script'); s.src = `d/${key}.js`; s.onerror = () => { delete store[key]; no(new Error(key)) }; document.head.append(s);
  }).then(async b => {
    document.querySelector(`script[src="d/${key}.js"]`)?.remove(); delete wait[key];
    const u = Uint8Array.from(atob(b), c => c.charCodeAt(0)), r = new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip')));
    return kind === 'json' ? r.json() : new Int16Array(await r.arrayBuffer());
  });
}
const TILES = new Set(META.tiles.map(t => t.join('_')));
/* 최근에 쓴 구역 80개만 메모리에 두고 오래된 것은 비움 */
const recent = new Map();
function keepRecent(k) { recent.delete(k); recent.set(k, 1); while (recent.size > 80) { const o = recent.keys().next().value; recent.delete(o); delete store['t_' + o] } }
async function tile(i, j) {
  const k = i + '_' + j; if (!TILES.has(k)) return null; keepRecent(k);
  const t = await load('t_' + k); if (!t.key) { t.key = k; t.b = t.b.map((r, n) => building(r, t, n)) } return t;
}
function building(r, t, n) {
  const [id, name, g, jb, road, h, L, q, src, z, v, e, bx] = r, B = [];
  for (let i = 0; i < bx.length; i += 6) B.push({ x: t.x + bx[i] / 10, y: t.y + bx[i + 1] / 10, u: bx[i + 2] / 10, v: bx[i + 3] / 10, t: bx[i + 4] / 10 * RAD, h: (bx[i + 5] || h) / 10, roof: !!bx[i + 5] });
  return { id, name, gu: g < 0 ? '' : META.gu[g], jb, road, h: h / 10, L, q, src, z: z / 10, first: v / 2, x: t.x + e[0] / 10, y: t.y + e[1] / 10, B, key: t.key + '_' + id, n };
}
let tallP; const tall = () => tallP ||= load('tall').then(t => t.b.map(([name, h, z, bx, id]) => building([id, name, -1, '', '', h, 0, 0, 0, z, 0, [0, 0], bx], t, 0)).filter(w => w.B.length));

/* 지형: 6km 안은 30m 격자, 그 밖은 90m 격자 */
const undelta = (a, w) => { const o = new Float32Array(a.length); for (let r = 0, k = 0, f = 0; r * w < a.length; r++) { let s = f += a[k]; o[k++] = s; for (let c = 1; c < w; c++) o[k] = s += a[k++] } return o };
const fineC = {}; let coarse;
async function chunk(i, j) {
  const k = i * 1000 + j, [, , , W, H] = META.F, ch = META.ch; if (i < 0 || j < 0 || i * ch >= W || j * ch >= H || fineC[k]) return;
  const w = Math.min(ch, W - i * ch); fineC[k] = { w, a: undelta(await load(`f_${i}_${j}`, 'bin'), w) };
}
function fine1(c, r) { const ch = META.ch, i = c / ch | 0, j = r / ch | 0, f = fineC[i * 1000 + j]; return f ? f.a[(r - j * ch) * f.w + c - i * ch] / 10 : NaN }
function bil(G, x, y, get) { const [X, Y, S, W, H] = G, c = (x - X) / S - .5, r = (y - Y) / S - .5; if (c < 0 || r < 0 || c >= W - 1 || r >= H - 1) return -99; const j = c | 0, i = r | 0, u = r - i, v = c - j; const z = (get(j, i) * (1 - v) + get(j + 1, i) * v) * (1 - u) + (get(j, i + 1) * (1 - v) + get(j + 1, i + 1) * v) * u; return z === z ? z : -99 }
const coarse1 = (c, r) => coarse[r * META.C[3] + c] / 10;
const land = (x, y, d) => { if (d < 6000) { const z = bil(META.F, x, y, fine1); if (z > -90) return z } return bil(META.C, x, y, coarse1) };

/* ---------- 좌표와 태양 ---------- */
const ea = 6378137, ef = 1 / 298.257222101, e2 = ef * (2 - ef), ep = e2 / (1 - e2), arc = p => ea * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - 35 * e2 ** 3 / 3072 * Math.sin(6 * p)), M0 = arc(38 * RAD);
function fwd(lat, lon) {
  const p = lat * RAD, N = ea / Math.sqrt(1 - e2 * Math.sin(p) ** 2), T = Math.tan(p) ** 2, C = ep * Math.cos(p) ** 2, A = (lon - 127) * RAD * Math.cos(p);
  return [200000 + N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep) * A ** 5 / 120), 600000 + arc(p) - M0 + N * Math.tan(p) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep) * A ** 6 / 720)];
}
function inv(x, y) {
  const m = (M0 + y - 600000) / (ea * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256)), q = Math.sqrt(1 - e2), k = (1 - q) / (1 + q);
  const p = m + (3 * k / 2 - 27 * k ** 3 / 32) * Math.sin(2 * m) + (21 * k * k / 16 - 55 * k ** 4 / 32) * Math.sin(4 * m) + 151 * k ** 3 / 96 * Math.sin(6 * m) + 1097 * k ** 4 / 512 * Math.sin(8 * m);
  const C = ep * Math.cos(p) ** 2, T = Math.tan(p) ** 2, N = ea / Math.sqrt(1 - e2 * Math.sin(p) ** 2), r = ea * (1 - e2) / (1 - e2 * Math.sin(p) ** 2) ** 1.5, d = (x - 200000) / N;
  return [(p - N * Math.tan(p) / r * (d * d / 2 - (5 + 3 * T + 10 * C - 4 * C * C - 9 * ep) * d ** 4 / 24 + (61 + 90 * T + 298 * C + 45 * T * T - 252 * ep - 3 * C * C) * d ** 6 / 720)) / RAD,
    127 + (d - (1 + 2 * T + C) * d ** 3 / 6 + (5 - 2 * C + 28 * T - 3 * C * C + 8 * ep + 24 * T * T) * d ** 5 / 120) / Math.cos(p) / RAD];
}
/* min: 2027-01-01 00:00 KST부터의 분. 겉보기 방위각과 고도(대기 굴절 포함) */
function sunAt(min, lat, lon) {
  const { sin, cos, tan, asin, atan2 } = Math, d = 2461406.5 + (min - 540) / 1440 - 2451545, T = (d + 69 / 86400) / 36525, M = (357.52911 + 35999.05029 * T) * RAD, om = (125.04 - 1934.136 * T) * RAD;
  const lam = (280.46646 + 36000.76983 * T + (1.914602 - .004817 * T) * sin(M) + .019993 * sin(2 * M) + .000289 * sin(3 * M) - .00569 - .00478 * sin(om)) * RAD, eps = (23.439291 - .0130042 * T + .00256 * cos(om)) * RAD;
  const ra = atan2(cos(eps) * sin(lam), cos(lam)), dec = asin(sin(eps) * sin(lam)), H = (280.46061837 + 360.98564736629 * d - .00478 * sin(om) * cos(eps) + lon) * RAD - ra, p = lat * RAD;
  const el = asin(sin(p) * sin(dec) + cos(p) * cos(dec) * cos(H)), az = atan2(sin(H), cos(H) * sin(p) - tan(dec) * cos(p)) / RAD + 180, e = el / RAD - .00244 * cos(el);
  return [(az % 360 + 360) % 360, e + (e > -2 ? 1.02 / tan((e + 10.3 / (e + 5.11)) * RAD) / 60 : 0)];
}

/* ---------- 가림 ---------- */
const angle = (z, d) => Math.atan((z - d * d / 2 / RE) / d) / RAD;    // z: 눈높이와의 차이
/* 광선이 직육면체에 들어가고(lo) 나오는(hi) 거리, 들어간 면(0~3) */
function hit(b, x, y, u, v) {
  const c = Math.cos(b.t), s = Math.sin(b.t), px = x - b.x, py = y - b.y, a = [px * c + py * s, -px * s + py * c], d = [u * c + v * s, -u * s + v * c], w = [b.u, b.v]; let lo = -1e18, hi = 1e18, f = 0;
  for (let k = 0; k < 2; k++) {
    if (Math.abs(d[k]) < 1e-9) { if (Math.abs(a[k]) > w[k]) return null; continue }
    const p = (-w[k] - a[k]) / d[k], q = (w[k] - a[k]) / d[k], n = Math.min(p, q); if (n > lo) { lo = n; f = k * 2 + (d[k] > 0 ? 0 : 1) } hi = Math.min(hi, Math.max(p, q));
  }
  return hi > 0 && hi >= lo && lo > 0 ? [lo, hi, f] : null;
}
/* 상자가 걸치는 방위각 범위(진북 기준) */
function span(b, o) { const dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy), r = Math.hypot(b.u, b.v); if (d <= r + 1) return [-360, 720, d]; const g = Math.atan2(dx, dy) / RAD + o.gam, h = Math.atan(r / Math.sqrt(d * d - r * r)) / RAD; return [g - h, g + h, d] }
const TA = .5;       // 산 능선을 읽는 방위각 간격(도)
function terrain(o, az) { const t = (az - o.gam) * RAD, u = Math.sin(t), v = Math.cos(t); let m = -90; for (let d = 60; d < 45000; d += Math.max(10, d * .005)) { const z = land(o.x + u * d, o.y + v * d, d); if (z > -90) m = Math.max(m, angle(z - o.ze, d)) } return m }
/* 방위각 113~139도의 스카이라인. who: 그 자리를 막는 상자(없으면 산) */
function skyline(o, dh = 0) {
  const sky = Float64Array.from({ length: NA }, (_, k) => { const j = k * AS / TA | 0, f = k * AS / TA - j; return o.ter[j] * (1 - f) + o.ter[j + 1] * f }), who = new Array(NA).fill(null);
  for (const w of o.world) for (const b of w.B) {
    const h = w.z + b.h + dh - o.ze; if (h <= 0) continue; const [a, c, d] = span(b, o); if (d > FAR || h / Math.max(1, d - 150) < .005) continue;
    for (let n = Math.max(0, Math.ceil((a - A0) / AS)); n <= Math.min(NA - 1, Math.floor((c - A0) / AS)); n++) {
      const t = (A0 + n * AS - o.gam) * RAD, r = hit(b, o.x, o.y, Math.sin(t), Math.cos(t)); if (!r) continue; const e = angle(h, r[0]); if (e > sky[n]) { sky[n] = e; who[n] = { w, b, d: r[0] } }
    }
  }
  return { sky, who };
}
function shown(sky, az, el) {
  let s = 0, a = 0; for (let k = -5; k <= 5; k++) { const w = Math.sqrt(Math.max(0, SD * SD - (k * AS) ** 2)), p = (az + k * AS - A0) / AS, j = Math.floor(p), f = p - j, h = j >= 0 && j + 1 < NA ? sky[j] * (1 - f) + sky[j + 1] * f : 90; a += 2 * w; s += Math.min(2 * w, Math.max(0, el + w - h)) } return s / a;
}
function when(sky, sun) {
  const F = sun.map(([a, e]) => a - .35 > A0 ? shown(sky, a, e) : 0), spans = []; let on = -1;
  F.forEach((f, i) => { if (f >= .01) { if (on < 0) on = i } else if (on >= 0) { spans.push([T0 + on * TS, T0 + i * TS]); on = -1 } });
  if (on >= 0) spans.push([T0 + on * TS, null]); const l = spans.at(-1); return { F, spans, first: l && l[1] === null ? l[0] : 0 };
}
/* 층수와 한 층 높이. 층수가 없거나 높이와 맞지 않으면 한 층을 3m로 어림 */
function floors(b) { const k = b.L ? b.h / b.L : 0, ok = k >= 2.2 && k <= 8; return { n: ok ? b.L : Math.max(1, Math.round(b.h / 3)), step: ok ? k : b.h / Math.max(1, Math.round(b.h / 3)), known: ok } }
/* floor 0: 옥상 가운데. 1 이상: 해 뜨는 쪽 외벽 바로 앞(창가), 그 층 바닥에서 1.6m */
function eyeAt(b, floor) {
  if (!floor) return { x: b.x, y: b.y, ze: b.z + b.h + EYE };
  const u = Math.sin(125 * RAD), v = Math.cos(125 * RAD), inside = (x, y) => b.B.some(k => { const c = Math.cos(k.t), s = Math.sin(k.t), dx = x - k.x, dy = y - k.y; return Math.abs(dx * c + dy * s) <= k.u && Math.abs(-dx * s + dy * c) <= k.v });
  let r = 0; for (let t = 0; t < 200; t += .25) if (inside(b.x + u * t, b.y + v * t)) r = t; r += .75;
  return { x: b.x + u * r, y: b.y + v * r, ze: b.z + (floor - 1) * floors(b).step + EYE };
}
async function analyze(b, floor = 0) {
  const e0 = eyeAt(b, floor), [lat, lon] = inv(e0.x, e0.y), o = { ...e0, floor, lat, lon, gam: (lon - 127) * Math.sin(lat * RAD), b }, jobs = [], near = [];
  const ti = v => Math.floor((v - META.tx) / META.ts), tj = v => Math.floor((v - META.ty) / META.ts), dist = (v, a, s) => Math.max(0, a - v, v - a - s);
  for (let i = ti(o.x - NEAR); i <= ti(o.x + NEAR); i++) for (let j = tj(o.y - NEAR); j <= tj(o.y + NEAR); j++) {
    const X = META.tx + i * META.ts, Y = META.ty + j * META.ts; if (Math.hypot(dist(o.x, X, META.ts), dist(o.y, Y, META.ts)) > NEAR || X + META.ts < o.x - 60) continue;
    jobs.push(tile(i, j).then(t => t && near.push(...t.b.filter(w => w.B.length))));
  }
  const cs = META.ch * META.F[2], ci = v => Math.floor((v - META.F[0]) / cs), cj = v => Math.floor((v - META.F[1]) / cs);
  for (let i = ci(o.x - 60); i <= ci(o.x + 6100); i++) for (let j = cj(o.y - 6100); j <= cj(o.y + 6100); j++) jobs.push(chunk(i, j));
  jobs.push(load('coarse', 'bin').then(a => coarse ||= undelta(a, META.C[3]))); let far; jobs.push(tall().then(t => far = t)); await Promise.all(jobs);
  const D = w => Math.hypot(w.B[0].x - o.x, w.B[0].y - o.y), have = new Set(near.map(w => w.id + '/' + w.z + '/' + w.h));
  o.world = near.filter(w => floor || w.key !== b.key || w.n !== b.n).filter(w => w.h >= TALL || D(w) <= NEAR).concat(far.filter(w => !have.has(w.id + '/' + w.z + '/' + w.h) && D(w) > 100));
  o.ter = Array.from({ length: 26 / TA + 1 }, (_, k) => terrain(o, A0 + k * TA)); o.sun = Array.from({ length: NT }, (_, i) => sunAt(T0 + i * TS, lat, lon));
  const S = skyline(o); Object.assign(o, S, when(S.sky, o.sun));
  o.mount = when(Float64Array.from({ length: NA }, (_, k) => { const j = k * AS / TA | 0, f = k * AS / TA - j; return o.ter[j] * (1 - f) + o.ter[j + 1] * f }), o.sun).first;
  o.early = when(skyline(o, -3).sky, o.sun).first; o.late = when(skyline(o, 7).sky, o.sun).first;
  let r = 440; while (sunAt(r, lat, lon)[1] + SD < 0) r += 1 / 6; o.rise = r;
  /* 시간순으로 해를 가린 것 */
  o.obs = []; o.sun.forEach(([a, e], i) => {
    if (o.F[i] >= .5 || e + SD < 0) return; let m = -90, w = null; for (let k = -5; k <= 5; k++) { const n = Math.round((a - A0) / AS) + k; if (n >= 0 && n < NA && o.sky[n] > m) { m = o.sky[n]; w = o.who[n] } }
    const l = o.obs.at(-1), t = T0 + i * TS; if (l && l.w === (w && w.w)) l.b = t; else o.obs.push({ w: w && w.w, roof: w && w.b.roof, d: w && w.d, a: t, b: t });
  });
  return o;
}

/* 둘러보기용: 계산에는 쓰지 않는 서쪽 건물과 산까지 읽어 o.all에 넣는다 */
async function around(o) {
  const ti = v => Math.floor((v - META.tx) / META.ts), tj = v => Math.floor((v - META.ty) / META.ts), near = [], jobs = [], cs = META.ch * META.F[2], ci = v => Math.floor((v - META.F[0]) / cs), cj = v => Math.floor((v - META.F[1]) / cs);
  const dist = (v, a, s) => Math.max(0, a - v, v - a - s);
  for (let i = ti(o.x - NEAR); i <= ti(o.x); i++) for (let j = tj(o.y - NEAR); j <= tj(o.y + NEAR); j++) { const X = META.tx + i * META.ts, Y = META.ty + j * META.ts; if (Math.hypot(dist(o.x, X, META.ts), dist(o.y, Y, META.ts)) <= NEAR) jobs.push(tile(i, j).then(t => t && near.push(...t.b.filter(w => w.B.length)))) }
  for (let i = ci(o.x - 6100); i <= ci(o.x); i++) for (let j = cj(o.y - 6100); j <= cj(o.y + 6100); j++) jobs.push(chunk(i, j));
  await Promise.all(jobs); const id = w => w.id + '/' + w.z + '/' + w.h, have = new Set(o.world.map(id));
  o.all = o.world.concat(near.filter(w => (w.key !== o.b.key || w.n !== o.b.n) && !have.has(id(w))));
}

/* ---------- 그리기: 방위각 열마다 먼 것부터 칠한다 ---------- */
const VIEWS = [{ a0: 106, a1: 144.4, e0: -2, e1: 14 }, { a0: 30, a1: 150, e0: -25, e1: 25 }];
const mix = (a, b, f) => a.map((v, i) => Math.round(v + (b[i] - v) * f)), rgb = c => `rgb(${c})`, HAZE = [205, 196, 190];
function scene(o, v, W, H) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), da = (v.a1 - v.a0) / W, Y = e => Math.round((v.e1 - e) / (v.e1 - v.e0) * H), cols = Array.from({ length: W }, () => []);
  /* 건물마다 걸치는 방위각은 한 번만 구해 둔다 */
  const list = o.all || o.world; if (o.boxOf !== list) { o.boxOf = list; o.box = list.flatMap(w => w.B.map(b => [w, b])); o.sp = new Float64Array(o.box.length * 3); o.box.forEach(([, b], i) => o.sp.set(span(b, o), i * 3)) }
  const mid = (v.a0 + v.a1) / 2;
  for (let q = 0; q < o.box.length; q++) {
    let a = o.sp[q * 3], c = o.sp[q * 3 + 1]; const d = o.sp[q * 3 + 2], turn = 360 * Math.round((mid - (a + c) / 2) / 360); a += turn; c += turn; if (c < v.a0 || a > v.a1) continue;
    const [w, b] = o.box[q]; if (d > 200 && angle(w.z + b.h - o.ze, d + 80) < v.e0) continue; const top = w.z + b.h - o.ze, base = w.z - o.ze;
    if (d > 4000 && top / d < -.004) continue; let pf = -1, x0 = Math.max(0, Math.ceil((a - v.a0) / da - .5)), x1 = Math.min(W - 1, Math.floor((c - v.a0) / da - .5)), first = true; const cut = a < v.a0;
    for (let x = x0; x <= x1; x++) { const t = (v.a0 + (x + .5) * da - o.gam) * RAD, r = hit(b, o.x, o.y, Math.sin(t), Math.cos(t)); if (!r) { if (!first) break; continue } cols[x].push([r[0], r[1], top, base, r[2], first ? !cut : r[2] !== pf, b.t]); pf = r[2]; first = false }
  }
  const ds = []; for (let d = 45000; d > 30; d /= 1.09) ds.push(d); const step = Math.max(1, Math.round(.1 / da)); let tz = null;
  for (let x = 0; x < W; x++) {
    if (x % step === 0 || !tz) { const t = (v.a0 + (x + step / 2) * da - o.gam) * RAD, u = Math.sin(t), q = Math.cos(t); tz = ds.map(d => { let m = -90; for (let r = d; r > d / 1.09; r -= Math.max(10, d * .008)) { const z = land(o.x + u * r, o.y + q * r, r); if (z > -90) m = Math.max(m, angle(z - o.ze, r)) } return m }) }
    const L = cols[x].sort((a, b) => b[0] - a[0]); let k = 0;
    for (let i = 0; i <= ds.length; i++) {
      for (; k < L.length && (i === ds.length || L[k][0] > ds[i]); k++) {
        const [r0, r1, top, base, f, edge, rot] = L[k], hz = 1 - Math.exp(-r0 / 9000), y0 = Y(angle(top, r0)), y1 = Y(angle(base, r0)) + 1;
        if (top < 0) { const yb = Y(angle(top, r1)); g.fillStyle = rgb(mix([196, 194, 191], HAZE, hz)); g.fillRect(x, yb, 1, y0 - yb) }
        const n = rot + [Math.PI, 0, -Math.PI / 2, Math.PI / 2][f], s = 128 + 34 * Math.cos(n - Math.PI * 1.1);        // 면의 방향에 따라 회색을 달리함
        g.fillStyle = rgb(mix(edge ? [70, 69, 68] : [s, s - 1, s - 3], HAZE, hz * .85)); g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
        g.fillStyle = rgb(mix([78, 77, 76], HAZE, hz)); g.fillRect(x, y0, 1, 1);
      }
      if (i < ds.length && tz[i] > -90) { const y = Y(tz[i]); g.fillStyle = rgb(mix([104, 104, 97], HAZE, 1 - Math.exp(-ds[i] / 14000))); g.fillRect(x, y, 1, H - y) }
    }
  }
  return cv;
}
/* veil: 예보 구름이 해를 가리는 정도(0~1). 구름 모양은 예보에 없으므로 그리지 않고 하늘 전체를 흐리게만 한다 */
function paint(ctx, sc, o, v, t, tmp, veil = 0) {
  const W = sc.width, H = sc.height, [az, el] = sunAt(t, o.lat, o.lon), X = (az - v.a0) / (v.a1 - v.a0) * W, Y = (v.e1 - el) / (v.e1 - v.e0) * H, R = SD / (v.e1 - v.e0) * H, day = Math.min(1, Math.max(0, (el + 4) / 12)), top = v.e1 - v.e0 < 30 ? 14 : 25, yy = e => (v.e1 - e) / (v.e1 - v.e0) * H;
  const g = ctx.createLinearGradient(0, yy(top), 0, yy(0)); g.addColorStop(0, rgb(mix(mix([70, 84, 122], [138, 172, 208], day), mix([72, 76, 86], [168, 172, 177], day), veil))); g.addColorStop(1, rgb(mix(mix([214, 142, 104], [246, 214, 178], day), mix([112, 110, 114], [196, 196, 196], day), veil))); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const gl = ctx.createRadialGradient(X, Y, 0, X, Y, R * 16); gl.addColorStop(0, 'rgba(255,226,160,.85)'); gl.addColorStop(.25, 'rgba(255,196,120,.35)'); gl.addColorStop(1, 'rgba(255,180,100,0)'); ctx.fillStyle = gl; ctx.globalAlpha = 1 - veil; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fffbe6'; ctx.beginPath(); ctx.arc(X, Y, R, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  tmp.width = W; tmp.height = H; const c = tmp.getContext('2d'); c.drawImage(sc, 0, 0); c.globalCompositeOperation = 'source-atop'; c.fillStyle = `rgba(34,34,52,${.58 - .45 * day})`; c.fillRect(0, 0, W, H); ctx.drawImage(tmp, 0, 0);
  return { az, el, X: X / W, Y: Y / H, R: R / W };
}
/* 검증용: 장면 그림에서 해 원반 중 하늘로 뚫린 넓이를 직접 세어 계산값과 비교 */
function checkScene(o) {
  const v = VIEWS[0], sc = scene(o, v, 2400, 1000), px = sc.getContext('2d').getImageData(0, 0, 2400, 1000).data, s = 2400 / (v.a1 - v.a0); let worst = 0, at = 0, n = 0;
  o.sun.forEach(([a, e], i) => { if (e < .4 || a > 138.5 || e > 13.5) return; let m = 0, k = 0; for (let y = -17; y <= 17; y++) for (let x = -17; x <= 17; x++) if (x * x + y * y <= (SD * s) ** 2) { m++; const X = Math.round((a - v.a0) * s) + x, Y = Math.round((v.e1 - e) * s) + y; if (!px[(Y * 2400 + X) * 4 + 3]) k++ } const d = Math.abs(k / m - o.F[i]); n++; if (d > worst) { worst = d; at = T0 + i * TS } });
  return { worst, at, n };
}
