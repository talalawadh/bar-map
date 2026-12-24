{
const VERSION = '1.6.0';
const HOME = [26.8644, 44.1680], HOME_ZOOM = 12; // At Tanumah, Al Asyah, Qassim (OpenStreetMap)
const COUNTER = 'https://abacus.jasoncameron.dev', COUNTER_KEY = 'bar-map-7k2q9/visits';
const $ = id => document.getElementById(id);
const h = (tag, p = {}, ...kids) => { const e = Object.assign(document.createElement(tag), p); e.append(...kids.filter(k => k != null)); return e; };
const svg = (tag, a = {}, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
const nf = (v, d = 0) => v.toLocaleString('en-US', { maximumFractionDigits: d });
const kmTxt = m => m < 1000 ? nf(m) + ' م' : nf(m / 1000, m < 1e5 ? 1 : 0) + ' كم';
const durTxt = s => { const m = Math.round(s / 60); return m < 60 ? m + ' د' : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} س`; };
let toastT; const toast = (t, ms = 3500) => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, ms); };

/* ---------- dates: plain YYYY-MM-DD strings, arithmetic in UTC ---------- */
const now = new Date(), today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
const D = s => new Date(s + 'T00:00:00Z'), iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => iso(new Date(+D(s) + n * 864e5));
const dayTxt = s => D(s).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const snap16 = s => { const y = s.slice(0, 4), doy = (D(s) - D(y + '-01-01')) / 864e5; return addDays(y + '-01-01', Math.floor(doy / 16) * 16); };

/* ---------- saved settings ---------- */
const S = Object.assign({ base: 'esri', wb: '', mode: 'new', src: 'viirs', ref: 'summer', thr: 6, rainSrc: 'auto', clouds: true, bolts: true, op: 80, labels: true, cmpBase: 'hls', gkey: '', roads: true, roadOp: 80, roadStyle: 'lines', custom: '', mix: true }, (() => { try { return JSON.parse(localStorage.barmap || '{}'); } catch { return {}; } })());
const save = () => { try { localStorage.barmap = JSON.stringify(S); } catch { } };
let greenDate = null, hlsDate = addDays(today, -1);
const latest = {};

/* ---------- map ---------- */
const map = L.map('map', { zoomControl: false, preferCanvas: true, minZoom: 3, maxZoom: 19, worldCopyJump: true }).setView(HOME, HOME_ZOOM);
L.control.zoom({ position: 'bottomright' }).addTo(map); L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);
[['cmp', 210], ['over', 250], ['road', 255], ['sky', 256], ['wet', 257], ['bolt', 258], ['lab', 260]].forEach(([n, z]) => { map.createPane(n).style.zIndex = z; });
map.getPane('lab').style.pointerEvents = 'none';
$('tHome').onclick = () => { follow = false; map.flyTo(HOME, HOME_ZOOM); };
const phone = matchMedia('(max-width:800px)');
// On a phone the sheet slides over the map, so the ground under it must not move
new ResizeObserver(() => { map.invalidateSize({ pan: !phone.matches }); clipCurtain(); }).observe($('map'));

/* ---------- NASA tiles decoded back to numbers ---------- */
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
const url = (id, date, lvl, z, y, x, ext = 'png') => `${GIBS}/${id}/default/${date}/GoogleMapsCompatible_Level${lvl}/${z}/${y}/${x}.${ext}`;
const img = u => new Promise(r => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => r(i); i.onerror = () => r(null); i.src = u; });
const pal = {}; for (const k of ['ndvi']) pal[k] = new Map(PALETTES[k].map(([r, g, b, v]) => [r << 16 | g << 8 | b, v]));
const canvas = () => { const c = document.createElement('canvas'); c.width = c.height = 256; return c; };
const mod = (x, z) => { const n = 2 ** z; return ((x % n) + n) % n; };
const NDVI = { viirs: { id: 'VIIRS_NOAA20_NDVI_8Day', z: 8 }, modis: { id: 'MODIS_Terra_L3_NDVI_16Day', z: 9 } };
const cache = new Map();
async function decode(u, p) {
  const i = await img(u); if (!i) return null;
  const c = canvas(), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0);
  const d = g.getImageData(0, 0, 256, 256).data, out = new Float32Array(65536);
  for (let k = 0, j = 0; k < 65536; k++, j += 4) { const v = p.get(d[j] << 16 | d[j + 1] << 8 | d[j + 2]); out[k] = v === undefined ? NaN : v; }
  return out;
}
function ndvi(src, date, z, y, x) {
  const u = url(NDVI[src].id, date, NDVI[src].z, z, y, mod(x, z));
  if (!cache.has(u)) { cache.set(u, decode(u, pal.ndvi)); if (cache.size > 300) cache.delete(cache.keys().next().value); }
  return cache.get(u);
}
async function ndviAt(src, date, lat, lng) {
  const z = NDVI[src].z, p = map.project([lat, lng], z), a = await ndvi(src, date, z, Math.floor(p.y / 256), Math.floor(p.x / 256));
  const v = a ? a[(Math.floor(p.y) & 255) * 256 + (Math.floor(p.x) & 255)] : NaN; return Number.isFinite(v) ? v : null;
}
const refDate = d => {
  if (S.ref === 'year') { const t = D(d); t.setUTCFullYear(t.getUTCFullYear() - 1); return S.src === 'modis' ? snap16(iso(t)) : iso(t); }
  let r = d.slice(0, 4) + '-09-10'; if (addDays(r, 20) > d) r = (d.slice(0, 4) - 1) + '-09-10'; return S.src === 'modis' ? snap16(r) : r;
};
// Sensitivity 1..10 -> minimum greenness, and minimum rise over the reference date
const lim = () => ({ min: 0.26 - S.thr * 0.018, rise: 0.115 - S.thr * 0.0095 });
const ramp = stops => { const o = []; for (let i = 0; i < 256; i++) { const t = i / 255 * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(t)), f = t - k; o.push(stops[k].map((c, n) => c + (stops[k + 1][n] - c) * f)); } return o; };
const css = s => `linear-gradient(to right,${s.map(c => `rgb(${c.join()})`).join()})`;
const GREEN = [[236, 255, 90], [120, 220, 50], [20, 150, 60], [0, 70, 40]];
const rG = ramp(GREEN);
function score(a, b, k) { // 0..1, or -1 for nothing to show
  const L1 = lim(), v = a[k]; if (!(v >= L1.min)) return -1;
  if (S.mode === 'green') return Math.min(1, (v - L1.min) / 0.4);
  const d = v - b[k]; return d >= L1.rise ? Math.min(1, (d - L1.rise) / 0.2) : -1;
}
const Decoded = L.GridLayer.extend({
  createTile(c, done) {
    const el = canvas(), src = S.src, date = greenDate, ref = refDate(greenDate);
    Promise.all([ndvi(src, date, c.z, c.y, c.x), ndvi(src, ref, c.z, c.y, c.x)]).then(([a, b]) => { el._a = a; el._b = b; this.paint(el); done(a && (b || S.mode === 'green') ? null : new Error('no data'), el); });
    return el;
  },
  paint(el) {
    const g = el.getContext('2d'), im = g.createImageData(256, 256), d = im.data, a = el._a, b = el._b;
    if (a && (b || S.mode === 'green')) for (let k = 0; k < 65536; k++) { const s = score(a, b, k); if (s < 0) continue; const c = rG[Math.round(s * 255)], j = k * 4; d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; d[j + 3] = 255; }
    g.putImageData(im, 0, 0);
  },
  repaint() { for (const t of Object.values(this._tiles || {})) if ('_a' in t.el) this.paint(t.el); }
});
// Newest 30 m picture first; gaps are filled from earlier days
const Hls = L.GridLayer.extend({
  createTile(c, done) {
    const el = canvas(), g = el.getContext('2d', { willReadFrequently: true }), date = hlsDate, x = mod(c.x, c.z);
    g.globalCompositeOperation = 'destination-over';
    (async () => {
      if (c.z < 8) { const i = await img(url('VIIRS_NOAA20_CorrectedReflectance_TrueColor', date, 9, c.z, c.y, x, 'jpg')); if (i) g.drawImage(i, 0, 0); return; }
      for (let n = 0; n < 8; n += 2) {
        const got = await Promise.all([0, 1].flatMap(k => ['S30', 'L30'].map(s => img(url(`HLS_${s}_Nadir_BRDF_Adjusted_Reflectance`, addDays(date, -n - k), 12, c.z, c.y, x)))));
        got.forEach(i => i && g.drawImage(i, 0, 0));
        const d = g.getImageData(0, 0, 256, 256).data; let full = true;
        for (let j = 3; j < d.length; j += 52) if (d[j] < 250) { full = false; break; }
        if (full) break;
      }
    })().then(() => done(null, el));
    return el;
  }
});

/* ---------- base maps ---------- */
const ESRI = 'Esri, Maxar, Earthstar Geographics', NASA = 'NASA EOSDIS GIBS';
let wayback = [], gSession = null;
const BASES = {
  esri: { n: 'صور Esri الفضائية', d: 'أوضح صورة، غالباً أقدم من سنة', mk: p => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { ...p, maxNativeZoom: 17, attribution: ESRI }) },
  hls: { n: 'صور الأسبوع', d: 'Sentinel-2 وLandsat، دقة 30م', mk: p => new Hls({ ...p, maxNativeZoom: 12, attribution: NASA }) },
  wb: { n: 'أرشيف Esri', d: 'نفس المكان عبر السنين', mk: p => { const w = wayback.find(x => x.id === S.wb) || wayback[0]; return w ? L.tileLayer(w.url, { ...p, maxNativeZoom: 17, attribution: ESRI + ' Wayback' }) : null; } },
  osm: { n: 'خريطة الشارع المفتوح', d: 'طرق وأسماء', mk: p => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { ...p, maxNativeZoom: 19, attribution: '© OpenStreetMap contributors' }) },
  topo: { n: 'تضاريس', d: 'OpenTopoMap، خطوط ارتفاع', mk: p => L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { ...p, maxNativeZoom: 17, attribution: '© OpenStreetMap contributors, SRTM, © OpenTopoMap (CC-BY-SA)' }) },
  custom: { n: 'مصدرك الخاص', d: 'رابط خرائط تضيفه بنفسك', mk: p => S.custom ? L.tileLayer(S.custom, { ...p, maxNativeZoom: 19, attribution: new URL(S.custom.replace(/\{[^}]*\}/g, '1')).hostname }) : null },
  google: { n: 'قوقل ستلايت', d: 'يحتاج مفتاحك', mk: p => gSession ? L.tileLayer(`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${encodeURIComponent(gSession)}&key=${encodeURIComponent(S.gkey)}`, { ...p, maxNativeZoom: 19, attribution: 'Google Maps' }) : null }
};
S.mode = 'off'; // every visit opens on the plain map; spring and rain are one tap away
let lastSat = 'esri', lastVeg = 'new';
let baseL, cmpL, labL, ovL, cmpOn = false;
function setBase() { const l = BASES[S.base].mk({}); if (!l) return; if (baseL) map.removeLayer(baseL); baseL = l.addTo(map); if (SAT.includes(S.base)) lastSat = S.base; $('tBase').classList.toggle('on', S.base === 'osm'); syncLayers(); setRoads(); save(); }
// OpenStreetMap over satellite pictures. "lines" drops the map's fill colours and keeps roads, tracks and names.
const SAT = ['esri', 'hls', 'wb', 'google', 'custom'];
const FILLS = [[242, 239, 233], [245, 233, 198], [238, 229, 220], [224, 223, 223], [238, 240, 213], [245, 220, 186], [200, 215, 171], [214, 217, 159], [205, 235, 176], [173, 209, 158], [174, 223, 163], [200, 250, 204], [235, 219, 232], [242, 218, 217], [255, 255, 229], [170, 211, 223], [217, 208, 201], [197, 195, 195]];
const fillA = new Map(), alphaOf = c => {
  let a = fillA.get(c); if (a !== undefined) return a;
  const r = c >> 16, g = c >> 8 & 255, b = c & 255, d = Math.min(...FILLS.map(f => Math.hypot(r - f[0], g - f[1], b - f[2])));
  a = Math.round(Math.max(0, Math.min(1, (d - 7) / 18)) * 255); fillA.set(c, a); return a;
};
// Dirt tracks (brown dashes) become yellow with a dark edge, dark lettering gets a white edge,
// and the one-pixel blue hatching of salt flats goes; wadis are thicker, so they stay.
const TRACK = 1, TEXT = 2, BLUE = 3;
function restyle(d) {
  const k = new Uint8Array(65536);
  for (let i = 0, j = 0; i < 65536; i++, j += 4) {
    const r = d[j], g = d[j + 1], b = d[j + 2]; d[j + 3] = alphaOf(r << 16 | g << 8 | b);
    if (r > g + 14 && g > b + 14 && r - b > 55 && r < 215) k[i] = TRACK; else if (Math.max(r, g, b) < 125 && Math.max(r, g, b) - Math.min(r, g, b) < 40) k[i] = TEXT; else if (b > r + 25 && b > g) k[i] = BLUE;
  }
  const set = (i, r, g, b, a) => { const j = i * 4; d[j] = r; d[j + 1] = g; d[j + 2] = b; d[j + 3] = a; };
  const around = (i, n, f) => { const x = i & 255, y = i >> 8; for (let v = Math.max(0, y - n); v <= Math.min(255, y + n); v++) for (let u = Math.max(0, x - n); u <= Math.min(255, x + n); u++) f(v * 256 + u); };
  for (let i = 0; i < 65536; i++) if (k[i] === BLUE && k[i - 256] !== BLUE && k[i + 256] !== BLUE) d[i * 4 + 3] = 0;
  for (let i = 0; i < 65536; i++) if (k[i] === TRACK) around(i, 2, q => { if (!k[q] && d[q * 4 + 3] < 200) set(q, 30, 20, 0, 150); }); else if (k[i] === TEXT) around(i, 2, q => { if (!k[q] && d[q * 4 + 3] < 200) set(q, 255, 255, 255, 215); });
  for (let i = 0; i < 65536; i++) if (k[i] === TRACK) around(i, 1, q => { if (k[q] !== TEXT && Math.abs((q & 255) - (i & 255)) + Math.abs((q >> 8) - (i >> 8)) < 2) set(q, 255, 226, 60, 255); });
}
const Lines = L.GridLayer.extend({
  createTile(c, done) {
    const el = canvas(); img(`https://tile.openstreetmap.org/${c.z}/${mod(c.x, c.z)}/${c.y}.png`).then(i => {
      if (!i) return done(new Error('no tile'), el);
      const g = el.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); const im = g.getImageData(0, 0, 256, 256), d = im.data;
      restyle(d); g.putImageData(im, 0, 0); done(null, el);
    }); return el;
  }
});
let roadL = null;
function setRoads() {
  if (roadL) { map.removeLayer(roadL); roadL = null; }
  const sat = SAT.includes(S.base); $('roadBox').hidden = !sat; $('roadCtl').hidden = !S.roads; $('roads').checked = S.roads;
  if (sat && S.roads) {
    const p = { pane: 'road', maxNativeZoom: 19, opacity: S.roadOp / 100, attribution: '© OpenStreetMap contributors' };
    roadL = (S.roadStyle === 'full' ? L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', p) : new Lines(p)).addTo(map);
  }
  setLabels(); setMix();
}
function setCmp() {
  if (cmpL) { map.removeLayer(cmpL); cmpL = null; }
  if (cmpOn) { cmpL = BASES[S.cmpBase].mk({ pane: 'cmp' }); cmpL?.addTo(map); }
  $('curtain').hidden = !cmpOn; $('cmpOn').checked = cmpOn; $('tCmp').classList.toggle('on', cmpOn); clipCurtain(); syncLayers(); save();
}
let cur = 0.5;
function clipCurtain() {
  const p = map.getPane('cmp'), s = map.getSize(), a = map.containerPointToLayerPoint([s.x * cur, 0]), b = map.containerPointToLayerPoint(s);
  p.style.clip = cmpOn ? `rect(${a.y}px,${b.x}px,${b.y}px,${a.x}px)` : ''; $('curtain').style.left = cur * 100 + '%'; $('curtain').setAttribute('aria-valuenow', Math.round(cur * 100));
}
map.on('move zoomend', clipCurtain);
$('curtain').onpointerdown = e => { $('curtain').setPointerCapture(e.pointerId); $('curtain').onpointermove = m => { const r = $('map').getBoundingClientRect(); cur = Math.max(0.03, Math.min(0.97, (m.clientX - r.left) / r.width)); clipCurtain(); }; };
$('curtain').onpointerup = $('curtain').onpointercancel = () => { $('curtain').onpointermove = null; };
$('curtain').onkeydown = e => { const k = { ArrowLeft: -0.03, ArrowRight: 0.03 }[e.key]; if (k) { cur = Math.max(0.03, Math.min(0.97, cur + k)); clipCurtain(); } };
function syncLayers() {
  const uses = k => S.base === k || (cmpOn && S.cmpBase === k);
  $('wbBox').hidden = !uses('wb'); $('hlsBox').hidden = $('hlsNote').hidden = !uses('hls');
  document.querySelectorAll('input[name=base]').forEach(i => { i.checked = i.value === S.base; });
}
function setLabels() {
  if (labL) { map.removeLayer(labL); labL = null; }
  $('labelBox').hidden = !!roadL; // OpenStreetMap already brings the names
  if (S.labels && !roadL) labL = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { pane: 'lab', maxNativeZoom: 13, attribution: 'Esri' }).addTo(map);
  save();
}
async function google(key) {
  const r = await fetch('https://tile.googleapis.com/v1/createSession?key=' + encodeURIComponent(key), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mapType: 'satellite', language: 'ar', region: 'SA', layerTypes: ['layerRoadmap'] }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error?.message || 'HTTP ' + r.status);
  gSession = (await r.json()).session;
}
// A tile address the person pastes themselves; kept in this browser only. Returns the clean address or throws what is wrong.
function tileUrl(s) {
  s = s.trim(); if (!/^https?:\/\//i.test(s)) throw new Error('الرابط لازم يبدأ بـ https');
  s = s.replace(/^http:\/\//i, 'https://'); // an https page cannot load http pictures
  const v = [...s.matchAll(/\{([^}]*)\}/g)].map(m => m[1]);
  if (!v.includes('x') || !v.includes('z') || !(v.includes('y') || v.includes('-y'))) throw new Error('الرابط لازم يكون فيه {x} و{y} و{z}');
  const odd = v.find(k => !['x', 'y', '-y', 'z', 's', 'r'].includes(k)); if (odd) throw new Error(`ما أعرف {${odd}} في الرابط`);
  new URL(s.replace(/\{[^}]*\}/g, '1')); return s;
}
const pick = k => {
  if (k === 'custom' && !S.custom) { toast('الصق رابط الخريطة في خانة «مصدرك الخاص» تحت'); $('cUrl').focus(); return false; }
  if (k === 'google' && !gSession) { toast('أضف مفتاح قوقل في أسفل صفحة الخرائط أول'); $('gKey').focus(); return false; }
  if (k === 'wb' && !wayback.length) { toast('أرشيف Esri ما تحمّل، جرّب تحديث الصفحة'); return false; } return true;
};
for (const [k, b] of Object.entries(BASES)) {
  const r = h('input', { type: 'radio', name: 'base', value: k, onchange: () => { if (pick(k)) { S.base = k; setBase(); } else syncLayers(); } });
  $(SAT.includes(k) ? 'bases' : 'plain').append(h('label', {}, r, h('span', {}, b.n, h('small', { textContent: b.d }))));
  $('cmpBase').append(h('option', { value: k, textContent: b.n }));
}
$('cmpBase').value = S.cmpBase; $('cmpBase').onchange = e => { if (pick(e.target.value)) { S.cmpBase = e.target.value; cmpOn = true; setCmp(); } else e.target.value = S.cmpBase; };
$('cmpOn').onchange = e => { cmpOn = e.target.checked; setCmp(); }; $('tCmp').onclick = () => { cmpOn = !cmpOn; setCmp(); if (cmpOn) toast('اسحب الستارة، وغيّر خريطتها من صفحة الخرائط'); };
// The strip on the map and the slider in the panel are the same setting
const mixable = () => SAT.includes(S.base) && S.roads;
const roadTxt = () => { for (const k of ['road', 'mix']) { $(k + 'Op').value = S.roadOp; $(k + 'Out').textContent = S.roadOp + '%'; } $('mixOp').style.setProperty('--v', S.roadOp + '%'); };
const setOp = v => { S.roadOp = +v; roadTxt(); roadL?.setOpacity(S.roadOp / 100); };
function setMix() { const on = S.mix && mixable(); $('mix').hidden = !on; $('tMix').classList.toggle('on', on); $('tMix').setAttribute('aria-pressed', on); }
$('mixOp').oninput = e => setOp(e.target.value); $('mixOp').onchange = save;
$('mixSat').onclick = () => { setOp(0); save(); }; $('mixMap').onclick = () => { setOp(100); save(); };
$('tBase').onclick = () => { S.base = S.base === 'osm' ? lastSat : 'osm'; setBase(); toast(S.base === 'osm' ? 'الشارع المفتوح' : BASES[S.base].n, 1800); };
$('tMix').onclick = () => {
  if (!SAT.includes(S.base)) return toast('مؤشر الشفافية يشتغل مع صور القمر. اختر صورة من صفحة الخرائط.', 5000);
  if (mixable()) { S.mix = !S.mix; setMix(); save(); } else { S.mix = S.roads = true; setRoads(); }
};
$('roads').onchange = e => { S.roads = e.target.checked; setRoads(); };
roadTxt(); $('roadOp').oninput = e => setOp(e.target.value); $('roadOp').onchange = save;
$('roadStyle').value = S.roadStyle; $('roadStyle').onchange = e => { S.roadStyle = e.target.value; setRoads(); };
$('labels').checked = S.labels; $('labels').onchange = e => { S.labels = e.target.checked; setLabels(); };
$('wb').onchange = e => { S.wb = e.target.value; if (S.base === 'wb') setBase(); if (cmpOn && S.cmpBase === 'wb') setCmp(); };
$('hlsDate').value = hlsDate; $('hlsDate').max = today; $('hlsDate').min = '2020-01-01';
$('hlsDate').onchange = e => { if (!e.target.value) return; hlsDate = e.target.value; if (S.base === 'hls') setBase(); if (cmpOn && S.cmpBase === 'hls') setCmp(); };
$('cUrl').value = S.custom; $('shareBox').hidden = !S.custom;
// Personal link: the address travels after "#", which browsers never send to the web server
$('cShare').onclick = () => { const u = `${location.origin}${location.pathname}#src=${encodeURIComponent(S.custom)}`; navigator.clipboard.writeText(u).then(() => toast('انتسخ رابطك الخاص. افتحه في جهازك الثاني.', 5000), () => prompt('انسخ الرابط:', u)); };
function fromLink() {
  const m = location.hash.match(/^#src=(.+)$/); if (!m) return; history.replaceState(null, '', location.pathname + location.search);
  let u; try { u = tileUrl(decodeURIComponent(m[1])); } catch { return toast('الرابط الخاص ناقص أو غلط. انسخه مرة ثانية.', 6000); }
  if (u === S.custom && S.base === 'custom') return;
  $('askHost').textContent = new URL(u.replace(/\{[^}]*\}/g, '1')).hostname; $('ask').returnValue = ''; $('ask').onclose = () => { if ($('ask').returnValue === 'ok') { $('cUrl').value = u; $('cForm').requestSubmit(); } }; if (!$('ask').open) $('ask').showModal();
}
addEventListener('hashchange', fromLink);$('cForm').onsubmit = e => {
  e.preventDefault(); const raw = $('cUrl').value;
  if (!raw.trim()) { S.custom = ''; $('shareBox').hidden = true; if (cmpOn && S.cmpBase === 'custom') cmpOn = false; if (S.cmpBase === 'custom') { S.cmpBase = 'hls'; $('cmpBase').value = 'hls'; } setCmp(); if (S.base === 'custom') { S.base = 'esri'; setBase(); } save(); return toast('انحذف مصدرك الخاص'); }
  try { S.custom = tileUrl(raw); } catch (x) { return toast(x.message, 6000); }
  $('cUrl').value = S.custom; $('shareBox').hidden = false; S.base = 'custom'; setBase(); if (cmpOn && S.cmpBase === 'custom') setCmp();
  let ok = 0, bad = 0; const l = baseL; l.on('tileload', () => ok++).on('tileerror', () => bad++).once('load', () => { if (l === baseL) toast(ok ? 'اشتغل مصدرك الخاص' : 'المصدر ما رد. تأكد من الرابط أو جرّب مصدر ثاني.', 6000); });
};
$('gKey').value = S.gkey;
$('gForm').onsubmit = async e => { e.preventDefault(); const k = $('gKey').value.trim(); if (!k) { S.gkey = ''; gSession = null; if (S.base === 'google') { S.base = 'esri'; setBase(); } save(); return toast('انحذف المفتاح'); } try { await google(k); S.gkey = k; S.base = 'google'; setBase(); toast('اشتغلت خريطة قوقل'); } catch (x) { toast('قوقل رفض المفتاح: ' + x.message, 8000); } };

/* ---------- live rain: ground radar where there is one, otherwise the European satellite ---------- */
const RAINV = 'https://api.rainviewer.com/public/weather-maps.json', EUM = 'https://view.eumetsat.int/geoserver';
const pics = urls => { const is = urls.map(() => new Image()); return { stop() { for (const i of is) i.src = ''; }, done: Promise.all(is.map((i, k) => new Promise(r => { i.crossOrigin = 'anonymous'; i.onload = () => r(i); i.onerror = () => r(null); i.src = urls[k]; }))) }; };
const Radar = L.GridLayer.extend({ // one 512 px tile where Leaflet would ask for four; the free service allows 100 a minute
  options: { tileSize: 512, maxNativeZoom: 8, updateWhenZooming: false },
  createTile(c, done) {
    const el = canvas(), job = pics([this.options.url({ x: mod(c.x, c.z - 1), y: c.y, z: c.z })]); el.width = el.height = 512; el._job = job;
    job.done.then(([i]) => { if (i) el.getContext('2d', { willReadFrequently: true }).drawImage(i, 0, 0, 512, 512); done(i ? null : new Error('no picture'), el); }); return el;
  },
  onAdd(m) { L.GridLayer.prototype.onAdd.call(this, m); this.on('tileunload', e => e.tile._job.stop()); },
  sheets() { return Object.values(this._tiles || {}).filter(t => t.current).map(t => t.el); }
});
// Satellite layers: a single picture of the whole view, a little wider than the screen, instead of dozens of tiles
const Shot = L.Layer.extend({
  initialize(o) { L.setOptions(this, o); },
  onAdd() { map.on('moveend', this._moved, this); this._load(); },
  onRemove() { map.off('moveend', this._moved, this); this._job?.stop(); this._job = null; clearTimeout(this._t); this._ov?.remove(); this._ov = null; },
  _moved() { if (!this._box?.contains(map.getBounds()) || map.getZoom() !== this._z) { this._job?.stop(); this._job = { stop() { } }; clearTimeout(this._t); this._t = setTimeout(() => this._load(), 350); } }, // wait out a run of zoom steps
  _load() {
    this._job?.stop(); const b = map.getBounds().pad(.12), E = L.CRS.EPSG3857, lo = E.project(L.latLng(Math.max(-85, b.getSouth()), b.getWest())), hi = E.project(L.latLng(Math.min(85, b.getNorth()), b.getEast()));
    const X = hi.x - lo.x, Y = hi.y - lo.y, m = Math.max(X, Y) / Math.min(this.options.px || 700, Math.max(64, Math.max(X, Y) / 1500)), w = Math.max(16, Math.round(X / m)), v = Math.max(16, Math.round(Y / m)); // the satellite sees about 3 km, so more pixels only cost time
    const box = L.latLngBounds(E.unproject(lo), E.unproject(hi)), job = this._job = pics(this.options.layers.map(l => `${EUM}/wms?service=WMS&version=1.3.0&request=GetMap&styles=&format=${l.endsWith('ir108') ? 'image/jpeg' : l.endsWith('clm') ? 'image/png8' : 'image/png'}&transparent=${!l.endsWith('ir108')}&crs=EPSG:3857&width=${w}&height=${v}&bbox=${lo.x},${lo.y},${hi.x},${hi.y}&layers=${l}&time=${new Date(this.options.time).toISOString().slice(0, 19)}Z`));
    this._box = box; this._z = map.getZoom(); this.fire('loading');
    job.done.then(is => {
      if (this._job !== job) return; this._job = null; if (is.some(i => !i)) { this._box = null; this.fire('tileerror'); return this.fire('load'); }
      const c = document.createElement('canvas'); c.width = w; c.height = v; const g = c.getContext('2d', { willReadFrequently: true }), ds = is.map(i => { g.clearRect(0, 0, w, v); g.drawImage(i, 0, 0, w, v); return g.getImageData(0, 0, w, v); });
      this.options.paint(...ds.map(d => d.data)); g.putImageData(ds[0], 0, 0); this._ov?.remove(); this._ov = L.svgOverlay(c, box, { pane: this.options.pane, opacity: this.options.opacity }).addTo(map); this.fire('tileload'); this.fire('load');
    });
  },
  isLoading() { return !!this._job; }, setOpacity(o) { this.options.opacity = o; this._ov?.setOpacity(o); return this; }, sheets() { return this._ov ? [this._ov.getElement()] : []; }
});// Satellite rain is repainted in the radar's colours, so one key serves both. Steps follow the published mm/h scale.
const WET = [[232, 136, 221, 238], [204, 0, 163, 224], [183, 0, 119, 170], [164, 0, 85, 136], [120, 255, 238, 0], [94, 255, 170, 0], [-1, 255, 68, 0]];
const paintRain = d => { for (let j = 0; j < d.length; j += 4) if (d[j + 3]) { const c = WET.find(w => d[j + 1] > w[0]); d[j] = c[1]; d[j + 1] = c[2]; d[j + 2] = c[3]; } };
// Infra-red gives the shade, day and night; the cloud mask (green land, blue sea) says what is cloud at all
const paintCloud = (d, m) => { for (let j = 0; j < d.length; j += 4) { const cloud = Math.min(m[j], m[j + 1], m[j + 2]) > 200, v = d[j]; d[j] = d[j + 1] = d[j + 2] = 255; d[j + 3] = cloud ? Math.min(225, 70 + v * .8) : 0; } };
const paintBolt = d => { for (let j = 0; j < d.length; j += 4) if (d[j + 3]) { d[j] = 255; d[j + 1] = 70; d[j + 2] = 225; } };
const covers = new Map();
async function radarAt(ll) { // the coverage picture is transparent where a radar can see
  const p = map.project(ll.wrap(), 6), x = Math.floor(p.x / 256), y = Math.floor(p.y / 256), k = x + '/' + y;
  if (!covers.has(k)) covers.set(k, img(`https://tilecache.rainviewer.com/v2/coverage/0/256/6/${k}/0/0_0.png`).then(i => { if (!i) { covers.delete(k); return null; } const c = canvas(), g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, 256, 256).data; }));
  const d = await covers.get(k); return !!d && d[((Math.floor(p.y) & 255) * 256 + (Math.floor(p.x) & 255)) * 4 + 3] < 128;
}
let live = null, liveN = 0, playT = 0;
async function frames(src) { // seven pictures over about the last hour and a half to two hours, oldest first
  if (src === 'radar') { const r = await fetch(RAINV, { cache: 'no-store' }); if (!r.ok) throw 0; const j = await r.json(), a = j.radar.past.filter((_, i, l) => (l.length - 1 - i) % 2 === 0).slice(-7); if (!a.length) throw 0; return a.map(f => ({ t: f.time * 1000, url: c => `${j.host}${f.path}/512/${c.z - 1}/${c.x}/${c.y}/2/1_1.png` })); }
  const r = await fetch(`${EUM}/msg_iodc/h63/wms?service=WMS&version=1.3.0&request=GetCapabilities`, { cache: 'no-store' }); if (!r.ok) throw 0;
  const last = Date.parse(((await r.text()).match(/name="time" default="([^"]+)"/) || [])[1]); if (!last) throw 0;
  return Array.from({ length: 7 }, (_, i) => { const t = last - (6 - i) * 9e5; return { t }; });
}
const dropFrame = f => { for (const k of ['rain', 'cloud', 'bolt']) { f[k]?.remove(); f[k] = null; } };
function needFrame(f) {
  const on = f === live.list[live.i], q = Math.floor((f.t - (live.src === 'radar' ? 12e5 : 0)) / 9e5) * 9e5;
  if (!f.rain) {
    f.bad = f.good = 0; const o = { pane: 'wet', opacity: 0 };
    f.rain = (live.src === 'sat' ? new Shot({ ...o, px: 800, layers: ['msg_iodc:h63'], time: f.t, paint: paintRain, attribution: '© EUMETSAT, H SAF' }) : new Radar({ ...o, url: f.url, attribution: '<a href="https://www.rainviewer.com/" target="_blank" rel="noopener">RainViewer</a>' }))
      .on('loading', () => { f.bad = f.good = 0; liveTxt(); }).on('tileload', () => f.good++).on('tileerror', () => f.bad++).on('load', liveTxt); f.rain.addTo(map);
  }
  if (S.clouds && !f.cloud) f.cloud = new Shot({ pane: 'sky', opacity: 0, layers: ['msg_iodc:ir108', 'msg_iodc:clm'], time: q, paint: paintCloud, attribution: '© EUMETSAT' }).on('load', liveTxt).addTo(map);
  if (S.bolts && !f.bolt) f.bolt = new Shot({ pane: 'bolt', opacity: 0, layers: ['mtg_fd:li_afa'], time: q, paint: paintBolt, attribution: '© EUMETSAT' }).addTo(map);
  if (!S.clouds && f.cloud) { f.cloud.remove(); f.cloud = null; } if (!S.bolts && f.bolt) { f.bolt.remove(); f.bolt = null; }
  f.rain.setOpacity(on ? S.op / 100 : 0); f.cloud?.setOpacity(on ? .8 : 0); f.bolt?.setOpacity(on ? .9 : 0);
}
function wetOnScreen(l) { // is any painted pixel inside the visible map?
  const m = $('map').getBoundingClientRect();
  return l.sheets().some(el => {
    const r = el.getBoundingClientRect(), k = el.width / r.width, x = Math.max(0, m.left - r.left) * k, y = Math.max(0, m.top - r.top) * k, w = Math.floor(Math.min(el.width, (m.right - r.left) * k) - x), v = Math.floor(Math.min(el.height, (m.bottom - r.top) * k) - y);
    if (!(w >= 1 && v >= 1)) return false; const d = el.getContext('2d').getImageData(x, y, w, v).data; for (let j = 3; j < d.length; j += 4) if (d[j] > 40) return true; return false;
  });
}
const arrived = f => f.rain && !f.rain.isLoading() && !f.cloud?.isLoading();
function liveTxt() {
  if (!live) return; const f = live.list[live.i], min = Math.max(0, Math.round((Date.now() - f.t) / 6e4));
  $('liveT').textContent = `${min < 60 ? `قبل ${min} د` : `قبل ${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} س`}، ${new Date(f.t).toLocaleTimeString('ar-u-nu-latn', { hour: 'numeric', minute: '2-digit' })}`;
  $('liveS').textContent = live.src === 'radar' ? 'رادار أرضي' : 'قمر صناعي'; $('liveI').value = live.i; $('liveI').setAttribute('aria-valuetext', $('liveT').textContent);
  $('liveN').textContent = playT && !live.list.every(arrived) ? `يتحمّل ${live.list.filter(arrived).length} من ${live.list.length}` : !f.rain || f.rain.isLoading() ? 'يتحمّل…' : f.bad && !f.good ? 'المصدر ما رد' : wetOnScreen(f.rain) ? '' : 'ما فيه مطر مرصود بالشاشة';
}
function showFrame(i) { live.i = i; for (const f of live.list) if (f === live.list[i] || f.rain) needFrame(f); liveTxt(); }
function pauseLive() { clearInterval(playT); playT = 0; $('liveP').setAttribute('aria-label', 'شغّل الحركة'); $('liveP').classList.remove('on'); if (live) live.list.forEach((f, i) => { if (i !== live.i) dropFrame(f); }); }
function playLive() {
  if (!live) return; [...live.list].reverse().forEach(needFrame); $('liveP').setAttribute('aria-label', 'أوقف الحركة'); $('liveP').classList.add('on'); let hold = 0;
  playT = setInterval(() => { // cycle through what has arrived; the newest picture stays a little longer
    if (live.i === live.list.length - 1 && hold++ < 2) return; hold = 0; const L7 = live.list.length;
    liveTxt(); for (let k = 1; k < L7; k++) { const n = (live.i + k) % L7; if (arrived(live.list[n])) return showFrame(n); }
  }, 600);
}
function stopLive() { liveN++; pauseLive(); live?.list.forEach(dropFrame); live = null; $('live').hidden = true; }
async function startLive() {
  const n = ++liveN; $('live').hidden = false; if (!live) { $('liveT').textContent = 'المطر الآن'; $('liveS').textContent = ''; $('liveN').textContent = 'يتحمّل…'; }
  let src = S.rainSrc === 'auto' ? await radarAt(map.getCenter()) ? 'radar' : 'sat' : S.rainSrc, list = null;
  try { list = await frames(src); } catch { if (S.rainSrc === 'auto') try { src = src === 'sat' ? 'radar' : 'sat'; list = await frames(src); } catch { } }
  if (n !== liveN) return; if (!list) { if (!live) $('liveN').textContent = 'ما قدرت أوصل للمصدر، تأكد من الإنترنت'; return; }
  pauseLive(); live?.list.forEach(dropFrame); live = { src, list, i: list.length - 1, at: Date.now() }; $('liveI').max = list.length - 1; showFrame(live.i);
}
$('liveP').onclick = () => playT ? pauseLive() : playLive();
$('liveI').oninput = e => { if (!live) return; if (playT) pauseLive(); showFrame(+e.target.value); };
for (const [id, k] of [['liveC', 'clouds'], ['liveB', 'bolts']]) { const paint = () => { $(id).classList.toggle('on', S[k]); $(id).setAttribute('aria-pressed', S[k]); }; paint(); $(id).onclick = () => { S[k] = !S[k]; paint(); save(); if (live) showFrame(live.i); }; }
$('rainSrc').value = S.rainSrc; $('rainSrc').onchange = e => { S.rainSrc = e.target.value; save(); if (S.mode === 'rain') { stopLive(); startLive(); } };
let moveT = 0; map.on('movestart', () => { if (!live) return; const last = live.list.length - 1; if (live.i !== last) { showFrame(last); needFrame(live.list[last]); liveTxt(); } pauseLive(); }); // a new place always starts from the newest picture
map.on('moveend', () => { clearTimeout(moveT); if (live) moveT = setTimeout(async () => { if (!live) return; liveTxt(); if (S.rainSrc === 'auto' && (await radarAt(map.getCenter()) ? 'radar' : 'sat') !== live?.src && live) startLive(); }, 700); });
const freshen = () => { if (live && !document.hidden && !playT && Date.now() - live.at > 24e4) startLive(); }; setInterval(freshen, 6e4); document.addEventListener('visibilitychange', freshen);
/* ---------- spring / rain overlay ---------- */
const HINT = { new: 'يبين الأماكن اللي زادت خضرتها عن وقت المقارنة، فتختفي أغلب الأشجار والنخيل الدائمة.', green: 'يبين كل النبات الحي: ربيع ومزارع وأشجار.', rain: 'المطر الحين وحركته خلال آخر ساعة ونص إلى ساعتين. شغّل الحركة من الشريط اللي على الخريطة وشوف وين رايحة.', off: '' };
function setOverlay() {
  if (ovL) { map.removeLayer(ovL); ovL = null; }
  const m = S.mode, veg = m === 'new' || m === 'green'; if (veg) lastVeg = m;
  for (const [id, on] of [['tSpring', veg], ['tRain', m === 'rain']]) { $(id).classList.toggle('on', on); $(id).setAttribute('aria-pressed', on); }
  document.querySelectorAll('#ovMode button').forEach(b => b.classList.toggle('on', b.dataset.v === m));
  $('modeHint').textContent = HINT[m]; $('greenBox').hidden = $('hotBox').hidden = !veg; $('refBox').hidden = m !== 'new'; $('rainBox').hidden = m !== 'rain'; $('opBox').hidden = m === 'off'; $('hotList').replaceChildren();
  if (veg && greenDate) {
    ovL = new Decoded({ pane: 'over', maxNativeZoom: NDVI[S.src].z, opacity: S.op / 100, attribution: NASA });
    let bad = 0, good = 0; ovL.on('tileerror', () => bad++).on('tileload', () => good++).on('loading', () => { bad = good = 0; }).on('load', () => { if (bad && !good) toast('ناسا ما عندها صورة لهذا التاريخ أو لتاريخ المقارنة. جرّب تاريخ ثاني أو مصدر الأرشيف MODIS.', 7000); });
    ovL.addTo(map); $('date').value = greenDate;
    $('dateNote').textContent = m === 'new' ? `${dayTxt(greenDate)} مقابل ${dayTxt(refDate(greenDate))}` : dayTxt(greenDate);
  }
  if (m !== 'rain') stopLive(); else if (!live) startLive();
  legend(); save();
  if (ovL) { ovL.on('loading', () => busy(true)).on('load', () => busy(false)); busy(ovL.isLoading()); }
}
const busy = b => { const e = $('legend').querySelector('small'); if (e) e.hidden = !b; };
function legend() {
  const m = S.mode, box = $('legend'); box.hidden = m === 'off' || m === 'rain'; if (box.hidden) return;
  const [t, g, a, b] = m === 'new' ? ['ربيع جديد', GREEN, 'زيادة خفيفة', 'زيادة قوية'] : ['كثافة الخضرة', GREEN, 'خفيفة', 'كثيفة'];
  const bar = h('i'); bar.style.background = css(g).replace('to right', 'to left'); box.replaceChildren(h('b', { textContent: t }), h('small', { textContent: ' يتحمّل…', hidden: true }), bar, h('div', {}, h('span', { textContent: a }), h('span', { textContent: b })));
}
const thrTxt = () => { $('thrOut').textContent = S.thr <= 3 ? 'العشب الكثيف فقط' : S.thr <= 7 ? 'متوسطة' : 'عالية، تلقط الخفيف مع تشويش'; };
$('tSpring').onclick = () => { S.mode = S.mode === 'new' || S.mode === 'green' ? 'off' : lastVeg; setOverlay(); };
$('tRain').onclick = () => { S.mode = S.mode === 'rain' ? 'off' : 'rain'; if (S.mode === 'rain' && map.getZoom() > 8) map.setZoom(7, { animate: false }); setOverlay(); }; // weather needs a wide view
document.querySelectorAll('#ovMode button').forEach(b => { b.onclick = () => { S.mode = b.dataset.v; setOverlay(); }; });
$('thr').value = S.thr; thrTxt(); $('thr').oninput = e => { S.thr = +e.target.value; thrTxt(); ovL?.repaint?.(); $('hotList').replaceChildren(); save(); };
$('ref').value = S.ref; $('ref').onchange = e => { S.ref = e.target.value; setOverlay(); };
$('src').value = S.src; $('src').onchange = e => { S.src = e.target.value; greenDate = latest[S.src]; $('date').max = greenDate || today; if (!greenDate) toast('ما قدرت أوصل لبيانات هذا المصدر'); setOverlay(); };
const goDate = d => { if (!d) return; if (S.src === 'modis') d = snap16(d); if (latest[S.src] && d > latest[S.src]) { d = latest[S.src]; toast('هذا أحدث تاريخ متوفر'); } greenDate = d; setOverlay(); };
$('date').onchange = e => goDate(e.target.value);
// modis: from the start of a 16-day period, +16 can cross the year end where periods restart on 1 January
const step = n => { if (!greenDate) return; const s = S.src === 'modis' ? 16 : 8; if (S.src === 'modis' && n > 0) { const ny = (+greenDate.slice(0, 4) + 1) + '-01-01', t = addDays(greenDate, 16); return goDate(t > ny ? ny : t); } goDate(addDays(greenDate, n * (S.src === 'modis' ? 1 : s))); };
$('dPrev').onclick = () => step(-1); $('dNext').onclick = () => step(1);
$('ovOp').value = S.op; $('ovOp').oninput = e => { S.op = +e.target.value; ovL?.setOpacity(S.op / 100); if (live) showFrame(live.i); save(); };

$('hot').onclick = async () => {
  const lay = ovL; if (lay?.isLoading()) { $('hotList').replaceChildren(h('li', { className: 'hint', textContent: 'أنتظر الطبقة تكمل…' })); await new Promise(r => { lay.once('load', r); lay.once('remove', r); }); if (ovL !== lay) return; }
  // strongest 16x16-pixel blocks among the tiles on screen
  const bounds = map.getBounds(), cells = [];
  for (const t of Object.values(ovL?._tiles || {})) {
    const { _a: a, _b: b } = t.el; if (!t.current || !a || (S.mode === 'new' && !b)) continue;
    for (let by = 0; by < 256; by += 16) for (let bx = 0; bx < 256; bx += 16) {
      let n = 0, w = 0, sx = 0, sy = 0;
      for (let y = by; y < by + 16; y++) for (let x = bx; x < bx + 16; x++) { const s = score(a, b, y * 256 + x); if (s >= 0) { const q = s + 0.1; n++; w += q; sx += x * q; sy += y * q; } }
      if (n < 4) continue;
      const ll = map.unproject([t.coords.x * 256 + sx / w + .5, t.coords.y * 256 + sy / w + .5], t.coords.z);
      if (bounds.contains(ll)) cells.push({ ll, w, km2: n * (40075.017 * Math.cos(ll.lat * Math.PI / 180) / 256 / 2 ** t.coords.z) ** 2 });
    }
  }
  cells.sort((a, b) => b.w - a.w); const top = [], gap = map.distance(bounds.getNorthWest(), bounds.getSouthEast()) / 14;
  for (const c of cells) { if (top.length === 8) break; if (top.every(t => map.distance(t.ll, c.ll) > gap)) top.push(c); }
  $('hotList').replaceChildren(...top.map((c, i) => h('li', {}, h('button', { onclick: () => { map.flyTo(c.ll, Math.max(map.getZoom() + 2, 11)); openPlace(c.ll); } }, h('b', { textContent: 'موقع ' + (i + 1) }), h('span', { textContent: `نحو ${nf(c.km2, c.km2 < 10 ? 1 : 0)} كم²` }), h('span', { className: 'ltr', textContent: `${c.ll.lat.toFixed(3)}, ${c.ll.lng.toFixed(3)}` })))));
  if (!top.length) $('hotList').append(h('li', { className: 'hint', textContent: 'ما فيه خضرة واضحة هنا. زد الحساسية أو حرّك الخريطة.' }));
};

/* ---------- storage ---------- */
const CATS = { camp: ['مخيم', '#c2571a', 'M4 19 12 5l8 14zM12 12l4 7'], water: ['ماء', '#1769c2', 'M12 4c4 5 6 8 6 10a6 6 0 0 1-12 0c0-2 2-5 6-10z'], meadow: ['روضة', '#1b8a43', 'M12 20V9m0 6c-5 0-6-4-6-6 4 0 6 2 6 6m0-3c0-5 3-6 6-6 0 4-2 6-6 6'], rough: ['طريق وعر', '#7a5230', 'M3 17l4-7 4 5 4-9 6 11'], danger: ['خطر', '#c41f2d', 'M12 5v9m0 4v.5'], other: ['عام', '#5a4fb0', 'M12 8v8m-4-4h8'] };
const guess = s => { s = s.toLowerCase(); return /مخيم|كشت|camp|tent/.test(s) ? 'camp' : /ماء|بئر|بير|غدير|سد|water|well|dam/.test(s) ? 'water' : /روض|ربيع|فيض|عشب|شعيب|meadow|grass/.test(s) ? 'meadow' : /خطر|danger|skull/.test(s) ? 'danger' : /وعر|rough/.test(s) ? 'rough' : 'other'; };
const COLORS = ['#e4312b', '#f28c00', '#d81bbd', '#0077e6', '#6b3fd4', '#00a3a3', '#8a4b1f'];
let tracks = [], points = [], sel = null, catF = null;
const dbp = new Promise((ok, no) => { const r = indexedDB.open('barmap', 1); r.onupgradeneeded = () => { r.result.createObjectStore('tracks', { keyPath: 'id' }); r.result.createObjectStore('points', { keyPath: 'id' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (st, f, mode = 'readwrite') => { const db = await dbp; return new Promise((ok, no) => { const t = db.transaction(st, mode), q = f(t.objectStore(st)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); }); };
const put = (st, items) => tx(st, s => { items.forEach(i => s.put(i)); }).catch(e => { toast('ما انحفظ في المتصفح: ' + (e?.message || ''), 8000); throw e; });
const uid = () => crypto.randomUUID();
const trkKey = t => { const a = t.segs[0][0], z = t.segs.at(-1).at(-1); return [t.segs.reduce((n, s) => n + s.length, 0), a[0], a[1], a[3], z[0], z[1]].join(); }, ptKey = p => [p.name, p.lat.toFixed(6), p.lon.toFixed(6)].join();
const validT = t => Array.isArray(t.segs) && t.segs.length && t.segs.every(s => Array.isArray(s) && s.length > 1 && s.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])));
async function addFiles(files) {
  const haveT = new Set(tracks.map(trkKey)), haveP = new Set(points.map(ptKey)), nt = [], np = [], errs = []; let dup = 0;
  for (const f of files) {
    try {
      const r = await Geo.read(f);
      for (const t of r.tracks) { if (!validT(t)) continue; const k = trkKey(t); if (haveT.has(k)) { dup++; continue; } haveT.add(k); nt.push({ id: uid(), name: String(t.name), note: String(t.note || ''), color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : COLORS[(tracks.length + nt.length) % COLORS.length], visible: t.visible !== false, segs: t.segs }); }
      for (const p of r.points) { if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue; p.name = String(p.name); const k = ptKey(p); if (haveP.has(k)) { dup++; continue; } haveP.add(k); np.push({ id: uid(), name: p.name, note: String(p.note || ''), cat: CATS[p.cat] ? p.cat : guess(p.name + ' ' + (p.hint || '')), lat: p.lat, lon: p.lon, ele: p.ele ?? null }); }
      if (!r.tracks.length && !r.points.length) errs.push(f.name + ': ما فيه مسارات ولا نقاط');
    } catch (e) { errs.push(f.name + ': ' + e.message); }
  }
  try { await put('tracks', nt); await put('points', np); } catch { return; }
  tracks.push(...nt); points.push(...np); draw(); showTab('trips');
  if (nt.length || np.length) { fit(nt, np); if (nt.length === 1) select(nt[0].id, false); }
  toast([nt.length || np.length ? `انضاف ${nt.length} مسار و${np.length} نقطة` : '', dup ? `${dup} مكرر ما انضاف` : '', ...errs].filter(Boolean).join('، '), errs.length ? 9000 : 4000);
}
const fit = (ts, ps) => { const b = L.latLngBounds([]); ts.forEach(t => t.segs.forEach(s => s.forEach(p => b.extend([p[0], p[1]])))); ps.forEach(p => b.extend([p.lat, p.lon])); if (b.isValid()) map.fitBounds(b, { padding: [40, 40], maxZoom: 15 }); };
$('file').onchange = async e => { await addFiles([...e.target.files]); e.target.value = ''; };
let dragN = 0; const hasF = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', e => { if (hasF(e)) { e.preventDefault(); dragN++; $('drop').hidden = false; } }); addEventListener('dragover', e => { if (hasF(e)) e.preventDefault(); });
addEventListener('dragleave', e => { if (hasF(e) && --dragN <= 0) { dragN = 0; $('drop').hidden = true; } }); addEventListener('drop', e => { if (hasF(e)) { e.preventDefault(); dragN = 0; $('drop').hidden = true; addFiles([...e.dataTransfer.files]); } });

/* ---------- drawing trips ---------- */
const gT = L.layerGroup().addTo(map), gP = L.layerGroup().addTo(map), tip = s => h('span', { textContent: s });
const sts = new WeakMap(), st = t => { if (!sts.has(t)) sts.set(t, Geo.stats(t.segs)); return sts.get(t); };
const hover = L.circleMarker([0, 0], { radius: 7, color: '#fff', fillColor: '#111', fillOpacity: 1, weight: 3 });
function draw() {
  gT.clearLayers(); gP.clearLayers();
  for (const t of tracks) if (t.visible) { const ll = t.segs.map(s => s.map(p => [p[0], p[1]])); L.polyline(ll, { color: '#fff', weight: t.id === sel ? 9 : 6, opacity: .85, interactive: false }).addTo(gT); L.polyline(ll, { color: t.color, weight: t.id === sel ? 6 : 3.5 }).bindTooltip(tip(t.name), { sticky: true }).on('click', e => { if (drawing) return; L.DomEvent.stop(e); select(t.id, false); }).addTo(gT); }
  const vis = points.filter(p => !catF || p.cat === catF), many = vis.length > 400;
  for (const p of vis) {
    const c = CATS[p.cat]; let m;
    if (many) m = L.circleMarker([p.lat, p.lon], { radius: 6, color: '#fff', weight: 2, fillColor: c[1], fillOpacity: 1 });
    else { const el = h('div', { className: 'pin' }, svg('svg', { viewBox: '0 0 24 24' }, svg('path', { d: c[2] }))); el.style.cssText = `width:28px;height:28px;background:${c[1]}`; m = L.marker([p.lat, p.lon], { icon: L.divIcon({ html: el, className: '', iconSize: [28, 28], iconAnchor: [14, 33] }), alt: p.name }); }
    m.bindTooltip(tip(p.name)).on('click', e => { if (drawing) return; L.DomEvent.stop(e); openPlace(L.latLng(p.lat, p.lon), p); }).addTo(gP);
  }
  lists();
}
function lists() {
  const q = $('filter').value.trim().toLowerCase(), hit = o => (o.name + ' ' + o.note).toLowerCase().includes(q);
  $('nT').textContent = tracks.length || ''; $('nP').textContent = points.length || '';
  const T = tracks.filter(hit), P = points.filter(p => hit(p) && (!catF || p.cat === catF));
  $('tracks').replaceChildren(...T.map(t => { const s = st(t), dot = h('span', { className: 'dot' }); dot.style.background = t.color; return h('div', { className: 'item' }, h('input', { type: 'checkbox', checked: t.visible, ariaLabel: 'إظهار ' + t.name, onchange: e => { t.visible = e.target.checked; put('tracks', [t]); draw(); } }), dot, h('button', { className: 'nm', onclick: () => select(t.id, true) }, t.name, h('small', { textContent: kmTxt(s.m) + (s.t0 ? '، ' + dayTxt(iso(new Date(s.t0))) : '') }))); }));
  if (!T.length) $('tracks').append(h('p', { className: 'hint', textContent: tracks.length ? 'ما فيه نتيجة' : 'ما عندك مسارات للحين' }));
  $('cats').hidden = !points.length; $('cats').replaceChildren(...[[null, 'الكل'], ...Object.entries(CATS).filter(([k]) => points.some(p => p.cat === k)).map(([k, c]) => [k, c[0]])].map(([k, n]) => h('button', { textContent: n, className: k === catF ? 'on' : '', onclick: () => { catF = k; draw(); } })));
  $('points').replaceChildren(...P.slice(0, 200).map(p => { const dot = h('span', { className: 'dot' }); dot.style.background = CATS[p.cat][1]; return h('div', { className: 'item' }, dot, h('button', { className: 'nm', onclick: () => { map.flyTo([p.lat, p.lon], Math.max(map.getZoom(), 13)); openPlace(L.latLng(p.lat, p.lon), p); } }, p.name, h('small', { textContent: CATS[p.cat][0] + (p.note ? '، ' + p.note.slice(0, 60) : '') }))); }));
  if (P.length > 200) $('points').append(h('p', { className: 'hint', textContent: `تظهر أول 200 من ${P.length}، استخدم البحث للباقي` }));
  if (!P.length) $('points').append(h('p', { className: 'hint', textContent: points.length ? 'ما فيه نتيجة' : 'اضغط أي مكان في الخريطة واحفظه كنقطة' }));
}
$('filter').oninput = lists;
const stat = (n, v) => h('div', {}, h('b', { textContent: v }), n);
function select(id, zoom) {
  sel = id; hover.remove(); draw(); const t = tracks.find(x => x.id === id), box = $('detail'); box.hidden = !t; if (!t) return; showTab('trips');
  const s = st(t), n = x => x == null ? 'غير مسجل' : x;
  box.replaceChildren(h('h2', { textContent: t.name }), t.note ? h('p', { className: 'hint', textContent: t.note }) : '',
    h('div', { className: 'stats' }, stat('المسافة', kmTxt(s.m)), stat('المدة', n(s.dur && durTxt(s.dur))), stat('وقت الحركة', n(s.moving && durTxt(s.moving))), stat('متوسط السرعة', n(s.avg && nf(s.avg) + ' كم/س')), stat('أعلى سرعة', n(s.max && nf(s.max) + ' كم/س')), stat('مجموع الصعود', n(s.up != null ? nf(s.up) + ' م' : null))));
  if (s.lo != null) profile(box, t);
  box.append(h('div', { className: 'acts' }, h('button', { textContent: 'تعديل', onclick: () => edit(t, 'track') }), h('button', { textContent: 'تصدير GPX', onclick: () => dl(t.name + '.gpx', Geo.toGpx([t], [])) }), h('button', { className: 'err', textContent: 'حذف', onclick: () => del('tracks', t) }), h('button', { textContent: 'إغلاق', onclick: () => select(null) })));
  if (zoom) fit([t], []); box.scrollIntoView({ block: 'nearest' });
}
function chart(box, xs, ys, fmt, color, onMove) { // xs ascending; line chart with hover readout
  const s = svg('svg', { class: 'chart', role: 'img' }), out = h('p', { className: 'hint', textContent: fmt(null) }); box.append(s, out);
  const render = () => {
    const W = s.clientWidth, H = 130; if (!W) return; const l = 38, b = 6, lo = Math.min(...ys), hi = Math.max(...ys), sp = hi - lo || 1, X = v => l + (v - xs[0]) / (xs.at(-1) - xs[0] || 1) * (W - l - 6), Y = v => 10 + (1 - (v - lo) / sp) * (H - 10 - b - 4);
    const pts = xs.map((x, i) => `${X(x).toFixed(1)},${Y(ys[i]).toFixed(1)}`).join(' '), cur = svg('line', { y1: 6, y2: H - b, stroke: 'currentColor', visibility: 'hidden' }), dg = sp < 2 ? 2 : 0;
    s.replaceChildren(svg('polygon', { points: `${l},${H - b} ${pts} ${X(xs.at(-1))},${H - b}`, fill: color, opacity: .2 }), svg('polyline', { points: pts, fill: 'none', stroke: color, 'stroke-width': 2 }), svg('text', { x: 0, y: 14 }, nf(hi, dg)), svg('text', { x: 0, y: H - b }, nf(lo, dg)), cur);
    s.onpointermove = e => { const px = e.clientX - s.getBoundingClientRect().left; let i = 0; xs.forEach((x, k) => { if (Math.abs(X(x) - px) < Math.abs(X(xs[i]) - px)) i = k; }); cur.setAttribute('x1', X(xs[i])); cur.setAttribute('x2', X(xs[i])); cur.setAttribute('visibility', 'visible'); out.textContent = fmt(i); onMove?.(i); };
    s.onpointerleave = () => { cur.setAttribute('visibility', 'hidden'); out.textContent = fmt(null); onMove?.(null); };
  };
  new ResizeObserver(render).observe(s);
}
function profile(box, t) {
  const a = []; let d = 0; t.segs.forEach(s => s.forEach((p, i) => { if (i) d += Geo.dist(s[i - 1], p); if (p[2] != null) a.push([d, p]); }));
  if (a.length < 2) return; const k = Math.max(1, Math.floor(a.length / 300)), q = a.filter((_, i) => i % k === 0 || i === a.length - 1);
  chart(box, q.map(x => x[0]), q.map(x => x[1][2]), i => i == null ? 'الارتفاع بالمتر على طول المسار' : `عند ${kmTxt(q[i][0])}: ارتفاع ${nf(q[i][1][2])} م`, 'var(--g)', i => { i == null ? hover.remove() : hover.setLatLng([q[i][1][0], q[i][1][1]]).addTo(map); });
}
const dl = (name, text, type = 'application/gpx+xml') => { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name.replace(/[\\/:*?"<>|]/g, '_') }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
async function del(store, o) {
  if (!confirm(`تحذف "${o.name}"؟ ما ينرجع إلا من نسخة احتياطية.`)) return;
  await tx(store, s => { s.delete(o.id); }); if (store === 'tracks') { tracks = tracks.filter(x => x !== o); select(null); } else { points = points.filter(x => x !== o); draw(); openPlace(L.latLng(o.lat, o.lon)); }
}
for (const [k, c] of Object.entries(CATS)) $('eCat').append(h('option', { value: k, textContent: c[0] }));
function edit(o, kind) {
  const isP = kind === 'point'; $('dlgT').textContent = o.id ? 'تعديل' : isP ? 'نقطة جديدة' : 'مسار جديد'; $('eName').value = o.name || ''; $('eNote').value = o.note || ''; $('eCatB').hidden = !isP; $('eColB').hidden = isP; if (isP) $('eCat').value = o.cat || 'camp'; else $('eCol').value = o.color;
  const d = $('dlg'); d.returnValue = ''; d.showModal();
  d.onclose = async () => {
    if (d.returnValue !== 'ok') return;
    const v = { ...o, name: $('eName').value.trim() || (isP ? 'نقطة' : 'مسار'), note: $('eNote').value.trim() }; if (isP) v.cat = $('eCat').value; else v.color = $('eCol').value; if (!o.id) v.id = uid();
    await put(isP ? 'points' : 'tracks', [v]); const arr = isP ? points : tracks, i = arr.findIndex(x => x.id === v.id); i < 0 ? arr.push(v) : arr[i] = v;
    if (isP) { catF = null; draw(); openPlace(L.latLng(v.lat, v.lon), v); } else { stopDraw(); select(v.id, false); }
  };
}
$('bkOut').onclick = () => dl(`barmap-${today}.json`, JSON.stringify({ app: 'bar-map', v: 1, tracks, points }), 'application/json');
$('gpxOut').onclick = () => dl(`barmap-${today}.gpx`, Geo.toGpx(tracks, points));

/* ---------- measure / draw ---------- */
let drawing = null; const gD = L.layerGroup().addTo(map);
function redraw() {
  gD.clearLayers(); const p = drawing; if (!p) return; if (p.length > 1) L.polyline(p, { color: '#ffdf3d', weight: 4 }).addTo(gD); p.forEach(q => L.circleMarker(q, { radius: 5, color: '#14251b', fillColor: '#ffdf3d', fillOpacity: 1, weight: 2, interactive: false }).addTo(gD));
  const a = p.length > 2 ? Geo.area(p) : 0; $('drawInfo').textContent = !p.length ? 'اضغط على الخريطة لتبدأ' : p.length < 2 ? 'أضف نقطة ثانية' : kmTxt(Geo.length(p)) + (a ? `، المساحة ${a < 1e6 ? nf(a / 1e4, 1) + ' هكتار' : nf(a / 1e6, 1) + ' كم²'}` : ''); $('dSave').disabled = p.length < 2;
}
function stopDraw() { drawing = null; $('drawbar').hidden = true; $('tDraw').classList.remove('on'); $('map').classList.remove('drawing'); map.doubleClickZoom.enable(); gD.clearLayers(); }
$('tDraw').onclick = () => { if (drawing) return stopDraw(); drawing = []; $('drawbar').hidden = false; $('tDraw').classList.add('on'); $('map').classList.add('drawing'); map.doubleClickZoom.disable(); redraw(); };
$('dUndo').onclick = () => { drawing.pop(); redraw(); }; $('dCancel').onclick = stopDraw;
$('dSave').onclick = () => edit({ name: '', note: '', color: COLORS[tracks.length % COLORS.length], visible: true, segs: [drawing.map(p => [p[0], p[1], null, null])] }, 'track');
map.on('click', e => { const p = e.latlng.wrap(); if (drawing) { drawing.push([+p.lat.toFixed(6), +p.lng.toFixed(6)]); redraw(); } else openPlace(p); });

/* ---------- place panel ---------- */
const WMO = c => c === 0 ? 'صحو' : c <= 2 ? 'غيوم متفرقة' : c === 3 ? 'غائم' : c <= 48 ? 'ضباب' : c <= 57 ? 'رذاذ' : c <= 67 ? 'مطر' : c <= 77 ? 'ثلج' : c <= 82 ? 'زخات مطر' : c <= 86 ? 'زخات ثلج' : 'عواصف رعدية';
const WIND = d => ['شمالية', 'شمالية شرقية', 'شرقية', 'جنوبية شرقية', 'جنوبية', 'جنوبية غربية', 'غربية', 'شمالية غربية'][Math.round(d / 45) % 8];
const kv = (k, v, ltr) => h('div', { className: 'kv' }, h('span', { textContent: k }), h('span', { textContent: v, className: ltr ? 'ltr' : '' }));
const mark = L.circleMarker([0, 0], { radius: 9, color: '#fff', weight: 3, fillColor: '#e4312b', fillOpacity: .9, interactive: false });
let placeN = 0;
async function openPlace(ll, p) {
  const n = ++placeN, la = ll.lat, lo = ll.lng, dd = `${la.toFixed(6)}, ${lo.toFixed(6)}`, box = $('place'); mark.setLatLng(ll).addTo(map); showTab('place');
  if (phone.matches) setTimeout(() => { const s = map.getSize().y, y = map.latLngToContainerPoint(ll).y; if (n === placeN && y > s - 90) map.panBy([0, y - s * .6]); }, 340); // the sheet just came up over it
  const wx = h('div', {}, h('p', { className: 'hint', textContent: 'أجيب الطقس…' })), veg = h('div', {}, h('p', { className: 'hint', textContent: 'أقرأ الخضرة…' }));
  box.replaceChildren(h('h2', { textContent: p ? p.name : 'المكان المحدد' }), p ? h('p', { className: 'hint', textContent: CATS[p.cat][0] + (p.note ? '، ' + p.note : '') }) : '',
    h('div', { className: 'acts' }, ...(p ? [h('button', { textContent: 'تعديل', onclick: () => edit(p, 'point') }), h('button', { className: 'err', textContent: 'حذف', onclick: () => del('points', p) })] : [h('button', { className: 'pri', textContent: 'احفظ كنقطة', onclick: () => edit({ name: '', note: '', lat: +la.toFixed(6), lon: +lo.toFixed(6), ele: null }, 'point') })]),
      h('button', { textContent: 'نسخ الإحداثيات', onclick: () => navigator.clipboard.writeText(dd).then(() => toast('انتسخت'), () => toast(dd)) }), h('a', { href: `https://www.google.com/maps/search/?api=1&query=${la.toFixed(6)},${lo.toFixed(6)}`, target: '_blank', rel: 'noopener noreferrer', textContent: 'افتح في Google Maps' })),
    kv('عشري', dd, 1), kv('درجات', `${Geo.dms(la, 'N', 'S')} ${Geo.dms(lo, 'E', 'W')}`, 1), kv('UTM', Geo.utm(la, lo), 1), wx, veg);
  weather(la, lo).then(els => { if (n === placeN) wx.replaceChildren(...els); }, () => { if (n === placeN) wx.replaceChildren(h('p', { className: 'err', textContent: 'ما قدرت أجيب الطقس. تأكد من الإنترنت واضغط المكان مرة ثانية.' })); });
  greenAt(la, lo, veg, () => n === placeN);
}
async function weather(la, lo) {
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la.toFixed(3)}&longitude=${lo.toFixed(3)}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,sunrise,sunset&past_days=60&forecast_days=4&timezone=auto`);
  if (!r.ok) throw new Error(r.status); const j = await r.json(), c = j.current, d = j.daily, t = d.time.length - 4, sum = n => d.precipitation_sum.slice(t - n, t).reduce((a, b) => a + (b || 0), 0), mo = Geo.moon(Date.now()), names = ['اليوم', 'بكرة'];
  return [h('h2', { textContent: 'الطقس الآن' }), h('div', { className: 'row' }, h('span', { className: 'big ltr', textContent: Math.round(c.temperature_2m) + '°' }), h('span', {}, WMO(c.weather_code), h('br'), `رياح ${WIND(c.wind_direction_10m)} ${nf(c.wind_speed_10m)} كم/س، هبات ${nf(c.wind_gusts_10m)}`)),
    h('div', { className: 'days', style: 'margin-top:10px' }, ...[0, 1, 2, 3].map(i => h('div', {}, h('b', { textContent: names[i] || D(d.time[t + i]).toLocaleDateString('ar', { weekday: 'long', timeZone: 'UTC' }) }), h('span', { className: 'ltr', textContent: `${Math.round(d.temperature_2m_min[t + i])}° / ${Math.round(d.temperature_2m_max[t + i])}°` }), h('div', { style: 'padding:0', textContent: nf(d.precipitation_sum[t + i] || 0, 1) + ' مم' })))),
    h('h2', { textContent: 'الأمطار السابقة' }), h('div', { className: 'stats' }, stat('آخر 7 أيام', nf(sum(7), 1) + ' مم'), stat('آخر 30 يوم', nf(sum(30), 1) + ' مم'), stat('آخر 60 يوم', nf(sum(60), 1) + ' مم')),
    kv('الشروق والغروب', `${d.sunrise[t].slice(11)} - ${d.sunset[t].slice(11)}`, 1), kv('القمر', `${mo.name}، إضاءة ${mo.lit}%`), kv('الارتفاع', nf(j.elevation) + ' م'), h('p', { className: 'hint', textContent: 'المصدر Open-Meteo، تقديرات نماذج جوية.' })];
}
const word = v => v < 0.12 ? 'أرض جرداء' : v < 0.2 ? 'خضرة خفيفة' : v < 0.35 ? 'خضرة متوسطة' : 'خضرة كثيفة';
async function greenAt(la, lo, box, live) {
  await ready; const src = latest.viirs ? 'viirs' : 'modis', date = latest[src]; box.replaceChildren(h('h2', { textContent: 'الخضرة' })); if (!date) return box.append(h('p', { className: 'err', textContent: 'ما قدرت أوصل لبيانات ناسا.' }));
  const v = await ndviAt(src, date, la, lo); if (!live()) return;
  box.append(kv(dayTxt(date), v == null ? 'ما فيه قراءة' : `${word(v)} (${v.toFixed(2)})`));
  const btn = h('button', { className: 'wide', textContent: 'اعرض خضرة المكان خلال سنة', style: 'margin-top:10px', onclick: async () => {
    if (!latest.modis) return toast('أرشيف MODIS غير متاح الحين'); btn.disabled = true; btn.textContent = 'أقرأ الأرشيف…'; const ds = []; let q = latest.modis; for (let i = 0; i < 24; i++) { ds.unshift(q); q = snap16(addDays(q, -1)); }
    const vs = await Promise.all(ds.map(x => ndviAt('modis', x, la, lo))), ok = ds.map((x, i) => [x, vs[i]]).filter(x => x[1] != null); btn.remove(); if (!live()) return;
    if (ok.length < 2) return box.append(h('p', { className: 'hint', textContent: 'ما فيه قراءات كافية لهذا المكان.' }));
    const best = ok.reduce((a, b) => b[1] > a[1] ? b : a); chart(box, ok.map(x => +D(x[0])), ok.map(x => x[1]), i => i == null ? `أعلى خضرة كانت حول ${dayTxt(best[0])} (${best[1].toFixed(2)})` : `${dayTxt(ok[i][0])}: ${ok[i][1].toFixed(2)}، ${word(ok[i][1])}`, 'var(--g)');
  } }); box.append(btn);
}

/* ---------- search, location, tabs ---------- */
$('search').onsubmit = async e => {
  e.preventDefault(); const q = $('q').value.trim(), box = $('results'); if (!q) return; const go = (ll, z) => { box.hidden = true; map.setView(ll, z); openPlace(L.latLng(ll)); }, c = Geo.parseLL(q); if (c) return go(c, 13);
  box.hidden = false; box.replaceChildren(h('p', { textContent: 'أبحث…' }));
  try { const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=ar&q=' + encodeURIComponent(q)); if (!r.ok) throw 0; const j = await r.json(); box.replaceChildren(...(j.length ? j.map(x => h('button', { type: 'button', textContent: x.display_name, onclick: () => go([+x.lat, +x.lon], 12) })) : [h('p', { textContent: 'ما لقيت المكان. جرّب اسم أقصر أو الصق الإحداثيات.' })])); }
  catch { box.replaceChildren(h('p', { textContent: 'البحث ما اشتغل، تأكد من الإنترنت.' })); }
};
$('q').oninput = () => { $('q').dir = /^\s*[-\d\u0660-\u0669]/.test($('q').value) ? 'ltr' : 'rtl'; $('results').hidden = true; }; map.on('mousedown', () => { $('results').hidden = true; });
/* ---------- live GPS ---------- */
// One button: start, then re-centre if the map was dragged away. The bar's button stops it.
let watch = null, follow = false, fix = null;
const acc = L.circle([0, 0], { radius: 1, color: '#1769c2', weight: 1, fillOpacity: .12, interactive: false });
const arrow = svg('svg', { viewBox: '0 0 40 40', width: 40, height: 40 }, svg('path', { d: 'M20 0l11 16H9z', fill: '#1769c2', visibility: 'hidden' }), svg('circle', { cx: 20, cy: 20, r: 9, fill: '#1769c2', stroke: '#fff', 'stroke-width': 3 }));
const me = L.marker([0, 0], { icon: L.divIcon({ html: arrow, className: '', iconSize: [40, 40] }), interactive: false, zIndexOffset: 1000 });
function stopGps() { if (watch != null) navigator.geolocation.clearWatch(watch); watch = fix = null; follow = false; acc.remove(); me.remove(); $('gpsbar').hidden = true; $('tLoc').classList.remove('on'); }
function onFix(p) {
  if (watch == null) return;
  const c = p.coords, ll = L.latLng(c.latitude, c.longitude), first = !fix; fix = ll; acc.setLatLng(ll).setRadius(c.accuracy).addTo(map); me.setLatLng(ll).addTo(map);
  const moving = c.speed > 0.8 && Number.isFinite(c.heading), tri = arrow.firstChild; tri.setAttribute('visibility', moving ? 'visible' : 'hidden'); if (moving) arrow.style.transform = `rotate(${c.heading}deg)`;
  $('gpsInfo').textContent = [`الدقة ±${nf(c.accuracy)} م`, c.speed != null ? `${nf(c.speed * 3.6)} كم/س` : '', c.altitude != null ? `ارتفاع ${nf(c.altitude)} م` : ''].filter(Boolean).join('، ');
  if (follow) first ? map.setView(ll, Math.max(map.getZoom(), 15)) : map.panTo(ll);
}
$('tLoc').onclick = () => {
  if (!isSecureContext || !navigator.geolocation) return toast('المتصفح ما يعطي الموقع إلا على رابط آمن يبدأ بـ https', 7000);
  follow = true; if (watch != null) { if (fix) map.setView(fix, Math.max(map.getZoom(), 15)); return; }
  $('gpsbar').hidden = false; $('gpsInfo').textContent = 'أحدد موقعك…'; $('tLoc').classList.add('on');
  watch = navigator.geolocation.watchPosition(onFix, e => {
    if (e.code === 1) { stopGps(); toast('الموقع مقفل. اسمح به من إعدادات المتصفح لهذه الصفحة ثم اضغط «موقعي».', 8000); }
    else $('gpsInfo').textContent = fix ? 'ضعفت الإشارة، هذا آخر موقع معروف' : 'ما وصلت إشارة. اطلع لمكان مكشوف وانتظر شوي.';
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
};
map.on('dragstart', () => { follow = false; });
$('gpsStop').onclick = stopGps;
$('gpsSave').onclick = () => fix ? edit({ name: '', note: '', lat: +fix.lat.toFixed(6), lon: +fix.lng.toFixed(6), ele: null }, 'point') : toast('انتظر حتى يتحدد موقعك');
/* ---------- phone sheet: peek, half, full. It follows the finger and settles by position or flick ---------- */
const sheet = { at: 'peek', y: 0, timer: 0 };
const LIFT = [$('legend'), $('live'), $('gpsbar'), $('drawbar'), ...document.querySelectorAll('#map .leaflet-bottom')];
const footer = document.querySelector('footer');
function stops() { const H = innerHeight, safe = parseFloat(getComputedStyle(footer).paddingBottom) - 8 || 0; return { peek: $('grip').offsetHeight + $('tabs').offsetHeight + safe, half: Math.round(H * .5), full: Math.round(H * .9) }; }
let SP = null;
function place(y) { // y: visible height. Only transforms change here, so nothing is laid out again while moving
  sheet.y = y; $('panel').style.translate = `0 ${SP.full - y}px`;
  footer.style.translate = `0 ${-Math.min(SP.full - y, SP.full - SP.peek - footer.offsetHeight)}px`;
  const up = sheet.moving ? SP.peek - Math.min(y, SP.half) : 0; for (const e of LIFT) e.style.translate = `0 ${up}px`;
}
function lift() { // give the map the whole screen before the sheet moves
  clearTimeout(sheet.timer); document.body.classList.remove('snap'); if (sheet.moving) { sheet.y = SP.full - (parseFloat(getComputedStyle($('panel')).translate.split(' ')[1]) || 0); }
  sheet.moving = true; $('scroll').style.visibility = ''; $('stage').style.bottom = SP.peek - 12 + 'px'; place(sheet.y); void $('panel').offsetHeight;
}
function rest() {
  sheet.moving = false; document.body.classList.remove('snap'); const y = SP[sheet.at];
  $('stage').style.bottom = Math.min(y, SP.half) - 12 + 'px'; $('scroll').style.paddingBottom = $('scroll').style.scrollPaddingBottom = SP.full - y + 20 + 'px'; $('scroll').style.visibility = sheet.at === 'peek' ? 'hidden' : ''; place(y);
}
function snapTo(at) {
  sheet.at = at; document.body.classList.toggle('up', at !== 'peek'); $('grip').setAttribute('aria-expanded', at !== 'peek'); if (!phone.matches) return;
  if (!sheet.moving) lift(); document.body.classList.add('snap'); place(SP[at]); clearTimeout(sheet.timer); sheet.timer = setTimeout(rest, 300);
}
function fitSheet() {
  clearTimeout(sheet.timer); sheet.moving = false; document.body.classList.remove('snap');
  if (phone.matches) { SP = stops(); $('panel').style.height = SP.full + 'px'; rest(); return; }
  for (const e of [$('panel'), $('stage'), $('scroll'), footer, ...LIFT]) e.style.translate = e.style.height = e.style.bottom = e.style.visibility = e.style.paddingBottom = e.style.scrollPaddingBottom = '';
}
fitSheet(); addEventListener('resize', fitSheet); document.fonts?.ready.then(fitSheet);
const drag = { on: false };
const dragStart = y => { lift(); Object.assign(drag, { on: true, y0: y, h0: sheet.y, y, t: performance.now(), v: 0 }); };
const dragMove = y => { const t = performance.now(), dt = Math.max(1, t - drag.t); drag.v = drag.v * .4 + (drag.y - y) / dt * .6; drag.y = y; drag.t = t; place(Math.max(SP.peek - 10, Math.min(SP.full, drag.h0 + drag.y0 - y))); };
const dragEnd = () => {
  drag.on = false; const o = ['peek', 'half', 'full'], v = performance.now() - drag.t > 90 ? 0 : drag.v;
  let at = o.reduce((a, b) => Math.abs(SP[b] - sheet.y) < Math.abs(SP[a] - sheet.y) ? b : a);
  if (v > .35) at = o.find(k => SP[k] > sheet.y) || 'full'; else if (v < -.35) at = o.filter(k => SP[k] < sheet.y).pop() || 'peek'; snapTo(at);
};
// The bar and the tabs drag the sheet; a movement under 6 px is still a tap
let eat = false;
for (const e of [$('grip'), $('tabs')]) {
  let p = null;
  e.addEventListener('pointerdown', ev => { eat = false; if (phone.matches && ev.isPrimary) p = { id: ev.pointerId, y: ev.clientY }; });
  addEventListener('pointermove', ev => { if (!p || ev.pointerId !== p.id) return; if (!drag.on) { if (Math.abs(ev.clientY - p.y) < 6) return; eat = true; dragStart(p.y); } dragMove(ev.clientY); });
  const up = () => { if (!p) return; p = null; if (drag.on) dragEnd(); }; addEventListener('pointerup', up); addEventListener('pointercancel', up);
  e.addEventListener('click', ev => { if (eat) { eat = false; ev.stopPropagation(); ev.preventDefault(); } }, true);
}
// Pulling the content down from its top moves the sheet too, as in native map apps
{ let s = null; const box = $('scroll');
  box.addEventListener('touchstart', e => { s = phone.matches && e.touches.length === 1 && box.scrollTop <= 0 && !e.target.closest('input[type=range],textarea,.chart') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (!s) return; const t = e.touches[0], dy = t.clientY - s.y;
    if (!drag.on) { if (Math.abs(dy) < 6 && Math.abs(t.clientX - s.x) < 6) return; if (dy < 0 || Math.abs(t.clientX - s.x) > dy || !e.cancelable) { s = null; return; } dragStart(s.y); }
    e.preventDefault(); dragMove(t.clientY);
  }, { passive: false });
  const up = () => { if (s && drag.on) dragEnd(); s = null; }; box.addEventListener('touchend', up); box.addEventListener('touchcancel', up);
}
function showTab(t) { if (sheet.at === 'peek') snapTo('half'); document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); document.querySelectorAll('.tab').forEach(s => { s.hidden = s.id !== 'p-' + t; }); $('scroll').scrollTop = 0; }
document.querySelectorAll('#tabs button').forEach(b => { b.onclick = () => phone.matches && sheet.at !== 'peek' && b.classList.contains('on') ? snapTo('peek') : showTab(b.dataset.tab); });
$('grip').onclick = () => snapTo(sheet.at === 'half' ? 'peek' : 'half');

/* ---------- visits: one per browser per day, counted by a public service ---------- */
$('ver').textContent = VERSION;
(async () => {
  let seen = null; try { seen = localStorage.barmapSeen; } catch { }
  try {
    const r = await fetch(`${COUNTER}/${seen === today ? 'get' : 'hit'}/${COUNTER_KEY}`, { referrerPolicy: 'no-referrer' }); if (!r.ok) throw 0;
    const v = (await r.json()).value; if (!Number.isFinite(v)) throw 0;
    try { localStorage.barmapSeen = today; } catch { }
    $('visits').textContent = nf(v);
  } catch { $('visits').textContent = '؟'; $('visitBox').title = 'خدمة العداد ما ردت الآن'; }
})();

/* ---------- start ---------- */
if (S.base === 'custom' && !S.custom) S.base = 'esri';
if (S.base === 'google' || S.base === 'wb') { const want = S.base; S.base = 'esri'; setBase(); S.base = want; } else setBase();
setLabels(); setCmp(); setOverlay();
fetch('https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json').then(r => r.json()).then(j => {
  wayback = Object.entries(j).map(([id, w]) => ({ id, d: (w.itemTitle.match(/\d{4}-\d\d-\d\d/) || [''])[0], url: w.itemURL.replace('{level}', '{z}').replace('{row}', '{y}').replace('{col}', '{x}') })).filter(w => w.d && w.url.startsWith('https://wayback.maptiles.arcgis.com/')).sort((a, b) => b.d.localeCompare(a.d));
  $('wb').append(...wayback.map(w => h('option', { value: w.id, textContent: dayTxt(w.d) }))); if (!wayback.some(w => w.id === S.wb)) S.wb = wayback[0].id; $('wb').value = S.wb; if (S.base === 'wb') setBase(); if (cmpOn && S.cmpBase === 'wb') setCmp();
}).catch(() => { if (S.base === 'wb') { S.base = 'esri'; setBase(); } });
if (S.gkey) google(S.gkey).then(() => { if (S.base === 'google') setBase(); }, () => { if (S.base === 'google') { S.base = 'esri'; setBase(); } toast('مفتاح قوقل ما اشتغل، رجعت لصور Esri'); }); else if (S.base === 'google') { S.base = 'esri'; setBase(); }
// Newest published day per product: probe one tile for each recent date
const newest = async (id, lvl, dates) => { const r = await Promise.all(dates.map(d => img(url(id, d, lvl, 3, 3, 4)))); return dates[r.findIndex(Boolean)] || null; };
const ready = (async () => {
  const last = Array.from({ length: 14 }, (_, i) => addDays(today, -i)), per = []; let q = snap16(today); for (let i = 0; i < 6; i++) { per.push(q); q = snap16(addDays(q, -1)); }
  [latest.viirs, latest.modis] = await Promise.all([newest(NDVI.viirs.id, 8, last), newest(NDVI.modis.id, 9, per)]);
  if (!latest.viirs && latest.modis) { S.src = 'modis'; $('src').value = 'modis'; }
  greenDate = latest[S.src]; $('date').max = greenDate || today; if (!greenDate) toast('ما قدرت أوصل لبيانات ناسا، تأكد من الإنترنت', 8000); setOverlay();
})();
Promise.all([tx('tracks', s => s.getAll(), 'readonly'), tx('points', s => s.getAll(), 'readonly')]).then(([t, p]) => { tracks = t; points = p; draw(); }, () => { draw(); toast('المتصفح مانع التخزين، رحلاتك ما راح تنحفظ', 8000); });
navigator.storage?.persist?.(); fromLink();
}
