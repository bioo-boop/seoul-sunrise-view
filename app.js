'use strict';
const V2 = document.body.classList.contains('v2');       // v2.html: 누르면 옥상으로 들어가는 버전
const $ = i => document.getElementById(i), esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hm = m => { m = Math.floor(m + 1e-6); return String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') }, rm = m => hm(Math.round(m));
const OK = 482, PART = 540, END = 570;      // 08:02(일출 15분 뒤), 09:00, 09:30
const state = f => f && f <= OK ? 'ok' : f && f <= PART ? 'part' : 'hard';
const LABEL = { ok: '조망 가능', part: '부분 가림', hard: '조망 어려움' }, COLOR = { ok: '#f0a02a', part: '#d9b98c', hard: '#8d8a87', none: '#dcdad6' };
const title = b => b.name && !/^(\d+|[가-힣A-Za-z])$/.test(b.name) ? b.name : [b.gu.split(' ').at(-1), b.jb].filter(Boolean).join(' ') + (b.name ? ` ${b.name}동` : '') || b.road || '이름 없는 건물';
const city = g => /^(남양주|용인)/.test(g || '') ? '경기 ' : '서울 ';       // 서울 밖은 남양주시 별내동과 용인시 포곡읍만 있음
const address = b => [city(b.gu).trim(), b.gu, b.jb].filter(Boolean).join(' ') + (b.jb ? '' : ' (지번 정보 없음)') + (b.road ? ` · ${b.road}` : '');
let msgT; function say(s) { $('msg').textContent = s; $('msg').hidden = !s; clearTimeout(msgT); if (s) msgT = setTimeout(() => $('msg').hidden = true, 5000) }

/* ---------- 지도 ---------- */
let map, drawn = new Map(), picked = null; const ZB = 14.5;
const ll = (x, y) => { const p = inv(x, y); return [+p[1].toFixed(6), +p[0].toFixed(6)] };
const ring = b => { const c = Math.cos(b.t), s = Math.sin(b.t), q = [[1, 1], [-1, 1], [-1, -1], [1, -1], [1, 1]]; return q.map(([i, j]) => ll(b.x + i * b.u * c - j * b.v * s, b.y + i * b.u * s + j * b.v * c)) };
const feature = b => ({ type: 'Feature', properties: { k: b.key, n: b.n, c: b.first < 0 ? 'none' : state(b.first) }, geometry: { type: 'MultiPolygon', coordinates: b.B.filter(x => !x.roof).map(x => [ring(x)]) } });
const fc = f => ({ type: 'FeatureCollection', features: f });
async function initMap() {
  let style = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f1ec' } }] };
  try {
    style = await (await fetch('https://tiles.openfreemap.org/styles/positron', { signal: AbortSignal.timeout(6000) })).json();
    for (const l of style.layers) if (l.layout?.['text-field']) l.layout['text-field'] = ['coalesce', ['get', 'name:ko'], ['get', 'name']];
    style.layers = style.layers.filter(l => !/building/.test(l.id));
  } catch { say('배경 지도를 불러오지 못했습니다. 건물 선택과 계산은 그대로 됩니다.') }
  map = new maplibregl.Map({ container: 'map', style, center: [126.985, 37.555], zoom: 10.6, minZoom: 9.5, maxZoom: 18.5, maxBounds: [[126.4, 37.1], [127.7, 37.85]], dragRotate: false, pitchWithRotate: false, attributionControl: { compact: true } });
  map.touchZoomRotate.disableRotation(); map.touchPitch.disable(); map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.once('style.load', () => {
    const G = META.grid, s = META.gridSize;
    map.addSource('grid', { type: 'geojson', data: fc(G.map(([x, y, n, ok]) => ({ type: 'Feature', properties: { r: ok / n }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]].map(([i, j]) => ll(x + i * s, y + j * s))] } }))) });
    map.addLayer({ id: 'grid', type: 'fill', source: 'grid', maxzoom: ZB, paint: { 'fill-antialias': false, 'fill-opacity': .6, 'fill-color': ['interpolate', ['linear'], ['get', 'r'], 0, '#e9e6e1', .1, '#f6dcb0', .4, '#f0a02a', .8, '#d9650f'] } });
    map.addSource('edge', { type: 'geojson', data: fc([{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: META.edge.map(([a, b, c, d]) => [ll(a, b), ll(c, d)]) } }]) });
    map.addLayer({ id: 'edge', type: 'line', source: 'edge', paint: { 'line-color': '#c9600f', 'line-width': 1.5, 'line-opacity': .7 } });
    map.addSource('b', { type: 'geojson', data: fc([]) });
    map.addLayer({ id: 'b', type: 'fill', source: 'b', minzoom: ZB, paint: { 'fill-color': ['match', ['get', 'c'], 'ok', COLOR.ok, 'part', COLOR.part, 'hard', COLOR.hard, COLOR.none], 'fill-outline-color': '#ffffff' } });
    if (V2) { map.addSource('b3', { type: 'geojson', data: fc([]) }); map.addLayer({ id: 'b3', type: 'fill-extrusion', source: 'b3', paint: { 'fill-extrusion-color': ['case', ['has', 'p'], '#e0761f', '#a9a7a4'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': ['get', 'z'] } }) }
    map.addSource('sel', { type: 'geojson', data: fc([]) });
    map.addLayer({ id: 'ray', type: 'line', source: 'sel', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#c9600f', 'line-width': 2, 'line-dasharray': [2, 1.5] } });
    map.addLayer({ id: 'sel', type: 'line', source: 'sel', filter: ['!=', ['geometry-type'], 'LineString'], paint: { 'line-color': '#c9600f', 'line-width': 4 } });
    map.once('idle', () => document.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'));
    map.on('moveend', refresh); refresh(); if (picked) mark();
  });
  map.on('click', async e => {
    if (map.getZoom() < ZB) return map.flyTo({ center: e.lngLat, zoom: 15.6 });
    const f = map.queryRenderedFeatures(e.point, { layers: ['b'] })[0]; if (!f) return; const p = f.properties, [i, j] = p.k.split('_'), t = await tile(i, j); choose(t.b[p.n], false);
  });
/* 마우스가 0.05초 멈췄을 때만 건물을 찾아 이름을 띄운다. 이름표는 하나를 돌려씀 */
  if (matchMedia('(hover:hover)').matches) {
    const tip = document.createElement('div'); tip.id = 'tip'; tip.hidden = true; $('mapbox').append(tip); let wait = 0, on = ''; const off = () => { clearTimeout(wait); tip.hidden = true; on = '' };
    map.on('mousemove', e => {
      clearTimeout(wait); if (on) { tip.hidden = true; on = '' } if (e.originalEvent.buttons || map.isMoving()) return;
      wait = setTimeout(async () => {
        if (document.body.classList.contains('fly') || !map.getLayer('b')) return; const near = map.getZoom() >= ZB, f = near && map.queryRenderedFeatures(e.point, { layers: ['b'] })[0]; map.getCanvas().style.cursor = !near || f ? 'pointer' : ''; if (!f) return;
        const p = f.properties, key = on = p.k, [i, j] = key.split('_'), b = (await tile(i, j))?.b[p.n]; if (!b || on !== key) return;
        const sub = [b.road || [b.gu.split(' ').at(-1), b.jb].filter(Boolean).join(' '), b.q === 2 ? '높이 모름' : `${Math.round(b.h)}m${b.q ? ' 추정' : ''}`, b.first < 0 ? '' : LABEL[state(b.first)]].filter(Boolean).join(' · ');
        tip.innerHTML = `<b>${esc(title(b))}</b><small>${esc(sub)}</small>`; tip.hidden = false; const W = map.getContainer().clientWidth, x = Math.min(e.point.x + 14, W - tip.offsetWidth - 8), y = e.point.y - tip.offsetHeight - 12; tip.style.transform = `translate(${Math.max(8, x)}px,${y < 8 ? e.point.y + 18 : y}px)`;
      }, 50);
    });
    map.on('mouseout', off); map.on('movestart', off); map.on('mousedown', off);
  }
}
const inSeoul = b => !!b.gu;
async function refresh() {
  if (map.getPitch() > 1) return; legend(); if (map.getZoom() < ZB) return; const b = map.getBounds(), p = fwd(b.getSouth(), b.getWest()), q = fwd(b.getNorth(), b.getEast()), want = [];
  for (let i = Math.floor((p[0] - META.tx) / META.ts); i <= (q[0] - META.tx) / META.ts; i++) for (let j = Math.floor((p[1] - META.ty) / META.ts); j <= (q[1] - META.ty) / META.ts; j++) want.push([i, j]);
  const got = (await Promise.all(want.map(([i, j]) => tile(i, j)))).filter(Boolean), key = got.map(t => t.key).join(); if (drawn.key === key) return; drawn.key = key;
  map.getSource('b').setData(fc(got.flatMap(t => t.f ||= t.b.filter(inSeoul).map(feature))));
}
function legend() {
  const near = !!map && map.getZoom() >= ZB, i = c => `<i style="background:${c}"></i>`;
  $('mapbox').classList.toggle('near', near);
  $('legend').innerHTML = near ? `${i(COLOR.ok)}조망 가능 (08:02까지 보임)<br>${i(COLOR.part)}부분 가림 (09:00까지)<br>${i(COLOR.hard)}조망 어려움 (그 뒤)<br>${i(COLOR.none)}높이 정보 없음` : `${i('#d9650f')}08:02까지 해가 보이는 건물이 많은 곳<br>${i('#e9e6e1')}적은 곳<br>확대하면 건물이 나옵니다`; $('legend').innerHTML += '<br><small>계산한 값이며 현장 사진과 대조하지 않았습니다</small>';
}
function mark() {
  if (!map?.getSource('sel') || !picked) return; const b = picked, f = [feature(b)];
  if (cur?.b === b) { const [az] = sunAt(cur.first || T, cur.lat, cur.lon), t = (az - cur.gam) * RAD; f.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [ll(b.x, b.y), ll(b.x + 900 * Math.sin(t), b.y + 900 * Math.cos(t))] } }) }
  map.getSource('sel').setData(fc(f));
}

/* ---------- 검색 ----------
   도로명·지번(본번-부번, 산, 번지)·행정동·건물명·우편번호·영문 도로명을 받고, 뒤의 동·층·호와 괄호는 따로 읽는다.
   주소 하나에 건물이 여럿이면 그 구역을 모두 보여주고 고르게 한다. ref: [구역 번호, 건물 번호, …] 또는 [-1, x, y](건물 자료가 없어 어림한 위치) */
const norm = s => s.normalize('NFKC').toLowerCase().replace(/씨지/g, 'cg').replace(/[\s·,()\-.]/g, ''); let idx, hitsFor = '', hits = [], group = null;
const names = () => idx ||= Promise.all([load('names'), load('addr')]).then(([o, a]) => {
  const gu = {}, road = new Map(), dong = new Map(), put = (m, k, v) => m.has(k) ? m.get(k).push(v) : m.set(k, [v]);
  o.n.forEach(r => r.s = norm(r[0] + (META.gu[r[1]] || ''))); a.b.forEach(r => r.s = norm(r[0] + a.gun[r[1]] + (META.gu[r[4]] || '')));
  a.gun.forEach((g, i) => gu[g] = i); a.r.forEach(r => { put(road, norm(r[0]), r); r[4] && put(road, norm(r[4]), r) });
  META.gu.forEach((g, i) => put(dong, norm(g.split(' ').at(-1)), i)); for (const k in a.h) if (!dong.has(k)) dong.set(k, a.h[k]);
  return { n: o.n, a, gu, road, dong };
});
const shard = k => { let s = 0; for (const c of k) s += c.codePointAt(0); return s % 64 };
/* 글에서 '아는 이름 + 번호'를 찾는다. 가장 긴 이름을 고름 */
function named(q, has, end) {
  let best = null; const w = /[가-힣a-z0-9·.\-]/i;
  for (let e = 1; e <= q.length; e++) {
    if (!end.test(q.slice(0, e))) continue; const m = q.slice(e).match(/^\s*(지하|산)?\s*(\d+)(?:\s*-\s*(\d+))?(?![\d가-힣])|^\s*(지하|산)?\s*(\d+)(?:\s*-\s*(\d+))?(?=\s*번지|번(?!길|가)|[a-z가-힣]?\d*동)/i);
    if (!m && /^[가-힣a-z\d]/i.test(q.slice(e))) continue;
    for (let s = Math.max(0, e - 40); s < e; s++) {
      if (/\s/.test(q[s]) || (s && /[가-힣a-z0-9]/i.test(q[s - 1]))) continue; const k = has(norm(q.slice(s, e))); if (!k) continue; const len = k.length;
      if (!best || (!!m > !!best.m) || (!!m === !!best.m && len > best.len)) best = { k, len, m, pre: m && (m[1] || m[4]) || '', no: m ? (m[2] || m[5]) + (+(m[3] || m[6] || 0) ? '-' + +(m[3] || m[6]) : '') : '', from: s, to: e + (m ? m[0].length : 0) }; break;
    }
  }
  if (best?.no) best.no = best.no.replace(/^0+(?=\d)/, ''); return best;
}
function parse(q0, o) {
  let q = q0.normalize('NFKC').replace(/[‐-―−~]/g, '-').replace(/[\[\]"']/g, ' ').trim(), unit = '', zip = '', gu = -1;
  const par = []; q = q.replace(/\(([^)]*)\)?/g, (_, x) => { par.push(x); return ' ' }); if (!q.trim()) q = par.shift() || '';
  q = q.replace(/^\s*(?:우\s*)?(\d{5})(?=\s|$)|(?:^|\s)(\d{5})\s*$/, (_, a, b) => { zip = a || b; return ' ' }); if (!zip) for (const x of par) if (/^\s*\d{5}\s*$/.test(x)) zip = x.trim();
  q = q.replace(/대한민국|서울특별시|서울\s*시(?=\s|[가-힣]+구)|^\s*서울(?=\s|[가-힣]+구(?:\s|$))/g, ' ').replace(/,?\s*(?:Republic of Korea|South Korea|Korea|Seoul)\b/gi, ' ');
  q = q.replace(/(^|\s)경기도?(?=\s|남양주|용인)/g, ' ').replace(/(^|\s)용인시?\s*처인구?(?=\s|포곡|$)|(^|\s)처인구(?=\s|포곡|$)|(^|\s)용인(?=\s|$)/, ' 용인시 ').replace(/(^|\s)포곡(?=\s|$)/, '$1포곡읍').replace(/포곡읍\s*(?=[가-힣]+리(?:\s|\d|$))/, '').replace(/(^|\s)남양주(?=\s|별내)/, '$1남양주시 ');
  for (const g in o.gu) { const m = q.match(new RegExp('(^|\\s)' + g + '(?!청|민|역|보건|의회)')); if (m) { gu = o.gu[g]; q = q.slice(0, m.index) + ' ' + q.slice(m.index + m[0].length); break } }
  q = q.replace(/(\d+)\s*번지\s*(\d+)\s*호/, '$1-$2').replace(/(\d+)\s*의\s*(\d+)/, '$1-$2').replace(/(\d)\s*번지/g, '$1 ').replace(/,/g, ' ');
  q = q.replace(/(?:^|(?<=[\s\d동]))(?:지하\s*|b)?\d+\s*층/gi, ' ').replace(/(?:^|(?<=[\s동층]))(?:제|b)?\d+(?:-\d+)?\s*호(?!선)/gi, ' ');
  const rest = () => q.replace(/\s+/g, ' ').trim();
  const road = named(q, k => o.road.has(k) && k, /(?:로|길|ro|gil)$/i), jib = named(q, k => { k = k.replaceAll('제', ''); return o.dong.has(k) ? k : [...o.dong.keys()].find(d => d.replaceAll('제', '') === k) }, /(?:동|가|로|읍|리)$/);
  let tail = q; const hit = road?.no ? road : jib?.no ? jib : null; if (hit) tail = q.slice(hit.to);
  let en = null; if (!hit) { const m = q.match(/(\d+(?:-\d+)?)\s*,?\s+([a-z][a-z0-9\s'-]*?(?:ro|gil)(?:\s*\d+(?:beon)?(?:ga|na|da)?-gil)?)\b/i); if (m && o.road.has(norm(m[2]))) { en = { k: norm(m[2]), no: m[1], pre: '' }; tail = q.slice(m.index + m[0].length) } }
  const m = tail.match(/(?:^|[\s\d])제?(\d{1,4}|[a-z]|[가나다라마바사아자차카타파하])\s*동(?![가-힣])/i) || tail.match(/^\s+(\d{2,4})\s*-\s*\d{3,4}\s*$/); if (m) unit = m[1].toLowerCase();
  const dg = q0.match(/(?:^|[\s,])(\d{1,4}|[a-z])-dong\b/i); if (!unit && dg) unit = dg[1].toLowerCase();
  if (!unit) for (const x of par) { const p = x.match(/(?:^|\s|,)(\d{1,4}|[a-z가-하])동(?![가-힣])/i); if (p) unit = p[1].toLowerCase() }
  return { q: rest(), road: en || road, jib, unit, zip, gu, par, addr: !!(en || hit), tail: tail.trim() };
}
const count = r => r[0] === -1 && r[3] ? '' : r[0] === -1 ? '건물 자료 없음 · 근처 위치만' : r.length > 2 ? `건물 ${r.length / 2}동 · 눌러서 고르기` : '';
const val = n => { const m = n.match(/(\d+)(?:-(\d+))?/); return +m[1] + Math.min(+(m[2] || 0), 99) / 100 };
async function find(q0, anyGu) {
  const o = await names(), p = parse(q0, o); if (anyGu) p.gu = -1; const out = [], seen = new Set(), okGu = g => p.gu < 0 || g === p.gu, dgu = g => o.gu[META.gu[g]?.split(' ')[0]];
  const add = (label, sub, ref, exact) => { const k = ref.join(); if (out.length >= 30 || seen.has(k + (ref[0] < 0 ? label : ''))) return; seen.add(k + (ref[0] < 0 ? label : '')); const c = p.unit && ref.length > 2 && ref[0] >= 0 ? `${p.unit}동 찾기` : count(ref); out.push({ label: label + (p.unit && exact ? ` ${p.unit}동` : ''), sub: [sub, c].filter(Boolean).join(' · '), ref, exact, unit: p.unit, base: label }) };
  if (p.road) {
    const H = await load('a_' + shard(norm(o.road.get(p.road.k)[0][0]))), near = [];
    for (const r of o.road.get(p.road.k)) {
      if (!okGu(r[1])) continue; const gn = o.a.gun[r[1]], e = H[norm(r[0])]?.[gn]; if (!e) continue; const info = n => { const x = e[2][n]; return [city(gn) + gn, x && `${META.gu[x[0]].split(' ').at(-1)} ${x[1]}`, x?.[2]].filter(Boolean).join(' · ') };
      const no = p.road.no, k = (p.road.pre === '지하' ? '지하' : '') + no;
      if (!no) { add(r[0], `${city(gn)}${gn} · 이 길로 이동`, [-1, r[2], r[3], 1]); continue }
      if (e[1][k]) add(`${r[0]} ${k}`, info(k), e[1][k], true); else if (e[1]['지하' + no]) add(`${r[0]} 지하${no}`, info('지하' + no), e[1]['지하' + no], true);
      const L = Object.keys(e[1]).filter(n => n !== k), sub = L.filter(n => n.startsWith(k + '-')).sort((a, b) => val(a) - val(b)).slice(0, 5);
      near.push(...sub.map(n => [r[0], n, info(n), e[1][n], 0])); if (!e[1][k] && !sub.length) near.push(...L.filter(n => n[0] !== '지').sort((a, b) => Math.abs(val(a) - val(no)) - Math.abs(val(b) - val(no))).slice(0, 3).map(n => [r[0], n, `${no}번은 자료에 없음 · 가까운 주소 · ${info(n)}`, e[1][n], Math.abs(val(n) - val(no))]));
    }
    const ex = out.some(x => x.exact); for (const [r, n, s, ref, d] of near.sort((a, b) => a[4] - b[4]).slice(0, 6)) if (!ex || !d) add(`${r} ${n}`, s, ref);
  }
  if (p.jib) {
    const gs = o.dong.get(p.jib.k).filter(g => okGu(dgu(g)));
    for (const g of gs) {
      const dn = META.gu[g].split(' ').at(-1); if (!p.jib.no) { if (!p.road && o.a.d[g]) add(dn, `${city(META.gu[g])}${META.gu[g].split(' ')[0]} · 이 동네로 이동`, [-1, ...o.a.d[g], 1]); continue }
      const J = await load('j_' + g).catch(() => null), k = (p.jib.pre === '산' ? '산' : '') + p.jib.no; if (!J) continue; if (J[k]) { add(`${dn} ${k}`, city(META.gu[g]) + META.gu[g], J[k], true); continue } if (gs.length > 1 && out.some(x => x.exact)) continue;
      const L = Object.keys(J).filter(n => n.startsWith(k + '-')).sort((a, b) => val(a) - val(b)).slice(0, 5); for (const n of L.length ? L : Object.keys(J).filter(n => n[0] !== '산' && n.split('-')[0] === k.split('-')[0]).sort((a, b) => Math.abs(val(a) - val(k)) - Math.abs(val(b) - val(k))).slice(0, 3)) add(`${dn} ${n}`, `${k}번지는 자료에 없음 · 가까운 지번 · ${city(META.gu[g])}${META.gu[g]}`, J[n]);
    }
  }
  if (p.jib?.no && !out.length) for (const g of o.dong.get(p.jib.k)) if (okGu(dgu(g)) && o.a.d[g]) add(META.gu[g].split(' ').at(-1), `${city(META.gu[g])}${META.gu[g].split(' ')[0]} · 이 동네로 이동`, [-1, ...o.a.d[g], 1]);
  if (!p.addr) {
    const w = p.q.split(' ').map(norm).filter(Boolean), s = norm(p.q), inn = r => w.length && w.every(x => r.s.includes(x));
    const L = o.n.filter(r => inn(r) && okGu(dgu(r[1]))).sort((a, b) => (b.s.startsWith(s) - a.s.startsWith(s)) || a[0].length - b[0].length || a[0].localeCompare(b[0], 'ko', { numeric: true })), u = p.unit && norm(p.q.replace(/\s*제?[0-9a-z가-하]+\s*동\s*$/i, ''));
    const B = o.a.b.filter(r => okGu(r[1]) && (inn(r) || (u?.length > 1 && r.s.includes(u)))).sort((a, b) => a[0].length - b[0].length).slice(0, 8);
    for (const r of L.slice(0, B.length ? 22 : 30)) add(r[0], (META.gu[r[1]] ? city(META.gu[r[1]]) + META.gu[r[1]] : '') + (r[5] > 1 ? ` · 같은 이름 ${r[5]}동 중 하나` : ''), [META.tiles.findIndex(t => t[0] === r[2] && t[1] === r[3]), r[4]]);
    for (const r of B) { const e = (await load('a_' + shard(norm(r[2]))))[norm(r[2])]?.[o.a.gun[r[1]]], ref = e?.[1][r[3]]; if (ref) add(r[0], `${city(o.a.gun[r[1]])}${o.a.gun[r[1]]} ${r[2]} ${r[3]}`, ref) }
    if (!p.road && s.length > 1) for (const r of o.a.r.filter(r => okGu(r[1]) && norm(r[0]).startsWith(s)).slice(0, 5)) add(r[0], `${city(o.a.gun[r[1]])}${o.a.gun[r[1]]} · 이 길로 이동`, [-1, r[2], r[3], 1]);
    if (!s) toGu();
  }
  if (p.zip && o.a.z[p.zip] && !out.some(x => x.exact)) add(`우편번호 ${p.zip}`, '이 구역으로 이동', [-1, ...o.a.z[p.zip], 1]);
  if (!out.length && !anyGu && p.gu >= 0) { const r = await find(q0, true); if (r.length) return r; toGu() }      // 구를 잘못 적었으면 다른 구에서, 그래도 없으면 그 구로
  return out;
  function toGu() { const g0 = p.gu; if (g0 < 0) return; const c = Object.keys(o.a.d).filter(g => dgu(g) === g0).map(g => o.a.d[g]), m = i => c.reduce((a, x) => a + x[i], 0) / c.length; if (c.length) add(o.a.gun[g0], '이 지역으로 이동', [-1, m(0), m(1), 1]) }
}
/* 똑같은 주소가 없을 때: 가장 가까운 결과의 위치로 지도만 옮기고 목록은 남겨 둠 */
async function near1(x) {
  const r = x.ref, b = r[0] === -1 ? { x: r[1], y: r[2] } : (await tile(...META.tiles[r[0]])).b[r[1]]; closeDetail(); $('hits').hidden = false; map?.flyTo({ center: ll(b.x, b.y), zoom: r[0] === -1 && r[3] ? 15.4 : 17 }); say(`똑같은 주소가 자료에 없어 가장 가까운 ${x.label} 근처로 이동했습니다.`);
}
const height = b => b.q === 2 ? '높이 모름' : `${Math.round(b.h)}m`, unitOf = b => { const m = b.name.match(/^([A-Za-z가-하])$/) || b.name.match(/(?:^|[^\d가-힣]|[가-힣](?=\d))제?(\d{1,4}|[A-Za-z]|[가나다라마바사아자차카타파하])\s*동\s*$/) || b.name.match(/^(\d{1,4})$/); return m ? m[1].toLowerCase() : '' };
function clearGroup() { group?.forEach(m => m.remove()); group = null; $('hits').classList.remove('group') }
/* 고른 검색 결과 열기: 건물 하나면 바로, 여럿이면 구역을 보여주고 고르게 함 */
async function open(x) {
  clearGroup(); const r = x.ref, h = $('hits'); h.hidden = true;
  if (r[0] === -1) { closeDetail(); map?.flyTo({ center: ll(r[1], r[2]), zoom: r[3] ? 15.4 : 17 }); return say(r[3] ? '지도에서 건물을 눌러 주세요.' : '이 주소의 건물은 지도 자료에 없습니다. 근처를 보여드리니 지도에서 확인해 주세요.') }
  const B = []; for (let i = 0; i < r.length; i += 2) B.push((await tile(...META.tiles[r[i]])).b[r[i + 1]]);
  if (B.length === 1) return choose(B[0], true);
  const same = x.unit ? B.filter(b => unitOf(b) === x.unit) : []; if (same.length === 1) return choose(same[0], true);
  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 35, C = (same.length ? same : B).filter((b, i, A) => !unitOf(b) || !A.some((c, j) => c !== b && unitOf(c) === unitOf(b) && near(b, c) && (c.h > b.h || (c.h === b.h && j < i))));      // 두 자료에 겹쳐 있는 같은 동은 하나만
  if (C.length === 1) return choose(C[0], true);
  const L = C.sort((a, b) => (!unitOf(a) - !unitOf(b)) || unitOf(a).localeCompare(unitOf(b), 'ko', { numeric: true }) || b.h - a.h); let k = 0; const tag = L.map(b => unitOf(b) ? unitOf(b).toUpperCase() + '동' : `${++k}`);
  closeDetail(); const xs = L.map(b => ll(b.x, b.y)), box = xs.reduce((q, c) => q.extend(c), new maplibregl.LngLatBounds(xs[0], xs[0])), wide = innerWidth > 900;
  h.replaceChildren(); h.hidden = false; h.classList.add('group'); const t = document.createElement('p'); t.innerHTML = `<b>${esc(x.base)}</b> 건물 ${L.length}동입니다. ${x.unit && !same.length ? `${esc(x.unit)}동이라는 이름은 자료에 없습니다. ` : ''}어느 건물인지 골라 주세요.`; h.append(t);
  L.forEach((b, i) => { const e = document.createElement('button'); e.type = 'button'; e.innerHTML = `${esc(unitOf(b) ? tag[i] : `${tag[i]}번 건물`)}<small>${esc([unitOf(b) || !b.name ? '' : b.name, height(b)].filter(Boolean).join(' · '))}</small>`; e.onclick = () => { h.hidden = true; choose(b, true) }; h.append(e) });
  if (!map) return; map.fitBounds(box, { padding: wide ? { left: 610, right: 90, top: 60, bottom: 60 } : { left: 40, right: 40, top: Math.min(innerHeight * .5, 390), bottom: 70 }, maxZoom: 17.6, duration: 900 });
  group = L.slice(0, 80).map((b, i) => { const e = document.createElement('button'); e.type = 'button'; e.className = 'pin'; e.textContent = tag[i]; e.title = `${title(b)} ${height(b)}`; e.onclick = v => { v.stopPropagation(); h.hidden = true; choose(b, true) }; return new maplibregl.Marker({ element: e }).setLngLat(xs[i]).addTo(map) });
}
async function show(q) {
  hitsFor = q; if (q.trim().length < 2) return void ($('hits').hidden = true); const r = await find(q); if (hitsFor !== q) return; hits = r; const h = $('hits'); h.classList.remove('group'); h.hidden = false; h.replaceChildren();
  for (const x of r) { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = `${esc(x.label)}<small>${esc(x.sub)}</small>`; b.onclick = () => open(x); h.append(b) }
  if (!r.length) { const p = document.createElement('p'); p.textContent = '서울, 남양주 별내동, 용인 포곡읍의 주소와 건물명 자료에서 찾지 못했습니다. 도로 이름이나 동 이름만 넣어 그 동네로 간 뒤 지도에서 건물을 눌러도 됩니다.'; h.append(p); const b = document.createElement('button'); b.type = 'button'; b.innerHTML = `“${esc(q)}” 인터넷에서 찾기<small>누르면 입력한 내용이 OpenStreetMap 서버로 전송됩니다</small>`; b.onclick = () => online(q); h.append(b) }
}
async function online(q) {
  $('hits').hidden = true; say('주소를 찾는 중입니다.');
  try {
    const r = await (await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q, format: 'jsonv2', limit: 1, countrycodes: 'kr', viewbox: '126.76,37.71,127.29,37.25', bounded: 1 }))).json(); if (!r.length) return say('인터넷에서도 찾지 못했습니다. 지도를 확대해 건물을 직접 눌러 주세요.');
    const [x, y] = fwd(+r[0].lat, +r[0].lon), i = Math.floor((x - META.tx) / META.ts), j = Math.floor((y - META.ty) / META.ts), t = []; for (let a = -1; a < 2; a++) for (let c = -1; c < 2; c++) { const k = await tile(i + a, j + c); if (k) t.push(...k.b.filter(inSeoul)) }
    const away = b => Math.min(...b.B.map(k => { const c = Math.cos(k.t), s = Math.sin(k.t), u = (x - k.x) * c + (y - k.y) * s, v = -(x - k.x) * s + (y - k.y) * c; return Math.hypot(Math.max(0, Math.abs(u) - k.u), Math.max(0, Math.abs(v) - k.v)) })), b = t.map(b => [away(b), b]).sort((p, q) => p[0] - q[0])[0];
    if (b && b[0] < 30) { choose(b[1], true); say(b[0] > 0 ? '주소에서 가장 가까운 건물입니다. 지도에서 맞는지 확인해 주세요.' : '') } else { closeDetail(); map?.flyTo({ center: [+r[0].lon, +r[0].lat], zoom: 16.5 }); say('이 근처입니다. 지도에서 건물을 눌러 주세요.') }
  } catch { say('주소 검색 서버에 연결하지 못했습니다.') }
}
let deb; $('q').oninput = e => { clearTimeout(deb); deb = setTimeout(() => show(e.target.value), 160) }; $('q').onfocus = e => { names(); if (e.target.value) show(e.target.value) };
$('search').onsubmit = async e => { e.preventDefault(); clearTimeout(deb); await show($('q').value); const x = hits.filter(x => x.exact); const one = x[0] || hits[0], q = $('q').value; if (x.length === 1 || (hits.length === 1 && (one.ref[3] !== 1 || one.ref[0] !== -1))) open(one); else if (hits.length === 1) { open(one); if (!norm(q).endsWith(norm(one.base)) && !/^\s*\d{5}\s*$/.test(q)) say(`찾는 곳이 자료에 없어 ${one.base} 쪽으로 이동했습니다. 지도에서 건물을 눌러 주세요.`) } else if (!x.length && hits.length && /가까운|이동$/.test(hits[0].sub)) near1(hits[0]); else $('hits').querySelector('button')?.focus() };   // 딱 맞는 주소가 하나면 바로 열기
document.addEventListener('click', e => { if (!$('search').contains(e.target)) $('hits').hidden = true }); document.addEventListener('keydown', e => { if (e.key === 'Escape') $('hits').hidden = true });

/* ---------- 날씨 반영 ----------
   Open-Meteo 예보. 정해진 8곳의 예보만 받으므로 어느 건물을 보는지는 전송되지 않는다. 켜기 전에는 요청하지 않음 */
const WP = [['은평', 37.61, 126.93], ['도심', 37.57, 126.98], ['강서', 37.55, 126.85], ['관악', 37.48, 126.94], ['강남', 37.5, 127.05], ['노원', 37.64, 127.06], ['별내', 37.66, 127.12], ['포곡', 37.28, 127.21]];
const wx = { on: false, d: null, at: 0, marks: [], id: 0 };
/* 시각 m의 예보. k는 해를 가리는 정도: 낮은·중간 구름은 그대로, 얇은 높은 구름은 0.4배로 어림 */
function wxAt(m, lat, lon) {
  if (!wx.on || !wx.d) return null; const n = WP.map((p, i) => [Math.hypot(p[1] - lat, (p[2] - lon) * .79), i]).sort((a, b) => a[0] - b[0])[0][1], h = wx.d[n], i = Math.floor(m / 60), f = m / 60 - i, v = k => h[k][i] * (1 - f) + h[k][i + 1] * f, c = h.weather_code[Math.round(m / 60)];
  const cloud = v('cloud_cover'), fog = c === 45 || c === 48, k = fog ? 1 : Math.min(1, Math.max(v('cloud_cover_low'), v('cloud_cover_mid'), v('cloud_cover_high') * .4) / 100);
  const snow = (c >= 71 && c <= 77) || c === 85 || c === 86; return { cloud, k, temp: v('temperature_2m'), sky: fog ? '안개' : snow ? '눈' : c >= 51 ? '비' : cloud < 25 ? '맑음' : cloud < 55 ? '구름 조금' : cloud < 85 ? '구름 많음' : '흐림' };
}
const wxSay = (w, m, hid) => `${rm(m)} 예보는 ${w.sky}(구름 ${Math.round(w.cloud)}%)입니다. ${hid ? '' : w.k >= .7 ? '건물에 가리지 않아도 해를 보기 어려울 수 있습니다.' : w.k >= .3 ? '해가 구름에 가릴 수 있습니다.' : '구름에 가릴 가능성은 작습니다.'}`;
async function wxLoad() {
  if (wx.d && Date.now() - wx.at < 18e5) return; const keys = ['cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high', 'weather_code', 'temperature_2m'];
  const r = await fetch('https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({ latitude: WP.map(p => p[1]).join(), longitude: WP.map(p => p[2]).join(), hourly: keys.join(), start_date: '2027-01-01', end_date: '2027-01-01', timezone: 'Asia/Seoul' }), { signal: AbortSignal.timeout(10000), referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error('예보 ' + r.status);
  const d = (await r.json()).map(x => x.hourly); if (d.length !== WP.length || d.some(h => keys.some(k => [7, 8, 9, 10].some(i => typeof h[k]?.[i] !== 'number')))) throw new Error('예보 값 없음'); wx.d = d; wx.at = Date.now();
}
/* 해돋이 화면의 버튼에는 지금 보는 시각의 예보를 함께 적는다. 맑으면 켜도 그림이 그대로라서 */
function wxBtn(s) {
  for (const b of [$('wxOn'), $('wxOn2')]) b?.setAttribute('aria-checked', wx.on); const b = $('wxOn2'); if (!b) return;
  const w = cur && wxAt(T, cur.lat, cur.lon), t = s || (w ? `${w.sky} · 구름 ${Math.round(w.cloud)}%` : '날씨 반영'), e = b.lastChild; if (e.textContent !== t) e.textContent = t; b.setAttribute('aria-label', '날씨 반영' + (w ? ', ' + t : ''));
}
function wxShow() {
  wxBtn(); wx.marks.forEach(m => m.remove()); wx.marks = []; const t = $('wxText'); t.hidden = !wx.on;
  if (wx.on && wx.d) {
    const L = WP.map(p => wxAt(480, p[1], p[2])), a = L[1], d = new Date(wx.at);
    t.innerHTML = `1월 1일 아침 8시 서울 도심<br><b>${a.sky}</b> · 구름 ${Math.round(a.cloud)}% · ${Math.round(a.temp)}°C<small>예보라서 바뀔 수 있습니다. ${hm(d.getHours() * 60 + d.getMinutes())}에 받음 · <a href="https://open-meteo.com/">Open-Meteo</a></small>`;
    if (map) wx.marks = L.map((w, i) => { const e = document.createElement('div'); e.className = 'wxm'; e.innerHTML = `<b>${w.sky}</b>${WP[i][0]} ${Math.round(w.cloud)}%`; return new maplibregl.Marker({ element: e }).setLngLat([WP[i][2], WP[i][1]]).addTo(map) });
  }
  if (cur) { fill(); draw(true) }
}
async function wxSet(on) {
  const id = ++wx.id; wx.on = on; try { localStorage.wx = on ? 1 : 0 } catch { } if (!on) return wxShow();
  say(''); wxBtn('예보 받는 중'); $('wxText').hidden = false; if (!wx.d) $('wxText').textContent = '예보를 받는 중입니다';
  try { await wxLoad(); if (id === wx.id) wxShow() } catch (e) { console.warn(e); if (id !== wx.id) return; wx.on = false; wxShow(); wxBtn('예보를 못 받음'); say('날씨 예보를 받지 못해 날씨 반영을 껐습니다. 잠시 뒤 다시 켜 주세요.') }
}
for (const b of [$('wxOn'), $('wxOn2')]) if (b) b.onclick = () => wxSet(!wx.on);

/* ---------- 상세 ---------- */
let cur = null, view = 0, T = 480, raf = 0, busy = 0; const tmp = document.createElement('canvas');
/* 카메라: az, el은 화면 가운데 방향, h는 세로 시야각. free는 사용자가 끌어서 돌린 상태 */
const cam = { az: 125.2, el: 6, h: 16, free: false }, SEG = 5, EL = [-30, 40], clamp = (v, a, b) => Math.min(b, Math.max(a, v));
let segs = new Map(), segKey = '', later = 0; const comp = document.createElement('canvas');
function size() { const p = $('pano'), k = Math.min(Math.min(2, devicePixelRatio), 1600 / p.clientWidth); return [Math.round(p.clientWidth * k), Math.round(p.clientHeight * k)] }
function frame() {
  const [W, H] = size(), sw = Math.max(1, Math.round(SEG * H / cam.h)), ppd = sw / SEG, w = W / ppd, h = H / ppd; cam.w = w;
  if (!view && !cam.free) { const [a, e] = sunAt(T, cur.lat, cur.lon); cam.az = w > 37 ? 125.2 : a; cam.el = Math.max(6, e - 4) }      // 해가 화면 밖으로 나가지 않게
  cam.az = (cam.az % 360 + 360) % 360; cam.el = clamp(cam.el, EL[0] + h / 2, EL[1] - h / 2);
  return { W, H, sw, ppd, v: { a0: cam.az - w / 2, a1: cam.az + w / 2, e0: cam.el - h / 2, e1: cam.el + h / 2 } };
}
/* 5도씩 나눠 그린 풍경을 이어 붙인다. all이 아니면 한 번에 한 조각만 새로 그려 끌 때 끊기지 않게 한다. 조각은 합쳐서 64MB까지만 보관 */
function compose({ W, H, sw, ppd, v }, all) {
  const sh = Math.round((EL[1] - EL[0]) * ppd), key = sw + '/' + !!cur.all; if (segKey !== key) { segKey = key; segs.clear() }
  if (comp.width !== W || comp.height !== H) { comp.width = W; comp.height = H } const g = comp.getContext('2d'); g.clearRect(0, 0, W, H);
  const x0 = Math.round(v.a0 * ppd), y = Math.round((v.e1 - EL[1]) * ppd), L = []; for (let i = Math.floor(v.a0 / SEG); i * sw - x0 < W; i++) L.push(i); let made = 0, missing = false;
  L.sort((a, b) => Math.abs((a + .5) * SEG - cam.az) - Math.abs((b + .5) * SEG - cam.az));
  for (const i of L) { const k = (i % 72 + 72) % 72; let s = segs.get(k); if (!s) { if (made && !all) { missing = true; continue } made++; s = scene(cur, { a0: k * SEG, a1: (k + 1) * SEG, e0: EL[1] - sh / ppd, e1: EL[1] }, sw, sh) } segs.delete(k); segs.set(k, s); g.drawImage(s, i * sw - x0, y) }
  const max = Math.max(L.length, Math.floor(16e6 / (sw * sh))); while (segs.size > max) segs.delete(segs.keys().next().value);
  if (missing) { cancelAnimationFrame(later); later = requestAnimationFrame(() => draw()) } return comp;
}
const stop = () => { cancelAnimationFrame(raf); raf = 0; $('play').textContent = '재생' };
function closeDetail() { stop(); busy++; if (V2 && picked) flyOut(picked); picked = cur = null; document.body.classList.remove('open'); $('detail').hidden = true; map?.getSource('sel')?.setData(fc([])); map?.resize(); if (location.hash) history.replaceState(null, '', location.pathname + location.search) }
/* 버전 2: 지도가 3D로 기울며 옥상 눈높이까지 내려간다. 도착한 방향은 옥상 화면의 가운데와 같다 */
const texts = on => map.getStyle().layers.filter(l => l.type === 'symbol').forEach(l => map.setLayoutProperty(l.id, 'visibility', on ? 'visible' : 'none'));      // 많이 기울이면 글자 배치에서 오류가 나 숨김
async function flyIn(b) {
  texts(false);
  document.body.classList.add('fly'); say(`${title(b)} 옥상으로 가는 중입니다`); clearTimeout(msgT);
  const z = b.h + EYE, az = 125.2, w = [], i0 = Math.floor((b.x - META.tx) / META.ts), j0 = Math.floor((b.y - META.ty) / META.ts);
  for (let i = i0 - 1; i <= i0 + 2; i++) for (let j = j0 - 2; j <= j0 + 1; j++) w.push(tile(i, j));
  const near = (await Promise.all(w)).filter(Boolean).flatMap(t => t.b).filter(k => k.B.length && Math.hypot(k.x - b.x, k.y - b.y) < 1500);
  const who = { type: 'Feature', properties: { h: b.h + 1.75, z: b.h, p: 1 }, geometry: { type: 'Polygon', coordinates: [ring({ x: b.x, y: b.y, t: 0, u: .35, v: .35 })] } };      // 옥상에 선 사람
  map.getSource('b3').setData(fc([who, ...near.flatMap(k => k.B.map(x => ({ type: 'Feature', properties: { h: x.h, z: x.roof ? k.h : 0 }, geometry: { type: 'Polygon', coordinates: [ring(x)] } })))]));
  const d = z / Math.tan(10 * RAD), t = az * RAD, to = map.calculateCameraOptionsFromTo(new maplibregl.LngLat(...ll(b.x, b.y)), z, new maplibregl.LngLat(...ll(b.x + d * Math.sin(t), b.y + d * Math.cos(t))), 0);
  map.setMaxPitch(85); map.setMaxZoom(24); map.stop();
  const go = (o, ms) => new Promise(ok => { map.once('moveend', ok); setTimeout(ok, ms + 1000); map.flyTo({ ...o, duration: ms }) }), id = busy;
  /* 먼저 사람 뒤쪽 위로 다가간 뒤 그 눈높이로 들어간다 */
  const c = ll(b.x - 26 * Math.sin(t), b.y - 26 * Math.cos(t)), back = map.calculateCameraOptionsFromTo(new maplibregl.LngLat(...c), z + 13, new maplibregl.LngLat(...ll(b.x + (z / 13) * 26 * Math.sin(t), b.y + (z / 13) * 26 * Math.cos(t))), 0);
  await go(back, 2200); if (id !== busy) return; await go(to, 1100);
}
function flyOut(b) {
  document.body.classList.remove('fly'); if (!map?.getLayer('b3')) return; map.stop();
  map.jumpTo({ center: ll(b.x, b.y), zoom: 17.6, pitch: 0, bearing: 0 });      // 기울기를 서서히 되돌리면 지도 라이브러리가 오류를 내서 바로 되돌림
  map.once('moveend', () => { if (map.getPitch() > 1) return; map.setMaxPitch(60); map.setMaxZoom(18.5); texts(true); map.getSource('b3').setData(fc([])) });
  map.easeTo({ center: ll(b.x, b.y), zoom: 16.2, duration: 900 });
}
async function choose(b, fly) {
  stop(); const id = ++busy; picked = b; cur = null; let pre = null;
  if (V2) {
    if (b.q === 2) { closeDetail(); picked = b; mark(); if (fly) map?.jumpTo({ center: ll(b.x, b.y), zoom: 16.5 }); return say('높이와 층수 정보가 없어 계산하지 않은 건물입니다.') }
    document.body.classList.remove('open'); $('detail').hidden = true; mark();
    if (map?.getLayer('b3')) await flyIn(b); if (id !== busy) return; pre = analyze(b); await pre.catch(() => {}); if (id !== busy) return; document.body.classList.remove('fly'); $('msg').hidden = true;
  }
  const opening = $('detail').hidden; document.body.classList.add('open'); $('detail').hidden = false; $('detail').classList.add('busy'); map?.resize(); history.replaceState(null, '', '#' + b.key); if (matchMedia('(max-width:900px)').matches) scrollTo(0, 0);
  $('name').textContent = title(b); $('addr').textContent = address(b); if (b.q !== 2) floorList(b); $('floorBox').hidden = b.q === 2; mark(); if (!V2 && (fly || opening)) map?.jumpTo({ center: ll(b.x, b.y), zoom: Math.max(16, map.getZoom()) });
  if (b.q === 2) { $('body').hidden = true; $('addr').textContent = address(b) + ' — 높이와 층수 정보가 없어 계산하지 않았습니다.'; return }
  $('body').hidden = false; $('head').textContent = '주변 건물과 산을 계산하는 중입니다'; $('lead').textContent = '';
  try { const o = await (pre || analyze(b)); if (id !== busy) return; cur = o } catch (e) { console.error(e); if (id === busy) $('head').textContent = '자료를 불러오지 못했습니다. 새로고침해 주세요.'; return }
  segs.clear(); T = T0; $('detail').classList.remove('busy'); fill(); setView(view); mark(); tally('view'); tally('view-' + today());
}
/* 층 고르기: 보던 방향은 그대로 두고 높이만 바꿔 다시 계산 */
setTimeout(() => $('hint').classList.add('off'), 15000);
function floorList(b) { const f = floors(b); $('floor').innerHTML = `<option value="0">옥상</option>` + Array.from({ length: f.n }, (_, i) => `<option value="${f.n - i}">${f.n - i}층</option>`).join('') }
$('floor').onchange = async e => {
  const b = picked, id = ++busy, n = +e.target.value; if (!b) return; stop(); $('now').textContent = `${n ? n + '층' : '옥상'}에서 보이는 모습을 계산하는 중입니다`; await new Promise(ok => setTimeout(ok, 30));
  try { const o = await analyze(b, n); if (id !== busy) return; const far = cam.free; cur = o; history.replaceState(null, '', hashOf()); segs.clear(); T = T0; fill(); draw(true); if (far) look(cam.az, cam.el) } catch (x) { console.error(x); if (id === busy) $('now').textContent = '계산하지 못했습니다. 다시 골라 주세요.' }
};
const nm = o => o.w && o.w === cur?.b ? '이 건물' : o.w ? (title(o.w).length > 1 && title(o.w) !== '이름 없는 건물' ? title(o.w) : '이름 없는 건물') + (o.roof ? ' 옥탑' : '') : '산 능선';
function fill() {
  const wm = cur.first || 480, w = wxAt(wm, cur.lat, cur.lon), o = cur, b = o.b, s = state(o.first), early = o.spans.filter(x => x[1] !== null), tm = m => m ? rm(m) : '09:30 이후', range = `${tm(o.early)}~${tm(o.late)}`, dl = (e, r) => $(e).innerHTML = r.map(([a, c]) => `<dt>${esc(a)}</dt><dd>${esc(c)}</dd>`).join('');
  $('head').innerHTML = `<span class="tag ${s}">${LABEL[s]}</span>${o.first ? `${rm(o.first)}쯤부터 해가 보입니다` : '09:30까지 해가 제대로 보이지 않습니다'}`;
  const main = o.obs.filter(x => x.w).sort((p, q) => (q.b - q.a) - (p.b - p.a))[0], st = new Set([o.early, o.first, o.late].map(state));
  $('lead').textContent = (main && o.first - o.mount > 1 || !o.first && main ? `앞 건물이 없다면 ${rm(o.mount)}에 산 위로 보입니다. ` : '주변 건물에 거의 가리지 않습니다. ') + (early.length ? `그 전 ${rm(early[0][0])}쯤 건물 사이로 잠깐 보일 수 있지만, 건물 위치가 몇 m만 달라도 바뀝니다. ` : '') + (st.size > 1 ? '높이 오차에 따라 판정이 달라질 수 있습니다. ' : '') + (w ? wxSay(w, wm, !o.first) : '구름은 반영하지 않았습니다.');
  dl('times', [['지평선 일출', rm(o.rise)], ['산 능선 위', tm(o.mount)], [o.floor ? `${o.floor}층에서 처음` : '이 옥상에서 처음', tm(o.first)], ['오차 범위', range], ['일출 방위각', sunAt(o.rise, o.lat, o.lon)[0].toFixed(1) + '°']]);
  const seen = new Set(), L = o.obs.filter(x => x.b - x.a >= 1 && !seen.has(x.w) && seen.add(x.w)).slice(0, 6); dl('obs', L.length ? L.map(x => [nm(x), x.w ? `${Math.round(x.d)}m 앞, 높이 ${x.w.h.toFixed(0)}m${x.w.q ? '(추정)' : ''}` : `${rm(x.b)}까지`]) : [['없음', '']]);
  dl('info', [['건물 높이', `${b.h.toFixed(1)}m${b.q ? ' (추정)' : ''}`], ['층수', b.L ? b.L + '층' : '정보 없음'], ['관측 높이(해발)', `${o.ze.toFixed(0)}m`], ['높이 출처', [640347586, 640337475, 640337477, 640337451].includes(b.id) ? '서울시 S-Map에서 측정' : [9000000001, 825132115].includes(b.id) ? '공개 자료의 층수로 어림' : b.q ? '층수 × 3m + 1m' : b.src ? '정부 건물 데이터' : 'OpenStreetMap'], ['옥상 출입', '확인하지 않음']]);
  $('trust').innerHTML = [o.floor ? `${o.floor}층의 해 뜨는 쪽 외벽 바로 앞에서 눈높이 1.6m로 본 결과입니다. 층 높이는 건물 높이를 ${floors(b).known ? '층수로 나눈' : '3m 안팎으로 나눈'} 추정값이고, 창이 다른 쪽을 보면 결과가 다릅니다. 현장 사진과 대조하지 않았습니다.` : '옥상 가운데에서 눈높이 1.6m로 본 결과이며, 현장 사진과 대조하지 않았습니다.', '오차 범위는 앞 건물이 3m 낮거나 7m 높을 때입니다. 자료에 없는 옥탑과 난간벽을 고려한 값입니다.', '건물은 직육면체로 단순하게 만들었고 나무와 이 건물의 옥상 바닥은 그리지 않았습니다. 하늘과 빛의 색은 꾸민 것입니다.', '최근 지은 건물이 빠졌거나 철거된 건물이 남아 있을 수 있습니다.', ...(w ? ['날씨는 가까운 지점 머리 위 하늘의 예보(Open-Meteo)입니다. 구름 모양은 알 수 없어 하늘 전체를 흐리게만 했고, 처음 보이는 시각과 조망 판정에는 넣지 않았습니다.'] : [])].map(x => `<li>${x}</li>`).join('');
  $('bar').innerHTML = o.spans.map(([a, c]) => `<i style="left:${(a - T0) / 110 * 100}%;width:${((c ?? END) - a) / 110 * 100}%"></i>`).join('');
}
function setView(i) { view = i; Object.assign(cam, i ? { az: 90, el: 0, h: 50 } : { az: 125.2, el: 6, h: 16 }, { free: false }); pressed(); if (cur) draw(true) }
const pressed = () => [0, 1].forEach(k => $('v' + k).setAttribute('aria-pressed', !cam.free && k === view));
function marks(v) {
  const X = a => (a - v.a0) / (v.a1 - v.a0) * 100, h = [];
  for (const [a, n] of [...['북', '북동', '동', '남동', '남', '남서', '서', '북서'].flatMap((n, i) => [[i * 45, n], [i * 45 - 360, n], [i * 45 + 360, n]]), [sunAt(cur.rise, cur.lat, cur.lon)[0], '일출 방향']]) if (a > v.a0 + 1 && a < v.a1 - 1) h.push(`<div class="dir" style="left:${X(a)}%">${n}</div>`);
  if (v.e1 - v.e0 < 30) { let last = -99; const seen = new Set(); for (const o of cur.obs) if (o.w && !seen.has(o.w)) { let m = -9, az = 0; o.w.B.forEach(b => { const [a, c, d] = span(b, cur), e = angle(cur.b === o.w ? 0 : o.w.z + b.h - cur.ze, Math.max(1, d - Math.hypot(b.u, b.v))); if (e > m && c - a < 90) { m = e; az = (a + c) / 2 } }); if (o.b - o.a < 2 || az < v.a0 + 3 || az > v.a1 - 3 || Math.abs(az - last) < 5) continue; seen.add(o.w); last = az; h.push(`<div class="mk" style="left:${X(az)}%;top:${(v.e1 - m) / (v.e1 - v.e0) * 100 + 9}%">${esc(nm({ w: o.w }).replace(/^.* (?=\S+동$)/, ''))}</div>`) } }
  $('marks').innerHTML = h.join('');
}
function draw(all) {
  const o = cur; if (!o || !$('pano').clientWidth) return; const F = frame(), { W, H, v } = F, c = $('c'), s = compose(F, all); marks(v);
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H } const w = wxAt(T, o.lat, o.lon), p = paint(c.getContext('2d'), s, o, v, T, tmp, w ? w.k : 0), i = Math.min(NT - 1, Math.round((T - T0) / TS)), f = o.F[i], r = $('ring'), hid = f < .01 && p.el + SD > 0;
  r.style.display = hid && p.Y > 0 && p.Y < 1 && p.X > 0 && p.X < 1 ? 'block' : 'none'; r.style.left = p.X * 100 + '%'; r.style.top = p.Y * 100 + '%'; r.style.width = Math.max(1.6, p.R * 200) + '%'; r.style.aspectRatio = 1;
  $('clock').textContent = hm(T); $('t').value = T; $('t').setAttribute('aria-valuetext', hm(T)); const b = o.obs.findLast(x => T >= x.a - .3 && T <= x.b + .3);
  $('now').textContent = p.el + SD < 0 ? '해가 아직 지평선 아래에 있습니다.' : f > .99 ? '해가 온전히 보입니다.' : f >= .01 ? `해의 약 ${Math.max(1, Math.round(f * 10)) * 10}%가 보입니다.` : `해가 ${b ? nm(b) : '앞 건물'}에 가려 보이지 않습니다.`;
  if (w) wxBtn();
  if (w && f >= .01 && w.k >= .3) $('now').textContent = `앞 건물과 산에는 ${f > .99 ? '가리지 않지만' : '일부만 가리지만'} 예보상 구름이 ${Math.round(w.cloud)}%라 해가 ${w.k >= .7 ? '보이지 않을' : '구름에 가릴'} 수 있습니다.`;
}
/* 끌어서 둘러보기 */
let grab = null; const pano = $('pano');
function look(az, el) {
  cam.az = az; cam.el = el; if (!cam.free) { cam.free = true; pressed(); $('hint').hidden = true }
  const o = cur; if (!o.wait) { o.wait = around(o).then(() => { if (cur === o) draw() }).catch(e => { o.wait = null; console.error(e) }) }
  cancelAnimationFrame(later); later = requestAnimationFrame(() => draw());
}
pano.onpointerdown = e => { if (!cur || e.button) return; grab = { x: e.clientX, y: e.clientY, az: cam.az, el: cam.el, k: cam.w / pano.clientWidth }; pano.setPointerCapture(e.pointerId) };
pano.onpointermove = e => { if (!grab) return; const dx = e.clientX - grab.x, dy = e.clientY - grab.y; if (!cam.free && Math.hypot(dx, dy) < 4) return; look(grab.az - dx * grab.k, grab.el + dy * grab.k) };
pano.onpointerup = pano.onpointercancel = () => grab = null;
pano.onkeydown = e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d || !cur) return; e.preventDefault(); look(cam.az + d[0] * cam.w / 12, cam.el + d[1] * cam.h / 12) };
$('play').onclick = () => { if (raf) return stop(); if (T >= END - .5) T = T0; $('play').textContent = '멈춤'; let p = performance.now(); const f = n => { T = Math.min(END, T + (n - p) / 1000 * 6); p = n; draw(); if (T < END) raf = requestAnimationFrame(f); else stop() }; raf = requestAnimationFrame(f) };
$('t').oninput = e => { stop(); T = +e.target.value; draw() }; $('v0').onclick = () => setView(0); $('v1').onclick = () => setView(1); $('close').onclick = closeDetail; document.querySelector('.logo').onclick = e => { e.preventDefault(); closeDetail(); clearGroup(); map?.flyTo({ center: [126.985, 37.555], zoom: 10.6 }) };
let rs; addEventListener('resize', () => { map?.resize(); clearTimeout(rs); rs = setTimeout(() => draw(true), 150) });
const hashOf = () => '#' + picked.key + (cur?.floor ? '_' + cur.floor : '');       // 층까지 담은 주소
async function fromHash() {
  const m = location.hash.match(/^#(\d+)_(\d+)_(-?\d+)(?:_(\d+))?$/); if (!m || picked && hashOf() === location.hash) return;
  const t = await tile(m[1], m[2]), b = t?.b.find(b => b.id == m[3]); if (!b) return;
  await choose(b, true); if (m[4] && picked === b && cur && $('floor').querySelector(`[value="${+m[4]}"]`)) { $('floor').value = +m[4]; await $('floor').onchange({ target: $('floor') }) }
}
/* 공유 */
function shareText() { const o = cur, w = `${title(o.b)} ${o.floor ? o.floor + '층' : '옥상'}`; return (o.first ? `${w}에서는 새해 첫 해가 ${rm(o.first)}쯤부터 보여요 🌅` : `${w}에서는 새해 첫 해가 09:30까지 건물이나 산에 가려요 😢`) + '\n너희 집은 몇 시부터 보여?' }
async function copy(s) {
  try { await navigator.clipboard.writeText(s); return true } catch { }
  const e = document.createElement('textarea'); e.value = s; e.style.cssText = 'position:fixed;top:0;opacity:0'; document.body.append(e); e.select(); let ok = false; try { ok = document.execCommand('copy') } catch { } e.remove(); return ok;
}
/* 해가 처음 보이는 순간의 화면을 2:1 사진으로 만든다. 건물 이름은 사진에 넣지 않는다 */
function shot() {
  const o = cur, W = 1000, H = 500, t = o.first ? Math.min(END, o.first + .5) : END, [az, el] = sunAt(t, o.lat, o.lon), e = Math.max(5.5, el - 1), v = { a0: az - 18, a1: az + 14, e0: e - 8, e1: e + 8 };
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); const p = paint(g, scene(o, v, W, H), o, v, t, document.createElement('canvas'));
  const s = g.createLinearGradient(0, 0, W * .62, 0); s.addColorStop(0, 'rgba(20,16,24,.72)'); s.addColorStop(1, 'rgba(20,16,24,0)'); g.fillStyle = s; g.fillRect(0, 0, W, H);
  const f = (w, z) => g.font = `${w} ${z}px Pretendard,"Apple SD Gothic Neo","Malgun Gothic",sans-serif`; g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  f(500, 30); g.fillText('2027년 1월 1일 새해 첫 해', 44, 190); f(800, 96); g.fillText(o.first ? rm(o.first) : '09:30까지', 40, 290); f(600, 38); g.fillText(o.first ? '쯤부터 보여요' : '건물이나 산에 가려요', 44, 346);
  if (!o.first) { const x = p.X * W, y = p.Y * H; g.strokeStyle = '#ffc46b'; g.lineWidth = 3; g.setLineDash([8, 6]); g.beginPath(); g.arc(x, y, 24, 0, 7); g.stroke(); f(500, 22); g.textAlign = 'center'; g.fillText('해는 이 뒤에', x, y + 58); g.textAlign = 'start' }
  f(400, 21); g.fillStyle = 'rgba(255,255,255,.85)'; g.fillText('3D 계산 화면 · 실제 사진 아님', 44, 462); return c;
}
/* 카카오톡 공유. 아래 키는 웹에 공개해 쓰는 JavaScript 키로, 카카오에 등록한 이 사이트 주소에서만 작동한다 */
const KKEY = 'c544b70daa58a85e9d350637528e9ffc'; let kakaoP = null;
const kakao = () => kakaoP ||= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = 'https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js'; s.integrity = 'sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj'; s.crossOrigin = 'anonymous';
  s.onload = () => { try { if (!Kakao.isInitialized()) Kakao.init(KKEY); ok(Kakao) } catch (e) { no(e) } }; s.onerror = () => no(Error('카카오 공유 도구를 받지 못함')); document.head.append(s);
}).catch(e => { kakaoP = null; throw e });
const HOME = 'https://bioo-boop.github.io/seoul-sunrise-view/', within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(Error('시간 초과')), ms))]);
let shId = 0, card = null;
if ($('share')) {
  const dlg = $('shDlg'), kb = $('shKakao'), other = $('shOther'), note = $('shNote'), touch = () => navigator.share && matchMedia('(pointer:coarse)').matches;
  $('share').onclick = async () => {
    if (!cur) return; stop(); const id = ++shId, o = cur, where = `${title(o.b)} ${o.floor ? o.floor + '층' : '옥상'}`, key = hashOf().slice(1), c = shot(); card = null;
    $('shImg').src = c.toDataURL('image/jpeg', .9); $('shImg').alt = $('shText').textContent = shareText().split('\n')[0]; other.textContent = touch() ? '다른 앱으로 보내기' : '문구와 링크 복사'; note.textContent = ''; kb.disabled = true; kb.textContent = '사진 준비 중'; dlg.showModal();
    /* 누르는 즉시 카카오톡이 열려야 브라우저가 막지 않으므로 사진은 창을 열 때 미리 올린다 */
    let img = HOME + 'docs/share.jpg', K;
    try {
      K = await within(kakao(), 10000);
      try { const bl = await new Promise(r => c.toBlob(r, 'image/jpeg', .9)), r = await within(K.Share.uploadImage({ file: [new File([bl], 'view.jpg', { type: 'image/jpeg' })] }), 10000); img = r.infos.original.url.replace(/^http:/, 'https:') } catch (e) { console.warn(e); if (id === shId) note.textContent = '뷰 사진을 올리지 못해 기본 사진으로 보냅니다.' }
    } catch (e) { console.warn(e); if (id === shId) { kb.textContent = '카카오톡을 열 수 없음'; note.textContent = '아래 버튼으로 보내 주세요.' } return }
    if (id !== shId) return; const link = u => ({ mobileWebUrl: u, webUrl: u }), url = HOME + '?b=' + key;
    card = { objectType: 'feed', content: { title: o.first ? `${where}, ${rm(o.first)}쯤부터 해가 보여요` : `${where}, 09:30까지 해가 가려요`, description: '너희 집은 몇 시부터 보여? (건물 자료로 계산한 추정치)', imageUrl: img, imageWidth: 1000, imageHeight: 500, link: link(url) }, buttons: [{ title: '이 뷰 보기', link: link(url) }, { title: '우리 집 찾기', link: link(HOME) }] };
    kb.disabled = false; kb.textContent = '카카오톡으로 보내기';
  };
  kb.onclick = () => { if (!card) return; try { Kakao.Share.sendDefault(card); tally('share') } catch (e) { console.error(e); note.textContent = '카카오톡을 열지 못했습니다. 아래 버튼으로 보내 주세요.' } };
  other.onclick = async () => {
    const text = shareText(), url = location.origin + location.pathname + hashOf();
    if (touch()) { try { await navigator.share({ text, url }); return tally('share') } catch (e) { if (e.name === 'AbortError') return } }
    if (!await copy(`${text}\n${url}`)) return prompt('아래 주소를 복사해 보내 주세요', url);
    tally('share'); note.textContent = '복사했습니다. 대화창에 붙여넣으세요.';
  };
  $('shClose').onclick = () => dlg.close(); dlg.onclick = e => { if (e.target === dlg) dlg.close() }; dlg.onclose = () => { shId++; card = null };
}
/* 이용 횟수: 숫자만 1 올린다. 고른 건물이나 주소는 보내지 않는다. 주소 뒤에 ?me 를 붙여 열면 그 브라우저는 세지 않는다 */
function tally(k) {
  try { if (/[?&]me\b/.test(location.search)) localStorage.nocount = 1; if (location.hostname !== 'bioo-boop.github.io' || localStorage.nocount) return } catch { return }
  fetch('https://abacus.jasoncameron.dev/hit/seoul-sunrise-view-bioo/' + k, { referrerPolicy: 'no-referrer', credentials: 'omit', keepalive: true }).catch(() => { });
}
const today = () => new Date(Date.now() + 324e5).toISOString().slice(0, 10);       // 한국 날짜
tally('visit');
{ const b = new URLSearchParams(location.search).get('b'); if (b && /^[\d_-]+$/.test(b)) history.replaceState(null, '', location.pathname + '#' + b) }      // 카카오톡 카드의 링크(?b=)를 평소 주소로 바꾼다
addEventListener('hashchange', fromHash);
const S = META.stat;
$('foot').innerHTML = `서울, 남양주시 별내동, 용인시 포곡읍 건물 ${S.n.toLocaleString()}동 중 높이나 층수를 아는 ${S.calc.toLocaleString()}동을 계산했습니다. 건물·주소 © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>(ODbL), 국토교통부 GIS건물통합정보(서울 2026-12-09, 경기 2026-11-09, 공공누리 제1유형), 행정안전부 도로명주소 건물DB(2026-11). 포곡읍 경계: 통계청 SGIS, vuski/admdongkor(CC BY 4.0). 일부 동의 높이와 지면 보정: 서울특별시 S-Map에서 측정. 지형: Copernicus GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA. 날씨 예보: <a href="https://open-meteo.com/">Open-Meteo</a>(CC BY 4.0). 배경 지도: <a href="https://openfreemap.org">OpenFreeMap</a>. 방문, 건물 보기, 공유 횟수를 <a href="https://jasoncameron.dev/abacus/">Abacus</a>로 셉니다. 고른 건물이나 주소는 보내지 않습니다. 공유하기를 누르면 뷰 사진이 카카오 서버에 올라가고 최대 100일 뒤 지워집니다. 계산일 ${META.made}.`;
legend(); initMap().then(() => { let on; try { on = localStorage.wx === '1' } catch { } if (on && $('wxOn')) wxSet(true); fromHash() });
