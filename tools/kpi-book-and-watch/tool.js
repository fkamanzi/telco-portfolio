
/* VOICE-05 KPI Book & Watch */
(function () {
  const HOUR = 3600000, DAY = 86400000, OFF = () => TK.time.defaultOffset * 60000;
  const lday = (t) => Math.floor((t + OFF()) / DAY), ldate = (d) => TK.fmtTime(d * DAY, { dateOnly: true }), lhour = (t) => new Date(t + OFF()).getUTCHours();
  const sg = (x) => { const a = Math.abs(x) < 0.005 ? 0 : x; return `${a > 0 ? "+" : a < 0 ? "−" : ""}${TK.fmt(Math.abs(a), 2)}`; };
  const plural = (n, w) => `${TK.fmt(n)} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : w + "s"}`;

  /* ---------- sample: two weeks of hourly voice PM from two clusters in two RAN releases and the IMS, the node inventory, and the three teams' formulas with the agreed book; counter names illustrative ---------- */
  function sample() {
    const rnd = TK.rng(805), LOC = 2 * HOUR, d0 = Date.UTC(2026, 8, 28) - LOC, ND = 14, H = (d, h) => d0 + d * DAY + h * HOUR;
    const loc = (t) => { const d = new Date(t + LOC); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:00`; };
    const nodes = [], inv = ["node,type,cluster,vendor,release"];
    ["North", "South"].forEach((cl) => { for (let i = 1; i <= 5; i++) nodes.push({ n: `ENB-${cl[0]}0${i}`, ty: "eNB", cl, rel: cl === "North" ? "A-23.2" : "A-23.4" }); for (let i = 1; i <= 3; i++) nodes.push({ n: `GNB-${cl[0]}0${i}`, ty: "gNB", cl, rel: "A-23.4" }); });
    nodes.forEach((x) => inv.push(`${x.n},${x.ty},${x.cl},Sample vendor A,${x.rel}`)); inv.push("P-CSCF-1,P-CSCF,Core,Sample vendor B,I-21.3", "S-CSCF-1,S-CSCF,Core,Sample vendor B,I-21.3");
    const prof = (h) => 0.25 + 0.75 * Math.exp(-Math.pow((h - 13) / 5.5, 2));
    const enbN = ["time,node,volte_setup_att,volte_setup_succ,volte_drop_abnormal,srvcc_att,srvcc_succ"], enbS = ["time,node,volte_setup_att,volte_setup_succ,volte_drop,srvcc_att,srvcc_succ"], gnb = ["time,node,epsfb_att,epsfb_succ,vonr_calls"], ims = ["time,node,ims_reg_att,ims_reg_succ"];
    for (let d = 0; d < ND; d++) for (let h = 0; h < 24; h++) {
      const t = H(d, h), after = t >= H(12, 22), today = d === 13;
      nodes.forEach((x) => {
        if (x.n === "ENB-N03" && d === 11 && h >= 2 && h <= 4) return;   // three hours never collected
        const p = prof(h), hit = after && x.cl === "South";
        if (x.ty === "eNB") { const att = Math.round(900 * p * (0.9 + 0.2 * rnd())), succ = Math.round(att * (0.9935 + 0.0015 * rnd() - (hit ? 0.0125 : 0))), drop = Math.round(succ * (0.0030 + 0.0006 * rnd() + (hit ? 0.0026 : 0))), sa = Math.round(succ * 0.04); let ss = sa; for (let j = 0; j < sa; j++) if (rnd() < 0.016) ss--; (x.cl === "North" ? enbN : enbS).push(`${loc(t)},${x.n},${att},${succ},${drop},${sa},${ss}`); }
        else { const share = 0.33 + 0.08 * (d / 13) + (today ? 0.02 : 0), calls = Math.round(500 * p * (0.9 + 0.2 * rnd())), von = Math.round(calls * share), fb = calls - von, fbs = Math.round(fb * (0.991 + 0.003 * rnd())); gnb.push(`${loc(t)},${x.n},${fb},${fbs},${von}`); }
      });
      ["P-CSCF-1"].forEach((n) => { const a = Math.round(26000 * prof(h) * (0.9 + 0.2 * rnd())); ims.push(`${loc(t)},${n},${a},${Math.round(a * (0.9958 + 0.0006 * rnd()))}`); });
    }
    enbS.push(enbS[1 + 9 * 5 * 24 + 10 * 5 + 2]);   // a re-export left one row twice
    const book = TK.xlsx.write([{ name: "KPIs", headers: ["kpi", "formula", "better", "unit", "team", "book", "reference"], rows: [
      ["IMS registration success", "100*ims_reg_succ/ims_reg_att", "higher", "%", "Core and IMS team", "yes", "successes over attempts"],
      ["VoLTE call setup success", "100*volte_setup_succ/volte_setup_att", "higher", "%", "RAN team", "yes", "successes over attempts, as 3GPP accessibility KPIs are built (TS 32.450)"],
      ["VoLTE drop rate", "100*volte_drop/volte_setup_succ", "lower", "%", "RAN team", "yes", "abnormal releases over established voice bearers, agreed by RAN, core and quality teams"],
      ["VoLTE drop rate", "100*volte_drop/volte_setup_att", "lower", "%", "Core team", "no", "team formula, attempts as denominator"],
      ["VoLTE drop rate", "100*(volte_drop + srvcc_att - srvcc_succ)/volte_setup_succ", "lower", "%", "Quality team", "no", "team formula, failed SRVCC counted as drops"],
      ["SRVCC success", "100*srvcc_succ/srvcc_att", "higher", "%", "RAN team", "yes", "successes over attempts"],
      ["EPS fallback success", "100*epsfb_succ/epsfb_att", "higher", "%", "RAN team", "yes", "successes over attempts"],
      ["VoNR share of 5G calls", "100*vonr_calls/(vonr_calls+epsfb_att)", "higher", "%", "Voice owner", "yes", "VoNR calls over all voice calls starting on 5G"],
    ] }, { name: "Names per release", headers: ["release", "counter_in_release", "book_name"], rows: [["A-23.2", "volte_drop_abnormal", "volte_drop"]] }], { title: "Voice KPI formulas: the agreed book and the teams' versions (illustrative counter names)" });
    return {
      ran: [{ name: "pm_enb_voice_north_A-23.2_hourly_14d.csv", data: enbN.join("\r\n") }, { name: "pm_enb_voice_south_A-23.4_hourly_14d.csv", data: enbS.join("\r\n") }, { name: "pm_gnb_voice_hourly_14d.csv", data: gnb.join("\r\n") }],
      core: [{ name: "pm_ims_registration_hourly_14d.csv", data: ims.join("\r\n") }],
      inv: [{ name: "voice_nodes_releases.csv", data: inv.join("\r\n") }],
      formulas: [{ name: "voice_kpi_formulas.xlsx", data: book }],
    };
  }

  /* ---------- analysis ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  const g = (r, i) => (i >= 0 ? String(r[i] === undefined || r[i] === null ? "" : r[i]).trim() : "");
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; ctx.step(0, "run");
    const K = TK.num(o.k), MIN = TK.num(o.min); if (!Number.isFinite(K) || !Number.isFinite(MIN)) ctx.fail('Set "Drift sensitivity" and "Smallest drift": alerts follow your rule, never a default.', [{ what: "Drift rule", how: "Your performance team's rule; the sample values are only examples." }]);
    // the book
    const KP = [], REN = new Map();
    for (const f of F.formulas || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re); const c = { k: I([/^(kpi|name|indicator)$/i]), fx: I([/^(formula|expression|definition)$/i]), b: I([/^(better|direction|good)$/i]), u: I([/^(unit|units)$/i]), tm: I([/^(team|owner|source)$/i]), bk: I([/^(book|agreed|official|reference[ _]?formula)$/i]), rf: I([/^(reference|note|basis)$/i]) }; const rn = { r: I([/^(release|version)$/i]), from: I([/^(counter[ _]?in[ _]?release|vendor[ _]?name|counter)$/i]), to: I([/^(book[ _]?name|standard[ _]?name|name[ _]?in[ _]?book)$/i]) };
      if (rn.r >= 0 && rn.from >= 0 && rn.to >= 0) { tb.rows.forEach((r) => { const rel = g(r, rn.r); if (!REN.has(rel)) REN.set(rel, new Map()); REN.get(rel).set(g(r, rn.from), g(r, rn.to)); }); continue; }
      if (c.k < 0 || c.fx < 0) continue; tb.rows.forEach((r) => { if (!g(r, c.fx)) return; KP.push({ kpi: g(r, c.k), fx: g(r, c.fx), formula: g(r, c.fx), lower: /lower|less|down/i.test(g(r, c.b)), unit: g(r, c.u) || "%", team: g(r, c.tm), book: c.bk < 0 || /^(y|yes|true|1|book)$/i.test(g(r, c.bk)), ref: g(r, c.rf) }); }); }
    if (!KP.length) ctx.fail("KPI formulas are needed: each KPI is written once, with its counters, before anything is computed.", [{ what: "KPI formulas", how: "Spreadsheet from your performance team: KPI, formula over counter names, better higher or lower; mark the agreed one per KPI; add a sheet of counter names per release where they differ." }]);
    const names = TK.uniq(KP.map((k) => k.kpi)), BOOK = names.map((n) => KP.find((k) => k.kpi === n && k.book) || KP.find((k) => k.kpi === n)), VARS = KP.filter((k) => !BOOK.includes(k));
    // inventory
    const INV = new Map(); for (const f of F.inv || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re), c = { n: I([/^(node|ne|name)$/i, /node/i]), t: I([/^(type|node[ _]?type)$/i]), cl: I([/^(cluster|area|region)$/i]), v: I([/^(vendor)$/i]), r: I([/release|version|sw/i]) }; if (c.n < 0) continue; tb.rows.forEach((r) => INV.set(g(r, c.n).toUpperCase(), { type: g(r, c.t), cluster: g(r, c.cl) || "All", vendor: g(r, c.v), rel: g(r, c.r) })); }
    // PM, duplicates out, every counter in its book name
    const pm = await TK.kpi.load(ctx, (F.ran || []).concat(F.core || []));
    if (!pm.rows.length) ctx.fail("Voice PM is needed: the book is computed from your counters.", [{ what: "Voice PM files", how: "OSS PM export (ENM, U2020/MAE, NetAct, UME) for the RAN, and the core and IMS element managers: 3GPP XML or CSV, 15-minute or hourly." }]);
    ctx.step(0, "ok", `${plural(names.length, "KPI")}, ${VARS.length} team variant(s); ${TK.fmt(pm.rows.length)} counter values from ${pm.meta.files.length} file(s), ${pm.objs.length} nodes, every ${TK.fmt(pm.step / 60, 0)} min; inventory: ${INV.size} nodes`);
    // missing intervals per node and day
    ctx.step(1, "run");
    const step = pm.step * 1000, perNode = new Map(), feeds = new Map(); pm.rows.forEach((r) => { if (!Number.isFinite(r.value)) return; if (!perNode.has(r.obj)) { perNode.set(r.obj, new Set()); feeds.set(r.obj, new Set()); } perNode.get(r.obj).add(r.t); feeds.get(r.obj).add(r.counter); });
    const d0 = lday(pm.from), d1 = lday(pm.to), days = []; for (let d = d0; d <= d1; d++) days.push(d);
    const perDay = Math.round(DAY / step), missing = [];
    perNode.forEach((ts, n) => days.forEach((d) => { const have = Array.from(ts).filter((t) => lday(t) === d).length; if (have < perDay) { const hs = []; for (let k = 0; k < perDay; k++) { const t = d * DAY - OFF() + k * step; if (!ts.has(t)) hs.push(t); } missing.push({ node: n, d, n: perDay - have, hs }); } }));
    ctx.step(1, missing.length ? "warn" : "ok", missing.length ? missing.map((m) => `${m.node} ${ldate(m.d)}: ${m.n} interval(s) missing, ${TK.fmtTime(m.hs[0] + OFF(), { timeOnly: true })} to ${TK.fmtTime(m.hs[m.hs.length - 1] + step + OFF(), { timeOnly: true })}`).join("; ") : "every interval present");
    ctx.step(2, "ok", `${TK.fmt(TK.time.stats.withZone)} timestamps carry their own zone, ${TK.fmt(TK.time.stats.noZone)} were read in ${TK.fmtOffset(TK.time.defaultOffset)}; days follow your local calendar`);
    ctx.step(3, pm.dup ? "warn" : "ok", pm.dup ? `${pm.dup} duplicate value(s) removed (the same node, interval and counter twice)` : "no duplicates");
    // names per release
    let renamed = 0; pm.rows.forEach((r) => { const inv = INV.get(String(r.obj).toUpperCase()); const m = inv && REN.get(inv.rel); if (m && m.has(r.counter)) { r.counter = m.get(r.counter); renamed++; } });
    feeds.forEach((set, n) => { const inv = INV.get(String(n).toUpperCase()), m = inv && REN.get(inv.rel); if (m) Array.from(set).forEach((x) => { if (m.has(x)) { set.delete(x); set.add(m.get(x)); } }); });
    const counters = TK.uniq(pm.rows.map((r) => r.counter)), needs = TK.uniq(KP.flatMap((k) => TK.expr.compile(k.fx).ids)), absent = needs.filter((c) => !counters.includes(c));
    ctx.step(4, absent.length ? "warn" : "ok", `${renamed ? `${TK.fmt(renamed)} values renamed to their book name (${Array.from(REN).map(([rel, m]) => `${rel}: ${Array.from(m).map(([a, b]) => `${a} is ${b}`).join(", ")}`).join("; ")})` : "every counter already in its book name"}${absent.length ? `; not in the files: ${absent.join(", ")} (a hyphen inside a name joins it: write a − b with spaces)` : ""}`);
    // KPIs per cluster and day; a day with a missing interval shows a gap and the request
    const clusterOf = (n) => (INV.get(String(n).toUpperCase()) || {}).cluster || "All", clusters = TK.uniq(pm.objs.map(clusterOf)).filter((c) => c !== "Core");
    const sums = new Map(); pm.rows.forEach((r) => { if (!Number.isFinite(r.value)) return; const k = `${clusterOf(r.obj)}|${lday(r.t)}`; if (!sums.has(k)) sums.set(k, {}); const s = sums.get(k); s[r.counter] = (s[r.counter] || 0) + r.value; const a = `ALL|${lday(r.t)}`; if (!sums.has(a)) sums.set(a, {}); const sa = sums.get(a); sa[r.counter] = (sa[r.counter] || 0) + r.value; });
    const gapOf = (ids, cl, d) => missing.filter((m) => m.d === d && (cl === "ALL" || clusterOf(m.node) === cl) && ids.some((id) => (feeds.get(m.node) || new Set()).has(id)));
    const val = (k, cl, d) => { const ids = TK.expr.compile(k.fx).ids, c = sums.get(`${cl}|${d}`); if (!c) return { v: NaN }; if (ids.some((id) => c[id] === undefined)) return { v: NaN, na: true }; const gp = gapOf(ids, cl, d); return { v: TK.kpi.val(k, { c }), gap: gp.length ? gp : null }; };
    const today = d1, scopes = ["ALL"].concat(clusters);
    const watch = BOOK.map((k) => { const per = {}; scopes.forEach((cl) => { const series = days.map((d) => Object.assign({ d }, val(k, cl, d))); const base = series.filter((p) => p.d < today && p.d >= today - 7 && Number.isFinite(p.v) && !p.gap).map((p) => p.v), med = TK.median(base), mad = TK.median(base.map((x) => Math.abs(x - med))) * 1.4826, now = series[series.length - 1]; const delta = now.v - med, bad = k.lower ? delta > 0 : delta < 0, lim = Math.max(K * mad, MIN); per[cl] = { series, med, mad, now, delta, alert: Number.isFinite(delta) && bad && Math.abs(delta) > lim && !now.gap, lim, na: series.every((p) => p.na) }; }); return { k, per }; });
    const alerts = watch.flatMap((w) => scopes.filter((cl) => w.per[cl].alert).map((cl) => ({ w, cl, p: w.per[cl] })));
    const sum7 = {}; days.slice(-8, -1).forEach((d) => Object.entries(sums.get(`ALL|${d}`) || {}).forEach(([c, v]) => (sum7[c] = (sum7[c] || 0) + v)));
    const variants = names.map((n) => { const vs = KP.filter((k) => k.kpi === n); if (vs.length < 2) return null; return { n, vs: vs.map((k) => ({ k, v: val(k, "ALL", today).v, v7: TK.kpi.val(k, { c: sum7 }) })) }; }).filter(Boolean);
    ctx.step(5, alerts.length ? "warn" : "ok", `${names.length} KPIs for ${ldate(today)} on ${scopes.length} scopes; ${alerts.length ? `left their baseline overnight: ${alerts.map((a) => `${a.w.k.kpi} ${a.cl === "ALL" ? "network" : a.cl} ${TK.fmt(a.p.now.v, 2)} ${a.w.k.unit} vs ${TK.fmt(a.p.med, 2)}`).join("; ")}` : "every KPI inside its baseline"}`);
    return { KP, BOOK, VARS, REN, INV, pm, missing, days, today, clusters, scopes, watch, alerts, variants, K, MIN, renamed, absent };
  }

  /* ---------- visuals ---------- */
  const fmtK = (w, v) => (Number.isFinite(v) ? `${TK.fmt(v, Math.abs(v) < 10 ? 2 : 1)} ${w.k.unit}` : "–");
  function tilesOf(res) {
    return res.watch.map((w) => { const p = w.per.ALL; const dpt = p.delta; return { k: w.k.kpi, v: p.now.gap ? "gap" : Number.isFinite(p.now.v) ? `${TK.fmt(p.now.v, Math.abs(p.now.v) < 10 ? 2 : 1)} ${w.k.unit}` : "gap", d: p.now.gap ? "intervals missing" : Number.isFinite(dpt) ? `${sg(dpt)} pt vs baseline${p.alert ? " · drift" : ""}` : "no baseline", state: p.alert ? "bad" : p.now.gap || !Number.isFinite(dpt) ? "warn" : "good", spark: p.series.slice(-8).map((x) => x.v).filter(Number.isFinite) }; });
  }
  function driftSvg(res) {
    const a = res.alerts.find((x) => x.cl !== "ALL") || res.alerts[0]; const w = a ? a.w : res.watch[1] || res.watch[0]; const xl = res.days.map((d, i) => ((res.days.length - 1 - i) % 2 === 0 ? ldate(d).slice(5) : ""));
    const ser = res.scopes.map((cl, i) => ({ name: cl === "ALL" ? "Network" : cl, values: w.per[cl].series.map((p) => (p.gap ? NaN : p.v)), color: ["var(--navy)", "var(--teal)", "var(--red)", "var(--purple)", "var(--amber)"][i % 5], dots: cl !== "ALL", dash: cl === "ALL" }));
    const p = w.per[a ? a.cl : "ALL"]; return { w, cl: a ? a.cl : "ALL", svg: TK.viz.line(ser, xl, { h: 260, ylabel: w.k.unit, yband: Number.isFinite(p.med) ? { lo: p.med - p.lim, hi: p.med + p.lim, label: `${a ? a.cl : "network"} baseline ± your rule` } : undefined, xstep: 1 }) };
  }
  function heatSvg(res) {
    const vals = res.watch.map((w) => res.scopes.map((cl) => { const p = w.per[cl]; if (!Number.isFinite(p.delta)) return NaN; const bad = w.k.lower ? p.delta > 0 : p.delta < 0, r = Math.min(1, Math.abs(p.delta) / (p.lim || 1)); return p.alert ? 0.9 : bad ? 0.2 + 0.25 * r : 0.1; })), txt = res.watch.map((w) => res.scopes.map((cl) => { const p = w.per[cl]; return p.now.gap ? "gap" : p.na ? "core-wide" : Number.isFinite(p.delta) ? sg(p.delta) : "–"; }));
    return TK.viz.heat(res.watch.map((w) => w.k.kpi), res.scopes.map((c) => (c === "ALL" ? "Network" : c)), vals, txt, { lw: 220, cw: 120 });
  }
  function variantSvg(res) {
    const v = res.variants[0]; if (!v) return "";
    return TK.viz.bars(v.vs.map((x) => ({ label: `${x.k.team}${x.k.book ? " · the book" : ""}`, sub: x.k.fx.replace(/\s+/g, ""), value: x.v7, text: `${TK.fmt(x.v7, 3)} ${x.k.unit}`, color: x.k.book ? "var(--teal)" : "var(--muted)" })), { lw: 420, vw: 90 });
  }
  function render(res, el) {
    el.append(TK.ui.tiles(tilesOf(res)));
    const ds = driftSvg(res); el.appendChild(TK.ui.card(`${ds.w.k.kpi} · day by day`, ds.svg, { svg: ds.svg, png: "KPI_Drift", src: `daily value per cluster · band: your baseline, the last 7 days ± ${res.K} spreads, at least ${res.MIN} pt · gaps: days with an interval missing` }));
    if (res.alerts.length) el.appendChild(TK.ui.card("Left their baseline overnight", TK.ui.findings(res.alerts.map((a) => ({ t: `${a.w.k.kpi} · ${a.cl === "ALL" ? "network" : a.cl}: ${fmtK(a.w, a.p.now.v)}`, x: `Baseline ${fmtK(a.w, a.p.med)}, ${a.p.delta >= 0 ? "up" : "down"} ${TK.fmt(Math.abs(a.p.delta), 2)} pt, beyond the ${TK.fmt(a.p.lim, 2)} pt your rule allows. Formula: ${a.w.k.fx}.`, tone: "red" })))));
    const hm = heatSvg(res); el.appendChild(TK.ui.card("Today against baseline, per cluster", hm, { svg: hm, png: "KPI_Heat", src: `${ldate(res.today)} minus the median of the 7 days before, in points` }));
    const vs = variantSvg(res); if (vs) el.appendChild(TK.ui.card(`One KPI, ${res.variants[0].vs.length} formulas · ${res.variants[0].n}`, vs, { svg: vs, png: "Formula_Variants", src: "each team's formula on the same counters, last 7 days · the book keeps one" }));
    if (res.missing.length) el.appendChild(TK.ui.card("Missing intervals: the gap and the request", TK.ui.table(["Node", "Day", "Intervals missing", "From", "To", "Request"], res.missing.map((m) => [m.node, ldate(m.d), m.n, TK.fmtTime(m.hs[0] + TK.time.defaultOffset * 60000, { noZone: true }), TK.fmtTime(m.hs[m.hs.length - 1] + res.pm.step * 1000 + TK.time.defaultOffset * 60000, { noZone: true }), `export the PM of ${m.node} for these intervals`])), { note: "The cluster's KPI for that day shows a gap, not an estimate." }));
    el.appendChild(TK.ui.card("The book", TK.ui.table(["KPI", "Formula", "Counters", "Better", "Owner", "Basis"], res.BOOK.map((k) => [k.kpi, k.fx, TK.expr.compile(k.fx).ids.join(", "), k.lower ? "lower" : "higher", k.team, k.ref]))));
  }

  /* ---------- deliverables ---------- */
  const bookRows = (res) => res.BOOK.map((k) => { const ids = TK.expr.compile(k.fx).ids; const nodes = TK.uniq(res.pm.rows.filter((r) => ids.includes(r.counter)).map((r) => r.obj)); const types = TK.uniq(nodes.map((n) => (res.INV.get(n.toUpperCase()) || {}).type || "?")), rels = TK.uniq(nodes.map((n) => (res.INV.get(n.toUpperCase()) || {}).rel || "?")); return [k.kpi, k.fx, ids.join(", "), types.join(", "), rels.join(", "), Array.from(res.REN).filter(([rel, m]) => rels.includes(rel) && Array.from(m.values()).some((b) => ids.includes(b))).map(([rel, m]) => `${rel}: ${Array.from(m).map(([a, b]) => `${a} is ${b}`).join(", ")}`).join("; "), k.lower ? "lower" : "higher", k.team, k.ref]; });
  async function bookDoc(res) {
    const blocks = [{ h: "One formula per KPI" }, { table: { headers: ["KPI", "Formula", "Node types", "Releases", "Names per release"], rows: bookRows(res).map((r) => [r[0], r[1], r[3], r[4], r[5] || "same names"]) } }];
    res.variants.forEach((v) => blocks.push({ h: `${v.n}: the teams' versions`, level: 2 }, { table: { headers: ["Team", "Formula", "Last 7 days", "In the book"], rows: v.vs.map((x) => [x.k.team, x.k.fx, `${TK.fmt(x.v7, 3)} ${x.k.unit}`, x.k.book ? "yes" : "no"]) } }));
    blocks.push({ h: "How the book is computed" }, { bullets: ["Counters are summed per cluster and day before the formula is applied, never averaged ratios.", "Counter names that differ by release are renamed to the book's name first.", "A day with an interval missing shows a gap and the request for the file, not an estimate."] });
    return TK.makeDoc({ title: "Voice KPI book", subtitle: `${res.BOOK.length} KPIs · counters, node types and releases`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }
  async function dashboard(res) {
    const blocks = [{ tiles: tilesOf(res).map((t) => ({ k: t.k, v: t.v, d: t.d, state: t.state })) }, { svg: heatSvg(res), caption: "Today against baseline, per cluster (points)" }, { svg: driftSvg(res).svg, caption: "The drifting KPI, day by day" }];
    res.watch.forEach((w) => blocks.push({ h: w.k.kpi, level: 2 }, { table: { headers: ["Scope"].concat(res.days.slice(-8).map((d) => ldate(d).slice(5))), rows: res.scopes.filter((cl) => !w.per[cl].na).map((cl) => [cl === "ALL" ? "Network" : cl].concat(w.per[cl].series.slice(-8).map((p) => (p.gap ? "gap" : Number.isFinite(p.v) ? TK.fmt(p.v, 2) : "–")))) } }));
    return TK.makeDoc({ title: `Voice watch · ${ldate(res.today)}`, subtitle: "Daily KPIs against baseline, per cluster", meta: TK.reportMeta(TK.S.ctx), blocks }, "html");
  }
  const alertTxt = (res) => [`Voice KPI drift · ${ldate(res.today)} · rule: beyond ${res.K} spreads of the last 7 days and at least ${res.MIN} pt`, ""].concat(res.alerts.length ? res.alerts.map((a) => `${a.w.k.kpi} · ${a.cl === "ALL" ? "network" : a.cl}: ${fmtK(a.w, a.p.now.v)} (baseline ${fmtK(a.w, a.p.med)}, ${a.p.delta >= 0 ? "+" : "−"}${TK.fmt(Math.abs(a.p.delta), 2)} pt)  formula ${a.w.k.fx}`) : ["No KPI left its baseline."], ["", res.missing.length ? `Gaps: ${res.missing.map((m) => `${m.node} ${ldate(m.d)} ${m.n} interval(s)`).join("; ")}` : "No interval missing.", "Prepared by Frutos"]).join("\r\n");

  TK.tool({
    code: "VOICE-05", name: "KPI Book & Watch", cat: "Voice toolkit", kit: "VoLTE · VoNR", value: "Keeps one agreed formula for each voice KPI, computes it for every cluster and day, and flags a KPI that moved away from its own last seven days.",
    intro: "Load at least eight days of voice PM from the radio network and your table of KPI formulas, with the agreed one marked. Files from the core and IMS and the node list with releases are optional. They add the registration KPIs and align counter names that changed between releases.",
    /*who*/ who: "For performance teams that report voice quality every morning.", /*end*/
    /*limits*/ limits: [
      "It compares a day with the seven days before it. A slow decline over months moves the baseline too and is not flagged.",
      "Public holidays and big events also leave the baseline. The alert says that a KPI moved, not why.",
      "A formula is taken as you wrote it. The tool shows how far your teams' versions differ, and the choice stays with you.",
      "A day with a missing interval has no value for that cluster, and no alert either.",
    ], /*end*/
    /*sources*/ sources: [
      ["3GPP TS 32.450", "https://www.3gpp.org/dynareport/32450.htm", "how accessibility and retainability KPIs are built for E-UTRAN"],
      ["3GPP TS 32.454", "https://www.3gpp.org/DynaReport/32454.htm", "KPI definitions for the IMS"],
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const n = r.watch.length, day = ldate(r.today), at = (c) => (c === "ALL" ? "the network" : c), a = TK.sortBy(r.alerts, (x) => -Math.abs(x.p.delta) / x.p.lim)[0], ks = TK.uniq(r.alerts.map((x) => x.w.k.kpi)), gp = r.watch.filter((w) => w.per.ALL.now.gap).length, nb = r.watch.filter((w) => !w.per.ALL.now.gap && !Number.isFinite(w.per.ALL.delta)).length;
      const s = a ? `<b>${ks.length} of ${n}</b> voice KPIs got worse than their last seven days allow on ${day}. The largest move is <b>${a.w.k.kpi}</b> in ${at(a.cl)}: ${fmtK(a.w, a.p.now.v)} against a usual ${fmtK(a.w, a.p.med)}.` : `No voice KPI that could be compared got worse than its last seven days allow on ${day}.`;
      return s + (gp ? ` ${gp} of ${n} network figures for that day have a gap because intervals are missing.` : "") + (nb ? ` ${plural(nb, "KPI")} had no complete day to compare with.` : "") + (!gp && r.missing.length ? ` ${plural(r.missing.length, "node-day")} earlier in the files ${r.missing.length > 1 ? "have" : "has"} missing intervals.` : "");
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { day: ldate(r.today), alerts: r.alerts.map((a) => `${a.w.k.kpi}/${a.cl}`).sort().join(", "), gaps: r.missing.length, missing_intervals: TK.sum(r.missing.map((m) => m.n)), duplicates: r.pm.dup, renamed: r.renamed };
      r.watch.forEach((w) => r.scopes.forEach((c) => { const p = w.per[c]; if (p.na) return; f[`${w.k.kpi}/${c}`] = p.now.v; f[`usual ${w.k.kpi}/${c}`] = Number.isFinite(p.med) ? p.med : "none"; })); r.variants.forEach((v) => v.vs.forEach((x) => { f[`${v.n} by ${x.k.team}`] = x.v7; })); return f;
    }, /*end*/
    seeHint: "Six voice KPIs today against their baseline, the drift measured, the book behind every number",
    tz: 120,
    inputs: [
      { id: "ran", name: "Voice PM files · RAN", get: "OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV · 15-min or hourly · two weeks or more", accept: ".xml,.csv,.zip,.gz,.xlsx,.txt" },
      { id: "core", name: "Voice PM files · core and IMS", get: "Core and IMS element managers", fmt: "XML or CSV · same granularity", accept: ".xml,.csv,.zip,.gz,.xlsx,.txt", optional: true },
      { id: "inv", name: "Node and release inventory", get: "OSS inventory export", fmt: "CSV · node, type, cluster, vendor, release", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "formulas", name: "Your current KPI formulas", get: "Your performance team", fmt: "Spreadsheet · KPI, formula, better, team, agreed · names per release", accept: ".xlsx,.csv,.txt" },
      { id: "k", name: "Drift sensitivity", get: "Your performance team's rule", fmt: "Spreads of the last 7 days a KPI may move before it alerts", field: { type: "number", value: 4, unit: "spreads", step: 0.5, min: 1, sample: true } },
      { id: "min", name: "Smallest drift", get: "Your performance team's rule", fmt: "A change smaller than this never alerts", field: { type: "number", value: 0.1, unit: "pt", step: 0.05, min: 0, sample: true } },
    ],
    steps: ["Integrity check", "Missing intervals listed", "Time to UTC", "Duplicates removed", "Names per release", "KPIs computed"],
    miss: "If a node lacks some intervals, the day is shown as a gap for its cluster and the missing hours are listed so that you can ask for the file again.",
    sample, run, render,
    deliver: [
      { name: "Voice_KPI_Book", fmt: ["xlsx", "pdf"], desc: "Each KPI with its formula, counters, node types and releases.", make: async (res, f) => (f === "pdf" ? bookDoc(res) : TK.xlsx.write([{ name: "Book", headers: ["KPI", "Formula", "Counters", "Node types", "Releases", "Names per release", "Better", "Owner", "Basis"], rows: bookRows(res) }, { name: "Team variants", headers: ["KPI", "Team", "Formula", "Last 7 days", "Today"], rows: res.variants.flatMap((v) => v.vs.map((x) => [v.n, x.k.team, x.k.fx, Math.round(x.v7 * 1000) / 1000, Math.round(x.v * 1000) / 1000])) }, { name: "Daily values", headers: ["KPI", "Scope", "Day", "Value", "Gap"], rows: res.watch.flatMap((w) => res.scopes.filter((cl) => !w.per[cl].na).flatMap((cl) => w.per[cl].series.map((p) => [w.k.kpi, cl === "ALL" ? "Network" : cl, ldate(p.d), Number.isFinite(p.v) && !p.gap ? Math.round(p.v * 1000) / 1000 : "", p.gap ? "interval missing" : ""]))) }], { title: "Voice KPI book" })) },
      { name: "Voice_Watch_Dashboard", fmt: ["html"], desc: "Daily values for each cluster against their baseline, as a page that opens in any browser.", make: async (res) => dashboard(res) },
      { name: "Drift_Alert_Daily", fmt: ["txt"], desc: "The KPIs that left their baseline, as a short text to send.", make: async (res) => alertTxt(res) },
    ],
    money: { terms: [{ id: "a", label: "Degraded days avoided" }, { id: "b", label: "Calls affected per day" }, { id: "c", label: "Revenue per call" }, { id: "d", label: "Reporting hours saved, valued" }], ops: ["×", "×", "+"], expr: "a*b*c+d", result: "Value per month", note: "All four values are yours. The table above shows which days left their baseline." },
    tech: [
      "The morning check, to see which cluster and which KPI changed overnight.",
      "Settling an argument between teams that quote different drop rates for the same day.",
      "After an upgrade that renamed counters, to keep one continuous history.",
      "Asking the OSS team for the exact node and hours missing from an export.",
    ],
  });
})();
