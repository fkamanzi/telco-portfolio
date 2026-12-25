
/* RF-07 Drive Test Analyser */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  /* ---------- sample: cluster 3, ten sites, one 50-minute drive, one swapped pair; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(707), sites = TK.geo.sampleSites(-1.951, 30.059, 10, 37).map((s, i) => Object.assign(s, { id: String(31 + i) }));
    const plan = []; sites.forEach((s, i) => [0, 120, 240].forEach((a, k) => plan.push({ cell: `${s.id}${k + 1}`, site: s.id, lat: s.lat, lon: s.lon, az: (a + 10 + Math.round((rnd() - 0.5) * 20) + 360) % 360, h: s.h, tilt: 4, freq: 806, env: "urban", power: 18.2, gain: 15.9, pci: 3 * (20 + i) + k, earfcn: 6300 })));
    const live = plan.map((c) => Object.assign({}, c)); const L = (c) => live.find((x) => x.cell === c);
    const a2 = L("312").az; L("312").az = L("313").az; L("313").az = a2;   // feeders of sectors 2 and 3 crossed at site 31
    const shadow = (la, lo) => 3.5 * Math.sin(la * 2600 + 0.7) * Math.cos(lo * 2300 + 1.1) + 2.5 * Math.sin(la * 6100 - lo * 5200);
    const p2 = (n) => String(n).padStart(2, "0"); const rows = ["Time,Latitude,Longitude,EARFCN,Serving PCI,RSRP (dBm),RSRQ (dB),SINR (dB),DL Throughput (Mbps),Event"];
    // a route that loops through the cluster, passing site 31 on several sides
    const s31 = sites[0]; const way = [[s31.lat - 0.012, s31.lon - 0.014]]; sites.slice().sort((a, b) => a.lon - b.lon).forEach((s, i) => way.push([s.lat + (i % 2 ? 0.0035 : -0.0035), s.lon + 0.002])); way.push([s31.lat + 0.004, s31.lon - 0.003], [s31.lat - 0.0042, s31.lon + 0.0035], [s31.lat + 0.0036, s31.lon + 0.004], [s31.lat - 0.004, s31.lon - 0.004]);
    let t = Date.UTC(2026, 9, 8, 7, 30, 0), serv = null, low = 0, call = 0, inCall = false;
    for (let w = 1; w < way.length; w++) {
      const [la0, lo0] = way[w - 1], [la1, lo1] = way[w]; const dkm = TK.haversine(la0, lo0, la1, lo1); const n = Math.max(2, Math.round(dkm / 0.009));   // about 9 m per second
      for (let i = 0; i < n; i++) {
        const la = la0 + ((la1 - la0) * i) / n + (rnd() - 0.5) * 0.00006, lo = lo0 + ((lo1 - lo0) * i) / n + (rnd() - 0.5) * 0.00006; t += 1000;
        const xs = live.map((c) => ({ c, v: TK.geo.rx(c, la, lo, { hm: 1.5 }) + shadow(la, lo) + (rnd() - 0.5) * 3 })).sort((a, b) => b.v - a.v);
        const evRow = (e, pci) => rows.push(`${new Date(t).toISOString()},${la.toFixed(6)},${lo.toFixed(6)},6300,${pci},,,,,${e}`);
        if (!serv) serv = xs[0].c; const cur = xs.find((x) => x.c === serv) || xs[0];
        if (xs[0].c !== serv && xs[0].v > cur.v + 3) { evRow("Handover Attempt", serv.pci); const ok = cur.v > -118; serv = xs[0].c; evRow(ok ? "Handover Success" : "Handover Failure", serv.pci); }
        const S = xs.find((x) => x.c === serv) || xs[0]; const lin = (x) => Math.pow(10, x / 10); const I = xs.filter((x) => x !== S).slice(0, 8).reduce((a, x) => a + lin(x.v) * 0.35, 0), N = lin(-117);
        const sinr = 10 * Math.log10(lin(S.v) / (I + N)), rsrq = Math.max(-19.5, Math.min(-3, -10.8 - 10 * Math.log10(1 + (I + N) / lin(S.v)))), thp = Math.max(0.2, Math.min(150, 0.6 * 20 * Math.log2(1 + lin(sinr)) * (0.85 + 0.3 * rnd())));
        if (!inCall && (t - call) > 90000) { evRow("Call Attempt", S.c.pci); evRow(sinr > -6 ? "Call Setup" : "Call Setup Failure", S.c.pci); inCall = sinr > -6; call = t; }
        else if (inCall) { low = sinr < -6 ? low + 1 : 0; if (low >= 4) { evRow("Call Drop", S.c.pci); inCall = false; low = 0; } else if (t - call > 60000) { evRow("Call End", S.c.pci); inCall = false; } }
        rows.push(`${new Date(t).toISOString()},${la.toFixed(6)},${lo.toFixed(6)},6300,${S.c.pci},${S.v.toFixed(1)},${rsrq.toFixed(1)},${sinr.toFixed(1)},${thp.toFixed(1)},`);
      }
    }
    const pl = ["site,cell,lat,lon,azimuth,height,tilt,pci,earfcn"].concat(plan.map((c) => `${c.site},${c.cell},${c.lat},${c.lon},${c.az},${c.h},${c.tilt},${c.pci},${c.earfcn}`)).join("\n");
    const crit = ["KPI,Measure,Rule,Share of bins (%)", "Coverage,RSRP,>= -100,95", "Quality,SINR,>= 0,90", "Speed,DL throughput,>= 10,85", "Accessibility,Call setup success,>= 99,", "Retainability,Call drop rate,<= 1,", "Mobility,Handover success,>= 98,"].join("\n");
    const trp = new Uint8Array(4096); for (let i = 0; i < trp.length; i++) trp[i] = Math.floor(rnd() * 256); [0x54, 0x52, 0x50, 0x00].forEach((b, i) => (trp[i] = b));
    return { logs: [{ name: "cluster3_drive_2026-10-08_part1.csv", data: rows.join("\n") }, { name: "cluster3_drive_2026-10-08_part2.trp", data: trp }], plan: [{ name: "cluster3_sector_plan.csv", data: pl }], crit: [{ name: "cluster_acceptance_criteria.csv", data: crit }] };
  }

  /* ---------- reading ---------- */
  const NATIVE = [[/\.trp$/i, "TEMS native log", "TEMS Discovery: export the logfile as CSV (Time, Latitude, Longitude, EARFCN, Serving PCI, RSRP, RSRQ, SINR, PDSCH throughput, Event)"], [/\.nmf$/i, "Nemo native log", "Nemo Analyze or Outdoor: export to CSV with time, position, serving cell, RSRP, RSRQ, SINR, throughput and events"], [/\.(drm|dml)$/i, "XCAL native log", "XCAL-Solo or XCAP: export the drive to CSV with time, position, serving PCI, RSRP, RSRQ, SINR, throughput and events"]];
  const sha256 = async (bytes) => { try { const h = await crypto.subtle.digest("SHA-256", bytes); return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join(""); } catch (e) { return ""; } };

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const bin = o.bin >= 10 ? o.bin : 50, conf = o.conf >= 2 ? Math.round(o.conf) : 5;
    if (!(F.logs || []).length) ctx.fail("Drive-test logs are needed.", [{ what: "Drive-test logs", how: "CSV export from TEMS, Nemo or XCAL: time, latitude, longitude, EARFCN, serving PCI, RSRP, RSRQ, SINR, throughput, events." }]);
    ctx.step(0, "run");
    const files = F.logs; const pts = [], unread = [], archive = [];
    for (const f of files) {
      archive.push({ name: f.name, data: f.bytes, sha: await sha256(f.bytes) });
      const nat = NATIVE.find(([re]) => re.test(f.name)); if (nat || f.kind === "binary") { unread.push({ f: f.name, what: nat ? nat[1] : "binary file", how: nat ? nat[2] : "Export the drive from your tool as CSV with time, position, serving cell, RSRP, RSRQ, SINR, throughput and events" }); ctx.log(`${f.name}: ${nat ? nat[1] : "binary"}, not decoded here; ask for the CSV export`, "w"); continue; }
      const tb = await f.table(); const ix = (res) => tb.idx(res);
      const c = { t: ix([/^(time|timestamp|date[ _]?time|utc)$/i, /time/i]), la: ix([/^(lat|latitude)$/i, /lat/i]), lo: ix([/^(lon|lng|long|longitude)$/i, /lon/i]), ch: ix([/^(earfcn|arfcn|serving[ _]?earfcn|dl[ _]?earfcn|channel)$/i, /earfcn|arfcn/i]), pci: ix([/^(serving[ _]?pci|pci|serving[ _]?cell[ _]?pci|pcell[ _]?pci)$/i, /pci/i]), cell: ix([/^(serving[ _]?cell|cell[ _]?id|cell|eci)$/i]), rsrp: ix([/^(rsrp|serving[ _]?rsrp|rsrp[ _]?\(dbm\))$/i, /rsrp/i]), rsrq: ix([/^(rsrq|serving[ _]?rsrq|rsrq[ _]?\(db\))$/i, /rsrq/i]), sinr: ix([/^(sinr|rs[ _]?sinr|serving[ _]?sinr|sinr[ _]?\(db\))$/i, /sinr|cinr/i]), thp: ix([/^(dl[ _]?throughput|pdsch[ _]?throughput|throughput|dl[ _]?thp)/i, /throughput|thp/i]), ev: ix([/^(event|events|call[ _]?event|message)$/i, /event/i]) };
      if (c.la < 0 || c.lo < 0) { unread.push({ f: f.name, what: "no position columns", how: "Export with latitude and longitude per sample" }); continue; }
      for (const r of tb.rows) { const p = { t: c.t >= 0 ? TK.parseTime(r[c.t]) : NaN, lat: TK.num(r[c.la]), lon: TK.num(r[c.lo]), ch: c.ch >= 0 ? TK.num(r[c.ch]) : NaN, pci: c.pci >= 0 ? TK.num(r[c.pci]) : NaN, cell: c.cell >= 0 ? String(r[c.cell] || "") : "", rsrp: c.rsrp >= 0 ? TK.num(r[c.rsrp]) : NaN, rsrq: c.rsrq >= 0 ? TK.num(r[c.rsrq]) : NaN, sinr: c.sinr >= 0 ? TK.num(r[c.sinr]) : NaN, thp: c.thp >= 0 ? TK.num(r[c.thp]) : NaN, ev: c.ev >= 0 ? String(r[c.ev] || "").trim() : "", src: f.name }; if (Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) > 1e-6) pts.push(p); }
    }
    if (!pts.length) ctx.fail("No readable drive-test sample with a position.", unread.map((u) => ({ what: `${u.f}: ${u.what}`, how: u.how })));
    ctx.step(0, unread.length ? "warn" : "ok", `${TK.fmt(pts.length)} rows from ${files.length - unread.length} log${nS(files.length - unread.length)}${unread.length ? `; ${unread.length} not decoded here: ${unread.map((u) => u.f).join(", ")}` : ""}`);
    // step 1: decoded
    ctx.step(1, "run");
    pts.sort((a, b) => a.t - b.t); const meas = pts.filter((p) => Number.isFinite(p.rsrp));
    const ev = (re) => pts.filter((p) => re.test(p.ev)).length;
    const E = { att: ev(/call\s*attempt/i), setup: ev(/call\s*setup$|call\s*(connected|established|setup\s*success)/i), setupFail: ev(/setup\s*fail|call\s*fail|blocked/i), drop: ev(/drop/i), hoA: ev(/handover\s*attempt|ho\s*attempt/i), hoS: ev(/handover\s*success|ho\s*success|ho\s*complete/i), hoF: ev(/handover\s*fail|ho\s*fail/i) };
    const dur = (pts[pts.length - 1].t - pts[0].t) / 60000; let km = 0; for (let i = 1; i < pts.length; i++) km += Math.min(0.2, TK.haversine(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon));
    if (!meas.length) ctx.fail("The logs hold positions but no RSRP value.", [{ what: "RSRP per sample", how: "Export the drive again with the serving cell RSRP in a column named RSRP." }]);
    ctx.step(1, "ok", `${TK.fmt(meas.length)} measurement samples over ${TK.fmt(dur, 0)} min and ${TK.fmt(km, 1)} km; events: ${E.att} call attempts, ${E.drop} drops, ${E.hoA} handover attempts`);
    // step 2: placed on bins
    ctx.step(2, "run");
    const P = TK.geo.proj(TK.mean(meas.map((p) => p.lat)), TK.mean(meas.map((p) => p.lon))); const bins = new Map();
    for (const p of meas) { const [x, y] = P.xy(p.lat, p.lon); const k = Math.floor(x / bin) + "," + Math.floor(y / bin); let b = bins.get(k); if (!b) { const [la, lo] = P.ll((Math.floor(x / bin) + 0.5) * bin, (Math.floor(y / bin) + 0.5) * bin); bins.set(k, (b = { la, lo, s: [] })); } b.s.push(p); }
    const B = Array.from(bins.values()).map((b) => { const lin = TK.mean(b.s.map((p) => Math.pow(10, p.rsrp / 10))); const pc = Array.from(TK.groupBy(b.s.filter((p) => Number.isFinite(p.pci)), (p) => p.ch + "|" + p.pci)).sort((a, c) => c[1].length - a[1].length)[0]; return { la: b.la, lo: b.lo, n: b.s.length, rsrp: 10 * Math.log10(lin), sinr: TK.median(b.s.map((p) => p.sinr).filter(Number.isFinite)), rsrq: TK.median(b.s.map((p) => p.rsrq).filter(Number.isFinite)), thp: TK.median(b.s.map((p) => p.thp).filter(Number.isFinite)), pci: pc ? Number(pc[0].split("|")[1]) : NaN, ch: pc ? Number(pc[0].split("|")[0]) : NaN, share: pc ? pc[1].length / b.s.length : 0 }; });
    ctx.step(2, "ok", `${B.length} bins of ${bin} m`);
    // step 3: serving cell against the plan
    ctx.step(3, "run");
    let plan = []; if ((F.plan || []).length) { const r = await TK.geo.loadCells(ctx, F.plan); plan = r.cells; }
    const sw = [], cross = [];
    if (plan.length) {
      plan.forEach((c) => { if (!Number.isFinite(c.h)) c.h = 30; if (!Number.isFinite(c.tilt) || !c.tilt) c.tilt = 4; });
      // expected best server per bin, from the plan's azimuths: same carrier, strongest by the sector model
      const sameCh = (c, ch) => !Number.isFinite(ch) || !Number.isFinite(c.ch) || c.ch === ch;
      for (const b of B) {
        if (!Number.isFinite(b.pci)) continue; const cs = plan.filter((c) => sameCh(c, b.ch));
        const meas2 = cs.filter((c) => c.pci === b.pci).sort((a, c) => TK.haversine(a.lat, a.lon, b.la, b.lo) - TK.haversine(c.lat, c.lon, b.la, b.lo))[0]; if (!meas2) continue;
        const sameSite = cs.filter((c) => c.site === meas2.site && Number.isFinite(c.az)); if (sameSite.length < 2) continue;
        const brg = TK.bearing(meas2.lat, meas2.lon, b.la, b.lo), d = TK.haversine(meas2.lat, meas2.lon, b.la, b.lo); if (d < 0.08 || d > 2.5) continue;
        const exp = sameSite.slice().sort((a, c) => TK.angDiff(brg, a.az) - TK.angDiff(brg, c.az))[0];
        b.served = meas2; b.expected = exp; b.mismatch = exp !== meas2 && TK.angDiff(brg, meas2.az) > 70 && TK.angDiff(brg, exp.az) < 50;
      }
      // a swap needs bins in both directions: A served where B is expected, and B where A is expected
      for (const [site, bs] of TK.groupBy(B.filter((b) => b.mismatch), (b) => b.served.site)) {
        const pairs = TK.groupBy(bs, (b) => [b.served.cell, b.expected.cell].sort().join("|"));
        for (const [k, xs] of pairs) { const [a, c] = k.split("|"); const ab = xs.filter((b) => b.served.cell === a).length, ba = xs.filter((b) => b.served.cell === c).length; if (ab >= conf && ba >= conf) sw.push({ site, a, c, ab, ba, bins: xs }); else if (ab + ba >= conf) cross.push({ site, a, c, ab, ba, bins: xs }); }
      }
    }
    ctx.step(3, plan.length ? "ok" : "skip", plan.length ? `${B.filter((b) => b.served).length} bins checked against the planned sector; ${B.filter((b) => b.mismatch).length} served by a sector of the right site facing elsewhere` : "no sector plan: serving cells not checked");
    // step 4: swaps confirmed only where several bins agree, both ways
    ctx.step(4, sw.length ? "bad" : "ok", sw.length ? sw.map((s) => `site ${s.site}: ${s.a} and ${s.c} swapped (${s.ab} and ${s.ba} bins)`).join("; ") : `no swap with ${conf}+ bins both ways${cross.length ? `; ${cross.length} one-way pattern${nS(cross.length)} listed to watch` : ""}`);
    // step 5: acceptance report on your criteria
    ctx.step(5, "run");
    const crit = []; for (const f of F.crit || []) { const tb = await f.table(); const ki = tb.idx([/^(kpi|name|criterion)$/i, /kpi/i]), mi = tb.idx([/^(measure|metric|parameter)$/i]), ri = tb.idx([/^(rule|condition|target|threshold)$/i, /rule/i]), si = tb.idx([/share|percent|%/i]); tb.rows.forEach((r) => { const m = /(>=|<=|>|<|=)\s*(-?[\d.]+)/.exec(String(r[ri] || "").replace("≥", ">=").replace("≤", "<=")); if (!m) return; crit.push({ kpi: String(r[ki] || "").trim(), meas: String(r[mi >= 0 ? mi : ki] || "").trim(), op: m[1], v: Number(m[2]), share: si >= 0 ? TK.num(r[si]) : NaN }); }); }
    const cmp = (x, op, v) => (op === ">=" ? x >= v : op === "<=" ? x <= v : op === ">" ? x > v : op === "<" ? x < v : x === v);
    const sym = (x) => (x === ">=" ? "≥" : x === "<=" ? "≤" : x);
    const results = crit.map((c) => {
      const key = c.meas.toLowerCase(); let val = NaN, txt = "", pass = null, need = "";
      if (/rsrp|rsrq|sinr|through|thp|speed/.test(key)) { const f = /rsrp/.test(key) ? "rsrp" : /rsrq/.test(key) ? "rsrq" : /sinr/.test(key) ? "sinr" : "thp"; const xs = B.map((b) => b[f]).filter(Number.isFinite); const sh = xs.length ? (100 * xs.filter((x) => cmp(x, c.op, c.v)).length) / xs.length : NaN; val = sh; txt = `${TK.fmt(sh, 1)} % of ${xs.length} bins`; need = Number.isFinite(c.share) ? `${sym(c.op)} ${c.v} in ${c.share} % of bins` : `${sym(c.op)} ${c.v}: share of bins not given`; pass = Number.isFinite(sh) && Number.isFinite(c.share) ? sh >= c.share : null; }
      else if (/setup/.test(key)) { const d = E.att; val = d ? (100 * E.setup) / d : NaN; txt = `${E.setup} of ${d} attempts`; need = `${sym(c.op)} ${c.v} %`; pass = d ? cmp(val, c.op, c.v) : null; }
      else if (/drop/.test(key)) { const d = E.setup; val = d ? (100 * E.drop) / d : NaN; txt = `${E.drop} of ${d} calls`; need = `${sym(c.op)} ${c.v} %`; pass = d ? cmp(val, c.op, c.v) : null; }
      else if (/handover|ho\b|mobility/.test(key)) { const d = E.hoA; val = d ? (100 * E.hoS) / d : NaN; txt = `${E.hoS} of ${d} attempts`; need = `${sym(c.op)} ${c.v} %`; pass = d ? cmp(val, c.op, c.v) : null; }
      else { txt = "not measured by these logs"; need = `${sym(c.op)} ${c.v}`; }
      return Object.assign(c, { val, txt, need, pass });
    });
    const failN = results.filter((r) => r.pass === false).length;
    ctx.step(5, failN || sw.length ? "bad" : "ok", results.length ? `${results.filter((r) => r.pass).length} of ${results.length} criteria pass${sw.length ? `; sign-off waits for the swap fix and a rerun of that stretch` : ""}` : "no acceptance criteria: maps and findings only");
    return { pts: pts.length, meas: meas.length, B, bin, plan, sw, cross, results, E, dur, km, unread, archive, conf, route: meas.filter((_, i) => i % 3 === 0).map((p) => [p.lat, p.lon, p.rsrp]) };
  }

  /* ---------- visuals ---------- */
  const RC = (v) => (!Number.isFinite(v) ? "var(--muted)" : v >= -90 ? "var(--green)" : v >= -100 ? "var(--blue)" : v >= -110 ? "var(--amber)" : "var(--red)");
  const RH = (v) => (!Number.isFinite(v) ? "#8A94A3" : v >= -90 ? "#0B7F4B" : v >= -100 ? "#0B7EAC" : v >= -110 ? "#B0890A" : "#C8322C");
  const SC = (v) => (!Number.isFinite(v) ? "var(--muted)" : v >= 13 ? "var(--green)" : v >= 5 ? "var(--blue)" : v >= 0 ? "var(--amber)" : "var(--red)");
  const halo = (svg) => svg.replace(/<text (?=[^>]*class="v[ls]")/g, '<text paint-order="stroke" stroke="var(--mapbg)" stroke-width="4" stroke-linejoin="round" ');
  function siteMarks(res, hi) { return Array.from(TK.groupBy(res.plan, (c) => c.site || c.cell)).map(([id, cs]) => ({ lat: cs[0].lat, lon: cs[0].lon, r: 3.5, color: "var(--navy)", label: `Site ${id}`, sectors: cs.filter((c) => Number.isFinite(c.az)).map((c) => ({ az: c.az, bw: 50, r: 14, color: hi && hi.includes(c.cell) ? "var(--red)" : "var(--navy)", op: hi && hi.includes(c.cell) ? 0.95 : 0.55 })) })); }
  function routeSvg(res, key) { const pts = res.B.map((b) => ({ lat: b.la, lon: b.lo, r: 3.6, color: key === "sinr" ? SC(b.sinr) : RC(b.rsrp) })); const hi = res.sw.flatMap((s) => [s.a, s.c]); const labels = res.sw.map((s) => { const c = res.plan.find((x) => x.cell === s.a); return { lat: c.lat - 0.0025, lon: c.lon, text: `${s.a} and ${s.c} swapped`, color: "var(--red)", anchor: "middle" }; }); return halo(TK.viz.map({ points: pts, sites: siteMarks(res, hi), labels, h: 500, legend: key === "sinr" ? [{ label: "≥ 13 dB", color: "var(--green)" }, { label: "≥ 5", color: "var(--blue)" }, { label: "≥ 0", color: "var(--amber)" }, { label: "below 0", color: "var(--red)" }] : [{ label: "≥ -90 dBm", color: "var(--green)" }, { label: "≥ -100", color: "var(--blue)" }, { label: "≥ -110", color: "var(--amber)" }, { label: "below", color: "var(--red)" }] })); }
  function swapSvg(res, s) {
    const cA = res.plan.find((x) => x.cell === s.a), cC = res.plan.find((x) => x.cell === s.c); const near = res.B.filter((b) => b.served && b.served.site === s.site);
    const pts = near.map((b) => ({ lat: b.la, lon: b.lo, r: b.mismatch ? 5 : 3, color: b.served.cell === s.a ? "var(--red)" : b.served.cell === s.c ? "var(--purple)" : "var(--muted)", op: b.mismatch ? 0.95 : 0.5 }));
    return halo(TK.viz.map({ points: pts, sites: siteMarks({ plan: res.plan.filter((c) => c.site === s.site) }, [s.a, s.c]), labels: [[cA, s.a, "var(--red)"], [cC, s.c, "var(--purple)"]].map(([c, id, col]) => { const a = (c.az * Math.PI) / 180, east = Math.sin(a) >= 0; return { lat: c.lat + 0.0042 * Math.cos(a), lon: c.lon + 0.0042 * Math.sin(a), text: `${id} is planned this way`, color: col, anchor: east ? "start" : "end", dx: east ? 10 : -10 }; }), h: 420, legend: [{ label: `served by ${s.a}`, color: "var(--red)" }, { label: `served by ${s.c}`, color: "var(--purple)" }, { label: "other sector", color: "var(--muted)" }] }));
  }
  function accSvg(res) {
    const rs = res.results, w = 760, rh = 40, T = 10, h = T + rs.length * rh + 6; let s = "";
    rs.forEach((r, i) => { const y = T + i * rh, col = r.pass === true ? "var(--green)" : r.pass === false ? "var(--red)" : "var(--muted)"; s += `<rect x="0" y="${y}" width="${w}" height="${rh - 6}" rx="8" fill="var(--soft)"/><rect x="0" y="${y}" width="6" height="${rh - 6}" rx="3" fill="${col}"/><text x="16" y="${y + 22}" class="vl">${TK.esc(r.kpi)}</text><text x="190" y="${y + 22}" class="vs">${TK.esc(r.meas)} ${TK.esc(r.need)}</text><text x="470" y="${y + 22}" class="vl">${TK.esc(r.txt)}</text><text x="${w - 12}" y="${y + 22}" text-anchor="end" class="vtag" fill="${col}">${r.pass === true ? "PASS" : r.pass === false ? "FAIL" : "NO DATA"}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function cdfSvg(res) { const xs = res.B.map((b) => b.rsrp).filter(Number.isFinite).sort((a, b) => a - b); const grid = Array.from({ length: 13 }, (_, i) => -125 + i * 5); return TK.viz.line([{ name: "bins at or below", values: grid.map((g) => (100 * xs.filter((x) => x <= g).length) / xs.length), color: "var(--navy)", dots: true }], grid.map((g) => `${g}`), { ylabel: "% of bins, RSRP (dBm) at or below", ymin: 0, ymax: 100, h: 230 }); }

  function render(res, el) {
    const nPass = res.results.filter((r) => r.pass).length;
    el.append(TK.ui.tiles([
      { k: "Drive", v: `${TK.fmt(res.km, 1)} km`, d: `${TK.fmt(res.dur, 0)} min, ${TK.fmt(res.meas)} samples in ${TK.fmt(res.B.length)} bins`, state: "info" },
      { k: "Swapped sectors", v: String(res.sw.length), d: res.sw.length ? res.sw.map((s) => `${s.a} and ${s.c}`).join(", ") : "none confirmed", state: res.sw.length ? "bad" : "good" },
      { k: "Acceptance", v: res.results.length ? `${nPass} of ${res.results.length}` : "–", d: res.results.length ? "criteria pass" : "no criteria given", state: res.results.length && nPass === res.results.length && !res.sw.length ? "good" : "warn" },
      { k: "Logs not decoded", v: String(res.unread.length), d: res.unread.length ? "the exact export to ask for is listed" : "every log read", state: res.unread.length ? "warn" : "good" },
    ]));
    if (res.unread.length) el.appendChild(TK.ui.findings(res.unread.map((u) => ({ t: `${u.f}: ${u.what}, not decoded here.`, x: `Send instead: ${u.how}.`, tone: "amber" }))));
    const rs = routeSvg(res, "rsrp"); el.appendChild(TK.ui.card("Signal strength along the route", rs, { svg: rs, png: "Drive_Map_RSRP", src: `RSRP per ${res.bin} m bin` }));
    const s0 = res.sw[0]; if (s0) { const ss = swapSvg(res, s0); el.appendChild(TK.ui.card(`Site ${s0.site} · sectors ${s0.a} and ${s0.c} swapped`, ss, { svg: ss, png: `Swap_${s0.site}`, src: `${s0.ab} bins served by ${s0.a} where ${s0.c} is planned, ${s0.ba} the other way`, note: "Each sector serves where the other is planned to point. Fix the cabling (feeders or jumpers), rerun this stretch, then sign off." })); }
    if (res.results.length) { const as = accSvg(res); el.appendChild(TK.ui.card("Cluster acceptance, on your criteria", as, { svg: as, png: "Acceptance", src: `bins of ${res.bin} m; events from the logs` })); }
    const qs = routeSvg(res, "sinr"); el.appendChild(TK.ui.card("Quality along the route", qs, { svg: qs, png: "Drive_Map_SINR", src: `SINR per ${res.bin} m bin` }));
    const cs = cdfSvg(res); el.appendChild(TK.ui.card("Signal strength distribution", cs, { svg: cs, png: "RSRP_Distribution" }));
    if (res.cross.length) el.appendChild(TK.ui.card("One-way patterns to watch", TK.ui.table(["Site", "Sector", "Served where planned for", "Bins"], res.cross.map((x) => [x.site, x.ab >= x.ba ? x.a : x.c, x.ab >= x.ba ? x.c : x.a, Math.max(x.ab, x.ba)]))));
  }

  /* ---------- deliverables ---------- */
  function kml(res) { return TK.geo.kml("Drive maps", { styles: ["#0B7F4B", "#0B7EAC", "#B0890A", "#C8322C", "#8A94A3"].map((c, i) => ({ id: "r" + i, color: c, scale: 0.5 })), points: res.B.map((b) => ({ name: `${TK.fmt(b.rsrp, 1)} dBm`, desc: `SINR ${TK.fmt(b.sinr, 1)} dB · RSRQ ${TK.fmt(b.rsrq, 1)} dB · ${TK.fmt(b.thp, 1)} Mbit/s · PCI ${b.pci} · ${b.n} samples`, lat: b.la, lon: b.lo, style: "r" + (["#0B7F4B", "#0B7EAC", "#B0890A", "#C8322C", "#8A94A3"].indexOf(RH(b.rsrp))) })) }); }
  async function swapPdf(res) {
    const blocks = [{ h: "Swapped sectors" }, { p: res.sw.length ? `${res.sw.length} swap${nS(res.sw.length)} confirmed with ${res.conf} or more bins in both directions.` : `No swap confirmed with ${res.conf} or more bins in both directions.` }];
    res.sw.forEach((s) => blocks.push({ h: `Site ${s.site}: ${s.a} and ${s.c}`, level: 2 }, { kv: [["Bins served by " + s.a + " where " + s.c + " is planned", String(s.ab)], ["Bins served by " + s.c + " where " + s.a + " is planned", String(s.ba)], ["Action", "Check and correct the feeders or jumpers of both sectors, then rerun this stretch"]] }, { svg: swapSvg(res, s), caption: "Bins around the site, coloured by the sector that served them" }, { table: { headers: ["Bin centre", "Served by", "Planned sector there", "RSRP (dBm)"], rows: s.bins.slice(0, 25).map((b) => [`${b.la.toFixed(5)}, ${b.lo.toFixed(5)}`, b.served.cell, b.expected.cell, TK.fmt(b.rsrp, 1)]) } }));
    if (res.cross.length) blocks.push({ h: "One-way patterns to watch" }, { table: { headers: ["Site", "Cells", "Bins"], rows: res.cross.map((x) => [x.site, `${x.a} / ${x.c}`, String(x.ab + x.ba)]) } });
    return TK.makeDoc({ title: "Swapped sectors", subtitle: res.sw.length ? res.sw.map((s) => `site ${s.site}: ${s.a} and ${s.c}`).join(" · ") : "none confirmed", meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }
  async function accDoc(res, f) {
    if (f === "xlsx") return TK.xlsx.write([{ name: "Acceptance", headers: ["KPI", "Measure", "Requirement", "Result", "Value", "Verdict"], rows: res.results.map((r) => [r.kpi, r.meas, r.need, r.txt, Number.isFinite(r.val) ? Math.round(r.val * 100) / 100 : "", r.pass === true ? "pass" : r.pass === false ? "fail" : "no data"]) }, { name: "Bins", headers: ["Latitude", "Longitude", "Samples", "RSRP (dBm)", "RSRQ (dB)", "SINR (dB)", "DL throughput (Mbit/s)", "Serving PCI", "Served by", "Planned sector", "Mismatch"], rows: res.B.map((b) => [Math.round(b.la * 1e6) / 1e6, Math.round(b.lo * 1e6) / 1e6, b.n, Math.round(b.rsrp * 10) / 10, Number.isFinite(b.rsrq) ? Math.round(b.rsrq * 10) / 10 : "", Number.isFinite(b.sinr) ? Math.round(b.sinr * 10) / 10 : "", Number.isFinite(b.thp) ? Math.round(b.thp * 10) / 10 : "", b.pci, b.served ? b.served.cell : "", b.expected ? b.expected.cell : "", b.mismatch ? "yes" : ""]) }, { name: "Events", headers: ["Event", "Count"], rows: Object.entries({ "Call attempts": res.E.att, "Calls set up": res.E.setup, "Setup failures": res.E.setupFail, "Drops": res.E.drop, "Handover attempts": res.E.hoA, "Handover successes": res.E.hoS, "Handover failures": res.E.hoF }) }], { title: "Cluster acceptance" });
    const blocks = [{ h: "Verdict" }, { callout: { tone: res.results.every((r) => r.pass) && !res.sw.length ? "green" : "red", text: res.results.every((r) => r.pass) && !res.sw.length ? "Every criterion passes and no swap was found: ready for sign-off." : `${((f, u) => [f ? `${f} of ${res.results.length} criteria fail` : "", u ? `${u} could not be measured` : "", res.sw.length ? `${res.sw.length} swap${nS(res.sw.length)} must be fixed` : ""].filter(Boolean).join(", "))(res.results.filter((r) => r.pass === false).length, res.results.filter((r) => r.pass !== false && !r.pass).length)}: sign-off waits.` } },
      { kv: [["Drive", `${TK.fmt(res.km, 1)} km, ${TK.fmt(res.dur, 0)} min, ${TK.fmt(res.meas)} samples`], ["Bins", `${res.B.length} of ${res.bin} m`], ["Logs", `${res.archive.length - res.unread.length} read${res.unread.length ? `, ${res.unread.length} awaiting a CSV export` : ""}`]] },
      { svg: accSvg(res), caption: "Criteria and results" }, { svg: routeSvg(res, "rsrp"), caption: "RSRP along the route" }, { svg: routeSvg(res, "sinr"), caption: "SINR along the route" }];
    if (res.sw.length) blocks.push({ h: "Swapped sectors" }, { bullets: res.sw.map((s) => `Site ${s.site}: ${s.a} and ${s.c}, ${s.ab} and ${s.ba} bins`) });
    if (res.unread.length) blocks.push({ h: "Logs to send again" }, { bullets: res.unread.map((u) => `${u.f}: ${u.how}`) });
    return TK.makeDoc({ title: "Cluster acceptance report", subtitle: `${res.results.filter((r) => r.pass).length} of ${res.results.length} criteria pass${res.sw.length ? ` · ${res.sw.length} swap${nS(res.sw.length)}` : ""}`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }

  TK.tool({
    code: "RF-07", name: "Drive Test Analyser", cat: "RF Planning & Coverage",
    value: "Turns a drive-test export into signal and quality maps, finds sectors whose feeders are crossed, and passes or fails the cluster on your own acceptance criteria.",
    who: "For acceptance engineers and the crews who drive the clusters.",
    intro: "Load the CSV exports of the drive, the sector plan and, for a pass or fail, your criteria. Two sectors are called swapped only when enough squares agree in both directions.",
    inputs: [
      { id: "logs", name: "Drive-test logs", get: "CSV export of your drive-test tool", fmt: "Time, latitude, longitude, EARFCN, serving PCI, RSRP, RSRQ, SINR, throughput, event. For a native log the tool names the export to ask for", accept: ".csv,.xlsx,.txt,.trp,.nmf,.drm,.zip,.gz" },
      { id: "plan", name: "Site and sector plan", get: "planning tool export", fmt: "CSV or Excel: site, cell, latitude, longitude, azimuth, PCI, EARFCN", accept: ".csv,.xlsx,.txt" },
      { id: "crit", name: "Acceptance criteria", get: "your acceptance policy", fmt: "CSV or Excel: KPI, measure, rule (for example >= -100), share of bins in percent", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "bin", name: "Bin size", get: "your drive-test practice", fmt: "Side of one square along the route.", field: { type: "number", value: 50, unit: "m", step: 10, min: 10, sample: true } },
      { id: "conf", name: "Bins to confirm a swap", get: "your acceptance policy", fmt: "Squares needed in each direction.", field: { type: "number", value: 5, unit: "bins", step: 1, min: 2, sample: true } },
    ],
    steps: ["Integrity check", "Decoded", "Placed on bins", "Serving vs plan", "Swaps confirmed", "Report built"],
    miss: "A log it cannot read is listed with the export to send instead. Without criteria you get the maps and the swaps, with no pass or fail.",
    limits: ["Native logs of the drive-test tools are closed formats and are not decoded here; only their CSV export is.", "Crossed feeders are judged by which sector serves on the ground. A sector with no road in front of it cannot be judged.", "Call and handover rates come from the event column, so they are only as good as the events the phone wrote."],
    sources: [["3GPP TS 36.214", "https://www.3gpp.org/dynareport/36214.htm", "what RSRP and RSRQ measure"]],
    sample, run, render,
    facts: (r) => { const o = { rows: r.pts, measured: r.meas, kilometres: r.km, minutes: r.dur, bins: r.B.length, bins_checked: r.B.filter((b) => b.served).length, bins_wrong_sector: r.B.filter((b) => b.mismatch).length, swapped: r.sw.map((s) => `${s.a}:${s.ab} ${s.c}:${s.ba}`).sort().join(" "), call_attempts: r.E.att, drops: r.E.drop, passed: r.results.filter((x) => x.pass).map((x) => x.kpi).sort().join(" ") }; r.results.forEach((x) => (o["result_" + x.kpi.toLowerCase()] = x.val)); return o; },
    verdict: (r) => {
      const n = r.results.length, bad = r.results.filter((x) => x.pass === false), ok = r.results.filter((x) => x.pass).length, s = r.sw[0];
      const a = s ? `<b>Sectors ${s.a} and ${s.c} are crossed</b> at site ${s.site}: ${s.ab} squares served by ${s.a} lie where ${s.c} should point, and ${s.ba} the other way.${r.sw.length > 1 ? ` ${r.sw.length - 1} more pair${nS(r.sw.length - 1)} ${r.sw.length === 2 ? "is" : "are"} crossed too.` : ""}` : r.plan.length ? "No crossed sectors on this route." : "No sector plan was loaded, so crossed sectors were not looked for.";
      const b = !n ? "" : bad.length ? ` ${bad.length} of ${n} criteria fail: ${bad.slice(0, 3).map((x) => x.kpi.toLowerCase()).join(", ")}.` : ok === n ? ` All ${n} criteria pass${s ? ", but sign-off should wait for the repair and a new drive there" : ": the cluster is ready for sign-off"}.` : ` ${ok} of ${n} criteria pass and the rest could not be measured.`;
      return a + b;
    },
    deliver: [
      { name: "Drive_Maps", fmt: ["png", "kml"], desc: "Signal strength along the route as a picture, or every square with its values for Google Earth.", make: async (res, f) => (f === "kml" ? { filename: TK.fileName("Drive_Maps", "kml"), data: kml(res) } : { filename: TK.fileName("Drive_Maps_RSRP", "png"), data: (await TK.svgRaster(routeSvg(res, "rsrp"), "png", 2)).bytes }) },
      { name: "Swapped_Sectors", fmt: ["pdf"], desc: "Each crossed pair with the squares that prove it, for the crew that repairs the cabling.", make: async (res) => swapPdf(res) },
      { name: "Cluster_Acceptance_Report", fmt: ["pdf", "xlsx"], desc: "The verdict, each criterion with its result, and both maps; the workbook adds every square.", make: async (res, f) => ({ filename: TK.fileName("Cluster_Acceptance_Report", f), data: await accDoc(res, f) }) },
      { name: "Logs_Archive", fmt: ["zip"], desc: "The logs as you loaded them, with checksums, so the report can be checked later.", make: async (res) => TK.zip.write(res.archive.map((a) => ({ name: `logs/${a.name}`, data: a.data })).concat([{ name: "MANIFEST.csv", data: TK.csv.stringify(["file", "bytes", "sha256", "decoded"], res.archive.map((a) => [a.name, a.data.length, a.sha, res.unread.some((u) => u.f === a.name) ? "no: CSV export requested" : "yes"])) }])) },
    ],
    money: { terms: [{ id: "a", label: "Analysis days saved" }, { id: "b", label: "Daily engineering cost" }, { id: "c", label: "Repeat drives avoided" }, { id: "d", label: "Cost per drive" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per campaign", note: "A day of analysis and a day of driving cost what your own books say; enter only the drives you really save." },
    tech: ["For cluster acceptance after a rollout or a swap", "When customers in front of one sector report another sector's cell", "To brief a rigger with the two feeders to trace", "To show a contractor which criterion failed and where"],
  });
})();
