
/* RF-03 Coverage Prediction */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  const RE = 6371, K = 4 / 3;
  /* ---------- propagation, shared by the sample and the analysis ---------- */
  // ITU-R P.526 knife-edge loss J(v)
  const J = (v) => (v <= -0.78 ? 0 : 6.9 + 20 * Math.log10(Math.sqrt((v - 0.1) * (v - 0.1) + 1) + v - 0.1));
  const T = {
    z: (ter, la, lo) => { if (!ter) return 0; const i = Math.round((ter.top - la) / ter.cs - 0.5), j = Math.round((lo - ter.left) / ter.cs - 0.5); if (i < 0 || j < 0 || i >= ter.nr || j >= ter.nc) return ter.mean; const v = ter.v[i * ter.nc + j]; return v === ter.nd || !Number.isFinite(v) ? ter.mean : v; },
  };
  // one path: site to point, with terrain diffraction on the dominant edge
  function path(c, la, lo, f, ter) {
    const d = Math.max(TK.haversine(c.lat, c.lon, la, lo), 0.03);
    const zs = T.z(ter, c.lat, c.lon), zr = T.z(ter, la, lo), htx = zs + c.h, hrx = zr + 1.5;
    let vmax = -9; const n = Math.min(28, Math.max(4, Math.round(d / 0.15))), lam = 0.3 / f;   // f in GHz -> lambda in m
    if (ter) for (let k = 1; k < n; k++) { const t = k / n, d1 = d * t, d2 = d - d1; const z = T.z(ter, c.lat + (la - c.lat) * t, c.lon + (lo - c.lon) * t) + (d1 * d2 * 1000) / (2 * K * RE); const los = htx + (hrx - htx) * t; const h = z - los; const v = h * Math.sqrt((2 * d * 1000) / (lam * d1 * 1000 * d2 * 1000)); if (v > vmax) vmax = v; }
    const hb = Math.min(200, Math.max(10, c.h + Math.max(-c.h * 0.5, zs - zr)));
    const fm = f * 1000; const pl = fm > 2000 ? TK.geo.uma(d, fm, hb, 1.5) : TK.geo.hata(Math.max(d, 0.03), Math.max(fm, 150), hb, 1.5, "urban");
    return { d, pl, dif: J(vmax), el: (Math.atan2(htx - hrx, d * 1000) * 180) / Math.PI, brg: TK.bearing(c.lat, c.lon, la, lo) };
  }
  // antenna: attenuation from the pattern files (MSI: 0..359, vertical measured downward from the horizon) or the TR 36.814 model
  function gain(c, p) {
    const phi = ((p.brg - c.az) % 360 + 360) % 360, th = p.el - (c.mtilt || 0);
    const pat = c.pat;
    if (pat) { const ah = pat.h[Math.round(phi) % 360], av = pat.v[((Math.round(th) % 360) + 360) % 360]; return pat.gain - Math.min(ah + av, pat.max); }
    const ph = phi > 180 ? 360 - phi : phi; const ah = Math.min(12 * (ph / (c.hbw || 65)) ** 2, 25), av = Math.min(12 * ((th - (c.etilt || 0)) / (c.vbw || 10)) ** 2, 20);
    return (c.g || 15) - Math.min(ah + av, 25);
  }
  const rsrpAt = (c, la, lo, f, ter) => { const p = path(c, la, lo, f, ter); return { v: c.rs + gain(c, p) - c.loss - p.pl - p.dif, d: p.d }; };

  /* ---------- sample: 14 sites on band 20 over hills, clutter, an antenna pattern file, a drive test, users; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(303), lat0 = -1.95, lon0 = 30.06, cs = 0.000675, N = 130;   // 75 m squares, about 9.7 km
    const top = lat0 + (N / 2) * cs, left = lon0 - (N / 2) * cs;
    const bump = (la, lo, a, b, h, r) => h * Math.exp(-(((la - a) / r) ** 2 + ((lo - b) / r) ** 2));
    const ridge = (la, lo) => 140 * Math.exp(-(((la - (lat0 - 0.006)) / 0.0045) ** 2)) * (lo > lon0 + 0.004 && lo < lon0 + 0.034 ? 1 : Math.exp(-(((lo < lon0 + 0.004 ? lo - (lon0 + 0.004) : lo - (lon0 + 0.034)) / 0.006) ** 2)));
    const zf = (la, lo) => 1480 + 35 * Math.sin((la - lat0) * 210) + 25 * Math.cos((lo - lon0) * 160) + bump(la, lo, lat0 + 0.025, lon0 - 0.02, 90, 0.012) + ridge(la, lo);
    const cls = (la, lo) => { const r = TK.haversine(la, lo, lat0 + 0.004, lon0 - 0.004); if (TK.haversine(la, lo, lat0 - 0.03, lon0 - 0.033) < 0.9) return 6; if (r < 1.1) return 1; if (r < 2.6) return 2; if ((Math.sin(la * 900) + Math.cos(lo * 700)) > 1.3) return 5; if (r < 4.2) return 3; return 4; };
    const terRows = [], cluRows = [], v = new Float64Array(N * N), cv = new Int16Array(N * N);
    for (let i = 0; i < N; i++) { const la = top - (i + 0.5) * cs; const tr = [], cr = []; for (let j = 0; j < N; j++) { const lo = left + (j + 0.5) * cs; const z = Math.round(zf(la, lo)); v[i * N + j] = z; const c = cls(la, lo); cv[i * N + j] = c; tr.push(z); cr.push(c); } terRows.push(tr.join(" ")); cluRows.push(cr.join(" ")); }
    const hdr = `ncols ${N}\nnrows ${N}\nxllcorner ${left.toFixed(6)}\nyllcorner ${(top - N * cs).toFixed(6)}\ncellsize ${cs}\nNODATA_value -9999\n`;
    const ter = { v, nr: N, nc: N, cs, top, left, nd: -9999, mean: 1500 };
    const CL = { 1: ["Dense urban", 12], 2: ["Urban", 8], 3: ["Suburban", 4], 4: ["Open", 0], 5: ["Forest", 7], 6: ["Water", -2] };   // true losses, never given to the tool
    // the antenna pattern file, MSI style
    const hp = Array.from({ length: 360 }, (_, a) => { const x = a > 180 ? 360 - a : a; return Math.round(Math.min(12 * (x / 65) ** 2, 27) * 100) / 100; });
    const vp = Array.from({ length: 360 }, (_, a) => { const x = a > 180 ? a - 360 : a; const m = Math.min(12 * ((x - 4) / 13) ** 2, 22); return Math.round((Math.abs(x - 4) > 25 ? Math.max(m, 18 + 4 * Math.sin(x / 5)) : m) * 100) / 100; });
    const msi = ["NAME XDB-6517-B20-E4", "MAKE Illustrative antenna", "FREQUENCY 806", "H_WIDTH 65", "V_WIDTH 13", "FRONT_TO_BACK 27", "GAIN 15.9 dBi", "TILT ELECTRICAL", "ELECTRICAL_TILT 4", "HORIZONTAL 360"].concat(hp.map((x, a) => `${a} ${x.toFixed(2)}`)).concat(["VERTICAL 360"]).concat(vp.map((x, a) => `${a} ${x.toFixed(2)}`)).join("\n");
    const pat = { h: hp, v: vp, gain: 15.9, max: 27 };
    // sites: a grid with one site never built in the east, behind the ridge
    const sites = []; let id = 3001;
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { if (r === 1 && c === 2) { id++; continue; } if (r === 3 && c === 3) { id++; continue; } sites.push({ id: id++, lat: lat0 - 0.028 + r * 0.0175 + (rnd() - 0.5) * 0.002, lon: lon0 - 0.028 + c * 0.0185 + (r % 2) * 0.006 + (rnd() - 0.5) * 0.002, h: 24 + Math.round(rnd() * 16) }); }
    const cells = []; let pci = 30;
    sites.forEach((s) => [0, 120, 240].forEach((a, k) => { const az = (a + 15 + Math.round((rnd() - 0.5) * 30) + 360) % 360; cells.push({ cell: `L${s.id}${k + 1}`, site: s.id, lat: s.lat, lon: s.lon, h: s.h, az, mtilt: 2, pat, rs: 46 - 10 * Math.log10(600), loss: 1.5, pci: pci++ }); }));
    const db = cells.map((c) => Object.assign({}, c)); const bad = db.find((c) => c.cell === "L30062"); bad.az = (bad.az + 120) % 360;   // the database holds the wrong azimuth for one cell
    const sdb = ["site,cell,lat,lon,band,earfcn,pci,antenna,height_m,azimuth,mech_tilt,rs_power_dbm,cable_loss_db"].concat(db.map((c) => `${c.site},${c.cell},${c.lat.toFixed(6)},${c.lon.toFixed(6)},B20,6300,${c.pci},XDB-6517-B20-E4,${c.h},${c.az},${c.mtilt},${c.rs.toFixed(1)},${c.loss}`)).join("\n");
    // drive test: random roads, best server measured with the true clutter losses and 6 dB shadowing
    const dt = ["time,lat,lon,earfcn,pci,rsrp_dbm"]; let t = Date.UTC(2026, 9, 7, 6, 30);
    const cluAt = (la, lo) => { const i = Math.floor((top - la) / cs), j = Math.floor((lo - left) / cs); return i >= 0 && j >= 0 && i < N && j < N ? cv[i * N + j] : 4; };
    for (let r = 0; r < 12; r++) {
      let la = lat0 + (rnd() - 0.5) * 0.05, lo = lon0 + (rnd() - 0.5) * 0.05, hd = rnd() * 360;
      for (let i = 0; i < 170; i++) {
        hd += (rnd() - 0.5) * 30; la += 0.0004 * Math.cos((hd * Math.PI) / 180); lo += 0.0004 * Math.sin((hd * Math.PI) / 180); t += 3000;
        if (Math.abs(la - lat0) > 0.04 || Math.abs(lo - lon0) > 0.04) { hd += 180; continue; }
        let best = null; for (const c of cells) { if (TK.haversine(c.lat, c.lon, la, lo) > 7) continue; const x = rsrpAt(c, la, lo, 0.806, ter); if (!best || x.v > best.v) best = { c, v: x.v }; }
        const sh = Math.sqrt(-2 * Math.log(1 - rnd() * 0.999)) * Math.cos(2 * Math.PI * rnd()) * 6;
        const m = best.v - CL[cluAt(la, lo)][1] + sh; if (m < -128) continue;
        dt.push(`${new Date(t).toISOString()},${la.toFixed(6)},${lo.toFixed(6)},6300,${best.c.pci},${m.toFixed(1)}`);
      }
    }
    // where users are: households by block
    const us = ["lat,lon,users"]; for (let k = 0; k < 600; k++) { const la = lat0 + (rnd() - 0.5) * 0.07, lo = lon0 + (rnd() - 0.5) * 0.07; const c = cluAt(la, lo); const w = { 1: 900, 2: 520, 3: 240, 4: 40, 5: 15, 6: 0 }[c]; if (w) us.push(`${la.toFixed(5)},${lo.toFixed(5)},${Math.round(w * (0.6 + 0.8 * rnd()))}`); }
    const ct = ["code,name", "1,Dense urban", "2,Urban", "3,Suburban", "4,Open", "5,Forest", "6,Water"].join("\n");
    return { sites: [{ name: "planning_sites_b20.csv", data: sdb }, { name: "XDB-6517-B20-E4.msi", data: msi }], terrain: [{ name: "terrain_dem_75m.asc", data: hdr + terRows.join("\n") }, { name: "clutter_75m.asc", data: hdr + cluRows.join("\n") }, { name: "clutter_classes.csv", data: ct }], dt: [{ name: "drive_test_b20_week41.csv", data: dt.join("\n") }], users: [{ name: "users_by_block.csv", data: us.join("\n") }] };
  }

  /* ---------- readers ---------- */
  function readAsc(text) {
    const lines = text.split(/\r?\n/); const h = {}; let i = 0;
    for (; i < lines.length; i++) { const m = /^\s*(ncols|nrows|xllcorner|yllcorner|xllcenter|yllcenter|cellsize|nodata_value)\s+(-?[\d.eE+-]+)/i.exec(lines[i]); if (!m) break; h[m[1].toLowerCase()] = Number(m[2]); }
    const nc = h.ncols, nr = h.nrows, cs = h.cellsize; if (!nc || !nr || !cs) return null;
    const left = h.xllcorner !== undefined ? h.xllcorner : h.xllcenter - cs / 2, bottom = h.yllcorner !== undefined ? h.yllcorner : h.yllcenter - cs / 2;
    if (Math.abs(left) > 180 || Math.abs(bottom) > 90 || cs > 1) return { err: "projected coordinates: export the grid in WGS84 degrees" };
    const v = new Float64Array(nc * nr); let k = 0;
    for (; i < lines.length && k < v.length; i++) { const p = lines[i].trim().split(/\s+/); for (const x of p) if (x !== "") v[k++] = Number(x); }
    const nd = h.nodata_value !== undefined ? h.nodata_value : -9999; let s = 0, n = 0; for (let q = 0; q < k; q++) if (v[q] !== nd) { s += v[q]; n++; }
    return { v, nr, nc, cs, top: bottom + nr * cs, left, nd, mean: n ? s / n : 0 };
  }
  function readHgt(name, bytes) {
    const m = /([NS])(\d{2})([EW])(\d{3})/i.exec(name); if (!m) return null; const n = Math.round(Math.sqrt(bytes.length / 2)); if (n * n * 2 !== bytes.length) return null;
    const lat = (m[1].toUpperCase() === "S" ? -1 : 1) * Number(m[2]), lon = (m[3].toUpperCase() === "W" ? -1 : 1) * Number(m[4]); const v = new Float64Array(n * n); let s = 0;
    for (let q = 0; q < n * n; q++) { let x = (bytes[2 * q] << 8) | bytes[2 * q + 1]; if (x & 0x8000) x -= 0x10000; v[q] = x; if (x !== -32768) s += x; }
    const cs = 1 / (n - 1); return { v, nr: n, nc: n, cs, top: lat + 1 + cs / 2, left: lon - cs / 2, nd: -32768, mean: s / (n * n) };
  }
  function readMsi(text, name) {
    const L = text.split(/\r?\n/); const o = { name: "", gain: NaN, h: Array(360).fill(0), v: Array(360).fill(0), max: 0, hbw: NaN, vbw: NaN, etilt: NaN, freq: NaN };
    let mode = "";
    for (const l of L) {
      const t = l.trim(); if (!t) continue; let m;
      if ((m = /^NAME\s+(.+)/i.exec(t))) o.name = m[1].trim();
      else if ((m = /^GAIN\s+(-?[\d.]+)\s*(dBd|dBi)?/i.exec(t))) o.gain = Number(m[1]) + (/dbd/i.test(m[2] || "") ? 2.15 : 0);
      else if ((m = /^H_WIDTH\s+([\d.]+)/i.exec(t))) o.hbw = Number(m[1]); else if ((m = /^V_WIDTH\s+([\d.]+)/i.exec(t))) o.vbw = Number(m[1]);
      else if ((m = /^ELECTRICAL_TILT\s+(-?[\d.]+)/i.exec(t))) o.etilt = Number(m[1]); else if ((m = /^FREQUENCY\s+([\d.]+)/i.exec(t))) o.freq = Number(m[1]);
      else if (/^HORIZONTAL\b/i.test(t)) mode = "h"; else if (/^VERTICAL\b/i.test(t)) mode = "v";
      else if (mode && (m = /^(-?[\d.]+)\s+(-?[\d.]+)/.exec(t))) { const a = ((Math.round(Number(m[1])) % 360) + 360) % 360; o[mode][a] = Number(m[2]); o.max = Math.max(o.max, Number(m[2])); }
    }
    if (!o.name) o.name = name.replace(/\.[^.]+$/, "");
    o.max = Math.min(Math.max(o.max, 20), 40);
    return Number.isFinite(o.gain) ? o : null;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const res = o.res >= 50 ? o.res : 150, gapAt = Number.isFinite(o.gap) ? o.gap : -110;
    const cls = String(o.cls || "-95, -105, -115").split(/[,;\s]+/).map(Number).filter(Number.isFinite).sort((a, b) => b - a); while (cls.length < 3) cls.push(cls[cls.length - 1] - 10 || -115);
    if (!(F.sites || []).length) ctx.fail("The site and antenna database is needed: the prediction starts from your own sites.", [{ what: "Site and antenna database", how: "Planning tool export (Atoll, Planet, Asset): cell, coordinates, band or EARFCN, height, azimuth, tilt, antenna name, reference-signal power, cable loss; plus the antenna pattern files (MSI)." }]);
    ctx.step(0, "run");
    const pats = new Map(); const cellsRaw = [];
    for (const f of F.sites) {
      if (/\.(msi|pln|pat|ant)$/i.test(f.name) || /^NAME\s/m.test(f.text().slice(0, 400))) { const p = readMsi(f.text(), f.name); if (p) { pats.set(p.name.toUpperCase(), p); pats.set(f.name.replace(/\.[^.]+$/, "").toUpperCase(), p); ctx.log(`${f.name}: antenna pattern ${p.name}, ${p.gain} dBi`); } continue; }
      const { cells, missing } = await TK.geo.loadCells(ctx, [f]); if (missing.length) ctx.log(`${f.name}: ${missing.length} cell${nS(missing.length)} without coordinates left out`, "w");
      const tb = await f.table(); const ai = tb.idx([/^(antenna|antenna[ _]?(model|type|name|pattern)|pattern)$/i, /antenna/i]), ri = tb.idx([/^(rs[ _]?power(_dbm)?|reference[ _]?signal[ _]?power|rs[ _]?epre|crs[ _]?power|ss[ _]?pbch[ _]?power)$/i, /rs.*power|epre/i]), li = tb.idx([/^(cable[ _]?loss(_db)?|feeder[ _]?loss(_db)?|loss(_db)?)$/i, /loss/i]), ei = tb.idx([/^(earfcn|arfcn|nrarfcn|dl[ _]?earfcn)$/i]), bi = tb.idx([/^(carrier[ _]?)?(prbs?|rbs?|n[ _]?rb)$/i, /prb/i]);
      const byCell = new Map(tb.rows.map((r) => [String(r[TK.geo.cellCols(tb).cell] || "").trim(), r]));
      cells.forEach((c) => { const r = byCell.get(String(c.cell).trim()) || []; c.ant = ai >= 0 ? String(r[ai] || "").trim() : ""; c.rs = ri >= 0 ? TK.num(r[ri]) : NaN; c.loss = li >= 0 ? TK.num(r[li]) : NaN; c.earfcn = ei >= 0 ? TK.num(r[ei]) : NaN; c.prb = bi >= 0 ? TK.num(r[bi]) : NaN; cellsRaw.push(c); });
    }
    if (!cellsRaw.length) ctx.fail("No cell with coordinates was found in the site database.", [{ what: "Site and antenna database", how: "Columns cell, latitude, longitude, azimuth, height, band or EARFCN." }]);
    const bandOf = (c) => (c.band || (Number.isFinite(c.earfcn) ? (c.earfcn >= 6150 && c.earfcn <= 6449 ? "B20" : c.earfcn >= 1200 && c.earfcn <= 1949 ? "B3" : c.earfcn >= 3450 && c.earfcn <= 3799 ? "B8" : c.earfcn >= 9210 && c.earfcn <= 9659 ? "B28" : c.earfcn >= 620000 ? "n78" : `EARFCN ${c.earfcn}`) : "band ?")).trim();
    const FREQ = { B20: 0.806, B8: 0.9425, B28: 0.7805, B3: 1.8425, B1: 2.14, B7: 2.655, n78: 3.55, n28: 0.7805 };
    const openA = [], assumed = new Map(), assume = (what, used) => { const k = `${what}, ${used} used`; assumed.set(k, (assumed.get(k) || 0) + 1); };   // every value filled in is counted and shown
    cellsRaw.forEach((c) => { c.bandK = bandOf(c); c.f = Number.isFinite(c.freq) ? c.freq / 1000 : FREQ[c.bandK] || NaN; c.pat = c.ant ? pats.get(c.ant.toUpperCase()) || null : null; if (c.ant && !c.pat) openA.push(c.ant); if (!c.pat) { c.g = Number.isFinite(c.gain) ? c.gain : 15; c.hbw = Number.isFinite(c.bw) ? c.bw : 65; } c.mtilt = Number.isFinite(c.mtilt) ? c.mtilt : Number.isFinite(c.tilt) ? c.tilt : 0; if (!c.pat && !Number.isFinite(c.gain)) assume("antenna gain", "15 dBi"); if (!Number.isFinite(c.h)) { c.h = 30; assume("antenna height", "30 m"); } if (!Number.isFinite(c.loss)) { c.loss = 0; assume("cable loss", "0 dB"); } if (!Number.isFinite(c.rs) && Number.isFinite(c.power) && c.prb > 0) c.rs = c.power - 10 * Math.log10(12 * c.prb); });
    const noRs = cellsRaw.filter((c) => !Number.isFinite(c.rs)); if (noRs.length === cellsRaw.length) ctx.fail("No reference-signal power in the site database: RSRP cannot be predicted.", [{ what: "Reference-signal power per cell", how: "Column rs_power_dbm (or the power per port and the carrier PRBs) from the planning tool or the CM export." }]);
    const noF = cellsRaw.filter((c) => !Number.isFinite(c.f)); if (noF.length === cellsRaw.length) ctx.fail("The band of the cells could not be read, so no path loss can be computed.", [{ what: "Band or EARFCN per cell", how: "A column band (B20, B3, n78) or earfcn, or the frequency in MHz." }]);
    const cells = cellsRaw.filter((c) => Number.isFinite(c.rs) && Number.isFinite(c.f)); if (cells.length < cellsRaw.length) assumed.set("no reference-signal power or band: held out of the map", cellsRaw.length - cells.length);
    ctx.step(0, "ok", `${cells.length} cells on ${TK.uniq(cells.map((c) => c.site)).length} sites, bands ${TK.uniq(cells.map((c) => c.bandK)).join(", ")}; ${pats.size ? `${TK.uniq(Array.from(pats.values()).map((p) => p.name)).length} antenna pattern file${nS(TK.uniq(Array.from(pats.values()).map((p) => p.name)).length)}` : "no pattern file: TR 36.814 sector model"}${openA.length ? `; ${TK.uniq(openA).length} antenna name${nS(TK.uniq(openA).length)} without a pattern file` : ""}`);

    // drive test
    const dtp = []; for (const f of F.dt || []) { const { pts } = await TK.geo.loadPoints(ctx, [f]); pts.filter((p) => !p.noLoc && Number.isFinite(p.rsrp)).forEach((p) => dtp.push(p)); }
    // step 1: antenna data checked against the live network, from where each cell's drive-test samples sit
    ctx.step(1, "run");
    const byPci = TK.groupBy(cells.filter((c) => Number.isFinite(c.pci)), (c) => c.pci);
    const near = (p) => { const cs = byPci.get(p.pci) || []; let b = null, bd = Infinity; cs.forEach((c) => { const d = TK.haversine(c.lat, c.lon, p.lat, p.lon); if (d < bd) { bd = d; b = c; } }); return bd < 8 ? b : null; };
    dtp.forEach((p) => (p.cellO = Number.isFinite(p.pci) ? near(p) : null));
    const azFlags = [];
    for (const [c, ps] of TK.groupBy(dtp.filter((p) => p.cellO), (p) => p.cellO)) {
      const xs = ps.filter((p) => TK.haversine(c.lat, c.lon, p.lat, p.lon) > 0.15 && TK.haversine(c.lat, c.lon, p.lat, p.lon) < 3); if (xs.length < 15) continue;
      let sx = 0, sy = 0; xs.forEach((p) => { const b = (TK.bearing(c.lat, c.lon, p.lat, p.lon) * Math.PI) / 180; sx += Math.sin(b); sy += Math.cos(b); }); const mb = ((Math.atan2(sx, sy) * 180) / Math.PI + 360) % 360; const conc = Math.hypot(sx, sy) / xs.length;
      const dev = TK.angDiff(mb, c.az); if (dev > 60 && conc > 0.5) azFlags.push({ c, live: mb, dev, n: xs.length });
    }
    ctx.step(1, dtp.length ? (azFlags.length ? "warn" : "ok") : "skip", dtp.length ? `${TK.uniq(dtp.filter((p) => p.cellO).map((p) => p.cellO)).length} cells seen in the drive test; ${azFlags.length ? azFlags.map((x) => `${x.c.cell}: samples sit ${TK.fmt(x.dev, 0)}° from its azimuth in the database`).join("; ") : "every azimuth agrees with where its samples sit"}` : "no drive test: database used as given");

    // step 2: terrain and clutter
    ctx.step(2, "run");
    let ter = null, clu = null; const cnames = new Map();
    for (const f of F.terrain || []) {
      if (/\.hgt$/i.test(f.name)) { const g = readHgt(f.name, f.bytes); if (g) { ter = g; ctx.log(`${f.name}: SRTM tile ${g.nr}×${g.nc}`); } continue; }
      if (/\.(csv|xlsx|txt)$/i.test(f.name) && !/^\s*ncols/i.test(f.text().slice(0, 40))) { const tb = await f.table(); const ci = tb.idx([/^(code|class|id|value)$/i]), ni = tb.idx([/^(name|class[ _]?name|label|description)$/i]); if (ci >= 0 && ni >= 0) tb.rows.forEach((r) => cnames.set(Number(r[ci]), String(r[ni]).trim())); continue; }
      const g = readAsc(f.text()); if (!g) { ctx.log(`${f.name}: not an ESRI ASCII grid`, "w"); continue; } if (g.err) { ctx.log(`${f.name}: ${g.err}`, "e"); continue; }
      const ints = Array.from(g.v.slice(0, 2000)).every((x) => Number.isInteger(x) && (x === g.nd || (x >= 0 && x < 256)));
      if (/clut|landuse|land[ _-]?cover|morph/i.test(f.name) || (ints && g.mean < 50)) clu = g; else ter = g;
    }
    ctx.step(2, ter ? "ok" : "warn", `${ter ? `terrain ${ter.nc}×${ter.nr} at ${TK.fmt(ter.cs * 111320, 0)} m, ${TK.fmt(Math.min(...Array.from(ter.v).filter((x) => x !== ter.nd)), 0)} to ${TK.fmt(Math.max(...Array.from(ter.v).filter((x) => x !== ter.nd)), 0)} m` : "no terrain: flat earth"}${clu ? `; clutter ${clu.nc}×${clu.nr}, ${cnames.size || TK.uniq(Array.from(clu.v.slice(0, 50000))).length} classes` : "; no clutter"}`);
    const cluAt = (la, lo) => (clu ? T.z(clu, la, lo) : 0);
    const cname = (k) => cnames.get(k) || (clu ? `class ${k}` : "all");

    // step 3: prediction on every square, per band
    ctx.step(3, "run");
    const bands = TK.uniq(cells.map((c) => c.bandK));
    const la0 = Math.min(...cells.map((c) => c.lat)) - 0.012, la1 = Math.max(...cells.map((c) => c.lat)) + 0.012, lo0 = Math.min(...cells.map((c) => c.lon)) - 0.012, lo1 = Math.max(...cells.map((c) => c.lon)) + 0.012;
    const P = TK.geo.proj((la0 + la1) / 2, (lo0 + lo1) / 2); const [x0, y0] = P.xy(la0, lo0), [x1, y1] = P.xy(la1, lo1);
    const nx = Math.min(140, Math.ceil((x1 - x0) / res)), ny = Math.min(140, Math.ceil((y1 - y0) / res)); const step = Math.max((x1 - x0) / nx, (y1 - y0) / ny);
    const sq = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const [la, lo] = P.ll(x0 + (i + 0.5) * step, y0 + (j + 0.5) * step); sq.push({ i, j, la, lo, k: cluAt(la, lo) }); }
    const best = (cs, la, lo, f, ter2) => { let b = -Infinity, bc = null, bd = 0; for (const c of cs) { if (Math.abs(c.lat - la) > 0.07 || Math.abs(c.lon - lo) > 0.07) continue; const r = rsrpAt(c, la, lo, f, ter2); if (r.v > b) { b = r.v; bc = c; bd = r.d; } } return { v: b, c: bc, d: bd }; };
    const maps = {};
    for (const b of bands) { const cs = cells.filter((c) => c.bandK === b), f = cs[0].f; maps[b] = sq.map((s) => { const x = best(cs, s.la, s.lo, f, ter); return { v: x.v, c: x.c, d: x.d }; }); }
    ctx.step(3, "ok", `${bands.length} band${nS(bands.length)} × ${TK.fmt(sq.length)} squares of ${TK.fmt(step, 0)} m; ${bands.map((b) => `${b} ${cells.find((c) => c.bandK === b).f >= 2 ? "TR 38.901 UMa" : cells.find((c) => c.bandK === b).f >= 1.5 ? "COST-231 Hata" : "Okumura-Hata"}`).join(", ")} with terrain diffraction (ITU-R P.526)`);

    // step 4: model tuned on the measurements: distance slope, then one offset per clutter class
    ctx.step(4, "run");
    const cal = {};
    for (const b of bands) {
      const cs = cells.filter((c) => c.bandK === b), f = cs[0].f; const ps = dtp.filter((p) => (p.cellO ? p.cellO.bandK === b : bands.length === 1));
      if (ps.length < 50) { cal[b] = null; continue; }
      const rows = ps.map((p) => { const own = p.cellO && p.cellO.bandK === b ? p.cellO : null; const x = own ? Object.assign(rsrpAt(own, p.lat, p.lon, f, ter), { c: own }) : best(cs, p.lat, p.lon, f, ter); return { p, pred: x.v, d: x.d, r: p.rsrp - x.v, k: cluAt(p.lat, p.lon) }; }).filter((x) => Number.isFinite(x.pred));
      const xs = rows.map((r) => Math.log10(Math.max(r.d, 0.05))), ys = rows.map((r) => r.r); const mx = TK.mean(xs), my = TK.mean(ys); let sxy = 0, sxx = 0; xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; });
      const spread = Math.max(...xs) - Math.min(...xs), bb = spread > 0.5 && sxx > 0 ? Math.max(-15, Math.min(15, sxy / sxx)) : 0, a = my - bb * mx;
      const r1 = rows.map((r, i) => r.r - (a + bb * xs[i])); const off = {}; const nK = {};
      for (const [k, idx] of TK.groupBy(rows.map((_, i) => i), (i) => rows[i].k)) { const m = TK.mean(idx.map((i) => r1[i])); off[k] = (m * idx.length) / (idx.length + 20); nK[k] = idx.length; }
      const r2 = rows.map((r, i) => r1[i] - (off[r.k] || 0)); const rmse = (v) => Math.sqrt(TK.mean(v.map((x) => x * x)));
      cal[b] = { n: rows.length, a, b: bb, off, nK, mean0: my, rmse0: rmse(ys), sd: rmse(r2), sd1: rmse(r1), rows: rows.map((r, i) => ({ pred: r.pred, meas: r.p.rsrp, cal: r.pred + a + bb * xs[i] + (off[r.k] || 0), lat: r.p.lat, lon: r.p.lon })) };
    }
    const calTxt = bands.map((b) => (cal[b] ? `${b}: mean error ${TK.fmt(-cal[b].mean0, 1)} dB removed, RMSE ${TK.fmt(cal[b].rmse0, 1)} dB before and ${TK.fmt(cal[b].sd, 1)} dB after, on ${TK.fmt(cal[b].n)} points${clu ? `, ${Object.keys(cal[b].off).length} clutter offsets` : ""}` : `${b}: no measurements, map uncalibrated`)).join(" · ");
    ctx.step(4, bands.every((b) => cal[b]) ? "ok" : "warn", calTxt);

    // step 5: error reported, map, gaps inside the network footprint
    ctx.step(5, "run");
    for (const b of bands) { const c = cal[b]; maps[b].forEach((m, q) => { m.cal = Number.isFinite(m.v) ? m.v + (c ? c.a + c.b * Math.log10(Math.max(m.d, 0.05)) + (c.off[sq[q].k] || 0) : 0) : NaN; }); }
    // footprint: inside the hull of the sites
    const hull = (() => { const pts = TK.uniq(cells.map((c) => c.site)).map((s) => { const c = cells.find((x) => x.site === s); return [c.lon, c.lat]; }).sort((p, q) => p[0] - q[0] || p[1] - q[1]); if (pts.length < 3) return pts; const cr = (o2, a2, b2) => (a2[0] - o2[0]) * (b2[1] - o2[1]) - (a2[1] - o2[1]) * (b2[0] - o2[0]); const lo2 = [], up = []; for (const p of pts) { while (lo2.length >= 2 && cr(lo2[lo2.length - 2], lo2[lo2.length - 1], p) <= 0) lo2.pop(); lo2.push(p); } for (const p of pts.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); } return lo2.slice(0, -1).concat(up.slice(0, -1)); })();
    const inHull = (lo, la) => { let ins = false; for (let i = 0, j = hull.length - 1; i < hull.length; j = i++) { const [xi, yi] = hull[i], [xj, yj] = hull[j]; if (yi > la !== yj > la && lo < ((xj - xi) * (la - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };
    const users = []; for (const f of F.users || []) { const tb = await f.table(); const la = tb.idx([/^(lat|latitude)$/i, /lat/i]), lo = tb.idx([/^(lon|lng|long|longitude)$/i, /lon/i]), wi = tb.idx([/^(users|subscribers|population|pop|households|weight|traffic|count)$/i, /user|pop|subs|weight/i]); if (la < 0 || lo < 0) continue; tb.rows.forEach((r) => users.push({ la: TK.num(r[la]), lo: TK.num(r[lo]), w: wi >= 0 ? TK.num(r[wi]) || 0 : 1 })); }
    const gaps = {};
    for (const b of bands) {
      const m = maps[b], c = cal[b], sig = c ? c.sd : 8; const idx = (i, j) => j * nx + i; const seen = new Uint8Array(m.length); const out = [];
      const isGap = (q) => sq[q] && inHull(sq[q].lo, sq[q].la) && (!Number.isFinite(m[q].cal) || m[q].cal < gapAt);
      for (let q = 0; q < m.length; q++) {
        if (seen[q] || !isGap(q)) continue; const comp = []; const st = [q]; seen[q] = 1;
        while (st.length) { const u = st.pop(); comp.push(u); const i = sq[u].i, j = sq[u].j; [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([di, dj]) => { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) return; const v2 = idx(ii, jj); if (!seen[v2] && isGap(v2)) { seen[v2] = 1; st.push(v2); } }); }
        if (comp.length < 3) continue;
        const area = (comp.length * step * step) / 1e6; const la = TK.mean(comp.map((u) => sq[u].la)), lo = TK.mean(comp.map((u) => sq[u].lo));
        const cs2 = new Set(comp); const uw = users.length ? TK.sum(users.filter((u) => { const ii = Math.floor((P.xy(u.la, u.lo)[0] - x0) / step), jj = Math.floor((P.xy(u.la, u.lo)[1] - y0) / step); return ii >= 0 && jj >= 0 && ii < nx && jj < ny && cs2.has(idx(ii, jj)); }).map((u) => u.w)) : NaN;
        const vals = comp.map((u) => m[u].cal).filter(Number.isFinite); const mean = TK.mean(vals);
        // the core: squares below the gap level even after taking off one σ of model error (84 % sure each)
        const core = (comp.filter((u) => !Number.isFinite(m[u].cal) || m[u].cal < gapAt - sig).length * step * step) / 1e6; const real = core >= Math.max(0.2, 0.25 * area);
        const z = Number.isFinite(mean) ? (gapAt - mean) / sig : 3; const pReal = 0.5 * (1 + Math.tanh(0.7978845608 * (z + 0.044715 * z * z * z)));
        const nearS = TK.uniq(cells.filter((cc) => cc.bandK === b).map((cc) => cc.site)).map((s) => { const cc = cells.find((x) => x.site === s); return { s, d: TK.haversine(cc.lat, cc.lon, la, lo) }; }).sort((p2, q2) => p2.d - q2.d).slice(0, 3);
        out.push({ band: b, n: comp.length, area, core, real, la, lo, users: uw, worst: Math.min(...vals), mean, pReal, sq: comp, near: nearS, cls: TK.uniq(comp.map((u) => cname(sq[u].k))).slice(0, 3) });
      }
      out.sort((p2, q2) => (Number.isFinite(q2.users) ? q2.users - p2.users : 0) || q2.area - p2.area); gaps[b] = out;
    }
    const g0 = bands.map((b) => gaps[b][0]).filter(Boolean)[0];
    ctx.step(5, "ok", `${bands.map((b) => `${b}: ${gaps[b].length} gap${nS(gaps[b].length)} inside the footprint${gaps[b][0] ? `, largest ${TK.fmt(gaps[b][0].area, 2)} km²${Number.isFinite(gaps[b][0].users) ? ` with ${TK.fmt(gaps[b][0].users)} users` : ""}` : ""}`).join(" · ")}; model error printed with each map`);
    return { cells, bands, maps, sq, nx, ny, step, cal, gaps, cls, gapAt, azFlags, hull, ter: !!ter, clu: !!clu, cnames: Array.from(cnames.entries()), dtRoute: dtp.map((p) => [p.lat, p.lon]), users: users.length, assumed: Array.from(assumed), openA: TK.uniq(openA), pats: TK.uniq(Array.from(pats.values()).map((p) => p.name)) };
  }

  /* ---------- visuals ---------- */
  const COLS = ["var(--green)", "var(--blue)", "var(--amber)", "var(--red)"], HEX = ["#0B7F4B", "#0B7EAC", "#B0890A", "#C8322C"];
  const clsOf = (v, th) => (!Number.isFinite(v) ? 3 : v >= th[0] ? 0 : v >= th[1] ? 1 : v >= th[2] ? 2 : 3);
  const halo = (svg) => svg.replace(/<text (?=[^>]*class="v[ls]")/g, '<text paint-order="stroke" stroke="var(--mapbg)" stroke-width="4" stroke-linejoin="round" ');
  function mapSvg(res, b, h) {
    const m = res.maps[b]; const kmHalf = res.step / 2000;
    const cells = m.map((x, q) => ({ lat: res.sq[q].la, lon: res.sq[q].lo, km: kmHalf * 1.02, color: COLS[clsOf(x.cal, res.cls)], op: 0.62 }));
    const sites = TK.uniq(res.cells.filter((c) => c.bandK === b).map((c) => c.site)).map((s) => { const cs = res.cells.filter((c) => c.site === s && c.bandK === b); return { lat: cs[0].lat, lon: cs[0].lon, r: 3.5, color: "var(--navy)", label: "", sectors: cs.map((c) => ({ c, bad: res.azFlags.some((x) => x.c === c) })).sort((p, q) => p.bad - q.bad).map(({ c, bad }) => ({ az: c.az, bw: 55, r: bad ? 20 : 11, color: bad ? "var(--purple)" : "var(--navy)", op: bad ? 0.95 : 0.8 })) };   /* the doubtful sector last and longer, or another one on the same bearing hides it */ });
    const route = res.dtRoute; const lines = []; for (let i = 1; i < route.length; i += 1) { const a = route[i - 1], c = route[i]; if (TK.haversine(a[0], a[1], c[0], c[1]) < 0.3) lines.push({ a, b: c, color: "var(--ink)", w: 1.2 }); }
    const labels = (res.gaps[b] || []).slice(0, 3).map((g, i) => ({ lat: g.la, lon: g.lo, text: `gap ${i + 1}: ${TK.fmt(g.area, 2)} km²${Number.isFinite(g.users) ? `, ${TK.fmt(g.users)} users` : ""}`, anchor: "middle", dy: sites.some((s) => Math.abs(s.lat - g.la) * 110.57 < 0.3 && Math.abs(s.lon - g.lo) * 111.32 * Math.cos((g.la * Math.PI) / 180) < 1.4) ? 24 : -4 }));
    return halo(TK.viz.map({ cells, sites, lines, labels, h: h || 520, legend: [{ label: `≥ ${res.cls[0]}`, color: COLS[0] }, { label: `≥ ${res.cls[1]}`, color: COLS[1] }, { label: `≥ ${res.cls[2]}`, color: COLS[2] }, { label: "below", color: COLS[3] }, { label: "drive test", color: "var(--ink)" }].concat(res.azFlags.length ? [{ label: "azimuth to check", color: "var(--purple)" }] : []) }));
  }
  function scatterSvg(c) {
    const w = 760, h = 330, L = 56, R = 16, T2 = 30, B = 44; const rows = c.rows.length > 1500 ? c.rows.filter((_, i) => i % Math.ceil(c.rows.length / 1500) === 0) : c.rows;
    const all = rows.flatMap((r) => [r.meas, r.pred, r.cal]); const nk = TK.viz.nice(Math.min(...all), Math.max(...all), 5);
    const X = (v) => L + ((w / 2 - 20 - L) * (v - nk.lo)) / (nk.hi - nk.lo), Y = (v) => T2 + (h - T2 - B) * (1 - (v - nk.lo) / (nk.hi - nk.lo));
    let s = ""; const panel = (dx, key, title, col) => { let p = `<text x="${dx + L}" y="${T2 - 12}" class="vl">${title}</text><text x="${dx + 4}" y="${(T2 + h - B) / 2}" class="vs" transform="rotate(-90 ${dx + 12} ${(T2 + h - B) / 2})" text-anchor="middle">measured</text>`; for (const t of nk.ticks) p += `<line x1="${dx + L}" x2="${dx + w / 2 - 20}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${dx + L - 6}" y="${Y(t) + 4}" text-anchor="end" class="vs">${t}</text><text x="${dx + X(t)}" y="${h - B + 16}" text-anchor="middle" class="vs">${t}</text>`; p += `<line x1="${dx + X(nk.lo)}" y1="${Y(nk.lo)}" x2="${dx + X(nk.hi)}" y2="${Y(nk.hi)}" stroke="var(--muted)" stroke-dasharray="4 4"/>`; rows.forEach((r) => (p += `<circle cx="${(dx + X(r[key])).toFixed(1)}" cy="${Y(r.meas).toFixed(1)}" r="1.8" fill="${col}" opacity="0.35"/>`)); return p; };
    s += panel(0, "pred", `As published · RMSE ${TK.fmt(c.rmse0, 1)} dB`, "var(--muted)") + panel(w / 2, "cal", `Tuned, error ${TK.fmt(c.sd, 1)} dB`, "var(--teal)");
    s += `<text x="${w / 4}" y="${h - 6}" text-anchor="middle" class="vs">Predicted RSRP (dBm)</text><text x="${(3 * w) / 4}" y="${h - 6}" text-anchor="middle" class="vs">Predicted RSRP (dBm)</text>`;
    return TK.viz.svg(w, h, s);
  }
  function gapSvg(res, b) { return TK.viz.bars((res.gaps[b] || []).slice(0, 8).map((g, i) => ({ label: `Gap ${i + 1} · ${TK.fmt(g.area, 2)} km²`, sub: `near ${g.near.map((x) => `${x.s} (${TK.fmt(x.d, 1)} km)`).slice(0, 2).join(", ")} · ${g.cls.join(", ")}`, value: Number.isFinite(g.users) ? g.users : g.area, text: Number.isFinite(g.users) ? `${TK.fmt(g.users)} users` : `${TK.fmt(g.area, 2)} km²`, color: g.real ? "var(--red)" : "var(--amber)", tag: g.real ? `Real, core ${TK.fmt(g.core, 2)} km²` : "Marginal", tagColor: g.real ? "var(--red)" : "var(--amber)" })), { lw: 300, vw: 100, tagw: 170 }); }

  function render(res, el) {
    const b = res.bands[0], c = res.cal[b], g = res.gaps[b] || [];
    el.append(TK.ui.tiles([
      { k: `${b} · model error`, v: c ? `${TK.fmt(c.sd, 1)} dB` : "uncalibrated", d: c ? `it was ${TK.fmt(c.rmse0, 1)} dB before tuning, on ${TK.fmt(c.n)} points` : "no measurements on this band", state: c ? "good" : "warn" },
      { k: "Coverage at the good level", v: `${TK.fmt((100 * res.maps[b].filter((x) => x.cal >= res.cls[0]).length) / res.maps[b].length, 0)} %`, d: `of ${TK.fmt((res.maps[b].length * res.step * res.step) / 1e6, 1)} km² mapped`, state: "info" },
      { k: "Gaps inside the footprint", v: String(g.length), d: g[0] ? `largest ${TK.fmt(g[0].area, 2)} km²${Number.isFinite(g[0].users) ? `, ${TK.fmt(g[0].users)} users` : ""}` : `none below ${res.gapAt} dBm`, state: g.length ? "bad" : "good" },
      { k: "Checked against live", v: res.azFlags.length ? `${res.azFlags.length} to fix` : "OK", d: res.azFlags.length ? res.azFlags.map((x) => x.c.cell).join(", ") : "azimuths agree with the drive test", state: res.azFlags.length ? "warn" : "good" },
    ]));
    if (res.assumed.length) el.appendChild(TK.ui.findings(res.assumed.map(([t, n]) => ({ t: `${TK.fmt(n)} cell${nS(n)} without ${t}.`.replace("without no", "with no"), x: "Add the column to the site database for a sharper map.", tone: "amber" }))));
    if (res.azFlags.length) el.appendChild(TK.ui.findings(res.azFlags.map((x) => ({ t: `${x.c.cell}: its drive-test samples sit at ${TK.fmt(x.live, 0)}°, ${TK.fmt(x.dev, 0)}° away from the ${TK.fmt(x.c.az, 0)}° in the database.`, x: `${x.n} samples. Check the azimuth (or crossed feeders) before trusting this cell's prediction.`, tone: "amber" }))));
    const ms = mapSvg(res, b); el.appendChild(TK.ui.card(`Predicted coverage · ${b} · ${c ? "calibrated" : "uncalibrated"}`, ms, { svg: ms, png: `Coverage_${b}`, src: `RSRP, ${TK.fmt(res.step, 0)} m squares · ${c ? `error ${TK.fmt(c.sd, 1)} dB on ${TK.fmt(c.n)} drive-test points` : "no measurements: indicative"}`, note: g[0] ? `Gap 1 sits ${TK.fmt(g[0].near[0].d, 1)} km from site ${g[0].near[0].s}. ${g[0].real ? `Its core of ${TK.fmt(g[0].core, 2)} km² stays below ${res.gapAt} dBm even after allowing for the model's ${TK.fmt(c ? c.sd : 8, 1)} dB error: a real gap, not a model error.` : "It is within the model's error of your level: check it with a drive test before acting."}` : "" }));
    if (c) { const ss = scatterSvg(c); el.appendChild(TK.ui.card(`${b} · prediction against measurement`, ss, { svg: ss, png: `Calibration_${b}`, src: `measured (up) against predicted (across) · ${TK.fmt(c.n)} points · ${Object.keys(c.off).length} clutter offsets` })); }
    if (g.length) { const gs = gapSvg(res, b); el.appendChild(TK.ui.card(`${b} · gaps ranked by ${res.users ? "users" : "area"}`, gs, { svg: gs, png: `Gaps_${b}`, src: `below ${res.gapAt} dBm, inside the site footprint` })); }
    if (c && res.clu) el.appendChild(TK.ui.card("Clutter offsets fitted on your drive test", TK.ui.table(["Clutter class", "Points", "Offset (dB)", "Read as"], Object.keys(c.off).map((k) => [res.cnames.find((x) => String(x[0]) === String(k)) ? res.cnames.find((x) => String(x[0]) === String(k))[1] : `class ${k}`, c.nK[k], TK.fmt(c.off[k], 1), c.off[k] < -2 ? "more loss than the model" : c.off[k] > 2 ? "less loss than the model" : "as the model"]))));
  }

  /* ---------- deliverables ---------- */
  function kml(res, b) {
    const m = res.maps[b]; const half = res.step / 2; const rowsPoly = []; const byJ = TK.groupBy(m.map((x, q) => ({ q, c: clsOf(x.cal, res.cls) })), (x) => res.sq[x.q].j);
    for (const [, xs] of byJ) { xs.sort((a, c) => res.sq[a.q].i - res.sq[c.q].i); let run = null; const flush = () => { if (!run) return; const A = res.sq[run.a], B = res.sq[run.b]; const P2 = TK.geo.proj(A.la, A.lo); const [ax, ay] = P2.xy(A.la, A.lo), [bx] = P2.xy(B.la, B.lo); rowsPoly.push({ c: run.c, coords: [P2.ll(ax - half, ay - half), P2.ll(bx + half, ay - half), P2.ll(bx + half, ay + half), P2.ll(ax - half, ay + half)] }); run = null; }; for (const x of xs) { if (run && run.c === x.c && res.sq[x.q].i === res.sq[run.b].i + 1) run.b = x.q; else { flush(); run = { a: x.q, b: x.q, c: x.c }; } } flush(); }
    const names = [`RSRP ≥ ${res.cls[0]} dBm`, `RSRP ${res.cls[1]} to ${res.cls[0]} dBm`, `RSRP ${res.cls[2]} to ${res.cls[1]} dBm`, `RSRP below ${res.cls[2]} dBm`];
    return TK.geo.kml(`Coverage ${b}`, { styles: HEX.map((h, i) => ({ id: "c" + i, color: h })).concat([{ id: "site", color: "#002D42" }, { id: "gap", color: "#C8322C", width: 3 }]), polys: rowsPoly.map((p) => ({ name: names[p.c], style: "c" + p.c, coords: p.coords })), points: TK.uniq(res.cells.filter((c) => c.bandK === b).map((c) => c.site)).map((s) => { const c = res.cells.find((x) => x.site === s); return { name: `Site ${s}`, lat: c.lat, lon: c.lon, style: "site" }; }).concat((res.gaps[b] || []).map((g, i) => ({ name: `Gap ${i + 1}`, desc: `${TK.fmt(g.area, 2)} km², ${Number.isFinite(g.users) ? `${TK.fmt(g.users)} users, ` : ""}${g.real ? `real gap, core ${TK.fmt(g.core, 2)} km²` : "marginal"}`, lat: g.la, lon: g.lo, style: "gap" }))) });
  }
  async function calReport(res) {
    const blocks = [];
    for (const b of res.bands) {
      const c = res.cal[b];
      blocks.push({ h: `${b} · ${c ? "calibrated" : "not calibrated"}` });
      if (!c) { blocks.push({ callout: { tone: "amber", text: "No drive-test points on this band: the map is uncalibrated and indicative only." } }); continue; }
      blocks.push({ kv: [["Drive-test points", TK.fmt(c.n)], ["Mean error before", `${TK.fmt(-c.mean0, 1)} dB (prediction minus measurement)`], ["RMSE before", `${TK.fmt(c.rmse0, 1)} dB`], ["After distance slope", `${TK.fmt(c.sd1, 1)} dB`], ["After clutter offsets", `${TK.fmt(c.sd, 1)} dB`], ["Offset and slope", `${TK.fmt(c.a, 1)} dB, ${TK.fmt(c.b, 1)} dB per decade of distance`]] });
      blocks.push({ svg: scatterSvg(c), caption: "Measured against predicted RSRP, before and after calibration" });
      if (res.clu) blocks.push({ table: { headers: ["Clutter class", "Points", "Offset (dB)"], rows: Object.keys(c.off).map((k) => [res.cnames.find((x) => String(x[0]) === String(k)) ? res.cnames.find((x) => String(x[0]) === String(k))[1] : `class ${k}`, String(c.nK[k]), TK.fmt(c.off[k], 1)]) } });
      blocks.push({ svg: mapSvg(res, b, 460), caption: `Calibrated coverage, ${b}, with the drive-test route` });
    }
    blocks.push({ h: "Method" }, { bullets: ["Path loss: Okumura-Hata below 1.5 GHz, COST-231 Hata to 2 GHz, 3GPP TR 38.901 UMa above, with the effective antenna height over the terrain.", "Terrain: knife-edge diffraction on the dominant obstacle of each path, ITU-R P.526, with a 4/3 earth radius.", "Antennas: your pattern files (horizontal and vertical attenuation), mechanical tilt applied to the vertical pattern.", "Calibration: a distance slope fitted on the drive test, then one offset per clutter class, shrunk toward zero for classes with few points.", "Gaps: squares below your gap level inside the hull of the sites; 'real' when a core of the gap stays below the level after taking off one error margin."] });
    if (res.azFlags.length) blocks.push({ h: "Checked against live" }, { bullets: res.azFlags.map((x) => `${x.c.cell}: drive-test samples sit at ${TK.fmt(x.live, 0)}°, ${TK.fmt(x.dev, 0)}° from the database azimuth ${TK.fmt(x.c.az, 0)}° (${x.n} samples).`) });
    return TK.makeDoc({ title: "Calibration report", subtitle: res.bands.map((b) => (res.cal[b] ? `${b}: error ${TK.fmt(res.cal[b].sd, 1)} dB after tuning` : `${b}: uncalibrated`)).join(" · "), meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }

  TK.tool({
    code: "RF-03", name: "Coverage Prediction", cat: "RF Planning & Coverage",
    value: "Draws the coverage your sites should give, square by square, tunes it on a drive test, and lists the gaps with the number of users inside each one.",
    who: "For radio planners who have to choose where the next site goes.",
    intro: "Load the site database with its antenna pattern files. Terrain, clutter, a drive test and a user count are optional, and each one makes the map more exact. The remaining error of the model is printed with the map.",
    inputs: [
      { id: "sites", name: "Site and antenna database", get: "planning tool export (Atoll, Planet, Asset)", fmt: "CSV or Excel: cell, site, latitude, longitude, band or EARFCN, PCI, antenna, height, azimuth, tilt, reference-signal power, cable loss. Add the antenna pattern files (MSI)", accept: ".csv,.xlsx,.txt,.msi,.pln,.pat" },
      { id: "terrain", name: "Terrain and clutter", get: "your map data supplier", fmt: "ESRI ASCII grids in WGS84 degrees or SRTM .hgt tiles, and a table that names the clutter classes", accept: ".asc,.hgt,.csv,.txt" , optional: true },
      { id: "dt", name: "Drive-test logs", get: "CSV export of your drive-test tool", fmt: "Latitude, longitude, PCI, RSRP, on the same bands as the sites", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "users", name: "Where users are", get: "census blocks, MDT or a traffic map", fmt: "CSV or Excel: latitude, longitude, users", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "res", name: "Map square", get: "your planning practice", fmt: "Side of one prediction square.", field: { type: "number", value: 150, unit: "m", step: 25, min: 50, sample: true } },
      { id: "cls", name: "RSRP classes", get: "your coverage targets", fmt: "Good, fair and weak levels in dBm.", field: { type: "text", value: "-95, -105, -115", sample: true } },
      { id: "gap", name: "Gap below", get: "your coverage targets", fmt: "RSRP under which a square counts as a gap.", field: { type: "number", value: -110, unit: "dBm", step: 1, sample: true } },
    ],
    steps: ["Integrity check", "Checked against live", "Terrain loaded", "Prediction run", "Model tuned", "Error reported"],
    miss: "A band without measurements gets a map marked uncalibrated. A height or cable loss that is not in the file is filled in, counted and shown above the map.",
    limits: ["It predicts outdoor RSRP from a statistical model with one terrain edge per path. It does not trace reflections in streets or see single buildings.", "A gap is looked for only inside the outline of your sites, and only from three squares upwards.", "The map is cut to 140 by 140 squares, so a large area gets larger squares."],
    sources: [["ITU-R P.526", "https://www.itu.int/rec/R-REC-P.526/en", "loss over a terrain edge"], ["3GPP TR 38.901", "https://www.3gpp.org/dynareport/38901.htm", "urban macro path loss above 2 GHz"], ["3GPP TR 36.814", "https://www.3gpp.org/dynareport/36814.htm", "sector antenna when no pattern file is loaded"], "Okumura-Hata and COST-231 Hata models: path loss up to 2 GHz"],
    sample, run, render,
    facts: (r) => { const b = r.bands[0], c = r.cal[b], g = r.gaps[b] || []; return { cells: r.cells.length, squares: r.sq.length, azimuth_to_check: r.azFlags.map((x) => x.c.cell).sort().join(" "), points: c ? c.n : 0, error_before_db: c ? c.rmse0 : "", error_after_db: c ? c.sd : "", bias_db: c ? -c.mean0 : "", gaps: g.length, largest_gap_km2: g[0] ? g[0].area : 0, largest_gap_core_km2: g[0] ? g[0].core : 0, largest_gap_users: g[0] ? g[0].users : 0, squares_at_good_level: r.maps[b].filter((x) => x.cal >= r.cls[0]).length }; },
    verdict: (r) => {
      const b = r.bands[0], c = r.cal[b], g = r.gaps[b] || [], z = r.azFlags;
      return `${g.length ? `<b>${g.length} coverage gap${nS(g.length)}</b> below ${TK.fmt(r.gapAt)} dBm on ${b}. ${g.length === 1 ? "It" : "The first"} covers <b>${TK.fmt(g[0].area, 2)} km²</b>${Number.isFinite(g[0].users) ? ` and ${TK.fmt(g[0].users)} users` : ""}${g[0].real ? ", and its core stays weak even if the model is one error margin too low" : ", but it is within the model's error, so drive it before you act"}` : `No gap below ${TK.fmt(r.gapAt)} dBm inside the ${b} footprint`}. ${c ? `On ${TK.fmt(c.n)} drive-test points the error is ${TK.fmt(c.sd, 1)} dB after tuning, ${TK.fmt(c.rmse0, 1)} dB before` : "Without a drive test on this band the map is only indicative"}.${z.length ? ` Check the azimuth of ${z.slice(0, 3).map((x) => x.c.cell).join(", ")} first.` : ""}`;
    },
    deliver: [
      { name: "Coverage_Band", fmt: ["png", "kml"], desc: "The map of the first band as a picture, or in layers for Google Earth with the gaps marked.", make: async (res, f) => (f === "kml" ? { filename: TK.fileName(`Coverage_${res.bands[0]}`, "kml"), data: kml(res, res.bands[0]) } : { filename: TK.fileName(`Coverage_${res.bands[0]}`, "png"), data: (await TK.svgRaster(mapSvg(res, res.bands[0]), "png", 2)).bytes }) },
      { name: "Gap_List", fmt: ["xlsx"], desc: "Every gap with its area, users, centre, nearest sites and whether it is real or marginal.", make: async (res) => TK.xlsx.write([{ name: "Gaps", headers: ["Rank", "Band", "Area (km²)", "Core below by one error margin (km²)", "Verdict", "Users", "Mean RSRP (dBm)", "Worst RSRP (dBm)", "Mean below the level (%)", "Centre latitude", "Centre longitude", "Nearest sites (km)", "Clutter"], rows: res.bands.flatMap((b) => (res.gaps[b] || []).map((g, i) => [i + 1, b, Math.round(g.area * 100) / 100, Math.round(g.core * 100) / 100, g.real ? "real gap" : "marginal: drive-test it", Number.isFinite(g.users) ? Math.round(g.users) : "", Math.round(g.mean * 10) / 10, Math.round(g.worst * 10) / 10, Math.round(100 * g.pReal), Math.round(g.la * 1e5) / 1e5, Math.round(g.lo * 1e5) / 1e5, g.near.map((x) => `${x.s} (${TK.fmt(x.d, 1)})`).join(", "), g.cls.join(", ")])) }, { name: "Settings", headers: ["Setting", "Value"], rows: [["Gap below", `${res.gapAt} dBm`], ["RSRP classes", res.cls.join(", ")], ["Square", `${TK.fmt(res.step, 0)} m`], ["Footprint", "inside the hull of the sites"], ["Model error", res.bands.map((b) => (res.cal[b] ? `${b}: error ${TK.fmt(res.cal[b].sd, 1)} dB after tuning` : `${b}: uncalibrated`)).join("; ")]] }], { title: "Gap list" }) },
      { name: "Calibration_Report", fmt: ["pdf"], desc: "Error before and after tuning, the clutter offsets and the method, band by band.", make: async (res) => calReport(res) },
    ],
    money: { terms: [{ id: "a", label: "Sites placed right" }, { id: "b", label: "Cost of a misplaced site" }, { id: "c", label: "Drive tests avoided" }, { id: "d", label: "Cost per drive test" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per rollout", note: "Count the sites you would have placed elsewhere without the map; the costs are your own." },
    tech: ["When there is budget for one site and several places ask for it", "To see which azimuth in the database cannot be right", "To plan the route of the next drive test through the doubtful squares", "Before a licence coverage report, to know the weak squares in advance"],
  });
})();
