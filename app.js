{
const VERSION = '1.4.0';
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
const S = Object.assign({ base: 'esri', wb: '', mode: 'new', src: 'viirs', ref: 'summer', thr: 6, rainDays: 30, op: 80, labels: true, cmpBase: 'hls', gkey: '', roads: true, roadOp: 80, roadStyle: 'lines', custom: '' }, (() => { try { return JSON.parse(localStorage.barmap || '{}'); } catch { return {}; } })());
const save = () => { try { localStorage.barmap = JSON.stringify(S); } catch { } };
let greenDate = null, hlsDate = addDays(today, -1);
const latest = {};

/* ---------- map ---------- */
const map = L.map('map', { zoomControl: false, preferCanvas: true, minZoom: 3, maxZoom: 19, worldCopyJump: true }).setView(HOME, HOME_ZOOM);
L.control.zoom({ position: 'bottomright' }).addTo(map); L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);
[['cmp', 210], ['over', 250], ['road', 255], ['lab', 260]].forEach(([n, z]) => { map.createPane(n).style.zIndex = z; });
map.getPane('lab').style.pointerEvents = 'none';
$('tHome').onclick = () => { follow = false; map.flyTo(HOME, HOME_ZOOM); };
new ResizeObserver(() => { map.invalidateSize(); clipCurtain(); }).observe($('map'));

/* ---------- NASA tiles decoded back to numbers ---------- */
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
const url = (id, date, lvl, z, y, x, ext = 'png') => `${GIBS}/${id}/default/${date}/GoogleMapsCompatible_Level${lvl}/${z}/${y}/${x}.${ext}`;
const img = u => new Promise(r => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => r(i); i.onerror = () => r(null); i.src = u; });
const pal = {}; for (const k of ['ndvi', 'rain']) pal[k] = new Map(PALETTES[k].map(([r, g, b, v]) => [r << 16 | g << 8 | b, v]));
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
const GREEN = [[236, 255, 90], [120, 220, 50], [20, 150, 60], [0, 70, 40]], RAIN = [[190, 235, 255], [70, 170, 245], [30, 80, 210], [90, 20, 150]];
const rG = ramp(GREEN), rR = ramp(RAIN), rainPos = mm => Math.min(1, Math.sqrt(mm / 100));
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
const Rain = L.GridLayer.extend({
  createTile(c, done) {
    const el = canvas(), sum = new Float32Array(65536), n = S.rainDays; let ok = 0;
    Promise.all(Array.from({ length: n }, async (_, i) => {
      const a = await decode(url('IMERG_Precipitation_Rate', addDays(latest.rain, -i), 6, c.z, c.y, mod(c.x, c.z)), pal.rain);
      if (a) { ok++; for (let k = 0; k < 65536; k++) if (a[k] > 0) sum[k] += a[k] * 24; } // daily mean mm/h -> mm
    })).then(() => {
      const g = el.getContext('2d'), im = g.createImageData(256, 256);
      for (let k = 0; k < 65536; k++) if (sum[k] >= 2) { const q = rR[Math.round(rainPos(sum[k]) * 255)], j = k * 4; im.data[j] = q[0]; im.data[j + 1] = q[1]; im.data[j + 2] = q[2]; im.data[j + 3] = 255; }
      g.putImageData(im, 0, 0); el._sum = sum; done(ok ? null : new Error('no data'), el);
    });
    return el;
  }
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
let baseL, cmpL, labL, ovL, cmpOn = false;
function setBase() { const l = BASES[S.base].mk({}); if (!l) return; if (baseL) map.removeLayer(baseL); baseL = l.addTo(map); syncLayers(); setRoads(); save(); }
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
  setLabels();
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
const roadTxt = () => { $('roadOut').textContent = S.roadOp + '%'; };
$('roads').onchange = e => { S.roads = e.target.checked; setRoads(); };
$('roadOp').value = S.roadOp; roadTxt(); $('roadOp').oninput = e => { S.roadOp = +e.target.value; roadTxt(); roadL?.setOpacity(S.roadOp / 100); save(); };
$('roadStyle').value = S.roadStyle; $('roadStyle').onchange = e => { S.roadStyle = e.target.value; setRoads(); };
$('labels').checked = S.labels; $('labels').onchange = e => { S.labels = e.target.checked; setLabels(); };
$('wb').onchange = e => { S.wb = e.target.value; if (S.base === 'wb') setBase(); if (cmpOn && S.cmpBase === 'wb') setCmp(); };
$('hlsDate').value = hlsDate; $('hlsDate').max = today; $('hlsDate').min = '2020-01-01';
$('hlsDate').onchange = e => { if (!e.target.value) return; hlsDate = e.target.value; if (S.base === 'hls') setBase(); if (cmpOn && S.cmpBase === 'hls') setCmp(); };
$('cUrl').value = S.custom;
$('cForm').onsubmit = e => {
  e.preventDefault(); const raw = $('cUrl').value;
  if (!raw.trim()) { S.custom = ''; if (cmpOn && S.cmpBase === 'custom') cmpOn = false; if (S.cmpBase === 'custom') { S.cmpBase = 'hls'; $('cmpBase').value = 'hls'; } setCmp(); if (S.base === 'custom') { S.base = 'esri'; setBase(); } save(); return toast('انحذف مصدرك الخاص'); }
  try { S.custom = tileUrl(raw); } catch (x) { return toast(x.message, 6000); }
  $('cUrl').value = S.custom; S.base = 'custom'; setBase(); if (cmpOn && S.cmpBase === 'custom') setCmp();
  let ok = 0, bad = 0; const l = baseL; l.on('tileload', () => ok++).on('tileerror', () => bad++).once('load', () => { if (l === baseL) toast(ok ? 'اشتغل مصدرك الخاص' : 'المصدر ما رد. تأكد من الرابط أو جرّب مصدر ثاني.', 6000); });
};
$('gKey').value = S.gkey;
$('gForm').onsubmit = async e => { e.preventDefault(); const k = $('gKey').value.trim(); if (!k) { S.gkey = ''; gSession = null; if (S.base === 'google') { S.base = 'esri'; setBase(); } save(); return toast('انحذف المفتاح'); } try { await google(k); S.gkey = k; S.base = 'google'; setBase(); toast('اشتغلت خريطة قوقل'); } catch (x) { toast('قوقل رفض المفتاح: ' + x.message, 8000); } };

/* ---------- spring / rain overlay ---------- */
const HINT = { new: 'يبين الأماكن اللي زادت خضرتها عن وقت المقارنة، فتختفي أغلب الأشجار والنخيل الدائمة.', green: 'يبين كل النبات الحي: ربيع ومزارع وأشجار.', rain: 'مجموع تقريبي من الأقمار، مربعاته نحو 10كم. ما يحسب الأيام الخفيفة، أقل من 2.4مم تقريباً، وممكن يفوّت مطر أو يبالغ فيه. اضغط على المكان وقارنه بتقدير الطقس.', off: '' };
function setOverlay() {
  if (ovL) { map.removeLayer(ovL); ovL = null; }
  const m = S.mode, veg = m === 'new' || m === 'green';
  document.querySelectorAll('#ovMode button').forEach(b => b.classList.toggle('on', b.dataset.v === m));
  $('modeHint').textContent = HINT[m]; $('greenBox').hidden = $('hotBox').hidden = !veg; $('refBox').hidden = m !== 'new'; $('rainBox').hidden = m !== 'rain'; $('opBox').hidden = m === 'off'; $('hotList').replaceChildren();
  if (veg && greenDate) {
    ovL = new Decoded({ pane: 'over', maxNativeZoom: NDVI[S.src].z, opacity: S.op / 100, attribution: NASA });
    let bad = 0, good = 0; ovL.on('tileerror', () => bad++).on('tileload', () => good++).on('loading', () => { bad = good = 0; }).on('load', () => { if (bad && !good) toast('ناسا ما عندها صورة لهذا التاريخ أو لتاريخ المقارنة. جرّب تاريخ ثاني أو مصدر الأرشيف MODIS.', 7000); });
    ovL.addTo(map); $('date').value = greenDate;
    $('dateNote').textContent = m === 'new' ? `${dayTxt(greenDate)} مقابل ${dayTxt(refDate(greenDate))}` : dayTxt(greenDate);
  }
  if (m === 'rain' && latest.rain) ovL = new Rain({ pane: 'over', maxNativeZoom: 6, opacity: S.op / 100, attribution: 'NASA GPM IMERG' }).addTo(map);
  legend(); save();
  if (ovL) { ovL.on('loading', () => busy(true)).on('load', () => busy(false)); busy(ovL.isLoading()); }
}
const busy = b => { const e = $('legend').querySelector('small'); if (e) e.hidden = !b; };
function legend() {
  const m = S.mode, box = $('legend'); box.hidden = m === 'off'; if (m === 'off') return;
  const [t, g, a, b] = m === 'rain' ? [`أمطار ${S.rainDays} يوم`, RAIN, '2 مم', '100+ مم'] : m === 'new' ? ['ربيع جديد', GREEN, 'زيادة خفيفة', 'زيادة قوية'] : ['كثافة الخضرة', GREEN, 'خفيفة', 'كثيفة'];
  const bar = h('i'); bar.style.background = css(g).replace('to right', 'to left'); box.replaceChildren(h('b', { textContent: t }), h('small', { textContent: ' يتحمّل…', hidden: true }), bar, h('div', {}, h('span', { textContent: a }), m === 'rain' ? h('span', { textContent: '25' }) : null, h('span', { textContent: b })));
}
const thrTxt = () => { $('thrOut').textContent = S.thr <= 3 ? 'العشب الكثيف فقط' : S.thr <= 7 ? 'متوسطة' : 'عالية، تلقط الخفيف مع تشويش'; };
document.querySelectorAll('#ovMode button').forEach(b => { b.onclick = () => { S.mode = b.dataset.v; setOverlay(); }; });
$('thr').value = S.thr; thrTxt(); $('thr').oninput = e => { S.thr = +e.target.value; thrTxt(); ovL?.repaint?.(); $('hotList').replaceChildren(); save(); };
$('ref').value = S.ref; $('ref').onchange = e => { S.ref = e.target.value; setOverlay(); };
$('src').value = S.src; $('src').onchange = e => { S.src = e.target.value; greenDate = latest[S.src]; $('date').max = greenDate || today; if (!greenDate) toast('ما قدرت أوصل لبيانات هذا المصدر'); setOverlay(); };
const goDate = d => { if (!d) return; if (S.src === 'modis') d = snap16(d); if (latest[S.src] && d > latest[S.src]) { d = latest[S.src]; toast('هذا أحدث تاريخ متوفر'); } greenDate = d; setOverlay(); };
$('date').onchange = e => goDate(e.target.value);
// modis: from the start of a 16-day period, +16 can cross the year end where periods restart on 1 January
const step = n => { if (!greenDate) return; const s = S.src === 'modis' ? 16 : 8; if (S.src === 'modis' && n > 0) { const ny = (+greenDate.slice(0, 4) + 1) + '-01-01', t = addDays(greenDate, 16); return goDate(t > ny ? ny : t); } goDate(addDays(greenDate, n * (S.src === 'modis' ? 1 : s))); };
$('dPrev').onclick = () => step(-1); $('dNext').onclick = () => step(1);
$('rainDays').value = S.rainDays; $('rainDays').onchange = e => { S.rainDays = +e.target.value; setOverlay(); };
$('ovOp').value = S.op; $('ovOp').oninput = e => { S.op = +e.target.value; ovL?.setOpacity(S.op / 100); save(); };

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
function showTab(t) { document.body.classList.remove('min'); document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); document.querySelectorAll('.tab').forEach(s => { s.hidden = s.id !== 'p-' + t; }); $('scroll').scrollTop = 0; }
document.querySelectorAll('#tabs button').forEach(b => { b.onclick = () => showTab(b.dataset.tab); }); $('grip').onclick = () => document.body.classList.toggle('min');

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
  [latest.viirs, latest.modis, latest.rain] = await Promise.all([newest(NDVI.viirs.id, 8, last), newest(NDVI.modis.id, 9, per), newest('IMERG_Precipitation_Rate', 6, last)]);
  if (!latest.viirs && latest.modis) { S.src = 'modis'; $('src').value = 'modis'; }
  greenDate = latest[S.src]; $('date').max = greenDate || today; if (!greenDate) toast('ما قدرت أوصل لبيانات ناسا، تأكد من الإنترنت', 8000); setOverlay();
})();
Promise.all([tx('tracks', s => s.getAll(), 'readonly'), tx('points', s => s.getAll(), 'readonly')]).then(([t, p]) => { tracks = t; points = p; draw(); }, () => { draw(); toast('المتصفح مانع التخزين، رحلاتك ما راح تنحفظ', 8000); });
navigator.storage?.persist?.();
}
