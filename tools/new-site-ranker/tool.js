
/* RF-05 New Site Ranker */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  const KIND = { gap: { t: "COVERAGE GAP", c: "var(--red)" }, traffic: { t: "TRAFFIC", c: "var(--navy)" }, compl: { t: "COMPLAINTS", c: "var(--purple)" }, none: { t: "NO EVIDENCE", c: "var(--muted)" } };

  /* ---------- sample: a gap layer, traffic per cell, complaints and 12 candidates; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(505), lat0 = -1.948, lon0 = 30.062, P = TK.geo.proj(lat0, lon0);
    const sites = TK.geo.sampleSites(lat0, lon0, 25, 31).filter((s, i) => i !== 4 && i !== 9);   // two sites never built, south-east
    const cells = []; sites.forEach((s) => [0, 120, 240].forEach((a, k) => cells.push({ cell: `L${s.id.slice(1)}${k + 1}`, site: s.id, lat: s.lat, lon: s.lon, az: (a + 20 + Math.round((rnd() - 0.5) * 20) + 360) % 360, h: s.h, tilt: 4, freq: 806, env: "urban", power: 18.2, gain: 15.9 })));
    // places in the story
    const MARKET = P.ll(-1000, 300), ESTATE = P.ll(2500, -2500), HOSP = P.ll(1300, 900), TERM = P.ll(-2200, -900), VILLAGE = P.ll(-3300, 1500);
    const gap = ["lat,lon,rsrp_dbm"]; const step = 150; const xy = sites.map((s) => P.xy(s.lat, s.lon)); const bx = [Math.min(...xy.map((p) => p[0])) - 900, Math.max(...xy.map((p) => p[0])) + 900], by = [Math.min(...xy.map((p) => p[1])) - 900, Math.max(...xy.map((p) => p[1])) + 900];
    for (let y = by[0]; y <= by[1]; y += step) for (let x = bx[0]; x <= bx[1]; x += step) { const [la, lo] = P.ll(x, y); let best = -200; for (const c of cells) { if (TK.haversine(c.lat, c.lon, la, lo) > 6) continue; best = Math.max(best, TK.geo.rx(c, la, lo, { hm: 1.5 })); } if (TK.haversine(la, lo, VILLAGE[0], VILLAGE[1]) < 0.6) best -= 12; best += 3 * Math.sin(x / 410) * Math.cos(y / 380) - 9; /* indoor level: 9 dB of walls */ gap.push(`${la.toFixed(6)},${lo.toFixed(6)},${best.toFixed(1)}`); }
    // traffic: busy-hour volume and PRB use per cell; the market's cells are full
    const near = (c, p, r) => TK.haversine(c.lat, c.lon, p[0], p[1]) < r;
    const tr = ["cell,site,lat,lon,azimuth,dl_volume_gb_bh,prb_util_bh_pct"];
    cells.forEach((c) => { const m = near(c, MARKET, 1.1), t = near(c, TERM, 0.9); const util = m ? 88 + rnd() * 8 : t ? 74 + rnd() * 8 : 35 + rnd() * 30; const vol = (util / 100) * (m ? 34 : 22) * (0.8 + 0.4 * rnd()); tr.push(`${c.cell},${c.site},${c.lat},${c.lon},${c.az},${vol.toFixed(1)},${util.toFixed(1)}`); });
    // complaints, masked; some repeat the same customer, some carry only a cell
    const cp = ["ticket,opened,customer,category,lat,lon,cell"]; let tk = 50100;
    const add = (p, n, cat, spread) => { for (let i = 0; i < n; i++) { const cu = `CUS-${(TK.hash32("c" + Math.floor(rnd() * 900) + cat) >>> 0).toString(16).slice(0, 6)}`; const la = p[0] + (rnd() - 0.5) * spread, lo = p[1] + (rnd() - 0.5) * spread; const d = new Date(Date.UTC(2026, 8, 1 + Math.floor(rnd() * 40), 8 + Math.floor(rnd() * 12))).toISOString(); const noLoc = rnd() < 0.12; const c = cells.slice().sort((a, b) => TK.haversine(a.lat, a.lon, la, lo) - TK.haversine(b.lat, b.lon, la, lo))[0]; cp.push(`T${tk++},${d},${cu},${cat},${noLoc ? "" : la.toFixed(5)},${noLoc ? "" : lo.toFixed(5)},${c.cell}`); if (rnd() < 0.25) cp.push(`T${tk++},${d},${cu},${cat},${noLoc ? "" : la.toFixed(5)},${noLoc ? "" : lo.toFixed(5)},${c.cell}`); } };
    add(HOSP, 46, "Dropped calls", 0.006); add(ESTATE, 14, "No coverage", 0.01); add(MARKET, 12, "Slow data", 0.006); add(VILLAGE, 6, "No coverage", 0.006); add(TERM, 7, "Slow data", 0.006);
    for (let i = 0; i < 40; i++) add(P.ll(-600 + (rnd() - 0.5) * 6500, -700 + (rnd() - 0.5) * 5500), 1, ["Slow data", "Dropped calls", "No coverage"][i % 3], 0.002);
    const cand = ["candidate,area,type,lat,lon"]; const at = (p, dx, dy) => { const [x, y] = P.xy(p[0], p[1]); const q = P.ll(x + dx, y + dy); return `${q[0].toFixed(6)},${q[1].toFixed(6)}`; };
    [["K-07", "market district", "small cell", MARKET, 60, -40], ["R-12", "new housing estate", "macro", ESTATE, -150, 120], ["S-03", "hospital area", "small cell", HOSP, 40, 30], ["K-11", "bus terminal", "small cell", TERM, -50, 60], ["R-02", "hillside village", "macro", VILLAGE, 80, -60], ["K-04", "stadium road", "small cell", P.ll(300, -1600), 0, 0], ["R-09", "industrial park", "macro", P.ll(2800, 600), 0, 0], ["S-15", "university", "small cell", P.ll(-2600, 1200), 0, 0], ["R-21", "ring road north", "macro", P.ll(-600, 2300), 0, 0], ["K-13", "old town square", "small cell", P.ll(300, -300), 0, 0], ["R-14", "estate edge", "macro", P.ll(1500, -3300), 0, 0], ["S-08", "market east", "small cell", P.ll(-200, 700), 0, 0]].forEach(([id, a, t, p, dx, dy]) => cand.push(`${id},${a},${t},${at(p, dx, dy)}`));
    return { gap: [{ name: "predicted_indoor_rsrp_b20_150m.csv", data: gap.join("\n") }], traffic: [{ name: "busy_hour_traffic_per_cell.csv", data: tr.join("\n") }], compl: [{ name: "care_complaints_masked_q3.csv", data: cp.join("\n") }], cand: [{ name: "candidate_sites_q4.csv", data: cand.join("\n") }] };
  }

  /* ---------- readers ---------- */
  async function readGap(ctx, files, level) {
    const sqs = [];
    for (const f of files) {
      if (f.kind === "kml" || /\.kml$/i.test(f.name)) {   // polygons: names or styles that say gap, weak or below
        const t = f.text(); const re = /<Placemark>([\s\S]*?)<\/Placemark>/g; let m; let n = 0;
        while ((m = re.exec(t))) { const b = m[1]; const name = (/<name>([\s\S]*?)<\/name>/.exec(b) || [])[1] || ""; if (!/gap|weak|below|no coverage/i.test(name)) continue; const co = (/<coordinates>([\s\S]*?)<\/coordinates>/.exec(b) || [])[1]; if (!co) continue; const pts = co.trim().split(/\s+/).map((x) => x.split(",").map(Number)).filter((x) => x.length >= 2); if (pts.length < 3) continue; const lo = TK.mean(pts.map((p) => p[0])), la = TK.mean(pts.map((p) => p[1])); const w = Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])), h = Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1])); sqs.push({ la, lo, km2: Math.abs(w * 111.32 * Math.cos((la * Math.PI) / 180) * h * 110.57), src: "KML" }); n++; }
        ctx.log(`${f.name}: ${n} gap polygon${nS(n)}`); continue;
      }
      const tb = await f.table(); const la = tb.idx([/^(lat|latitude|centre[ _]?lat(itude)?|center[ _]?lat(itude)?)$/i, /lat/i]), lo = tb.idx([/^(lon|lng|long|longitude|centre[ _]?lon(gitude)?|center[ _]?lon(gitude)?)$/i, /lon/i]), vi = tb.idx([/^(rsrp|rsrp[ _]?dbm|predicted[ _]?rsrp|signal|level|value|median[ _]?rsrp)/i, /rsrp/i]), ai = tb.idx([/^area[ _]?\(?km/i, /km²|km2/i]), gi = tb.idx([/^(gap|is[ _]?gap|weak|flag)$/i]), ui = tb.idx([/^users$/i]);
      if (la < 0 || lo < 0) { ctx.log(`${f.name}: needs latitude and longitude`, "e"); continue; }
      // a regular grid: square size from the spacing of the points
      const pts = tb.rows.map((r) => ({ la: TK.num(r[la]), lo: TK.num(r[lo]), v: vi >= 0 ? TK.num(r[vi]) : NaN, g: gi >= 0 ? /^(1|y|yes|true|gap)/i.test(String(r[gi])) : false, a: ai >= 0 ? TK.num(r[ai]) : NaN, u: ui >= 0 ? TK.num(r[ui]) : NaN })).filter((p) => Number.isFinite(p.la) && Number.isFinite(p.lo));
      const lats = TK.uniq(pts.slice(0, 4000).map((p) => Math.round(p.la * 1e5))).sort((a, b) => a - b); const dl = TK.median(lats.slice(1).map((x, i) => x - lats[i])) / 1e5; const sideKm = Number.isFinite(dl) && dl > 0 ? dl * 110.57 : 0.15;
      let n = 0; pts.forEach((p) => { const isGap = p.g || (Number.isFinite(p.v) && p.v < level) || Number.isFinite(p.a); if (!isGap) return; sqs.push({ la: p.la, lo: p.lo, km2: Number.isFinite(p.a) ? p.a : sideKm * sideKm, users: p.u, v: p.v, src: f.name }); n++; });
      ctx.log(`${f.name}: ${n} gap square${nS(n)} of about ${TK.fmt(sideKm * 1000, 0)} m${vi >= 0 ? ` below ${level} dBm` : ""}`);
    }
    return sqs;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const level = Number.isFinite(o.gap2) ? o.gap2 : -110, full = o.full > 0 ? o.full : 80;
    const W = String(o.w || "40/40/20").split(/[\/,;\s]+/).map(Number).filter(Number.isFinite); const wg = W[0] || 0, wt = W[1] || 0, wc = W[2] || 0, ws = wg + wt + wc || 1;
    if (!(F.cand || []).length) ctx.fail("The candidate list is needed: only candidates you name are ranked.", [{ what: "Candidates", how: "Spreadsheet from the planning team: candidate id, latitude, longitude, type (macro or small cell)." }]);
    ctx.step(0, "run");
    const cands = []; for (const f of F.cand) { const tb = await f.table(); const ii = tb.idx([/^(candidate|id|name|site|candidate[ _]?id)$/i, /cand|id/i]), ai = tb.idx([/^(area|place|description|label)$/i]), ti = tb.idx([/^(type|kind|class|category)$/i]), la = tb.idx([/^(lat|latitude)$/i, /lat/i]), lo = tb.idx([/^(lon|lng|long|longitude)$/i, /lon/i]), ri = tb.idx([/^(radius|reach|radius[ _]?(m|km))$/i]); tb.rows.forEach((r) => { const c = { id: String(r[ii] || "").trim(), area: ai >= 0 ? String(r[ai] || "").trim() : "", type: ti >= 0 ? String(r[ti] || "").trim() : "", lat: TK.num(r[la]), lon: TK.num(r[lo]) }; c.small = /small|micro|pico|indoor/i.test(c.type); const rr = ri >= 0 ? TK.num(r[ri]) : NaN; c.R = Number.isFinite(rr) ? (rr > 50 ? rr / 1000 : rr) : c.small ? 0.35 : 1.2; if (c.id && Number.isFinite(c.lat) && Number.isFinite(c.lon)) cands.push(c); else if (c.id) ctx.log(`${c.id}: no coordinates, left out`, "w"); }); }
    if (!cands.length) ctx.fail("No candidate has coordinates.", [{ what: "Candidates with coordinates", how: "Latitude and longitude per candidate." }]);
    const gaps = await readGap(ctx, F.gap || [], level);
    const cellsT = []; for (const f of F.traffic || []) { const tb = await f.table(); const c = TK.geo.cellCols(tb); const vi = tb.idx([/^(dl[ _]?volume|volume|traffic|erlang|gb|data[ _]?volume)/i, /volume|traffic|erl/i]), ui = tb.idx([/^(prb[ _]?util|prb[ _]?use|utili[sz]ation|load)/i, /prb|util|load/i]); if (c.lat < 0 || c.lon < 0) { ctx.log(`${f.name}: needs cell coordinates; add latitude and longitude per cell`, "e"); continue; } tb.rows.forEach((r) => { const x = { cell: String(r[c.cell]), lat: TK.num(r[c.lat]), lon: TK.num(r[c.lon]), az: TK.num(r[c.az]), vol: vi >= 0 ? TK.num(r[vi]) : NaN, util: ui >= 0 ? TK.num(r[ui]) : NaN }; if (Number.isFinite(x.lat) && Number.isFinite(x.lon)) cellsT.push(x); }); }
    // a cell's traffic sits in its service area, about 400 m out along its azimuth, not on the mast
    // each cell's load above the full level is spread over its sector, out to 900 m, as 48 points
    cellsT.forEach((x) => { const over = Number.isFinite(x.util) ? Math.max(0, (x.util - full) / (100 - full)) : 0, load = (Number.isFinite(x.vol) ? x.vol : 0) * over; x.load = load; x.pts = []; for (let i = 0; i < 48; i++) { const a = (((Number.isFinite(x.az) ? x.az : 0) + (((i % 8) / 7) - 0.5) * (Number.isFinite(x.az) ? 120 : 360)) * Math.PI) / 180, r = 0.12 + 0.78 * Math.sqrt((Math.floor(i / 8) + 0.5) / 6); x.pts.push({ lat: x.lat + (r / 110.574) * Math.cos(a), lon: x.lon + (r / (111.32 * Math.cos((x.lat * Math.PI) / 180))) * Math.sin(a), w: load / 48 }); } });
    ctx.step(0, "ok", `${cands.length} candidates; ${TK.fmt(gaps.length)} gap square${nS(TK.fmt(gaps.length))}; ${cellsT.length} cells with traffic, ${cellsT.filter((x) => x.load > 0).length} above ${full} % PRB, their extra load spread over their sectors`);
    // step 1: masking verified on the complaints
    ctx.step(1, "run");
    const comps = []; let clear = 0, cellOnly = 0, nowhere = 0;
    for (const f of F.compl || []) {
      const tb = await f.table(); tb.headers.forEach((h, k) => { if (!(TK.mask.idColumn(h) || /customer|account|caller|contact/i.test(h))) return; tb.rows.forEach((r) => { if (/^\+?\d{9,17}$/.test(String(r[k] || "").trim())) clear++; }); });
      if (clear) ctx.fail("Identities in clear in the complaints: the file is rejected before it is read.", [{ what: "Complaints masked at source", how: "Replace customer numbers with tokens in the care or ITSM export (ServiceNow, Remedy or similar); keep category, time and location." }]);
      const ii = tb.idx([/^(ticket|ticket[ _]?(id|no|number)|id|case|incident)$/i, /ticket|case|incident/i]), ti = tb.idx([/^(opened|created|time|date|opened[ _]?at|created[ _]?at)$/i, /open|creat|date|time/i]), ci = tb.idx([/^(customer|customer[ _]?(id|token)|subscriber|account|caller)$/i, /customer|subscriber|account/i]), ki = tb.idx([/^(category|type|reason|subcategory|issue)$/i]), la = tb.idx([/^(lat|latitude)$/i, /lat/i]), lo = tb.idx([/^(lon|lng|long|longitude)$/i, /lon/i]), cl = tb.idx([/^(cell|serving[ _]?cell|cell[ _]?id|site)$/i]);
      tb.rows.forEach((r) => { const p = { id: ii >= 0 ? String(r[ii]) : "", t: ti >= 0 ? TK.parseTime(r[ti]) : NaN, cu: ci >= 0 ? String(r[ci] || "") : "", cat: ki >= 0 ? String(r[ki] || "") : "", lat: la >= 0 ? TK.num(r[la]) : NaN, lon: lo >= 0 ? TK.num(r[lo]) : NaN, cell: cl >= 0 ? String(r[cl] || "").trim() : "" }; if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) { const c = cellsT.find((x) => x.cell === p.cell); if (c) { const a = Number.isFinite(c.az) ? c.az : 0; p.lat = c.lat + (0.4 / 110.57) * Math.cos((a * Math.PI) / 180); p.lon = c.lon + (0.4 / (111.32 * Math.cos((c.lat * Math.PI) / 180))) * Math.sin((a * Math.PI) / 180); p.byCell = true; cellOnly++; } else { nowhere++; return; } } comps.push(p); });
    }
    ctx.step(1, (F.compl || []).length ? "ok" : "skip", (F.compl || []).length ? `${comps.length} complaint${nS(comps.length)}: customers are tokens, no number in clear${cellOnly ? `; ${cellOnly} without a location counted at their cell` : ""}${nowhere ? `; ${nowhere} with neither a location nor a known cell left out` : ""}` : "no complaints file");
    // step 2: mapped to areas: each candidate's reach
    ctx.step(2, "run");
    const d = (a, b) => TK.haversine(a.lat, a.lon, b.la !== undefined ? b.la : b.lat, b.lo !== undefined ? b.lo : b.lon);
    ctx.step(2, "ok", `reach: ${TK.fmt(cands.filter((c) => !c.small)[0] ? cands.filter((c) => !c.small)[0].R : 1.2, 1)} km for a macro, ${TK.fmt((cands.filter((c) => c.small)[0] || { R: 0.35 }).R * 1000, 0)} m for a small cell; evidence weighted by distance inside it`);
    // step 3: duplicates removed: one complaint per customer, place and week
    ctx.step(3, "run");
    const seen = new Set(), uniq = []; comps.sort((a, b) => a.t - b.t).forEach((c) => { const k = `${c.cu}|${Math.round(c.lat * 900)}|${Math.round(c.lon * 900)}|${Number.isFinite(c.t) ? Math.floor(c.t / (7 * 86400000)) : 0}`; if (c.cu && seen.has(k)) return; seen.add(k); uniq.push(c); });
    ctx.step(3, "ok", `${comps.length - uniq.length} repeat complaint${nS(comps.length - uniq.length)} from the same customer and place merged; ${uniq.length} kept`);
    // step 4: weights applied
    ctx.step(4, "run");
    const evidence = (c, used) => {
      const w = (x) => Math.max(0, 1 - d(c, x) / c.R);
      const g = gaps.reduce((a, s) => (used && used.g.has(s) ? a : a + (d(c, s) < c.R ? s.km2 * w(s) : 0)), 0);
      const gU = gaps.reduce((a, s) => (used && used.g.has(s) ? a : a + (d(c, s) < c.R && Number.isFinite(s.users) ? s.users * w(s) : 0)), 0);
      const t = cellsT.reduce((a, x) => (!x.load ? a : a + x.pts.reduce((b, q) => (used && used.t.has(q) ? b : b + (d(c, q) < c.R ? q.w * w(q) : 0)), 0)), 0);   // load that needs a new site: what sits above your full level, inside the candidate's reach
      const k = uniq.reduce((a, x) => (used && used.c.has(x) ? a : a + (d(c, x) < c.R ? w(x) : 0)), 0);
      return { g, gU, t, k };
    };
    cands.forEach((c) => (c.ev = evidence(c)));
    const mx = { g: Math.max(...cands.map((c) => c.ev.g), 1e-9), t: Math.max(...cands.map((c) => c.ev.t), 1e-9), k: Math.max(...cands.map((c) => c.ev.k), 1e-9) };
    const score = (ev) => { const s = { g: (100 * ev.g) / mx.g, t: (100 * ev.t) / mx.t, k: (100 * ev.k) / mx.k }; const part = { gap: (wg * s.g) / ws, traffic: (wt * s.t) / ws, compl: (wc * s.k) / ws }; return { s, part, total: part.gap + part.traffic + part.compl }; };
    cands.forEach((c) => { Object.assign(c, score(c.ev)); c.main = c.total < 0.05 ? "none" : Object.keys(c.part).sort((a, b) => c.part[b] - c.part[a])[0]; });
    cands.sort((a, b) => b.total - a.total);
    // investment order: once a site is built, the evidence it covers is not counted again
    const used = { g: new Set(), t: new Set(), c: new Set() }, order = []; const pool = cands.slice();
    while (pool.length) { pool.forEach((c) => (c.after = score(evidence(c, used)).total)); pool.sort((a, b) => b.after - a.after); const top = pool.shift(); order.push({ c: top, after: top.after }); gaps.forEach((s) => { if (d(top, s) < top.R) used.g.add(s); }); cellsT.forEach((x) => x.pts.forEach((q) => { if (d(top, q) < top.R) used.t.add(q); })); uniq.forEach((x) => { if (d(top, x) < top.R) used.c.add(x); }); }
    order.forEach((x, i) => (x.c.order = i + 1));
    ctx.step(4, "ok", `weights gap ${wg}, traffic ${wt}, complaints ${wc}; top: ${cands.slice(0, 3).map((c) => `${c.id} ${TK.fmt(c.total, 0)}`).join(", ")}`);
    // step 5: scores explained
    ctx.step(5, "ok", `every score splits into its gap, traffic and complaint shares; ${order.filter((x, i) => x.c !== cands[i]).length ? `the building order differs from the raw ranking for ${order.filter((x, i) => x.c !== cands[i]).length} candidate${nS(order.filter((x, i) => x.c !== cands[i]).length)}, where reaches overlap` : "no overlap changes the order"}`);
    return { cands, order, gaps, cellsT, uniq, nowhere, noUse: cellsT.length > 0 && !cellsT.some((x) => Number.isFinite(x.util) && Number.isFinite(x.vol)), w: [wg, wt, wc], level, full, cellOnly, merged: comps.length - uniq.length };
  }

  /* ---------- visuals ---------- */
  function rankSvg(res) { return TK.viz.bars(res.cands.slice(0, 10).map((c) => ({ label: c.id, sub: c.area || c.type, value: c.total, text: TK.fmt(c.total, 0), color: KIND[c.main].c, tag: KIND[c.main].t, tagColor: KIND[c.main].c })), { lw: 220, vw: 60, tagw: 140, max: 100 }); }
  function breakdownSvg(res) {
    const cs = res.cands.slice(0, 10), w = 760, rh = 38, L = 200, T = 30, h = T + cs.length * rh + 30; const X = (v) => L + ((w - L - 70) * v) / 100;
    let s = ""; let lx = L; [["gap", "Coverage gap"], ["traffic", "Traffic"], ["compl", "Complaints"]].forEach(([k, t]) => { s += `<rect x="${lx}" y="6" width="12" height="12" rx="3" fill="${KIND[k].c}"/><text x="${lx + 17}" y="16" class="vs">${t} (weight ${res.w[["gap", "traffic", "compl"].indexOf(k)]})</text>`; lx += t.length * 6.6 + 110; });
    cs.forEach((c, i) => { const y = T + i * rh; let x = L; s += `<text x="0" y="${y + 21}" class="vl">${TK.esc(c.id)}</text><text x="56" y="${y + 21}" class="vs">${TK.esc(TK.viz.fit(c.area || "", 12, false, L - 62))}</text>`; ["gap", "traffic", "compl"].forEach((k) => { const v = c.part[k]; if (v > 0.2) { s += `<rect x="${x}" y="${y + 8}" width="${Math.max(1, X(v) - L)}" height="20" fill="${KIND[k].c}" opacity="0.9"/>`; if (X(v) - L > 26) s += `<text x="${x + (X(v) - L) / 2}" y="${y + 22}" text-anchor="middle" class="vb">${TK.fmt(v, 0)}</text>`; x += X(v) - L; } }); s += `<text x="${x + 8}" y="${y + 22}" class="vv">${TK.fmt(c.total, 0)}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  const halo = (svg) => svg.replace(/<text (?=[^>]*class="v[ls]")/g, '<text paint-order="stroke" stroke="var(--mapbg)" stroke-width="4" stroke-linejoin="round" ');
  function mapSvg(res, h) {
    const cellsG = res.gaps.slice(0, 4000).map((g) => ({ lat: g.la, lon: g.lo, km: Math.sqrt(g.km2) / 2, color: "var(--red)", op: 0.35 }));
    const sites = Array.from(TK.groupBy(res.cellsT, (c) => `${c.lat.toFixed(5)},${c.lon.toFixed(5)}`)).map(([, cs]) => ({ lat: cs[0].lat, lon: cs[0].lon, r: 3, color: "var(--muted)", sectors: cs.filter((c) => Number.isFinite(c.az)).map((c) => ({ az: c.az, bw: 50, r: 10, color: Number.isFinite(c.util) && c.util >= res.full ? "var(--navy)" : "var(--muted)", op: Number.isFinite(c.util) && c.util >= res.full ? 0.95 : 0.45 })) }));
    const points = res.uniq.map((c) => ({ lat: c.lat, lon: c.lon, r: 2.2, color: "var(--purple)", op: 0.85 })).concat(res.order.slice(0, 10).map((x) => ({ lat: x.c.lat, lon: x.c.lon, r: 9, color: KIND[x.c.main].c, op: 0.95 })));
    const labels = res.order.slice(0, 10).map((x, i) => ({ lat: x.c.lat, lon: x.c.lon, text: `${i + 1}. ${x.c.id}`, anchor: "start", dx: 12, dy: 4, color: "var(--ink)" }));
    return halo(TK.viz.map({ cells: cellsG, sites, points, labels, h: h || 520, legend: [{ label: "gap", color: "var(--red)" }, { label: `cell over ${res.full} % PRB`, color: "var(--navy)" }, { label: "complaint", color: "var(--purple)" }, { label: "large dot: candidate, numbered in building order", color: "var(--ink)" }] }));
  }

  function render(res, el) {
    const c0 = res.cands[0];
    el.append(TK.ui.tiles([
      { k: "Top candidate", v: c0.id, d: `${c0.area ? c0.area + ", " : ""}${TK.fmt(c0.total, 0)} points, mostly ${KIND[c0.main].t.toLowerCase()}`, state: "good" },
      { k: "Candidates ranked", v: String(res.cands.length), d: `gap ${res.w[0]}, traffic ${res.w[1]}, complaints ${res.w[2]}`, state: "info" },
      { k: "Complaints counted", v: String(res.uniq.length), d: `${res.merged} repeats merged${res.cellOnly ? `, ${res.cellOnly} placed at their cell` : ""}`, state: "info" },
      { k: "Gap area mapped", v: `${TK.fmt(TK.sum(res.gaps.map((g) => g.km2)), 1)} km²`, d: `below ${res.level} dBm`, state: res.gaps.length ? "warn" : "good" },
    ]));
    if (res.noUse) el.append(TK.ui.findings([{ t: "The traffic file has no usable volume and PRB use, so traffic counts for nothing here.", x: "Add the busy-hour volume and the busy-hour PRB use per cell.", tone: "amber" }]));
    const rs = rankSvg(res); el.appendChild(TK.ui.card("New-site candidates, ranked", rs, { svg: rs, png: "Candidate_Ranking", src: "score 0 to 100 · tag: the input that weighs most", note: res.cands.slice(0, 3).filter((c) => c.main !== "none").map((c) => `${c.id} (${c.area}): ${c.main === "traffic" ? `${TK.fmt(c.ev.t, 1)} of busy-hour load above the full level within reach, in the unit of your traffic file` : c.main === "gap" ? `${TK.fmt(c.ev.g, 2)} km² of gap within reach` : `${TK.fmt(c.ev.k, 1)} weighted complaints within reach`}`).join("; ") + "." }));
    const bs = breakdownSvg(res); el.appendChild(TK.ui.card("What drives each score", bs, { svg: bs, png: "Score_Breakdown", src: "each bar splits into its three inputs, at your weights" }));
    const ms = mapSvg(res); el.appendChild(TK.ui.card("The top ten on the map, in building order", ms, { svg: ms, png: "Top10_Map", src: "order: evidence already covered by a better candidate is not counted twice" }));
    el.appendChild(TK.ui.card("Every candidate, with its evidence", TK.ui.table(["Rank", "Candidate", "Area", "Type", "Score", "Gap (km²)", "Traffic", "Complaints", "Main reason", "Building order"], res.cands.map((c, i) => [i + 1, c.id, c.area, c.type, TK.fmt(c.total, 0), TK.fmt(c.ev.g, 2), TK.fmt(c.ev.t, 1), TK.fmt(c.ev.k, 1), KIND[c.main].t.toLowerCase(), c.order]))));
  }

  TK.tool({
    code: "RF-05", name: "New Site Ranker", cat: "RF Planning & Coverage",
    value: "Ranks your candidate sites by the coverage gap each would close, the load it would take off full cells and the complaints around it, and shows what each score is made of.",
    who: "For planning teams that have more candidates than budget.",
    intro: "Load the gap layer and the candidate list; traffic and complaints are optional. The weights are yours. The building order counts each gap, each full cell and each complaint once, so two neighbours cannot both win on the same evidence.",
    inputs: [
      { id: "gap", name: "Coverage gap layer", get: "a coverage prediction, a user coverage map or your planning tool", fmt: "A grid with latitude, longitude and RSRP, a gap list with areas in km², or a KML file whose shapes are named gap or weak", accept: ".csv,.xlsx,.txt,.kml" },
      { id: "traffic", name: "Traffic per area", get: "performance export of your management system (ENM, U2020/MAE, NetAct, UME)", fmt: "CSV or Excel, one row per cell: cell, latitude, longitude, azimuth, busy-hour volume, busy-hour PRB use", accept: ".csv,.xlsx,.txt" , optional: true },
      { id: "compl", name: "Complaints with location", get: "customer care or ticket export", fmt: "CSV or Excel: ticket, opened, masked customer, category, latitude and longitude or the cell", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "cand", name: "Candidates", get: "your planning team", fmt: "CSV or Excel: candidate, area, type (macro or small cell), latitude, longitude, and radius if you know it", accept: ".csv,.xlsx,.txt" },
      { id: "w", name: "Weights", get: "your planning policy", fmt: "Gap / traffic / complaints.", field: { type: "text", value: "40 / 40 / 20", sample: true } },
      { id: "gap2", name: "Gap below", get: "your coverage target", fmt: "RSRP under which a grid square counts as a gap.", field: { type: "number", value: -110, unit: "dBm", step: 1, sample: true } },
      { id: "full", name: "Cell counted as full", get: "your capacity policy", fmt: "Busy-hour PRB use from which a cell needs relief.", field: { type: "number", value: 80, unit: "%", step: 1, min: 10, sample: true } },
    ],
    steps: ["Integrity check", "Masking verified", "Mapped to areas", "Duplicates removed", "Weights applied", "Scores explained"],
    miss: "A complaint without a location is counted at its cell, and left out if the cell is unknown too. Without traffic or complaints the ranking uses what is there.",
    limits: ["Reach is a circle: 1.2 km for a macro site and 350 m for a small cell unless your list gives a radius. Hills and rent are not in the score.", "A score compares the candidates in this list with each other. The best of a weak list still gets a high number.", "The load of a full cell is spread evenly over its sector out to 900 m, because the files do not say where in the sector it sits."],
    sample, run, render,
    facts: (r) => ({ ranking: r.cands.slice(0, 5).map((c) => c.id).join(" "), building_order: r.order.slice(0, 5).map((x) => x.c.id).join(" "), top_score: r.cands[0].total, second_score: r.cands[1] ? r.cands[1].total : 0, top_gap_km2: r.cands[0].ev.g, top_complaints: r.cands[0].ev.k, gap_km2: TK.sum(r.gaps.map((g) => g.km2)), complaints_kept: r.uniq.length, complaints_merged: r.merged, placed_at_cell: r.cellOnly, full_cells: r.cellsT.filter((x) => x.load > 0).length, best_traffic: Math.max(...r.cands.map((c) => c.ev.t)) }),
    verdict: (r) => {
      const a = r.cands[0], b = r.cands[1], why = (c) => (c.main === "gap" ? `it closes ${TK.fmt(c.ev.g, 2)} km² of gap, weighted by distance` : c.main === "traffic" ? "it sits where the cells are fullest" : "most complaints lie around it"), nm = (c) => `<b>${c.id}</b>${c.area ? ` (${c.area})` : ""}`;
      if (a.main === "none") return `None of the ${r.cands.length} candidates has a gap, a full cell or a complaint within reach.`;
      const zero = r.cands.filter((c) => c.main === "none").length, mv = r.order.filter((x, i) => x.c !== r.cands[i]).length;
      return `Build ${nm(a)} first: ${TK.fmt(a.total, 0)} of 100 points, because ${why(a)}.${b && b.main !== "none" ? ` Next is ${nm(b)} with ${TK.fmt(b.total, 0)}: ${why(b)}.` : ""}${zero ? ` ${zero} of ${r.cands.length} candidates ${zero === 1 ? "has" : "have"} no evidence at all.` : mv ? ` Overlap with better candidates moves ${mv} others in the building order.` : ""}`;
    },
    deliver: [
      { name: "Candidate_Ranking", fmt: ["xlsx"], desc: "Every candidate with its score, the three parts of it, the evidence in reach and the building order.", make: async (res) => TK.xlsx.write([{ name: "Ranking", headers: ["Rank", "Candidate", "Area", "Type", "Latitude", "Longitude", "Reach (km)", "Score", "Gap points", "Traffic points", "Complaint points", "Gap within reach (km²)", "Load nearby", "Complaints within reach", "Main reason", "Building order", "Score after better candidates"], rows: res.cands.map((c, i) => [i + 1, c.id, c.area, c.type, c.lat, c.lon, c.R, Math.round(c.total * 10) / 10, Math.round(c.part.gap * 10) / 10, Math.round(c.part.traffic * 10) / 10, Math.round(c.part.compl * 10) / 10, Math.round(c.ev.g * 100) / 100, Math.round(c.ev.t * 10) / 10, Math.round(c.ev.k * 10) / 10, KIND[c.main].t.toLowerCase(), c.order, Math.round((res.order.find((x) => x.c === c).after) * 10) / 10]) }, { name: "Weights", headers: ["Input", "Weight"], rows: [["Coverage gap", res.w[0]], ["Traffic", res.w[1]], ["Complaints", res.w[2]], ["Gap below (dBm)", res.level], ["Full cell (% PRB)", res.full]] }], { title: "Candidate ranking" }) },
      { name: "Score_Breakdown", fmt: ["png"], desc: "The three parts of the ten best scores as one picture for the budget meeting.", make: async (res) => ({ filename: TK.fileName("Score_Breakdown", "png"), data: (await TK.svgRaster(breakdownSvg(res), "png", 2)).bytes }) },
      { name: "Top10_Map", fmt: ["png", "kml"], desc: "The ten best candidates in building order, as a picture or for Google Earth.", make: async (res, f) => (f === "kml" ? { filename: TK.fileName("Top10_Map", "kml"), data: TK.geo.kml("Top ten candidates", { styles: [{ id: "gap", color: "#C8322C" }, { id: "traffic", color: "#0E2A47" }, { id: "compl", color: "#6941C6" }], points: res.order.slice(0, 10).map((x, i) => ({ name: `${i + 1}. ${x.c.id}`, desc: `${x.c.area} · score ${TK.fmt(x.c.total, 0)} · ${KIND[x.c.main].t.toLowerCase()} · gap ${TK.fmt(x.c.ev.g, 2)} km², load ${TK.fmt(x.c.ev.t, 0)}, complaints ${TK.fmt(x.c.ev.k, 1)}`, lat: x.c.lat, lon: x.c.lon, style: x.c.main })) }) } : { filename: TK.fileName("Top10_Map", "png"), data: (await TK.svgRaster(mapSvg(res), "png", 2)).bytes }) },
    ],
    money: { terms: [{ id: "a", label: "Extra traffic captured" }, { id: "b", label: "Revenue per unit" }, { id: "c", label: "Site lifetime" }], ops: ["×", "×"], expr: "a*b*c", result: "Return per site", note: "The ranking shows the overload each site would relieve. How much of it turns into paid traffic is for you to estimate." },
    tech: ["When the budget covers three sites and the list has twelve", "To answer a district that asks why its site is not in this year's plan", "To see whether two neighbouring candidates would share the same traffic", "To rerun the choice when marketing or finance wants other weights"],
  });
})();
