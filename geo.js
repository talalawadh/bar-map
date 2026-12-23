// File parsing, statistics and coordinate maths. No DOM or map code here.
const Geo = (() => {
  const R = 6371008.8, rad = Math.PI / 180;
  // Points are [lat, lon, elevation|null, time ms|null]
  const dist = (a, b) => {
    const s = Math.sin((b[0] - a[0]) * rad / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((b[1] - a[1]) * rad / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  };
  const length = seg => { let d = 0; for (let i = 1; i < seg.length; i++) d += dist(seg[i - 1], seg[i]); return d; };
  const area = p => { // spherical polygon, m2
    let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += (b[1] - a[1]) * rad * (2 + Math.sin(a[0] * rad) + Math.sin(b[0] * rad)); }
    return Math.abs(s * R * R / 2);
  };
  const okLL = (la, lo) => Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180;
  const all = (n, t) => [...n.getElementsByTagNameNS('*', t)];
  const child = (n, t) => { const c = [...n.children].find(e => e.localName === t); return c ? c.textContent.trim() : ''; };
  const numOr = s => s === '' || s == null || !Number.isFinite(+s) ? null : +s;
  const timeOr = s => { const t = Date.parse(s); return Number.isFinite(t) ? t : null; };
  const plain = s => new DOMParser().parseFromString(s || '', 'text/html').body.textContent.trim().slice(0, 2000);
  const xml = text => {
    const d = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ''), 'text/xml');
    if (d.getElementsByTagName('parsererror').length) throw new Error('الملف تالف أو غير مكتمل');
    return d;
  };

  function gpx(text, fname) {
    const d = xml(text), out = { tracks: [], points: [] };
    const pt = n => { const la = parseFloat(n.getAttribute('lat')), lo = parseFloat(n.getAttribute('lon')); return okLL(la, lo) ? [la, lo, numOr(child(n, 'ele')), timeOr(child(n, 'time'))] : null; };
    for (const w of all(d, 'wpt')) { const p = pt(w); if (p) out.points.push({ name: child(w, 'name') || 'نقطة', note: plain(child(w, 'desc') || child(w, 'cmt')), hint: child(w, 'sym') + ' ' + child(w, 'type'), lat: p[0], lon: p[1], ele: p[2] }); }
    const add = (n, segs, i) => { segs = segs.map(s => s.map(pt).filter(Boolean)).filter(s => s.length > 1); if (segs.length) out.tracks.push({ name: child(n, 'name') || fname + (i ? ' ' + (i + 1) : ''), note: plain(child(n, 'desc')), segs }); };
    all(d, 'trk').forEach((t, i) => add(t, all(t, 'trkseg').map(s => all(s, 'trkpt')), i));
    all(d, 'rte').forEach((t, i) => add(t, [all(t, 'rtept')], i));
    return out;
  }

  function kml(text, fname) {
    const d = xml(text), out = { tracks: [], points: [] };
    const coords = s => s.trim().split(/\s+/).map(c => { const [lo, la, e] = c.split(',').map(parseFloat); return okLL(la, lo) ? [la, lo, Number.isFinite(e) ? e : null, null] : null; }).filter(Boolean);
    for (const pm of all(d, 'Placemark')) {
      const name = child(pm, 'name'), note = plain(child(pm, 'description')), segs = [];
      for (const n of all(pm, 'Point')) { const c = coords(child(n, 'coordinates'))[0]; if (c) out.points.push({ name: name || 'نقطة', note, hint: child(pm, 'styleUrl'), lat: c[0], lon: c[1], ele: c[2] || null }); }
      for (const n of [...all(pm, 'LineString'), ...all(pm, 'LinearRing')]) segs.push(coords(child(n, 'coordinates')));
      for (const n of all(pm, 'Track')) {
        const w = all(n, 'when').map(e => timeOr(e.textContent.trim()));
        segs.push(all(n, 'coord').map((e, i) => { const [lo, la, h] = e.textContent.trim().split(/\s+/).map(parseFloat); return okLL(la, lo) ? [la, lo, Number.isFinite(h) ? h : null, w[i] ?? null] : null; }).filter(Boolean));
      }
      const good = segs.filter(s => s.length > 1);
      // Lines clamped to the ground carry 0 for every height: that is "unknown"
      if (good.length && good.every(s => s.every(p => !p[2]))) good.forEach(s => s.forEach(p => { p[2] = null; }));
      if (good.length) out.tracks.push({ name: name || fname, note, segs: good });
    }
    return out;
  }

  function geojson(o, fname) {
    const out = { tracks: [], points: [] };
    const ll = c => okLL(c?.[1], c?.[0]) ? [c[1], c[0], Number.isFinite(c[2]) ? c[2] : null, null] : null;
    const walk = (g, p) => {
      if (!g) return;
      const name = String(p.name ?? p.Name ?? p.title ?? ''), note = plain(String(p.description ?? p.desc ?? p.note ?? ''));
      const line = ls => { const segs = ls.map(l => l.map(ll).filter(Boolean)).filter(s => s.length > 1); if (segs.length) out.tracks.push({ name: name || fname, note, segs }); };
      const pts = cs => cs.forEach(c => { const q = ll(c); if (q) out.points.push({ name: name || 'نقطة', note, hint: String(p.type ?? p.category ?? ''), lat: q[0], lon: q[1], ele: q[2] }); });
      const c = g.coordinates;
      ({ Point: () => pts([c]), MultiPoint: () => pts(c), LineString: () => line([c]), MultiLineString: () => line(c), Polygon: () => line(c), MultiPolygon: () => line(c.flat()), GeometryCollection: () => g.geometries.forEach(x => walk(x, p)) })[g.type]?.();
    };
    if (o.type === 'FeatureCollection') o.features.forEach(f => walk(f.geometry, f.properties || {}));
    else if (o.type === 'Feature') walk(o.geometry, o.properties || {});
    else walk(o, {});
    return out;
  }

  async function read(file) {
    const ext = file.name.split('.').pop().toLowerCase(), base = file.name.replace(/\.[^.]+$/, '');
    if (ext === 'gpx') return gpx(await file.text(), base);
    if (ext === 'kml') return kml(await file.text(), base);
    if (ext === 'kmz') {
      const zip = await JSZip.loadAsync(file), docs = Object.values(zip.files).filter(f => /\.kml$/i.test(f.name));
      if (!docs.length) throw new Error('ما لقيت KML داخل الملف');
      const out = { tracks: [], points: [] };
      for (const f of docs) { const r = kml(await f.async('string'), base); out.tracks.push(...r.tracks); out.points.push(...r.points); }
      return out;
    }
    if (ext === 'json' || ext === 'geojson') { const o = JSON.parse(await file.text()); return o.app === 'bar-map' ? { backup: true, tracks: o.tracks || [], points: o.points || [] } : geojson(o, base); }
    throw new Error('نوع الملف غير مدعوم');
  }

  function stats(segs) {
    let km = 0, up = 0, down = 0, moving = 0, max = 0, lo = Infinity, hi = -Infinity, t0 = null, t1 = null, hasE = false;
    for (const s of segs) {
      let ref = null, w = 0, wd = 0;
      for (let i = 0; i < s.length; i++) {
        const p = s[i];
        if (p[2] != null) { hasE = true; lo = Math.min(lo, p[2]); hi = Math.max(hi, p[2]); if (ref == null) ref = p[2]; const d = p[2] - ref; if (Math.abs(d) >= 5) { d > 0 ? up += d : down -= d; ref = p[2]; } }
        if (p[3] != null) { t0 = t0 == null ? p[3] : Math.min(t0, p[3]); t1 = t1 == null ? p[3] : Math.max(t1, p[3]); }
        if (!i) continue;
        const q = s[i - 1], d = dist(q, p); km += d;
        if (p[3] != null && q[3] != null) {
          const dt = (p[3] - q[3]) / 1000;
          if (dt > 0 && d / dt > 0.4 && dt < 600) moving += dt;
          w += dt; wd += d;
          if (w >= 10) { const v = wd / w * 3.6; if (v < 250) max = Math.max(max, v); w = wd = 0; } // 10 s window hides GPS jumps
        }
      }
    }
    return { m: km, up: hasE ? up : null, down: hasE ? down : null, lo: hasE ? lo : null, hi: hasE ? hi : null, t0, t1, dur: t0 != null && t1 > t0 ? (t1 - t0) / 1000 : null, moving: moving || null, avg: moving ? km / moving * 3.6 : null, max: max || null };
  }

  const esc = s => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const toGpx = (tracks, points) => `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="bar-map" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    points.map(p => `<wpt lat="${p.lat}" lon="${p.lon}">${p.ele != null ? `<ele>${p.ele}</ele>` : ''}<name>${esc(p.name)}</name><desc>${esc(p.note)}</desc><type>${esc(p.cat)}</type></wpt>\n`).join('') +
    tracks.map(t => `<trk><name>${esc(t.name)}</name><desc>${esc(t.note)}</desc>${t.segs.map(s => `<trkseg>${s.map(p => `<trkpt lat="${p[0]}" lon="${p[1]}">${p[2] != null ? `<ele>${p[2]}</ele>` : ''}${p[3] != null ? `<time>${new Date(p[3]).toISOString()}</time>` : ''}</trkpt>`).join('')}</trkseg>`).join('')}</trk>\n`).join('') + '</gpx>';

  const dms = (v, a, b) => { const s = Math.round(Math.abs(v) * 36000) / 10, d = Math.floor(s / 3600), m = Math.floor((s - d * 3600) / 60); return `${d}°${String(m).padStart(2, '0')}'${(s - d * 3600 - m * 60).toFixed(1).padStart(4, '0')}"${v >= 0 ? a : b}`; };
  function utm(lat, lon) {
    if (Math.abs(lat) > 80) return '';
    const zone = Math.min(60, Math.floor((lon + 180) / 6) + 1), a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), ep = e2 / (1 - e2), k = 0.9996;
    const p = lat * rad, l = (lon - (zone * 6 - 183)) * rad, N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2), T = Math.tan(p) ** 2, C = ep * Math.cos(p) ** 2, A = Math.cos(p) * l;
    const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - 35 * e2 ** 3 / 3072 * Math.sin(6 * p));
    const E = k * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep) * A ** 5 / 120) + 500000;
    let Y = k * (M + N * Math.tan(p) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep) * A ** 6 / 720)); if (lat < 0) Y += 1e7;
    return `${zone}${'CDEFGHJKLMNPQRSTUVWXX'[Math.floor((lat + 80) / 8)]} ${Math.round(E)} ${Math.round(Y)}`;
  }
  function parseLL(s) { // "24.7, 46.6" or 24°42'10"N 46°..E
    s = s.replace(/[٠-٩]/g, c => c.charCodeAt(0) - 0x660).replace(/٫/g, '.').replace(/،/g, ',').trim();
    let m = s.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)$/); if (m && okLL(+m[1], +m[2])) return [+m[1], +m[2]];
    m = s.match(/^(\d+)°\s*(\d+)['′]\s*([\d.]+)["″]?\s*([NS])[,\s]*(\d+)°\s*(\d+)['′]\s*([\d.]+)["″]?\s*([EW])$/i);
    if (m) { const la = (+m[1] + m[2] / 60 + m[3] / 3600) * (/s/i.test(m[4]) ? -1 : 1), lo = (+m[5] + m[6] / 60 + m[7] / 3600) * (/w/i.test(m[8]) ? -1 : 1); if (okLL(la, lo)) return [la, lo]; }
    return null;
  }
  const moon = t => { const a = (((t - Date.UTC(2000, 0, 6, 18, 14)) / 864e5 / 29.530588853) % 1 + 1) % 1; return { lit: Math.round((1 - Math.cos(2 * Math.PI * a)) * 50), name: ['محاق', 'هلال متزايد', 'تربيع أول', 'أحدب متزايد', 'بدر', 'أحدب متناقص', 'تربيع أخير', 'هلال متناقص'][Math.round(a * 8) % 8] }; };
  return { dist, length, area, read, gpx, kml, geojson, stats, toGpx, dms, utm, parseLL, moon };
})();
