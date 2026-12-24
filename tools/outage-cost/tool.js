
/* MG-03 Outage Cost */
(function () {
  const H = 3600000, DAY = 86400000, MIN = 60000, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p2 = (n) => String(n).padStart(2, "0"), OFF = () => TK.time.defaultOffset * 60000;
  const CAUSE = [["power", /mains|power fail|ac fail|battery|rectifier|power supply|generator/i], ["transmission", /link down|transmission|loss of signal|(^|\W)los(\W|$)|microwave|fibre|fiber|backhaul/i], ["hardware", /board|radio unit|rru|rrh|hardware|unit fault|card fault|module fault/i]];
  const CC = { power: "var(--amber)", transmission: "var(--blue)", hardware: "var(--purple)", "unknown cause": "var(--muted)" };
  const causeOf = (n) => { for (const [k, re] of CAUSE) if (re.test(n)) return k; return ""; };
  const parseCtr = (s) => { const out = {}; String(s || "").split(/[;\n]+/).forEach((p) => { const m = /^\s*(voice|data)\s*[:=]\s*([^()]+?)\s*(?:\(([^)]*)\))?\s*$/i.exec(p); if (m) out[m[1].toLowerCase()] = { name: m[2].trim(), unit: (m[3] || "").trim() }; }); return out; };

  /* ---------- sample: 53 sites in 5 clusters, a hub and a transmission aggregation with sites behind them, September alarms and hourly traffic per cell; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(703), tz = 2 * H;
    const sites = [];
    const add = (id, cl, parent, w) => sites.push({ id, cl, parent, w });
    for (let i = 101; i <= 112; i++) add(`S${i}`, "Cluster 1", "", 0.8 + rnd() * 0.4);
    add("S214", "Cluster 2", "", 1.1); for (let i = 215; i <= 223; i++) add(`S${i}`, "Cluster 2", "S214", 0.8 + rnd() * 0.4);
    for (let i = 130; i <= 135; i++) add(`S${i}`, "Cluster 3", "", i === 133 ? 4.5 : 0.8 + rnd() * 0.4);
    for (let i = 401; i <= 418; i++) add(`S${i}`, "Cluster 4", "", 0.25 + rnd() * 0.15);
    add("S700", "Cluster 7", "", 1.2); for (let i = 701; i <= 706; i++) add(`S${i}`, "Cluster 7", "S700", 1.1 + rnd() * 0.3);
    const cells = sites.flatMap((s) => [1, 2].map((k) => ({ name: `${s.id}-${k}`, s, w: s.w * (0.8 + rnd() * 0.4) })));
    const T0 = Date.UTC(2026, 8, 1) - tz, ND = 30;
    const prof = (h) => 0.08 + 0.92 * Math.exp(-(((h - 19.5) / 3.4) ** 2)) + 0.5 * Math.exp(-(((h - 12) / 2.6) ** 2));
    let pmx = 0; for (let h = 0; h < 24; h += 0.25) pmx = Math.max(pmx, prof(h));
    // outages: [site, start (day, hour), hours, cause alarm, with the sites behind]
    const out = [];
    [[2, 21], [7, 3], [11, 18.5], [16, 13], [22, 20], [27, 9]].forEach(([d, h], i) => out.push({ site: "S214", t: T0 + d * DAY + h * H, dur: (0.8 + rnd() * 0.9) * H, cause: ["Mains power failure", "Battery low voltage"], kids: true }));
    out.push({ site: "S700", t: T0 + 9 * DAY + 10 * H, dur: 3.6 * H, cause: ["Link down"], kids: true }, { site: "S700", t: T0 + 19 * DAY + 8.5 * H, dur: 4.4 * H, cause: ["Link down"], kids: true });
    out.push({ site: "S133", t: T0 + 24 * DAY + 18.2 * H, dur: 3.4 * H, cause: ["Radio unit fault"] });
    sites.filter((s) => s.cl === "Cluster 4").forEach((s) => { const n = 5 + Math.floor(rnd() * 5); for (let i = 0; i < n; i++) out.push({ site: s.id, t: T0 + Math.floor(rnd() * ND * 24) * H + Math.floor(rnd() * 50) * MIN, dur: (5 + rnd() * 20) * MIN, cause: ["Mains power failure"] }); }); sites.filter((s) => s.cl === "Cluster 4").forEach((s) => { for (let i = 0; i < 2; i++) out.push({ site: s.id, t: T0 + Math.floor(rnd() * ND * 24) * H, dur: (25 + rnd() * 50) * MIN, cause: ["Mains power failure"] }); });
    ["S103", "S108", "S131", "S110", "S220", "S102", "S105", "S109", "S111", "S130", "S132", "S134", "S216", "S221"].forEach((id, i) => out.push({ site: id, t: T0 + ((2 + i * 2) % 29) * DAY + (8 + rnd() * 11) * H, dur: (1 + rnd() * 2.2) * H, cause: [["Board fault"], [], ["Link down"], ["Mains power failure"], ["Board fault"], ["Mains power failure"], ["Link down"], ["Board fault"], [], ["Mains power failure"], ["Board fault"], ["Link down"], ["Board fault"], ["Mains power failure"]][i] }));
    const openT = T0 + (ND - 1) * DAY + 21 * H;   // still open at the end of the export
    // hourly traffic per cell: voice in Erlang and data in MB, down while the cell is out
    const down = (c, t0, t1) => { let x = 0; out.forEach((o) => { const hit = o.site === c.s.id || (o.kids && c.s.parent === o.site); if (!hit) return; const a = Math.max(t0, o.t + (o.site === c.s.id ? 0 : 2 * MIN)), b = Math.min(t1, o.t + o.dur); if (b > a) x += b - a; }); if (c.s.id === "S410" && t1 > openT) x += t1 - Math.max(t0, openT); return Math.min(1, x / (t1 - t0)); };
    const lt = (t) => { const d = new Date(t + tz); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:00`; };
    const pm = ["time,site,cell,voice_traffic_erl,data_volume_mb"];
    for (let k = 0; k < ND * 24; k++) { const t = T0 + k * H, d = new Date(t + tz), h = d.getUTCHours(), we = [0, 6].includes(d.getUTCDay()) ? 0.88 : 1, L = (prof(h + 0.5) / pmx) * we; cells.forEach((c) => { const up = 1 - down(c, t, t + H); pm.push(`${lt(t)},${c.s.id},${c.name},${(3.2 * c.w * L * up * (0.9 + 0.2 * rnd())).toFixed(3)},${(2600 * c.w * L * up * (0.88 + 0.24 * rnd())).toFixed(1)}`); }); }
    // alarms
    const iso = (t) => new Date(t).toISOString().slice(0, 19) + "Z", al = ["raised_time,cleared_time,managed_object,severity,alarm_name"];
    const A = (t, t2, obj, sev, name) => al.push(`${iso(t)},${t2 === null ? "" : iso(t2)},${obj},${sev},${name}`);
    out.forEach((o) => { const end = o.t + o.dur; o.cause.forEach((nm, i) => A(o.t - (i === 0 ? 25 + rnd() * 30 : 5) * MIN, end + 3 * MIN, `${o.site}/${/link/i.test(nm) ? "Transmission" : /board|radio/i.test(nm) ? "Radio unit" : "Power system"}`, i === 0 ? "critical" : "major", nm)); const hit = sites.filter((s) => s.id === o.site || (o.kids && s.parent === o.site)); hit.forEach((s) => { if (s.id !== o.site) A(o.t + MIN, end, `${s.id}/Transmission`, "major", "NE heartbeat lost"); [1, 2].forEach((k) => A(o.t + (s.id === o.site ? 0 : 2 * MIN), end, `${s.id}/Cell ${s.id}-${k}`, "critical", "Cell out of service")); }); });
    A(openT, null, "S410/Cell S410-1", "critical", "Cell out of service"); A(openT, null, "S410/Cell S410-2", "critical", "Cell out of service"); A(openT - 40 * MIN, null, "S410/Power system", "critical", "Mains power failure");
    ["S108", "S112", "S104", "S106"].forEach((id, i) => { for (let n = 0; n < [64, 52, 30, 26][i]; n++) { const t = T0 + rnd() * ND * DAY; A(t, t + (2 + rnd() * 40) * MIN, `${id}/Cabinet`, n % 3 ? "warning" : "minor", n % 3 ? "Door open" : "High temperature"); } });
    for (let n = 0; n < 220; n++) { const s = sites[Math.floor(rnd() * sites.length)], t = T0 + rnd() * ND * DAY; A(t, t + (1 + rnd() * 30) * MIN, `${s.id}/${["Clock", "Cabinet", "Fan"][n % 3]}`, "minor", ["Clock synchronisation degraded", "High temperature", "Fan speed abnormal"][n % 3]); }
    const deps = ["site,cluster,parent_site"].concat(sites.map((s) => `${s.id},${s.cl},${s.parent}`));
    return {
      alarms: [{ name: "fm_history_sep.csv", data: al.join("\r\n") }],
      pm: [{ name: "hourly_traffic_per_cell_sep.csv", data: pm.join("\r\n") }],
      deps: [{ name: "sites_clusters_dependencies.csv", data: deps.join("\r\n") }],
    };
  }

  /* ---------- analysis ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  async function readDeps(ctx, files) {
    const m = new Map();
    for (const f of files || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re), g = (r, i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); const s = I([/^(site|site[ _]?id|child|child[ _]?site|node)$/i, /site/i]), c = I([/^(cluster|region|area|zone)$/i]), p = I([/^(parent|parent[ _]?site|hub|depends[ _]?on|upstream|aggregation)$/i, /parent|hub|upstream/i]); if (s < 0) continue; tb.rows.forEach((r) => { const id = g(r, s); if (id) m.set(id.toUpperCase(), { id, cluster: g(r, c) || "no cluster", parent: g(r, p) }); }); }
    return m;
  }
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const need = (id, label) => { const v = TK.num(o[id]); if (!Number.isFinite(v) || v < 0) ctx.fail(`Set "${label}": outages are valued at your rates, never at a default.`, [{ what: label, how: "From finance: revenue per voice minute and per gigabyte, or derived from the ARPU they work with." }]); return v; };
    const R = { min: need("rmin", "Revenue per voice minute"), gb: need("rgb", "Revenue per GB") };
    ctx.step(0, "run");
    if (!(F.alarms || []).length) ctx.fail("The alarm history is needed: outage durations come from raise and clear times.", [{ what: "Alarm history", how: "OSS fault export (ENM, U2020/MAE, NetAct, UME): CSV with raise and clear times, managed object, severity and alarm name." }]);
    if (!(F.pm || []).length) ctx.fail("Hourly traffic per cell is needed: an outage is valued by the traffic its cells normally carry at that hour.", [{ what: "Hourly traffic per cell", how: "OSS PM export: CSV, hourly, voice traffic and data volume per cell, the same months as the alarms." }]);
    const AL = await TK.alarm.load(ctx, F.alarms, {}), deps = await readDeps(ctx, F.deps);
    const want = parseCtr(o.ctr);
    // traffic: cell → hour → {v (minutes), d (GB)}
    const T = new Map(), siteOfCell = new Map(); let vc = "", dc = "", vu = "Erl", du = "MB", tMin = Infinity, tMax = -Infinity;
    for (const f of F.pm) {
      const ds = await TK.kpi.load(ctx, [f]);
      const pick = (w, res, not) => { if (w && w.name) { const x = ds.counters.find((c) => c.toLowerCase() === w.name.toLowerCase()); if (x) return x; } for (const re of res) { const x = ds.counters.find((c) => re.test(c) && c !== not); if (x) return x; } return ""; };
      vc = pick(want.voice, [/erl/i, /(voice|speech|cs|tch).*(traffic|min|sec)/i]); dc = pick(want.data, [/(^|[_\s])(mb|kb|gb|bytes?)($|[_\s])/i, /volume/i], vc);
      vu = want.voice && want.voice.unit ? (/min/i.test(want.voice.unit) ? "min" : /^s/i.test(want.voice.unit) ? "s" : "Erl") : /min/i.test(vc) ? "min" : /(_s|sec)$/i.test(vc) ? "s" : "Erl";
      du = want.data && want.data.unit ? want.data.unit : /gb/i.test(dc) ? "GB" : /kb/i.test(dc) ? "kB" : "MB";
      ds.rows.forEach((r) => { if (!Number.isFinite(r.value) || !Number.isFinite(r.t) || (r.counter !== vc && r.counter !== dc)) return; const hT = Math.floor(r.t / H) * H; let m = T.get(r.obj); if (!m) { m = new Map(); T.set(r.obj, m); } let x = m.get(hT); if (!x) { x = { v: 0, d: 0 }; m.set(hT, x); } if (r.counter === vc) x.v += vu === "Erl" ? r.value * ((r.dur || 3600) / 60) : vu === "s" ? r.value / 60 : r.value; else x.d += r.value * (du === "GB" ? 1 : du === "kB" ? 1e-6 : 0.001); if (hT < tMin) tMin = hT; if (hT > tMax) tMax = hT; if (!siteOfCell.has(r.obj)) { const xk = r.extra ? Object.keys(r.extra).find((k) => /site|node|enodeb|gnodeb|bts/i.test(k)) : null; siteOfCell.set(r.obj, (xk && String(r.extra[xk] || "").trim()) || TK.alarm.siteOf(r.ldn || r.obj)); } });
    }
    if (!vc && !dc) ctx.fail("No voice or data counter was found in the traffic files.", [{ what: "Voice and data counters", how: 'Name them in the "Counters used" setting, for example voice: your_counter (Erl); data: your_counter (MB).' }]);
    const cellsBySite = TK.groupBy(Array.from(siteOfCell.keys()), (c) => String(siteOfCell.get(c)).toUpperCase());
    ctx.step(0, "ok", `${TK.fmt(AL.events.length)} alarms (${AL.open} without a clear); ${T.size} cells on ${cellsBySite.size} sites with hourly traffic from ${TK.fmtTime(tMin)} to ${TK.fmtTime(tMax + H)}; ${deps.size} sites with cluster and dependency; voice ${vc || "none"} (${vu}), data ${dc || "none"} (${du}); rates ${R.min} per minute and ${R.gb} per GB`);
    ctx.step(1, "ok", `${TK.fmt(TK.time.stats.withZone)} timestamps with a zone, ${TK.fmt(TK.time.stats.noZone)} read in ${TK.fmtOffset(TK.time.defaultOffset)}; weekday and hour of the normal traffic taken in local time`);
    // step 2: outages from paired raises and clears
    ctx.step(2, "run");
    const downRe = new RegExp(String(o.down || "").trim() || "out of service|cell down|cell unavailable|site down|ne down|node down|heartbeat lost|disabled", "i");
    const cellIdx = new Map(); T.forEach((m, c) => { cellIdx.set(String(c).toUpperCase(), c); });
    const end = Math.max(AL.end, tMax + H);
    const per = new Map();   // cell → intervals
    AL.events.filter((e) => downRe.test(e.name)).forEach((e) => {
      const toks = String(e.obj).split(/[\/,;=\s]+/).map((x) => x.toUpperCase());
      let cs = toks.map((x) => cellIdx.get(x)).filter(Boolean);
      if (!cs.length) { const site = String(e.site).toUpperCase(); if (/cell/i.test(e.name) && !/site|ne |node/i.test(e.name)) cs = []; else cs = cellsBySite.get(site) || []; }
      const b = Number.isFinite(e.clear) ? e.clear : end;
      cs.forEach((c) => { if (!per.has(c)) per.set(c, []); per.get(c).push({ a: e.raise, b, open: !Number.isFinite(e.clear), e }); });
    });
    // merge per cell, then per site
    const siteOut = new Map();
    per.forEach((iv, c) => { iv.sort((x, y) => x.a - y.a); const m = []; iv.forEach((x) => { const l = m[m.length - 1]; if (l && x.a <= l.b) { l.b = Math.max(l.b, x.b); l.open = l.open || x.open; } else m.push(Object.assign({}, x)); }); per.set(c, m); const s = String(siteOfCell.get(c)).toUpperCase(); if (!siteOut.has(s)) siteOut.set(s, []); m.forEach((x) => siteOut.get(s).push(Object.assign({ cell: c }, x))); });
    const outages = [];
    siteOut.forEach((iv, s) => { iv.sort((x, y) => x.a - y.a); const g = []; iv.forEach((x) => { const l = g[g.length - 1]; if (l && x.a <= l.b + 5 * MIN) { l.b = Math.max(l.b, x.b); l.cells.add(x.cell); l.open = l.open || x.open; l.iv.push(x); } else g.push({ site: s, a: x.a, b: x.b, cells: new Set([x.cell]), open: x.open, iv: [x] }); }); outages.push(...g); });
    const openN = outages.filter((x) => x.open).length;
    ctx.step(2, openN ? "warn" : "ok", `${outages.length} outages on ${siteOut.size} sites from ${TK.fmt(AL.events.filter((e) => downRe.test(e.name)).length)} service-down alarms; ${openN} with no clear, left open and valued to the end of the export (${TK.fmtTime(end)})`);
    // step 3: normal traffic per cell, weekday and hour, from the hours the cell was up
    ctx.step(3, "run");
    const off = OFF(), wh = (t) => { const d = new Date(t + off); return d.getUTCDay() * 24 + d.getUTCHours(); }, hr = (t) => new Date(t + off).getUTCHours();
    const isDown = (c, t0, t1) => (per.get(c) || []).some((x) => x.a < t1 && x.b > t0);
    const NORM = new Map(); let fallback = 0;
    T.forEach((m, c) => { const a = new Map(), b = new Map(); m.forEach((x, t) => { if (isDown(c, t, t + H)) return; const k = wh(t), h = hr(t); if (!a.has(k)) a.set(k, []); a.get(k).push(x); if (!b.has(h)) b.set(h, []); b.get(h).push(x); }); NORM.set(c, { a, b }); });
    const normal = (c, t) => { const n = NORM.get(c); if (!n) return null; let l = n.a.get(wh(t)); let fb = false; if (!l || l.length < 2) { l = n.b.get(hr(t)); fb = true; } if (!l || !l.length) return null; if (fb) fallback++; return { v: TK.median(l.map((x) => x.v)), d: TK.median(l.map((x) => x.d)) }; };
    ctx.step(3, "ok", `normal traffic for each cell from the same weekday and hour while the cell was up; ${T.size} cells profiled`);
    // step 4: lost traffic valued
    ctx.step(4, "run");
    const depOf = (s) => deps.get(String(s).toUpperCase()) || { id: s, cluster: "no cluster", parent: "" };
    outages.forEach((x) => {
      let mins = 0, gb = 0; const byCell = [];
      x.iv.forEach((y) => { let mv = 0, gd = 0; for (let t = Math.floor(y.a / H) * H; t < y.b; t += H) { const f = Math.max(0, Math.min(t + H, y.b) - Math.max(t, y.a)) / H; if (!f) continue; const n = normal(y.cell, t); if (!n) continue; mv += n.v * f; gd += n.d * f; } mins += mv; gb += gd; byCell.push({ cell: y.cell, mins: mv, gb: gd }); });
      const dd = depOf(x.site); x.cluster = dd.cluster; x.parent = dd.parent;
      x.mins = mins; x.gb = gb; x.value = mins * R.min + gb * R.gb; x.dur = x.b - x.a; x.byCell = byCell;
      // cause: alarms of a cause family on the site within three hours before the start, up to ten minutes after
      const own = AL.events.filter((e) => String(e.site).toUpperCase() === x.site && e.raise >= x.a - 3 * H && e.raise <= x.a + 10 * MIN && causeOf(e.name));
      x.causeAl = own.sort((p, q) => p.raise - q.raise)[0] || null; x.cause = x.causeAl ? causeOf(x.causeAl.name) : "";
    });
    // a site that depends on a hub, down while the hub is down, belongs to the hub's outage
    outages.forEach((x) => { if (!x.parent) return; const hub = outages.find((h) => h.site === String(x.parent).toUpperCase() && h.a <= x.a + 10 * MIN && h.b >= x.a); if (hub) { x.root = hub; x.cause = x.cause && x.cause !== "transmission" ? x.cause : hub.cause; } });
    outages.forEach((x) => { if (!x.cause) x.cause = "unknown cause"; x.rootSite = x.root ? x.root.site : x.site; });
    const total = TK.sum(outages.map((x) => x.value));
    // roll-ups
    const roots = []; TK.groupBy(outages, (x) => x.rootSite).forEach((xs, s) => { const own = xs.filter((x) => x.site === s), kids = TK.uniq(xs.filter((x) => x.site !== s).map((x) => x.site)); const causes = {}; xs.forEach((x) => (causes[x.cause] = (causes[x.cause] || 0) + x.value)); const top = Object.entries(causes).sort((a, b) => b[1] - a[1])[0]; roots.push({ site: s, cluster: depOf(s).cluster, n: own.length || xs.length, kids, value: TK.sum(xs.map((x) => x.value)), mins: TK.sum(xs.map((x) => x.mins)), gb: TK.sum(xs.map((x) => x.gb)), downH: TK.sum(own.map((x) => x.dur)) / H, cause: top ? top[0] : "", open: xs.some((x) => x.open), alarms: AL.events.filter((e) => String(e.site).toUpperCase() === s).length, outs: xs }); });
    roots.sort((a, b) => b.value - a.value); roots.forEach((r) => (r.share = total ? (100 * r.value) / total : 0));
    const clusters = []; TK.groupBy(outages, (x) => x.root ? depOf(x.root.site).cluster : x.cluster).forEach((xs, c) => clusters.push({ cluster: c, n: xs.length, sites: TK.uniq(xs.map((x) => x.site)).length, value: TK.sum(xs.map((x) => x.value)) })); clusters.sort((a, b) => b.value - a.value); clusters.forEach((c) => (c.share = total ? (100 * c.value) / total : 0));
    const causes = []; TK.groupBy(outages, (x) => x.cause).forEach((xs, c) => causes.push({ cause: c, n: xs.length, value: TK.sum(xs.map((x) => x.value)), downH: TK.sum(xs.map((x) => x.dur)) / H })); causes.sort((a, b) => b.value - a.value); causes.forEach((c) => (c.share = total ? (100 * c.value) / total : 0));
    const days = (end - Math.min(tMin, AL.from)) / DAY;
    ctx.step(4, "ok", `${TK.fmt(TK.sum(outages.map((x) => x.mins)), 0)} voice minutes and ${TK.fmt(TK.sum(outages.map((x) => x.gb)), 1)} GB lost, ${TK.fmt(total, 0)} at your rates; top: ${roots.slice(0, 3).map((r) => `${r.site} ${TK.fmt(r.share, 0)} %`).join(", ")}${fallback ? `; ${fallback} hour(s) used the same hour on any weekday where the weekday had too few clean hours` : ""}`);
    // step 5: open outages and alarm noise
    const byAlarms = []; TK.groupBy(AL.events, (e) => String(e.site).toUpperCase()).forEach((es, s) => byAlarms.push({ site: s, n: es.length, value: (roots.find((r) => r.site === s) || { value: 0 }).value }));
    byAlarms.sort((a, b) => b.n - a.n); const rankV = new Map(roots.map((r, i) => [r.site, i + 1]));
    const opens = outages.filter((x) => x.open);
    ctx.step(5, opens.length ? "warn" : "ok", `${opens.length ? `${opens.map((x) => `${x.site} open since ${TK.fmtTime(x.a)}`).join("; ")}: flagged, never closed on a guess; ` : "no open outage; "}the ${Math.min(5, byAlarms.length)} noisiest sites by alarm count rank ${byAlarms.slice(0, 5).map((b) => (rankV.get(b.site) ? `#${rankV.get(b.site)}` : "nowhere")).join(", ")} by value`);
    // repair priorities: root site and cause, with recurrence
    const repairs = []; TK.groupBy(outages, (x) => `${x.rootSite}|${x.root ? x.root.cause : x.cause}`).forEach((xs, k) => { const [s, c] = k.split("|"); const own = xs.filter((x) => x.site === s); repairs.push({ site: s, cluster: depOf(s).cluster, cause: c, n: own.length || xs.length, kids: TK.uniq(xs.filter((x) => x.site !== s).map((x) => x.site)).length, value: TK.sum(xs.map((x) => x.value)), perYear: (TK.sum(xs.map((x) => x.value)) * 365) / Math.max(1, days), lastA: Math.max(...xs.map((x) => x.a)), open: xs.some((x) => x.open) }); });
    repairs.sort((a, b) => b.value - a.value); repairs.forEach((r, i) => { r.rank = i + 1; r.action = r.cause === "power" ? (r.n > 1 ? "Power system and battery autonomy: repeated mains loss" : "Power system check") : r.cause === "transmission" ? (r.kids ? "Transmission path for the sites behind it: second path or protection" : "Transmission link check") : r.cause === "hardware" ? "Replace or repair the faulty unit" : "Find the cause: no power, transmission or hardware alarm before the outage"; });
    return { R, outages, roots, clusters, causes, total, byAlarms, rankV, repairs, opens, days, end, from: Math.min(tMin, AL.from), vc, dc, nCells: T.size, deps };
  }

  /* ---------- visuals ---------- */
  function rankSvg(res) {
    const rs = res.roots.slice(0, 10); if (!rs.length) return "";
    return TK.viz.bars(rs.map((r, i) => ({ label: `${r.kids.length ? "Hub site" : "Site"} ${r.site}`, sub: `${r.n} outage${r.n > 1 ? "s" : ""}${r.kids.length ? ` · ${r.kids.length} sites behind it` : ""}${r.open ? " · one still open" : ""} · ${TK.fmt(r.downH, 1)} h down`, value: r.share, text: `${TK.fmt(r.share, 1)} %`, color: CC[r.cause] || "var(--muted)", tag: r.cause.toUpperCase(), tagColor: CC[r.cause] || "var(--muted)", focus: i === 0 })), { lw: 320, vw: 80, tagw: 130 });
  }
  function causeSvg(res) {
    const cs = res.causes, cl = res.clusters.slice(0, 6); if (!cs.length) return "";
    const w = 760, h = 230, bx = 20, bw = w - 40; let s = `<text x="0" y="16" class="vs">Share of revenue at risk by cause</text>`, x = bx;
    cs.forEach((c) => { const ww = (bw * c.share) / 100; s += `<rect x="${x}" y="26" width="${Math.max(1, ww - 2)}" height="34" rx="5" fill="${CC[c.cause] || "var(--muted)"}"/>`; if (ww > 80) s += `<text x="${x + 8}" y="48" class="vb">${TK.esc(`${c.cause} ${TK.fmt(c.share, 0)} %`)}</text>`; x += ww; });
    let lx = bx, ly = 70; cs.forEach((c) => { const t = `${c.cause} · ${c.n} ${c.n > 1 ? "outages" : "outage"} · ${TK.fmt(c.downH, 0)} h`, tw = t.length * 6.5 + 34; if (lx + tw > w) { lx = bx; ly += 18; } s += `<rect x="${lx}" y="${ly}" width="11" height="11" rx="2" fill="${CC[c.cause] || "var(--muted)"}"/><text x="${lx + 15}" y="${ly + 10}" class="vs">${TK.esc(t)}</text>`; lx += tw; });
    const y0 = ly + 42; s += `<text x="0" y="${y0}" class="vs">Share of revenue at risk by cluster</text>`; const mx = Math.max(...cl.map((c) => c.share), 1);
    cl.forEach((c, i) => { const y = y0 + 10 + i * 20; s += `<text x="0" y="${y + 12}" class="vs">${TK.esc(c.cluster)}</text><rect x="110" y="${y + 2}" width="${((w - 220) * c.share) / mx}" height="12" rx="3" fill="var(--teal)"/><text x="${116 + ((w - 220) * c.share) / mx}" y="${y + 12}" class="vs">${TK.fmt(c.share, 1)} % · ${c.sites} sites</text>`; });
    return TK.viz.svg(w, Math.max(h, y0 + 16 + cl.length * 20), s);
  }
  const noiseNote = (res) => { const n = Math.min(8, res.byAlarms.length), top = new Set(res.roots.slice(0, 8).map((r) => r.site)), k = res.byAlarms.slice(0, n).filter((b) => top.has(b.site)).length; return `${k === n ? "All" : k ? k : "None"} of the ${n} sites with the most alarms ${k === 1 ? "is" : "are"} also among the ${Math.min(8, res.roots.length)} with the most revenue at risk.`; };
  function slopeSvg(res) {
    const L = res.byAlarms.slice(0, 8), Rr = res.roots.slice(0, 8); if (!L.length || !Rr.length) return "";
    const w = 760, rh = 30, T = 40, h = T + 8 * rh + 10, x1 = 250, x2 = 510; let s = `<text x="${x1}" y="18" text-anchor="end" class="vl">Most alarms</text><text x="${x2}" y="18" class="vl">Most revenue at risk</text>`;
    L.forEach((b, i) => { const y = T + i * rh; s += `<text x="${x1 - 14}" y="${y + 5}" text-anchor="end" class="vs">${TK.esc(`${b.site} · ${b.n} alarms`)}</text><circle cx="${x1}" cy="${y}" r="5" fill="var(--muted)"/>`; const j = Rr.findIndex((r) => r.site === b.site); if (j >= 0) s += `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${T + j * rh}" stroke="var(--teal)" stroke-width="2"/>`; else s += `<line x1="${x1}" y1="${y}" x2="${x1 + 60}" y2="${y}" stroke="var(--line)" stroke-dasharray="4 3"/><text x="${x1 + 66}" y="${y + 4}" class="vs">${res.rankV.get(b.site) ? `#${res.rankV.get(b.site)} by value` : "no outage"}</text>`; });
    Rr.forEach((r, j) => { const y = T + j * rh; s += `<circle cx="${x2}" cy="${y}" r="5" fill="${CC[r.cause] || "var(--muted)"}"/><text x="${x2 + 14}" y="${y + 5}" class="vs">${TK.esc(`${r.site} · ${TK.fmt(r.share, 1)} % · ${r.alarms} alarms`)}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function hubSvg(res) {
    const hub = res.roots.find((r) => r.kids.length); if (!hub) return "";
    const kids = hub.kids.map((k) => ({ site: k, value: TK.sum(hub.outs.filter((x) => x.site === k).map((x) => x.value)) })).sort((a, b) => b.value - a.value);
    const own = TK.sum(hub.outs.filter((x) => x.site === hub.site).map((x) => x.value));
    const w = 760, h = 250, cx = w / 2, n = kids.length, mx = Math.max(...kids.map((k) => k.value), own, 1e-9);
    let s = `<rect x="${cx - 120}" y="10" width="240" height="56" rx="12" fill="var(--surface)" stroke="${CC[hub.cause] || "var(--red)"}" stroke-width="3"/><text x="${cx}" y="34" text-anchor="middle" class="vl">${TK.esc(`Hub ${hub.site} · ${hub.n} outages`)}</text><text x="${cx}" y="54" text-anchor="middle" class="vs">${TK.esc(`${hub.cause} · own cells ${TK.fmt((100 * own) / Math.max(hub.value, 1e-9), 0)} % of its total`)}</text>`;
    kids.forEach((k, i) => { const x = 40 + ((w - 80) * (i + 0.5)) / n, r = 8 + 22 * Math.sqrt(k.value / mx); s += `<path d="M${cx},66 C${cx},120 ${x},110 ${x},${200 - r}" fill="none" stroke="var(--line)" stroke-width="2"/><circle cx="${x}" cy="200" r="${r}" fill="${CC[hub.cause] || "var(--red)"}" opacity="0.85"/><text x="${x}" y="${200 + r + 16}" text-anchor="middle" class="vs">${TK.esc(k.site)}</text>`; });
    return TK.viz.svg(w, h + 4, s);
  }
  function tilesOf(res) {
    const top = res.roots[0], tc = res.causes[0];
    return [
      { k: "Revenue at risk", v: TK.fmt(res.total, 0), d: `at your rates · ${TK.fmt(res.days, 0)} days · ${res.outages.length} outages`, state: "bad" },
      { k: "Top site", v: top ? top.site : "–", d: top ? `${TK.fmt(top.share, 0)} % of the total${top.kids.length ? ` · ${top.kids.length} sites behind it` : ""}` : "", state: "bad" },
      { k: "Top cause", v: tc ? tc.cause : "–", d: tc ? `${TK.fmt(tc.share, 0)} % · ${tc.n} outages` : "", state: "warn" },
      { k: "Lost traffic", v: `${TK.fmt(TK.sum(res.outages.map((x) => x.mins)) / 1000, 1)} k min`, d: `${TK.fmt(TK.sum(res.outages.map((x) => x.gb)), 0)} GB of data`, state: "info" },
      { k: "Open outages", v: String(res.opens.length), d: res.opens.length ? "valued to the end of the export" : "every outage cleared", state: res.opens.length ? "warn" : "good" },
    ];
  }
  function render(res, el) {
    el.append(TK.ui.tiles(tilesOf(res)));
    const rk = rankSvg(res); if (rk) el.appendChild(TK.ui.card("Revenue at risk · share of total", rk, { svg: rk, png: "Revenue_At_Risk_Ranking", src: `lost traffic against each cell's normal for that weekday and hour · valued at ${res.R.min} per minute and ${res.R.gb} per GB`, note: "Repair order set by revenue, not alarm count. A hub carries the outages of the sites behind it." }));
    const hb = hubSvg(res); if (hb) el.appendChild(TK.ui.card("A hub and the sites behind it", hb, { svg: hb, png: "Hub_Dependency", src: "circle size: revenue at risk of each dependent site during the hub's outages" }));
    const cs = causeSvg(res); if (cs) el.appendChild(TK.ui.card("By cause and cluster", cs, { svg: cs, png: "Revenue_At_Risk_By_Cause", src: "cause from the power, transmission or hardware alarm before each outage" }));
    const sl = slopeSvg(res); if (sl) el.appendChild(TK.ui.card("Alarms are not money", sl, { svg: sl, png: "Alarms_Versus_Value", src: "left: sites with the most alarms · right: sites with the most revenue at risk", note: noiseNote(res) }));
    el.appendChild(TK.ui.card("Repair priority list", TK.ui.table(["#", "Site", "Cluster", "Cause", "Outages", "Sites behind it", "Revenue at risk", "At this rate per year", "Next repair"], res.repairs.slice(0, 25).map((r) => [r.rank, r.site, r.cluster, TK.ui.pill(r.cause, r.cause === "power" ? "amber" : r.cause === "transmission" ? "navy" : r.cause === "hardware" ? "purple" : "gray"), r.n, r.kids, Math.round(r.value), Math.round(r.perYear), r.action])), { note: "Per year scales the period to twelve months: a projection, not a forecast." }));
    if (res.opens.length) el.appendChild(TK.ui.card("Open outages", TK.ui.findings(res.opens.map((x) => ({ t: `${x.site} · down since ${TK.fmtTime(x.a)}`, x: `No clear in the export: valued to ${TK.fmtTime(res.end)} and flagged; it is never closed on a guess.`, tone: "red" })))));
  }

  /* ---------- deliverables ---------- */
  const rankXlsx = (res) => TK.xlsx.write([
    { name: "By site", headers: ["Rank", "Site", "Cluster", "Outages", "Sites behind it", "Hours down", "Voice minutes lost", "GB lost", "Revenue at risk", "Share (%)", "Main cause", "Alarms", "Open"], rows: res.roots.map((r, i) => [i + 1, r.site, r.cluster, r.n, r.kids.join(" "), Math.round(r.downH * 10) / 10, Math.round(r.mins), Math.round(r.gb * 10) / 10, Math.round(r.value), Math.round(r.share * 10) / 10, r.cause, r.alarms, r.open ? "yes" : ""]) },
    { name: "By cluster", headers: ["Cluster", "Outages", "Sites", "Revenue at risk", "Share (%)"], rows: res.clusters.map((c) => [c.cluster, c.n, c.sites, Math.round(c.value), Math.round(c.share * 10) / 10]) },
    { name: "By cause", headers: ["Cause", "Outages", "Hours down", "Revenue at risk", "Share (%)"], rows: res.causes.map((c) => [c.cause, c.n, Math.round(c.downH * 10) / 10, Math.round(c.value), Math.round(c.share * 10) / 10]) },
    { name: "Every outage", headers: ["Site", "Cluster", "Start (UTC)", "End (UTC)", "Minutes", "Cells", "Cause", "Cause alarm", "Behind hub", "Voice minutes lost", "GB lost", "Revenue at risk", "Open"], rows: res.outages.slice().sort((a, b) => b.value - a.value).map((x) => [x.site, x.cluster, TK.fmtTime(x.a, { sec: true }), TK.fmtTime(x.b, { sec: true }), Math.round(x.dur / MIN), x.cells.size, x.cause, x.causeAl ? x.causeAl.name : "", x.root ? x.root.site : "", Math.round(x.mins), Math.round(x.gb * 100) / 100, Math.round(x.value), x.open ? "yes" : ""]) },
    { name: "Rates and method", headers: ["Item", "Value"], rows: [["Revenue per voice minute", res.R.min], ["Revenue per GB", res.R.gb], ["Voice counter", res.vc], ["Data counter", res.dc], ["Normal traffic", "median of the same weekday and hour while the cell was up"], ["Outage", "service-down alarms paired raise to clear, merged per site; a missing clear runs to the end of the export and is flagged"], ["Dependency", "a site down while its hub is down counts under the hub, with the hub's cause"], ["Cause", "power, transmission or hardware alarm on the site within three hours before the start"]] },
  ], { title: "Revenue at risk ranking" });
  async function costDoc(res, fmt) {
    const months = []; TK.groupBy(res.outages, (x) => { const d = new Date(x.a + OFF()); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}`; }).forEach((xs, k) => { const c = {}; xs.forEach((x) => (c[x.cause] = (c[x.cause] || 0) + x.value)); months.push({ k, n: xs.length, total: TK.sum(xs.map((x) => x.value)), c }); });
    months.sort((a, b) => a.k.localeCompare(b.k)); const causes = res.causes.map((c) => c.cause);
    const blocks = [{ tiles: tilesOf(res).map((t) => ({ k: t.k, v: t.v, d: t.d })) }, { h: "Cost of outages by month and cause" }, { table: { headers: ["Month", "Outages"].concat(causes).concat(["Total"]), rows: months.map((m) => { const [y, mo] = m.k.split("-"); return [`${MON[Number(mo) - 1]} ${y}`, String(m.n)].concat(causes.map((c) => TK.fmt(m.c[c] || 0, 0))).concat([TK.fmt(m.total, 0)]); }) } }];
    const rk = rankSvg(res); if (rk) blocks.push({ h: "Where it came from" }, { svg: rk, caption: "Share of revenue at risk by site, hubs with the sites behind them" });
    const cs = causeSvg(res); if (cs) blocks.push({ svg: cs, caption: "By cause and cluster" });
    blocks.push({ h: "Next repairs" }, { table: { headers: ["#", "Site", "Cause", "Outages", "Behind it", "At risk", "Per year at this rate"], rows: res.repairs.slice(0, 12).map((r) => [String(r.rank), r.site, r.cause, String(r.n), String(r.kids), TK.fmt(r.value, 0), TK.fmt(r.perYear, 0)]) } });
    if (res.opens.length) blocks.push({ callout: { tone: "red", text: `Open outages: ${res.opens.map((x) => `${x.site} since ${TK.fmtTime(x.a)}`).join("; ")}. Valued to the end of the export and flagged.` } });
    blocks.push({ h: "Method" }, { bullets: [`Each outage runs from the raise to the clear of its service-down alarms, merged per site.`, `Lost traffic is the cell's normal traffic for that weekday and hour, measured on the hours it was up, times the share of the hour it was down.`, `Valued at ${res.R.min} per voice minute and ${res.R.gb} per GB: your rates.`, `A site down while its hub is down counts under the hub.`] });
    return TK.makeDoc({ title: "Cost of outages", subtitle: `${res.outages.length} outages · ${TK.fmt(res.total, 0)} at your rates · ${TK.fmt(res.days, 0)} days`, meta: TK.reportMeta(TK.S.ctx), blocks }, fmt);
  }
  const repairXlsx = (res) => TK.xlsx.write([{ name: "Repair priority", headers: ["Rank", "Site", "Cluster", "Cause", "Outages", "Sites behind it", "Revenue at risk", "At this rate per year", "Last outage (UTC)", "Open", "Next repair", "Owner", "Due", "Status"], rows: res.repairs.map((r) => [r.rank, r.site, r.cluster, r.cause, r.n, r.kids, Math.round(r.value), Math.round(r.perYear), TK.fmtTime(r.lastA), r.open ? "yes" : "", r.action, "", "", "Open"]), flagCol: 9 }], { title: "Repair priority list" });

  TK.tool({
    code: "MG-03", name: "Outage Cost", cat: "Management & Decisions", kit: "RAN · RF · Core Toolkit", value: "Puts a price on every site outage from the traffic its cells normally carry at that hour, and lists the repairs in the order of the money they would save.",
    intro: "Load the alarm history and the hourly traffic per cell for the same weeks, then set what a voice minute and a gigabyte earn you. A list of clusters and hub sites is optional. With it, an outage behind a failed hub is charged to the hub.",
    /*who*/ who: "For operations managers and for finance, when repair budgets are decided.", /*end*/
    /*limits*/ limits: [
      "It values lost traffic only. Penalties, customers who leave and calls made again later are not counted.",
      "Any traffic a site still carried during an outage is not taken off, so a partial fault that raises a service-down alarm is valued in full.",
      "The cause comes from the alarm seen up to three hours before the outage. It is the likely cause, not a confirmed one.",
      "An outage with no clear time is valued to the end of the files and listed apart. A forgotten clear can make it look larger than it was.",
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      if (!r.outages.length) return "No alarm in your files marks a cell or site as down, so there is no outage to value.";
      const t = r.roots[0], c = r.causes[0], n = r.outages.length;
      return `${n} ${n > 1 ? "outages" : "outage"} put <b>${TK.fmt(r.total, 0)}</b> of revenue at risk at your rates over ${TK.fmt(r.days, 0)} days. ${t.kids.length ? `Hub <b>${t.site}</b> and the ${t.kids.length} ${t.kids.length > 1 ? "sites" : "site"} behind it account` : `Site <b>${t.site}</b> accounts`} for <b>${TK.fmt(t.share, 0)} %</b> of it, and ${c.cause === "unknown cause" ? "most of the loss has no alarm that explains it" : `${c.cause} faults are the most costly cause`}.${r.opens.length ? ` ${r.opens.length} ${r.opens.length > 1 ? "outages have" : "outage has"} no clear time.` : ""}`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { outages: r.outages.length, total: r.total, minutes: TK.sum(r.outages.map((x) => x.mins)), gb: TK.sum(r.outages.map((x) => x.gb)), open: r.opens.map((x) => x.site).sort().join(", "), top5: r.roots.slice(0, 5).map((x) => x.site).join(", "), behind_top: r.roots.length ? r.roots[0].kids.slice().sort().join(", ") : "", noisiest: r.byAlarms.length ? r.byAlarms[0].n : 0 };
      r.causes.forEach((c) => { f[`cause ${c.cause}`] = c.value; }); r.clusters.forEach((c) => { f[`${c.cluster}`] = c.value; }); return f;
    }, /*end*/
    seeHint: "Revenue at risk by site, hub, cluster and cause, the alarms that are noise, and the repair order by value",
    tz: 120,
    inputs: [
      { id: "alarms", name: "Alarm history", get: "OSS fault export · ENM · U2020/MAE · NetAct · UME", fmt: "CSV · raise and clear times", accept: ".csv,.xlsx,.txt" },
      { id: "pm", name: "Hourly traffic per cell", get: "OSS PM export", fmt: "CSV · same months · voice and data, with the site", accept: ".csv,.xml,.xlsx,.zip,.txt" },
      { id: "deps", name: "Site dependencies", get: "Transmission and inventory teams", fmt: "CSV · site, cluster, hub it depends on", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "rmin", name: "Revenue per voice minute", get: "Finance", fmt: "Your rate, in your currency", field: { type: "number", value: 1, unit: "per minute", step: 0.01, min: 0, sample: true } },
      { id: "rgb", name: "Revenue per GB", get: "Finance", fmt: "Your rate, in your currency", field: { type: "number", value: 20, unit: "per GB", step: 0.1, min: 0, sample: true } },
      { id: "ctr", name: "Counters used", get: "Your PM counter names", fmt: "voice: name (Erl, s or min); data: name (MB, kB, GB)", field: { type: "text", value: "voice: voice_traffic_erl (Erl); data: data_volume_mb (MB)", sample: true } },
      { id: "down", name: "Service-down alarm names", get: "Your alarm catalogue", fmt: "Words that mark a cell or site down, separated by |", field: { type: "text", value: "out of service|cell down|site down|heartbeat lost", sample: true } },
    ],
    steps: ["Integrity check", "Time to UTC", "Raise and clear paired", "Normal traffic per hour", "Lost traffic valued", "Open outages flagged"],
    miss: "If an alarm has no clear time, the outage stays open and is listed apart. Without the list of hubs, every site is counted on its own.",
    sample, run, render,
    deliver: [
      { name: "Revenue_At_Risk_Ranking", fmt: ["xlsx", "png"], desc: "Sites, clusters and causes in order of the revenue they put at risk.", make: async (res, f) => (f === "png" ? (await TK.svgRaster(rankSvg(res), "png", 2)).bytes : rankXlsx(res)) },
      { name: "Outage_Cost_Report", fmt: ["pdf"], desc: "What the outages cost over the period, by cause and by site.", make: async (res, f) => costDoc(res, f) },
      { name: "Repair_Priority_List", fmt: ["xlsx"], desc: "The next repairs in order, with their cause, value and rate per year.", make: async (res) => repairXlsx(res) },
    ],
    money: { terms: [{ id: "a", label: "Outage minutes avoided" }, { id: "b", label: "Revenue per minute at those sites" }, { id: "c", label: "Recurring losses removed" }], ops: ["×", "+"], expr: "a*b+c", result: "Value per year", note: "Nothing is filled in here. The ranking above shows which sites the minutes belong to." },
    tech: [
      "Choosing which sites get the next batteries, generator visits or second transmission path.",
      "Showing finance what one hub failure costs, with the sites behind it counted in.",
      "Finding sites that raise many alarms and lose little money, so crews are sent elsewhere first.",
      "Comparing a cluster before and after a power or transmission project.",
    ],
  });
})();
