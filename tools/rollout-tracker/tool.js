
/* MG-07 Rollout Tracker */
(function () {
  const DAY = 86400000, HOUR = 3600000, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p2 = (n) => String(n).padStart(2, "0"), OFF = () => TK.time.defaultOffset * 60000;
  const lday = (t) => Math.floor((t + OFF()) / DAY), dayT = (d) => d * DAY - OFF();
  const ldate = (t) => (Number.isFinite(t) ? TK.fmtTime(t + OFF(), { dateOnly: true }) : "–");
  const short = (t) => { const d = new Date(t + OFF()); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
  const plural = (n, w) => `${TK.fmt(n)} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : w + "s"}`;
  const norm = (id) => String(id || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/([A-Z])0+(\d)/g, "$1$2");
  const STAGES = [["planned", "Planned", "var(--muted)"], ["built", "Built", "var(--navy)"], ["onair", "On air", "var(--teal)"], ["accepted", "Accepted", "var(--green)"]];
  const CREP = [[5, /on ?air|live|in service|commission/i, "on air"], [4, /integrat/i, "integrated"], [3, /install|erect|built|mounted/i, "installed"], [2, /civil|\bcw\b|foundation|tower/i, "civil works"], [1, /survey|acquisition|\bsa\b|design/i, "survey"]];

  /* ---------- sample: a 5G rollout plan in two phases, two contractors' progress reports in their own formats, five weeks of daily traffic per cell, acceptance results and the project tracker; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(707), LOC = 2 * HOUR, D = (y, m, d) => Date.UTC(y, m - 1, d) - LOC;
    const ds = (t) => { const d = new Date(t + LOC); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`; };
    const asOf = D(2026, 10, 11), REG = ["North", "South", "East", "West"];
    const sites = []; for (let i = 0; i < 320; i++) sites.push({ id: `S2${String(i + 1).padStart(3, "0")}`, i, rg: REG[i % 4], ctr: i % 2 ? "Contractor B" : "Contractor A", target: D(2026, 7, 1) + Math.floor((i / 320) * 140 + rnd() * 20) * DAY });
    // stages ranked by target date with some noise: 152 accepted, 46 on air not accepted, 43 built not on air, 79 not built
    sites.forEach((s) => (s.key = s.target + rnd() * 40 * DAY)); const order = sites.slice().sort((a, b) => a.key - b.key), st = new Map();
    order.forEach((s, k) => st.set(s, k < 152 ? "acc" : k < 198 ? "air" : k < 241 ? "built" : "plan"));
    const air = order.slice(152, 198), built = order.slice(198, 241), plan = order.slice(241);
    const hoFail = new Set(air.slice(0, 31)), dlFail = new Set(air.slice(31, 40)), pend = new Set(air.slice(40));
    const pw = new Set(built.slice(0, 29)), tx = new Set(built.slice(29, 37)), integ = new Set(built.slice(37, 41)), access = new Set(built.slice(41));
    const liveClaim = new Set(built.filter((s) => pw.has(s)).slice(0, 5).concat(built.filter((s) => tx.has(s)).slice(0, 2)));
    // dates
    // sites came on air at a steady pace over eleven weeks, the accepted ones first
    order.forEach((s, k) => { const g = st.get(s); if (g === "plan") { s.cw = rnd() < 0.45 ? asOf - Math.floor(5 + rnd() * 40) * DAY : NaN; s.sv = asOf - Math.floor(30 + rnd() * 90) * DAY; return; } if (g === "built") { s.inst = asOf - Math.floor(9 + rnd() * 50) * DAY; s.integ = s.inst + Math.floor(3 + rnd() * 6) * DAY; return; } s.air = asOf - Math.round((3 + ((197 - k) / 197) * 75 + (rnd() - 0.5) * 6) * DAY / DAY) * DAY; s.integ = s.air - Math.floor(2 + rnd() * 8) * DAY; s.inst = s.integ - Math.floor(3 + rnd() * 10) * DAY; if (g === "acc") s.accd = Math.min(asOf - DAY, s.air + Math.floor(7 + rnd() * 18) * DAY); });
    const planCsv = ["site_id,region,phase,target_on_air,contractor,cells"].concat(sites.map((s) => `${s.id},${s.rg},Phase 2,${ds(s.target)},${s.ctr},3`));
    for (let i = 1; i <= 120; i++) planCsv.push(`S3${String(i).padStart(3, "0")},${REG[i % 4]},Phase 3,${ds(D(2027, 1, 15) + Math.floor((i / 120) * 330) * DAY)},${i % 2 ? "Contractor B" : "Contractor A"},3`);
    // contractor reports in their own formats; contractor B writes ids in lower case with a dash
    const cA = [], cB = [], stage = (s) => { const g = st.get(s); if (g === "plan") return Number.isFinite(s.cw) ? ["Civil works", s.cw] : ["Survey done", s.sv]; if (liveClaim.has(s)) return ["On air", s.integ + 3 * DAY]; if (g === "built") return rnd() < 0.7 ? ["Integrated", s.integ] : ["Installed", s.inst]; return rnd() < 0.8 ? ["On air", s.air] : ["Integrated", s.integ]; };
    sites.forEach((s) => { const [stg, t] = stage(s); if (s.ctr === "Contractor A") cA.push([s.id, stg, ds(t)]); else cB.push([`${s.id.slice(0, 1).toLowerCase()}-${s.id.slice(1)}`, { "Survey done": "SURVEY", "Civil works": "CW", Installed: "INSTALLED", Integrated: "INTEGRATED", "On air": "LIVE" }[stg], ds(t)]); });
    cB.push(["s-1998", "INSTALLED", ds(asOf - 20 * DAY)], ["s-1999", "LIVE", ds(asOf - 12 * DAY)]);
    const ctrA = TK.xlsx.write([{ name: "Progress", headers: ["Site ID", "Status", "Status date", "Comment"], rows: cA.map((r) => r.concat([""])) }], { title: "Contractor A weekly progress (illustrative)" });
    const ctrB = ["site_code,progress,updated"].concat(cB.map((r) => r.join(",")));
    // daily traffic per cell for five weeks, from each site's first day on air; three sites on air that are not in the plan
    const t0 = asOf - 34 * DAY, tr = ["date,cell,dl_volume_mb"];
    const onAir = sites.filter((s) => Number.isFinite(s.air)).map((s) => ({ id: s.id, from: s.air })).concat([{ id: "S1999", from: asOf - 12 * DAY }, { id: "S2405", from: asOf - 30 * DAY }, { id: "S2406", from: asOf - 18 * DAY }]);
    for (let d = 0; d < 35; d++) { const t = t0 + d * DAY, dd = ds(t); onAir.forEach((s) => { if (t < s.from) return; for (let c = 1; c <= 3; c++) { const ramp = Math.min(1, 0.25 + (t - s.from) / (14 * DAY)), v = Math.max(0, 2600 * ramp * (0.6 + 0.8 * rnd()) * (c === 3 ? 0.7 : 1)); tr.push(`${dd},${s.id}-${c},${v.toFixed(0)}`); } }); }
    // acceptance results
    const TESTS = [["Coverage drive test", "%", 95, "≥"], ["DL throughput", "Mbps", 300, "≥"], ["UL throughput", "Mbps", 40, "≥"], ["Handover success", "%", 98, "≥"], ["VoNR call setup", "%", 98.5, "≥"]];
    const acc = [];
    sites.filter((s) => Number.isFinite(s.air) && !pend.has(s)).forEach((s) => { const when = Number.isFinite(s.accd) ? s.accd : s.air + Math.floor(6 + rnd() * 10) * DAY; TESTS.forEach(([n, u, th]) => { let v = u === "%" ? th + 0.3 + rnd() * (100 - th - 0.3) : th * (1.08 + rnd() * 0.5); if (n === "Handover success" && hoFail.has(s)) v = 95.2 + rnd() * 2.5; if (n === "DL throughput" && dlFail.has(s)) v = 180 + rnd() * 90; acc.push([s.id, n, Math.round(v * 10) / 10, th, u, (u === "%" ? v >= th : v >= th) ? "PASS" : "FAIL", ds(Math.min(asOf, when))]); }); });
    const accX = TK.xlsx.write([{ name: "Acceptance", headers: ["site", "test", "value", "threshold", "unit", "result", "date"], rows: acc }], { title: "Acceptance results, criteria as agreed in the contract (illustrative)" });
    // project tracker
    const bl = [["id", "site", "blocker", "category", "owner", "raised", "due", "status"]]; let bn = 1; const B = (s, txt, cat, own, raised, due, status) => bl.push([`BLK-${String(bn++).padStart(3, "0")}`, s.id.toLowerCase(), txt, cat, own, ds(raised), ds(due), status || "Open"]);
    pw.forEach((s) => B(s, "Grid power connection pending", "Power", "Utility liaison", s.integ, s.integ + Math.floor(14 + rnd() * 30) * DAY));
    tx.forEach((s) => B(s, "Fibre backhaul not delivered", "Transmission", "Transmission team", s.inst, s.inst + Math.floor(20 + rnd() * 25) * DAY));
    integ.forEach((s) => B(s, "Integration slot not booked", "Integration", "NOC integration", s.integ, s.integ + 7 * DAY));
    access.forEach((s) => B(s, "Site access refused by landlord", "Access", "Site acquisition", s.inst, s.inst + 21 * DAY));
    hoFail.forEach((s) => B(s, "Handover success below acceptance", "Acceptance KPI", "RF optimisation", s.air + 10 * DAY, s.air + Math.floor(20 + rnd() * 20) * DAY));
    dlFail.forEach((s) => B(s, "DL throughput below acceptance", "Acceptance KPI", "RF optimisation", s.air + 10 * DAY, s.air + 30 * DAY));
    pend.forEach((s) => B(s, "Acceptance drive test not scheduled", "Acceptance", s.ctr, s.air + 5 * DAY, s.air + 15 * DAY));
    plan.slice(0, 40).forEach((s, k) => B(s, k % 3 === 0 ? "Building permit pending" : k % 3 === 1 ? "Lease not signed" : "Civil works delayed", k % 3 === 2 ? "Civil works" : "Site acquisition", k % 3 === 0 ? "Permits office" : k % 3 === 1 ? "Site acquisition" : s.ctr, s.sv, s.target - 30 * DAY));
    sites.filter((s) => st.get(s) === "acc").slice(0, 30).forEach((s) => B(s, "Grid power connection pending", "Power", "Utility liaison", s.inst, s.integ, "Closed"));
    const trk = ["id,site,blocker,category,owner,raised,due,status"].concat(bl.slice(1).map((r) => r.map((x) => (/,/.test(x) ? `"${x}"` : x)).join(",")));
    return {
      plan: [{ name: "rollout_plan_5g.csv", data: planCsv.join("\r\n") }],
      rep: [{ name: "contractor_A_progress.xlsx", data: ctrA }, { name: "contractor_B_progress.csv", data: ctrB.join("\r\n") }],
      cells: [{ name: "cell_daily_traffic_5w.csv", data: tr.join("\r\n") }],
      acc: [{ name: "acceptance_results.xlsx", data: accX }, { name: "project_tracker_blockers.csv", data: trk.join("\r\n") }],
    };
  }

  /* ---------- readers ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  const g = (r, i) => (i >= 0 ? String(r[i] === undefined || r[i] === null ? "" : r[i]).trim() : "");
  const siteCol = (tb) => tb.idx([/^(site|site[ _]?id|site[ _]?code|site[ _]?name|site[ _]?ref|location[ _]?id)$/i, /site/i]);
  const cellToSite = (c) => { const s = String(c); const m = /^(.*?)[-_ /][A-Z]?\d{1,2}$/i.exec(s); return m ? m[1] : s.replace(/[A-Z]$/i, ""); };

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const need = (id, label) => { const v = TK.num(o[id]); if (!Number.isFinite(v) || v < 0) ctx.fail(`Set "${label}": a site is on air by your rule, never by a default.`, [{ what: label, how: "Your on-air rule; the sample value is only an example." }]); return v; };
    const S = { mb: need("mb", "On-air traffic"), days: Math.max(1, Math.round(need("days", "Days with traffic"))) };
    ctx.step(0, "run");
    // plan
    const PL = new Map(); let planRows = 0;
    for (const f of F.plan || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re), c = { s: siteCol(tb), ph: I([/^(phase|wave|batch|programme|program|project)$/i]), tg: I([/^(target[ _]?(on[ _]?air|date)?|planned[ _]?(on[ _]?air|date)|due|rfs|ready[ _]?for[ _]?service)$/i, /target|planned/i]), rg: I([/^(region|area|cluster|zone)$/i]), ct: I([/^(contractor|vendor|partner|supplier)$/i]), cl: I([/^(cells|cell[ _]?count|sectors)$/i]) }; if (c.s < 0) continue; tb.rows.forEach((r) => { const id = g(r, c.s); if (!id) return; planRows++; PL.set(norm(id), { id, key: norm(id), phase: g(r, c.ph) || "All", target: TK.parseTime(g(r, c.tg)), region: g(r, c.rg), ctr: g(r, c.ct), cells: TK.num(r[c.cl]) }); }); }
    if (!PL.size) ctx.fail("No rollout plan came in: every stage is counted against the planned sites.", [{ what: "Rollout plan", how: "From the project office: site, target date, phase; XLSX or CSV." }]);
    // contractor reports: the furthest stage each one reports
    const CR = new Map(), crFiles = [], refs = [];
    for (const f of F.rep || []) { if (/\.pdf$/i.test(f.name)) { refs.push(f.name); continue; } for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re), c = { s: siteCol(tb), st: I([/^(status|progress|stage|state|milestone)$/i, /status|progress|stage/i]), d: I([/^(status[ _]?date|date|updated|update[ _]?date|as[ _]?of|reported)$/i, /date|updated/i]) }; if (c.s < 0 || c.st < 0) continue; crFiles.push(f.name); tb.rows.forEach((r) => { const id = g(r, c.s), sv = g(r, c.st); if (!id || !sv) return; const m = CREP.find(([, re]) => re.test(sv)); if (!m) return; const k = norm(id), x = CR.get(k); const rec = { id, lvl: m[0], name: m[2], raw: sv, t: TK.parseTime(g(r, c.d)), src: f.name }; if (!x || rec.lvl > x.lvl || (rec.lvl === x.lvl && rec.t > x.t)) CR.set(k, rec); }); } }
    // traffic per site and day
    const TR = new Map(); let trRows = 0, lastDay = -Infinity, firstDay = Infinity;
    for (const f of F.cells || []) { const ds = await TK.kpi.load(ctx, [f]); const vc = ds.counters.find((c) => /volume|traffic|mb|gb|bytes|throughput|users|erl/i.test(c)) || ds.counters[0]; const gb = /gb/i.test(vc) ? 1024 : /kb/i.test(vc) ? 1 / 1024 : /bytes/i.test(vc) ? 1 / 1048576 : 1; ds.rows.forEach((r) => { if (r.counter !== vc || !Number.isFinite(r.value)) return; trRows++; const sk = r.extra && Object.keys(r.extra).find((k) => /site/i.test(k)), site = sk ? String(r.extra[sk]) : cellToSite(r.obj), k = norm(site), d = lday(r.t); if (!TR.has(k)) TR.set(k, { id: site, days: new Map(), cells: new Set() }); const x = TR.get(k); x.days.set(d, (x.days.get(d) || 0) + r.value * gb); x.cells.add(r.obj); if (d > lastDay) lastDay = d; if (d < firstDay) firstDay = d; }); }
    // acceptance results and the project tracker
    const AC = new Map(), BL = []; let acRows = 0;
    for (const f of F.acc || []) for (const tb of await tablesOf(f)) {
      const I = (re) => tb.idx(re), s = siteCol(tb);
      const ac = { t: I([/^(test|kpi|check|criterion|criteria|item)$/i, /test|kpi|check/i]), r: I([/^(result|status|verdict|outcome|pass[ _/]?fail)$/i]), v: I([/^(value|measured|result[ _]?value)$/i]), th: I([/^(threshold|target|criterion[ _]?value|limit)$/i]), u: I([/^(unit|units)$/i]), d: I([/^(date|tested|test[ _]?date|run[ _]?date)$/i, /date/i]) };
      const bc = { b: I([/^(blocker|issue|description|risk|problem|title)$/i, /blocker|issue/i]), cat: I([/^(category|type|area|class)$/i]), ow: I([/^(owner|assignee|responsible|action[ _]?owner)$/i, /owner/i]), du: I([/^(due|due[ _]?date|target[ _]?date|eta)$/i, /due/i]), ra: I([/^(raised|opened|created|date[ _]?raised)$/i, /raised|opened|created/i]), st: I([/^(status|state)$/i]), id: I([/^(id|ref|blocker[ _]?id)$/i]) };
      if (s < 0) continue;
      if (bc.b >= 0 && bc.ow >= 0) { tb.rows.forEach((r) => { const id = g(r, s); if (!id) return; BL.push({ ref: g(r, bc.id), id, key: norm(id), what: g(r, bc.b), cat: g(r, bc.cat) || "Unclassified", owner: g(r, bc.ow) || "no owner", due: TK.parseTime(g(r, bc.du)), raised: TK.parseTime(g(r, bc.ra)), open: !/clos|done|resolv|cancel/i.test(g(r, bc.st)), src: f.name }); }); continue; }
      if (ac.t >= 0 && ac.r >= 0) tb.rows.forEach((r) => { const id = g(r, s); if (!id) return; acRows++; const k = norm(id); if (!AC.has(k)) AC.set(k, { id, tests: new Map() }); const x = AC.get(k), test = g(r, ac.t), t = TK.parseTime(g(r, ac.d)), rec = { pass: /pass|ok|accepted|success|^y/i.test(g(r, ac.r)) && !/fail/i.test(g(r, ac.r)), v: TK.num(r[ac.v]), th: TK.num(r[ac.th]), u: g(r, ac.u), t, raw: g(r, ac.r) }; const p = x.tests.get(test); if (!p || !(p.t > t)) x.tests.set(test, rec); });
    }
    if (!(lastDay > -Infinity)) ctx.fail("No daily traffic came in: a site is on air only when the network shows it.", [{ what: "Cells and daily traffic", how: "OSS PM export: one row per cell and day with the traffic volume, for the last weeks." }]);
    const asOf = lastDay;
    BL.forEach((b) => { b.raw = b.id; if (PL.has(b.key)) b.id = PL.get(b.key).id; });   // shown with the plan's own id
    ctx.step(0, "ok", `plan: ${TK.fmt(PL.size)} sites${planRows > PL.size ? ` (${planRows - PL.size} listed twice)` : ""} in ${TK.uniq(Array.from(PL.values()).map((p) => p.phase)).join(", ")}; contractor reports: ${TK.fmt(CR.size)} sites from ${crFiles.join(", ") || "none"}${refs.length ? `; ${refs.join(", ")} kept as reference only` : ""}; traffic: ${TK.fmt(trRows)} cell-days for ${TK.fmt(TR.size)} sites, ${Number.isFinite(firstDay) ? `${ldate(dayT(firstDay))} to ${ldate(dayT(lastDay))}` : "none"}; acceptance: ${TK.fmt(acRows)} results for ${TK.fmt(AC.size)} sites; tracker: ${TK.fmt(BL.length)} blockers, ${TK.fmt(BL.filter((b) => b.open).length)} open`);

    // step 1: site ids matched across the sources
    ctx.step(1, "run");
    const raw = new Map(); const seen = (src, id) => { const k = norm(id); if (!raw.has(k)) raw.set(k, new Set()); raw.get(k).add(`${src}:${id}`); };
    PL.forEach((p) => seen("plan", p.id)); CR.forEach((c) => seen("contractor", c.id)); TR.forEach((t) => seen("traffic", t.id)); AC.forEach((a) => seen("acceptance", a.id)); BL.forEach((b) => seen("tracker", b.id));
    const variants = Array.from(raw.values()).filter((s) => TK.uniq(Array.from(s).map((x) => x.split(":")[1])).length > 1).length;
    const only = (has, not) => Array.from(has.keys()).filter((k) => !PL.has(k));
    const crNo = only(CR), trNo = only(TR), acNo = only(AC), blNo = TK.uniq(BL.filter((b) => !PL.has(b.key)).map((b) => b.key));
    ctx.step(1, crNo.length + trNo.length + acNo.length + blNo.length ? "warn" : "ok", `ids matched after removing case, separators and leading zeros: ${TK.fmt(variants)} sites written differently across sources; not in the plan: ${crNo.length} in contractor reports, ${trNo.length} carrying traffic, ${acNo.length} in acceptance, ${blNo.length} in the tracker`);

    // step 2: on air from the network
    ctx.step(2, "run");
    const win0 = asOf - 6; let onAirN = 0;
    TR.forEach((x) => { const dd = Array.from(x.days.entries()).sort((a, b) => a[0] - b[0]); x.firstD = (dd.find(([, v]) => v >= S.mb) || [NaN])[0]; x.lastD = (dd.slice().reverse().find(([, v]) => v >= S.mb) || [NaN])[0]; x.recent = dd.filter(([d, v]) => d >= win0 && d <= asOf && v >= S.mb).length; x.on = x.recent >= S.days; x.avg = TK.mean(dd.filter(([d]) => d >= win0).map(([, v]) => v)); x.before = x.firstD === firstDay; if (x.on) onAirN++; });
    ctx.step(2, "ok", `${TK.fmt(onAirN)} sites on air by your rule: at least ${TK.fmt(S.mb)} MB on ${S.days} of the 7 days to ${ldate(dayT(asOf))}; ${TK.fmt(TR.size - onAirN)} carried traffic earlier but not now`);

    // step 3 and 4: acceptance and blockers joined; each planned site's furthest stage, with evidence
    ctx.step(3, "run");
    const sites = Array.from(PL.values()).map((p) => {
      const c = CR.get(p.key), t = TR.get(p.key), a = AC.get(p.key), bl = BL.filter((b) => b.key === p.key);
      const tests = a ? Array.from(a.tests.entries()).map(([n, r]) => Object.assign({ n }, r)) : [], failing = tests.filter((x) => !x.pass), accepted = tests.length > 0 && !failing.length;
      const onair = !!(t && t.on), built = onair || !!(c && c.lvl >= 3) || !!(t && Number.isFinite(t.firstD)) || tests.length > 0;
      const stage = accepted && onair ? "accepted" : onair ? "onair" : built ? "built" : "planned";
      const ev = { built: c && c.lvl >= 3 ? `${c.src.replace(/\.[a-z]+$/i, "")}: ${c.raw} ${ldate(c.t)}` : t && Number.isFinite(t.firstD) ? `traffic since ${ldate(dayT(t.firstD))}` : tests.length ? "acceptance results exist" : "", onair: t ? (t.on ? `${t.recent} of 7 days ≥ ${TK.fmt(S.mb)} MB, ${t.cells.size} cells, ${TK.fmt(t.avg / 1024, 1)} GB a day${t.before ? `, on air before ${ldate(dayT(firstDay))}` : `, since ${ldate(dayT(t.firstD))}`}` : Number.isFinite(t.lastD) ? `last traffic ${ldate(dayT(t.lastD))}` : "no traffic above your rule") : "no traffic in the files", accepted: tests.length ? (accepted ? `${tests.length} of ${tests.length} tests passed, last ${ldate(Math.max(...tests.map((x) => x.t).filter(Number.isFinite)))}` : `${failing.length} of ${tests.length} failing: ${failing.map((x) => `${x.n}${Number.isFinite(x.v) ? ` ${TK.fmt(x.v, 1)}${x.u && x.u !== "%" ? ` ${x.u}` : x.u === "%" ? " %" : ""}${Number.isFinite(x.th) ? ` vs ${TK.fmt(x.th, 1)}` : ""}` : ""}`).join("; ")}`) : "no acceptance result" };
      const accT = accepted ? Math.max(...tests.map((x) => x.t).filter(Number.isFinite)) : NaN;
      return Object.assign({}, p, { c, t, a, tests, failing, accepted, onair, built, stage, ev, bl, open: bl.filter((b) => b.open), accT, builtT: c && c.lvl >= 3 && Number.isFinite(c.t) ? c.t : t && Number.isFinite(t.firstD) ? dayT(t.firstD) : NaN, airT: t && Number.isFinite(t.firstD) ? dayT(t.firstD) : NaN, late: Number.isFinite(p.target) && p.target < dayT(asOf) && !onair });
    });
    const phases = TK.uniq(sites.map((s) => s.phase)), act = phases.map((ph) => ({ ph, n: sites.filter((s) => s.phase === ph).length, open: sites.filter((s) => s.phase === ph && s.stage !== "accepted" && s.stage !== "planned").length })).sort((a, b) => b.open - a.open || b.n - a.n)[0].ph;
    const AS = sites.filter((s) => s.phase === act), cnt = (k) => AS.filter((s) => ["planned", "built", "onair", "accepted"].indexOf(s.stage) >= ["planned", "built", "onair", "accepted"].indexOf(k)).length;
    const F4 = { planned: AS.length, built: cnt("built"), onair: cnt("onair"), accepted: cnt("accepted") };
    const naa = AS.filter((s) => s.stage === "onair"), failBy = new Map(); naa.forEach((s) => (s.failing.length ? s.failing : [{ n: s.tests.length ? "other" : "no acceptance result yet" }]).forEach((x) => failBy.set(x.n, (failBy.get(x.n) || 0) + 1)));
    ctx.step(3, "ok", `${act}: ${TK.fmt(F4.accepted)} of ${TK.fmt(F4.onair)} on-air sites accepted; the ${TK.fmt(naa.length)} not accepted: ${Array.from(failBy).sort((a, b) => b[1] - a[1]).map(([n, k]) => `${k} ${n}`).join(", ")}`);
    ctx.step(4, "run");
    const bno = AS.filter((s) => s.stage === "built"), catBy = new Map(); bno.forEach((s) => { const cats = TK.uniq(s.open.map((b) => b.cat)); (cats.length ? cats : ["no open blocker in the tracker"]).forEach((c) => catBy.set(c, (catBy.get(c) || 0) + 1)); });
    const openBl = BL.filter((b) => b.open && PL.has(b.key)), overdue = openBl.filter((b) => Number.isFinite(b.due) && b.due < dayT(asOf)), noOwner = openBl.filter((b) => !b.owner || b.owner === "no owner"), noDue = openBl.filter((b) => !Number.isFinite(b.due));
    ctx.step(4, overdue.length || noOwner.length ? "warn" : "ok", `${TK.fmt(openBl.length)} open blockers joined to their sites: ${TK.fmt(overdue.length)} past their due date, ${noOwner.length} without an owner, ${noDue.length} without a date; built but not on air: ${Array.from(catBy).sort((a, b) => b[1] - a[1]).map(([c, k]) => `${k} ${c.toLowerCase()}`).join(", ")}`);

    // step 5: mismatches between the sources
    const MM = [];
    sites.forEach((s) => { if (s.c && s.c.lvl === 5 && !s.onair) MM.push({ kind: "Reported live, no traffic", site: s.id, sev: 3, detail: `${s.c.src}: "${s.c.raw}" ${ldate(s.c.t)}; ${s.ev.onair}` }); if (s.accepted && !s.onair) MM.push({ kind: "Accepted, not carrying traffic", site: s.id, sev: 2, detail: `${s.ev.accepted}; ${s.ev.onair}` }); if (s.onair && !(s.c && s.c.lvl >= 3)) MM.push({ kind: "On air, contractor report behind", site: s.id, sev: 1, detail: `${s.ev.onair}; contractor: ${s.c ? `"${s.c.raw}" ${ldate(s.c.t)}` : "no report"}` }); });
    trNo.forEach((k) => { const t = TR.get(k); MM.push({ kind: "Carrying traffic, not in the plan", site: t.id, sev: 3, detail: `${t.on ? "on air" : "traffic until " + ldate(dayT(t.lastD))}, ${t.cells.size} cells since ${ldate(dayT(t.firstD))}` }); });
    crNo.forEach((k) => { const c = CR.get(k); MM.push({ kind: "In a contractor report, not in the plan", site: c.id, sev: 2, detail: `${c.src}: "${c.raw}" ${ldate(c.t)}` }); });
    acNo.forEach((k) => MM.push({ kind: "In acceptance results, not in the plan", site: AC.get(k).id, sev: 2, detail: "" }));
    blNo.forEach((k) => MM.push({ kind: "In the tracker, not in the plan", site: BL.find((b) => b.key === k).id, sev: 1, detail: BL.find((b) => b.key === k).what }));
    MM.sort((a, b) => b.sev - a.sev || a.kind.localeCompare(b.kind));
    const mmBy = TK.groupBy(MM, (m) => m.kind);
    ctx.step(5, MM.length ? "warn" : "ok", MM.length ? Array.from(mmBy).map(([k, ms]) => `${ms.length} ${k.toLowerCase()}`).join("; ") + "; listed to resolve, never assumed" : "every source agrees");

    // the weekly trend for the active phase
    const wkEnd = []; for (let w = 9; w >= 0; w--) if (asOf - 7 * w >= firstDay + 6) wkEnd.push(asOf - 7 * w);
    const trend = wkEnd.map((d) => { const e = dayT(d + 1); return { d, planned: AS.filter((s) => s.target < e).length, built: AS.filter((s) => s.built && Number.isFinite(s.builtT) && s.builtT < e).length, onair: AS.filter((s) => s.t && Number.isFinite(s.t.firstD) && s.t.firstD <= d && (s.onair || (Number.isFinite(s.t.lastD) && s.t.lastD >= d))).length, accepted: AS.filter((s) => s.accepted && s.onair && Number.isFinite(s.accT) && s.accT < e).length }; });
    // what the week says
    const fd = [];
    fd.push({ t: `Of ${TK.fmt(F4.planned)} sites planned for ${act.toLowerCase()}, ${TK.fmt(F4.built)} are built, ${TK.fmt(F4.onair)} on air and ${TK.fmt(F4.accepted)} accepted`, x: `On air is read from the network: at least ${TK.fmt(S.mb)} MB on ${S.days} of the 7 days to ${ldate(dayT(asOf))}. ${TK.fmt(AS.filter((s) => s.late).length)} sites are past their target date and not on air.`, tone: "navy" });
    const topCat = Array.from(catBy).sort((a, b) => b[1] - a[1]); if (bno.length) fd.push({ t: `${plural(bno.length, "built site")} not on air${topCat[0] ? `, ${topCat[0][1]} waiting on ${topCat[0][0].toLowerCase()}` : ""}`, x: topCat.map(([c, k]) => `${k} ${c.toLowerCase()}`).join(", ") + `. Owners: ${TK.uniq(bno.flatMap((s) => s.open.map((b) => b.owner))).slice(0, 5).join(", ")}; ${TK.fmt(bno.filter((s) => s.open.some((b) => Number.isFinite(b.due) && b.due < dayT(asOf))).length)} with a blocker past its date.`, tone: "amber" });
    const topFail = Array.from(failBy).sort((a, b) => b[1] - a[1]); if (naa.length) fd.push({ t: `${plural(naa.length, "on-air site")} not accepted${topFail[0] && topFail[0][1] >= naa.length / 2 ? `, mostly on ${topFail[0][0]}` : ""}`, x: topFail.map(([n, k]) => `${k} ${n}`).join(", ") + ".", tone: "amber" });
    const live = MM.filter((m) => m.kind === "Reported live, no traffic"); if (live.length) fd.push({ t: `${plural(live.length, "site")} reported live by contractors carry no traffic`, x: live.map((m) => m.site).join(", ") + ": checked against the network the same week.", tone: "red" });
    const notPl = MM.filter((m) => /not in the plan/.test(m.kind)); if (notPl.length) fd.push({ t: `${plural(notPl.length, "site")} found in other sources but not in the plan`, x: Array.from(TK.groupBy(notPl, (m) => m.kind)).map(([k, ms]) => `${k.toLowerCase()}: ${ms.map((m) => m.site).join(", ")}`).join("; ") + ".", tone: "red" });
    if (overdue.length) { const byO = Array.from(TK.groupBy(overdue, (b) => b.owner)).sort((a, b) => b[1].length - a[1].length); fd.push({ t: `${plural(overdue.length, "open blocker")} past their due date`, x: byO.slice(0, 4).map(([ow, bs]) => `${ow} ${bs.length}`).join(", ") + (noOwner.length || noDue.length ? `. ${noOwner.length} open blockers have no owner and ${noDue.length} no date.` : "."), tone: "red" }); }
    return { S, sites, AS, act, phases, F4, naa, bno, failBy, catBy, MM, mmBy, openBl, overdue, trend, asOf, firstDay, fd, BL, PL };
  }

  /* ---------- visuals ---------- */
  function funnelSvg(res) {
    const F4 = res.F4, w = 800, h = 300, T = 40, L = 130, R = 260, bh = 46, gap = 18, mx = Math.max(F4.planned, 1); let s = `<text x="0" y="22" class="vt">${TK.esc(res.act)} · ${ldate(dayT(res.asOf))}</text>`;
    STAGES.forEach(([k, n, c], i) => { const v = F4[k], y = T + i * (bh + gap), wd = Math.max(4, ((w - L - R) * v) / mx), x = L + ((w - L - R) - wd) / 2; s += `<text x="0" y="${y + bh / 2 + 6}" class="vl">${n}</text><rect x="${x}" y="${y}" width="${wd}" height="${bh}" rx="8" fill="${c}"/><text x="${L + (w - L - R) / 2}" y="${y + bh / 2 + 6}" text-anchor="middle" class="vv" fill="var(--surface)">${TK.fmt(v)}</text>`; if (i) { const prev = F4[STAGES[i - 1][0]], drop = prev - v; s += `<text x="${w - R + 16}" y="${y + bh / 2 - 2}" class="vl" fill="${drop ? "var(--red)" : "var(--green)"}">${drop ? `−${TK.fmt(drop)}` : "none lost"}</text><text x="${w - R + 16}" y="${y + bh / 2 + 15}" class="vs">${TK.esc(i === 1 ? "not built yet" : i === 2 ? `built, not on air` : "on air, not accepted")}</text>`; } });
    return TK.viz.svg(w, h, s);
  }
  function trendSvg(res) {
    const W = res.trend, xl = W.map((x) => short(dayT(x.d))), ser = [{ name: "Planned by now", values: W.map((x) => x.planned), color: "var(--muted)", dash: true }, { name: "Built", values: W.map((x) => x.built), color: "var(--navy)" }, { name: "On air", values: W.map((x) => x.onair), color: "var(--teal)", dots: true }, { name: "Accepted", values: W.map((x) => x.accepted), color: "var(--green)" }];
    return TK.viz.line(ser, xl, { h: 260, ylabel: "sites", ymin: 0, xstep: 1 });
  }
  function holdSvg(res) {
    const items = Array.from(res.catBy).sort((a, b) => b[1] - a[1]).map(([c, k]) => ({ label: c, sub: "built, not on air", value: k, text: TK.fmt(k), color: "var(--amber)" })).concat(Array.from(res.failBy).sort((a, b) => b[1] - a[1]).map(([n, k]) => ({ label: n, sub: "on air, not accepted", value: k, text: TK.fmt(k), color: "var(--purple)" })));
    if (!items.length) return ""; return TK.viz.bars(items, { lw: 300, vw: 60 });
  }
  function ownerSvg(res) {
    const by = Array.from(TK.groupBy(res.openBl, (b) => b.owner)).map(([ow, bs]) => ({ ow, n: bs.length, od: bs.filter((b) => Number.isFinite(b.due) && b.due < dayT(res.asOf)).length })).sort((a, b) => b.n - a.n).slice(0, 10); if (!by.length) return "";
    return TK.viz.bars(by.map((x) => ({ label: x.ow, sub: `${x.od} past their date`, value: x.n, text: TK.fmt(x.n), color: x.od ? "var(--red)" : "var(--navy)", tag: x.od ? `${x.od} LATE` : "", tagColor: "var(--red)" })), { lw: 260, vw: 50, tagw: 80 });
  }
  function tilesOf(res) {
    const F4 = res.F4, pct = (a, b) => (b ? `${TK.fmt((100 * a) / b, 0)} %` : "–");
    return [
      { k: "Planned", v: TK.fmt(F4.planned), d: res.act, state: "info" },
      { k: "Built", v: TK.fmt(F4.built), d: `${pct(F4.built, F4.planned)} of plan`, state: "info" },
      { k: "On air", v: TK.fmt(F4.onair), d: `${TK.fmt(res.bno.length)} built, not on air`, state: res.bno.length ? "warn" : "good" },
      { k: "Accepted", v: TK.fmt(F4.accepted), d: `${TK.fmt(res.naa.length)} on air, not accepted`, state: res.naa.length ? "warn" : "good" },
      { k: "Mismatches", v: TK.fmt(res.MM.filter((m) => m.sev >= 2).length), d: "sources disagree", state: res.MM.some((m) => m.sev >= 2) ? "bad" : "good" },
    ];
  }
  function render(res, el) {
    el.append(TK.ui.tiles(tilesOf(res)));
    const fu = funnelSvg(res); el.appendChild(TK.ui.card("Rollout funnel", fu, { svg: fu, png: "Rollout_Funnel", src: "built from contractor reports and the network, on air from traffic, accepted from the acceptance results" }));
    if (res.fd.length) el.appendChild(TK.ui.card("What the week says", TK.ui.findings(res.fd)));
    const mm = res.MM.filter((m) => m.sev >= 2); if (mm.length) el.appendChild(TK.ui.card("Mismatches to resolve", TK.ui.table(["Mismatch", "Site", "Evidence"], mm.map((m) => [m.kind, m.site, m.detail]), { max: 30 }), { note: "A site in one source only, or a claim the network does not confirm, is listed, never assumed." }));
    const tr = trendSvg(res); el.appendChild(TK.ui.card(`${res.trend.length} weeks of progress`, tr, { svg: tr, png: "Rollout_Trend", src: `cumulative sites per week · on air from traffic, earliest ${ldate(dayT(res.firstDay))}` }));
    const ho = holdSvg(res); if (ho) el.appendChild(TK.ui.card("What holds the sites back", ho, { svg: ho, png: "Blockers_By_Category", src: "open blockers on built sites · failing tests on on-air sites" }));
    const ow = ownerSvg(res); if (ow) el.appendChild(TK.ui.card("Open blockers per owner", ow, { svg: ow, png: "Blockers_By_Owner", src: `as of ${ldate(dayT(res.asOf))}` }));
    const stg = (s) => STAGES.find((x) => x[0] === s.stage)[1];
    el.appendChild(TK.ui.card("Sites not yet accepted", TK.ui.table(["Site", "Region", "Target", "Stage", "On air", "Acceptance", "Open blockers"], res.AS.filter((s) => s.stage === "built" || s.stage === "onair").sort((a, b) => a.target - b.target).map((s) => [s.id, s.region, ldate(s.target), TK.ui.pill(stg(s), s.stage === "onair" ? "teal" : "navy"), s.ev.onair, s.ev.accepted, s.open.map((b) => `${b.what} · ${b.owner} · ${ldate(b.due)}`).join("; ") || "none"]), { max: 25 })));
  }

  /* ---------- deliverables ---------- */
  async function packDoc(res, fmt) {
    const mm = res.MM.filter((m) => m.sev >= 2), blocks = [{ tiles: tilesOf(res).map((t) => ({ k: t.k, v: t.v, d: t.d, state: t.state })) }];
    blocks.push(mm.length ? { callout: { tone: "red", text: `Mismatches between the sources: ${Array.from(TK.groupBy(mm, (m) => m.kind)).map(([k, ms]) => `${ms.length} ${k.toLowerCase()} (${ms.slice(0, 6).map((m) => m.site).join(", ")}${ms.length > 6 ? "…" : ""})`).join("; ")}.` } } : { callout: { tone: "green", text: "Every source agrees." } });
    blocks.push({ svg: funnelSvg(res), caption: "Rollout funnel" }, { h: "What the week says" }, { bullets: res.fd.map((f) => `${f.t}. ${f.x}`) }, { svg: trendSvg(res), caption: `${res.trend.length} weeks of progress` });
    const ho = holdSvg(res); if (ho) blocks.push({ svg: ho, caption: "What holds the sites back" });
    blocks.push({ h: "Top blockers" }, { table: { headers: ["Site", "Blocker", "Owner", "Due", "Days open"], rows: res.openBl.slice().sort((a, b) => (a.due || Infinity) - (b.due || Infinity)).slice(0, 25).map((b) => [b.id, b.what, b.owner, ldate(b.due), Number.isFinite(b.raised) ? Math.round((dayT(res.asOf) - b.raised) / DAY) : ""]) } });
    if (mm.length) blocks.push({ h: "Mismatches" }, { table: { headers: ["Mismatch", "Site", "Evidence"], rows: mm.map((m) => [m.kind, m.site, m.detail]) } });
    return TK.makeDoc({ title: `Rollout status · ${res.act} · ${ldate(dayT(res.asOf))}`, subtitle: "Funnel, trend and top blockers, from the network and the project records", meta: TK.reportMeta(TK.S.ctx), blocks }, fmt);
  }
  async function packPptx(res) {
    const im = async (svg) => { const x = await TK.svgRaster(svg, "png", 2); return { png: x.bytes, w: x.w, h: x.h }; }, mm = res.MM.filter((m) => m.sev >= 2);
    const S = [
      { title: `${res.act} · this week`, img: await im(funnelSvg(res)), bullets: res.fd.slice(0, 4).map((f) => f.t), small: true },
      { title: "Mismatches between contractors and the network", bullets: mm.length ? Array.from(TK.groupBy(mm, (m) => m.kind)).map(([k, ms]) => `${k}: ${ms.length} · ${ms.slice(0, 8).map((m) => m.site).join(", ")}${ms.length > 8 ? "…" : ""}`) : ["Every source agrees"], small: true },
      { title: `${res.trend.length} weeks of progress`, img: await im(trendSvg(res)), full: true, note: "Cumulative sites · on air read from traffic" },
    ];
    const ho = holdSvg(res); if (ho) S.push({ title: "What holds the sites back", img: await im(ho), full: true, note: "Open blockers on built sites · failing tests on on-air sites" });
    const ow = ownerSvg(res); if (ow) S.push({ title: "Open blockers per owner", img: await im(ow), full: true, note: `${plural(res.overdue.length, "blocker")} past their due date` });
    S.push({ title: "Top blockers by due date", bullets: res.openBl.slice().sort((a, b) => (a.due || Infinity) - (b.due || Infinity)).slice(0, 10).map((b) => `${b.id} · ${b.what} · ${b.owner} · due ${ldate(b.due)}`), small: true });
    return TK.pptx.write({ title: `Rollout status · ${res.act}`, slides: S });
  }
  const blockerXlsx = (res) => { const rows = res.BL.filter((b) => b.open).sort((a, b) => (a.due || Infinity) - (b.due || Infinity)); const asOfD = ldate(dayT(res.asOf)); return TK.xlsx.write([
    { name: "Open blockers", headers: ["Blocker", "Site", "Owner", "Due", "Category", "Raised", "Stage of the site", "Days open", "Past due (formula)", "Ref"], rows: rows.map((b, i) => { const s = res.sites.find((x) => x.key === b.key); return [b.what, b.id, b.owner, ldate(b.due), b.cat, ldate(b.raised), s ? STAGES.find((x) => x[0] === s.stage)[1] : "not in the plan", Number.isFinite(b.raised) ? Math.round((dayT(res.asOf) - b.raised) / DAY) : "", { f: `IF(D${i + 2}="","",IF(DATEVALUE(D${i + 2})<DATEVALUE("${asOfD}"),"past due",""))`, v: Number.isFinite(b.due) && b.due < dayT(res.asOf) ? "past due" : "" }, b.ref]; }), flagCol: 8 },
    { name: "By owner", headers: ["Owner", "Open", "Past due"], rows: Array.from(TK.groupBy(rows, (b) => b.owner)).map(([o, bs]) => [o, bs.length, bs.filter((b) => Number.isFinite(b.due) && b.due < dayT(res.asOf)).length]).sort((a, b) => b[1] - a[1]) },
    { name: "Closed", headers: ["Blocker", "Site", "Owner", "Due", "Category"], rows: res.BL.filter((b) => !b.open).map((b) => [b.what, b.id, b.owner, ldate(b.due), b.cat]) },
  ], { title: `Blocker list · ${asOfD}` }); };
  const trackerXlsx = (res) => TK.xlsx.write([
    { name: "Site tracker", headers: ["Site", "Phase", "Region", "Contractor", "Target", "Stage", "Built: evidence", "On air: evidence", "Accepted: evidence", "Open blockers", "Past target, not on air", "Mismatch"], rows: res.sites.sort((a, b) => a.phase.localeCompare(b.phase) || a.target - b.target).map((s) => [s.id, s.phase, s.region, s.ctr, ldate(s.target), STAGES.find((x) => x[0] === s.stage)[1], s.ev.built, s.ev.onair, s.ev.accepted, s.open.map((b) => `${b.what} (${b.owner}, ${ldate(b.due)})`).join("; "), s.late ? "yes" : "", res.MM.filter((m) => norm(m.site) === s.key).map((m) => m.kind).join("; ")]), flagCol: 10 },
    { name: "Mismatches", headers: ["Mismatch", "Site", "Evidence"], rows: res.MM.map((m) => [m.kind, m.site, m.detail]) },
    { name: "Weekly funnel", headers: ["Week ending", "Planned by then", "Built", "On air", "Accepted"], rows: res.trend.map((x) => [ldate(dayT(x.d)), x.planned, x.built, x.onair, x.accepted]) },
  ], { title: `Site tracker · ${ldate(dayT(res.asOf))}` });

  TK.tool({
    code: "MG-07", name: "Rollout Tracker", cat: "Management & Decisions", kit: "RAN · RF · Core Toolkit", value: "Counts how many planned sites are really built, on air and accepted, by checking contractor reports against the traffic in the network.",
    intro: "Load the rollout plan and the daily traffic per cell. Contractor progress reports, acceptance results and the list of blockers are optional. Site names are matched even when each source writes them differently.",
    /*who*/ who: "For rollout managers and project offices running a site programme.", /*end*/
    /*limits*/ limits: [
      "A site counts as on air when its cells carried enough traffic lately. A site that is on air with no users near it will look silent.",
      "Site names are matched after removing case, dashes, spaces and leading zeros. A site that was renamed is shown as two.",
      "Whether a site is built still rests on the contractor's word when it carries no traffic yet.",
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const f = r.F4, live = r.MM.filter((m) => m.kind === "Reported live, no traffic").length, top = Array.from(r.catBy).sort((a, b) => b[1] - a[1])[0], waits = r.bno.length && top && r.bno.some((s) => s.open.length);
      return `Of ${plural(f.planned, "site")} planned${r.act === "All" ? "" : ` for ${r.act}`}, <b>${TK.fmt(f.onair)}</b> ${f.onair === 1 ? "is" : "are"} on air and <b>${TK.fmt(f.accepted)}</b> accepted by ${ldate(dayT(r.asOf))}. ${r.bno.length ? `${plural(r.bno.length, "site")} ${r.bno.length > 1 ? "are" : "is"} built but not on air${waits ? `, most often held up by ${top[0].toLowerCase()} (${top[1]})` : ""}.` : "No built site is waiting to go on air."}${live ? ` <b>${plural(live, "site")}</b> reported live by a contractor ${live > 1 ? "carry" : "carries"} no traffic.` : ""}`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { phase: r.act, planned: r.F4.planned, built: r.F4.built, on_air: r.F4.onair, accepted: r.F4.accepted, open_blockers: r.openBl.length, overdue: r.overdue.length, late_sites: r.AS.filter((s) => s.late).length, live_no_traffic: r.MM.filter((m) => m.kind === "Reported live, no traffic").map((m) => m.site).sort().join(", "), traffic_not_in_plan: r.MM.filter((m) => m.kind === "Carrying traffic, not in the plan").map((m) => m.site).sort().join(", ") };
      r.failBy.forEach((n, k) => { f[`not accepted: ${k}`] = n; }); r.catBy.forEach((n, k) => { f[`waiting: ${k}`] = n; }); return f;
    }, /*end*/
    seeHint: "Sites planned, built, on air and accepted, every blocker with its owner, and where the sources disagree",
    tz: 120,
    inputs: [
      { id: "plan", name: "Rollout plan", get: "Project office", fmt: "XLSX or CSV · site, target date, phase, region, contractor", accept: ".xlsx,.csv,.txt" },
      { id: "rep", name: "Contractor progress reports", get: "Contractors", fmt: "XLSX or CSV · site, status, date · PDF kept as reference", accept: ".xlsx,.csv,.txt,.pdf", optional: true },
      { id: "cells", name: "Cells and daily traffic", get: "OSS · ENM · U2020/MAE · NetAct · UME", fmt: "CSV · per cell, per day · traffic volume", accept: ".csv,.xml,.zip,.gz,.xlsx,.txt" },
      { id: "acc", name: "Acceptance results and blockers", get: "Acceptance checks, project tracker", fmt: "XLSX or CSV · site, test, result · site, blocker, owner, due date", accept: ".xlsx,.csv,.txt", optional: true },
      { id: "mb", name: "On-air traffic", get: "Your on-air rule", fmt: "Traffic per site and day that counts as carrying traffic", field: { type: "number", value: 100, unit: "MB a day", step: 10, min: 0, sample: true } },
      { id: "days", name: "Days with traffic", get: "Your on-air rule", fmt: "Days of the last 7 with that traffic", field: { type: "number", value: 3, unit: "of 7 days", step: 1, min: 1, sample: true } },
    ],
    steps: ["Integrity check", "Site IDs matched", "On air confirmed by traffic", "Acceptance joined", "Blockers and owners joined", "Mismatches listed"],
    miss: "If a site appears in one source only, it is listed as a mismatch to settle. Without acceptance results, no site is counted as accepted.",
    sample, run, render,
    deliver: [
      { name: "Rollout_Status_Pack", fmt: ["pptx", "pdf"], desc: "The stages, the weekly trend and the main blockers, for the meeting.", make: async (res, f) => (f === "pptx" ? packPptx(res) : packDoc(res, f)) },
      { name: "Blocker_List", fmt: ["xlsx"], desc: "Every open blocker with its site, owner and due date.", make: async (res) => blockerXlsx(res) },
      { name: "Site_Tracker", fmt: ["xlsx"], desc: "The stage of each site, with the evidence for it.", make: async (res) => trackerXlsx(res) },
    ],
    money: { terms: [{ id: "a", label: "Sites on air sooner", auto: (res) => res.bno.length }, { id: "b", label: "Weeks gained" }, { id: "c", label: "Revenue per site-week" }, { id: "d", label: "Chasing hours saved, valued" }], ops: ["×", "×", "+"], expr: "a*b*c+d", result: "Value per rollout", note: "The number of built sites that are not on air is filled in from the result. The other figures are yours." },
    tech: [
      "The weekly rollout meeting, with one agreed count instead of one count per contractor.",
      "Holding back an invoice for a site reported live that carries no traffic.",
      "Finding which team owns the blockers on sites that are built but still off air.",
      "Listing sites that carry traffic and were never in the plan.",
    ],
  });
})();
