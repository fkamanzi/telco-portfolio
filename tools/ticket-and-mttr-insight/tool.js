
/* MG-06 Ticket and MTTR Insight */
(function () {
  const DAY = 86400000, HOUR = 3600000, MIN = 60000, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p2 = (n) => String(n).padStart(2, "0"), OFF = () => TK.time.defaultOffset * 60000;
  const lmon = (t) => { const d = new Date(t + OFF()); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  const monStart = (mi) => Date.UTC(Math.floor(mi / 12), mi % 12, 1) - OFF();
  const qLab = (qi) => `Q${(qi % 4) + 1} ${Math.floor(qi / 4)}`;
  const ldate = (t) => (Number.isFinite(t) ? TK.fmtTime(t + OFF(), { dateOnly: true }) : "–");
  const zoneLabel = () => { const m = TK.time.defaultOffset, a = Math.abs(m); return `UTC${m >= 0 ? "+" : "−"}${p2(Math.floor(a / 60))}:${p2(a % 60)}`; };
  const plural = (n, w) => `${TK.fmt(n)} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : w + "s"}`;
  const AREA = { power: { n: "Site power", s: "Power", c: "var(--amber)", r: 0 }, transmission: { n: "Transmission", s: "Transm.", c: "var(--purple)", r: 1 }, radio: { n: "Radio hardware", s: "Radio HW", c: "var(--blue)", r: 2 }, "chg:core": { n: "Core changes", s: "Core chg.", c: "var(--navy)", r: 3 }, "chg:ran": { n: "Radio changes", s: "Radio chg.", c: "var(--navy)", r: 3 }, "chg:transmission": { n: "Transmission changes", s: "Tx chg.", c: "var(--navy)", r: 3 }, "chg:other": { n: "Changes", s: "Changes", c: "var(--navy)", r: 3 }, core: { n: "Core", s: "Core", c: "var(--navy)", r: 4 }, ransw: { n: "Radio software and config", s: "Radio SW", c: "var(--green)", r: 5 }, other: { n: "Other", s: "Other", c: "var(--muted)", r: 6 }, dup: { n: "Duplicate tickets", s: "Duplicates", c: "var(--red)", r: 7 } };
  const KW = [["power", /mains|power|battery|rectifier|generator|genset|\bdc\b|\bac fail/i], ["transmission", /\blink\b|microwave|\bmw\b|fib(er|re)|backhaul|transmission|\bsdh\b|\be1\b|ethernet|\bodu\b|\bidu\b/i], ["radio", /\brru\b|\brrh\b|\baau\b|board|antenna|vswr|radio unit|hardware|\bfan\b|module|baseband/i]];
  const domOf = (s) => { s = String(s || "").toLowerCase(); return /power|energy|site infra|infra/.test(s) ? "power" : /trans|\btx\b|backhaul|\bmw\b|microwave|\bip\b|mpls|fib/.test(s) ? "transmission" : /core|epc|5gc|ims|packet|\bps\b|\bcs\b/.test(s) ? "core" : /ran|radio|access|bts|enodeb|gnodeb|cell/.test(s) ? "ran" : s ? "other" : ""; };
  const an = (k) => (AREA[k] ? AREA[k].n : k), ac = (k) => (AREA[k] ? AREA[k].c : "var(--muted)");
  const STG = [["det", "Detection", "var(--muted)"], ["wait", "Waiting", "var(--line)"], ["vwait", "Waiting on vendor", "var(--red)"], ["travel", "Travel", "var(--amber)"], ["work", "Work", "var(--blue)"]];

  /* ---------- sample: two quarters of incident tickets with their state history, the site and node inventory with domains and vendors, and the group-to-team mapping; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(706), LOC = 2 * HOUR, ln = (m, s) => m * Math.exp(s * rnd.norm(0, 1) - (s * s) / 2);
    const loc = (t) => { const d = new Date(t + LOC); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`; }, isoZ = (t) => new Date(Math.round(t / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const REG = ["North", "South", "East", "West"], inv = ["node,site,domain,vendor,region"], sites = [];
    for (let i = 1; i <= 120; i++) { const s = `S${String(i).padStart(3, "0")}`, rg = REG[(i - 1) % 4]; sites.push({ s, rg }); inv.push(`${s}-RAN,${s},RAN,${rg === "North" || rg === "East" ? "Vendor A" : "Vendor C"},${rg}`, `${s}-MW,${s},Transmission,${rg === "East" ? "Vendor A" : "Vendor B"},${rg}`, `${s}-PWR,${s},Power,Vendor D,${rg}`); }
    ["TX-HUB-1", "TX-HUB-2", "TX-HUB-3", "TX-HUB-4"].forEach((h, i) => inv.push(`${h},${h},Transmission,Vendor A,${REG[i]}`));
    const CORE = ["CORE-AMF-1", "CORE-SMF-1", "CORE-UPF-1", "CORE-UPF-2", "CORE-IMS-1", "CORE-HSS-1"]; CORE.forEach((c) => inv.push(`${c},CORE-DC-1,Core,Vendor A,Central`));
    const teams = ["assignment_group,team", "NOC-L1,NOC", "RAN-L2,Radio engineering", "TX-OPS,Transmission", "CORE-OPS,Core", "FO-NORTH,Field operations North", "FO-SOUTH,Field operations South", "PWR-TEAM,Power"];
    const FO = (rg) => (rg === "North" || rg === "East" ? "FO-NORTH" : "FO-SOUTH");
    const tk = ["number,opened_at,resolved_at,closed_at,priority,category,short_description,cmdb_ci,assignment_group,time_worked,caused_by,parent_incident,event_time"], hi = ["number,changed_at_utc,field,old_value,new_value"];
    let seq = 4103000; const tlist = [];
    const mk = (o) => {
      const num = `INC${seq++}`, ev = o.t0, opened = ev + o.det * HOUR; let t = opened; const st = [["New", opened]];
      t += (1 + rnd() * 2) * MIN; st.push(["Assigned", t]); t = opened + Math.max(o.queue, 0.05) * HOUR; st.push(["In Progress", t]);
      const v0 = o.vwait > 0 ? 0.35 + rnd() * 0.3 : 2; let work = o.work * HOUR, done = 0;
      if (o.travel > 0) { const pre = Math.min(work * 0.15, 0.3 * HOUR); t += pre; done += pre; st.push(["Dispatched", t]); t += o.travel * HOUR; st.push(["On Site", t]); }
      if (o.vwait > 0) { const pre = Math.max(0, work * v0 - done); t += pre; done += pre; st.push(["Awaiting Vendor", t]); t += o.vwait * HOUR; st.push(["In Progress", t]); }
      t += Math.max(0, work - done); st.push(["Resolved", t]); const closed = t + DAY; st.push(["Closed", closed]);
      tk.push(`${num},${loc(opened)},${loc(t)},${loc(closed)},${o.prio || "P3"},${o.cat},"${o.desc}",${o.ci || ""},${o.grp},${(Math.round(o.hours * 100) / 100).toFixed(2)},${o.chg || ""},${o.par || ""},${o.evt === false ? "" : loc(ev)}`);
      st.forEach(([s, at], i) => hi.push(`${num},${isoZ(at)},state,${i ? st[i - 1][0] : ""},${s}`));
      const x = { num, opened, resolved: t, site: o.site }; tlist.push(x); return x;
    };
    const quarters = [{ q: 0, t0: Date.UTC(2026, 3, 1) - LOC, t1: Date.UTC(2026, 6, 1) - LOC }, { q: 1, t0: Date.UTC(2026, 6, 1) - LOC, t1: Date.UTC(2026, 9, 1) - LOC }];
    const when = (Q) => { for (;;) { const t = Q.t0 + rnd() * (Q.t1 - Q.t0 - DAY), h = new Date(t + LOC).getUTCHours(); if (rnd() < (h >= 7 && h <= 22 ? 1 : 0.45)) return t; } };
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const repeatSites = ["S005", "S009", "S014", "S022", "S030", "S037", "S046", "S053", "S061", "S070", "S078", "S086"].map((s) => sites.find((x) => x.s === s));
    const dupOf = (m, Q, kind) => { const site = m.site, rg = sites.find((x) => x.s === site).rg, d = (5 + rnd() * 80) / 60, isMw = kind === "mw"; const x = mk({ t0: m.opened + d * HOUR - 0.1 * HOUR, det: 0.1, queue: 0.2 + rnd() * 0.3, vwait: 0, travel: 0, work: 0.5 + rnd() * 0.8, hours: ln(1.2, 0.35), cat: isMw ? "Transmission" : "Radio", desc: isMw ? `MW link down ${site}` : `Cell down at ${site}`, ci: `${site}-${isMw ? "MW" : "RAN"}`, grp: isMw ? "TX-OPS" : rnd() < 0.5 ? "NOC-L1" : "RAN-L2", par: rnd() < 0.4 ? m.num : "", prio: "P2" }); void rg; void Q; return x; };
    quarters.forEach((Q) => {
      const q3 = Q.q === 1;
      // site power: twelve sites failing again and again, plus scattered ones
      repeatSites.forEach((s) => { for (let k = 0; k < (q3 ? 14 : 12); k++) { const m = mk({ t0: when(Q), det: 0.13, queue: 0.3 + rnd() * 0.2, vwait: 0, travel: ln(1.2, 0.3), work: ln(1.5, 0.3), hours: ln(3.04, 0.15), cat: "Power", desc: pick(["Mains power failure", "Mains failure, site on battery", "Rectifier alarm, mains lost", "Battery low after mains failure"]) + ` ${s.s}`, ci: `${s.s}-PWR`, grp: rnd() < 0.6 ? "PWR-TEAM" : FO(s.rg), site: s.s, prio: "P2" }); if (rnd() < (q3 ? 0.62 : 0.55)) dupOf(m, Q, "ran"); if (rnd() < 0.18) dupOf(m, Q, "mw"); } });
      for (let k = 0; k < 16; k++) { const s = pick(sites.filter((x) => !repeatSites.includes(x))); const m = mk({ t0: when(Q), det: 0.13, queue: 0.35, vwait: 0, travel: ln(1.3, 0.3), work: ln(1.4, 0.3), hours: ln(3.0, 0.15), cat: "Power", desc: `Mains power failure ${s.s}`, ci: `${s.s}-PWR`, grp: FO(s.rg), site: s.s, prio: "P2" }); if (rnd() < 0.5) dupOf(m, Q, "ran"); }
      // transmission: microwave links of Vendor B wait on the vendor in the last quarter
      for (let k = 0; k < 120; k++) { const s = pick(sites), mwB = s.rg !== "East", hub = k % 6 === 0, ci = hub ? pick(["TX-HUB-1", "TX-HUB-2", "TX-HUB-3", "TX-HUB-4"]) : `${s.s}-MW`, vB = !hub && mwB; const m = mk({ t0: when(Q), det: 0.25, queue: 0.4, vwait: vB ? ln(q3 ? 7.0 : 0.9, 0.35) : ln(0.45, 0.4), travel: rnd() < 0.5 ? ln(1.2, 0.3) : 0, work: ln(2.0, 0.35), hours: ln(3.5, 0.2), cat: "Transmission", desc: hub ? `Fibre ring alarm ${ci}` : pick(["MW link down", "MW link degraded", "Microwave ODU fault"]) + ` ${s.s}`, ci, grp: "TX-OPS", site: hub ? ci : s.s, prio: hub ? "P1" : "P2" }); if (!hub && rnd() < 0.17) dupOf(m, Q, "ran"); }
      // radio hardware: steady
      for (let k = 0; k < 88; k++) { const s = pick(sites); mk({ t0: when(Q), det: 0.33, queue: 0.5, vwait: rnd() < 0.3 ? ln(0.8, 0.4) : 0, travel: ln(1.8, 0.3), work: ln(2.2, 0.3), hours: ln(3.2, 0.2), cat: "Radio", desc: pick(["RRU fault", "VSWR alarm", "Board fault", "Radio unit failure"]) + ` ${s.s}`, ci: `${s.s}-RAN`, grp: rnd() < 0.5 ? FO(s.rg) : "RAN-L2", site: s.s, prio: "P3" }); }
      // core incidents after changes
      for (let k = 0; k < (q3 ? 30 : 14); k++) { const c = pick(CORE); mk({ t0: when(Q), det: 0.42, queue: 0.25, vwait: rnd() < 0.2 ? ln(1.0, 0.4) : 0, travel: 0, work: ln(4.0, 0.35), hours: ln(7.3, 0.25), cat: "Core", desc: pick(["Registration failures after change", "Session setup failures after change", "Charging records missing after change", "VoLTE call failures after change"]) + ` on ${c}`, ci: c, grp: "CORE-OPS", chg: `CHG00${31000 + Math.floor(rnd() * 900)}`, site: "CORE-DC-1", prio: "P1" }); }
      // other: radio software and configuration, alarms that cleared, customer complaints with no site
      for (let k = 0; k < 140; k++) { const s = pick(sites), r = rnd(); if (r < 0.18) mk({ t0: when(Q), det: 0.6, queue: 1.2, vwait: 0, travel: 0, work: ln(1.6, 0.4), hours: ln(2.4, 0.3), cat: "Customer", desc: `Customer complaint: ${pick(["no data", "dropped calls", "slow internet", "no signal indoors"])} in ${pick(["the market area", "the university campus", "the industrial zone", "the airport road", "the stadium area"])}`, ci: "", grp: "NOC-L1", evt: false, prio: "P4" }); else mk({ t0: when(Q), det: 0.5, queue: 0.8, vwait: 0, travel: r < 0.3 ? ln(1.2, 0.3) : 0, work: ln(1.4, 0.4), hours: ln(2.4, 0.3), cat: r < 0.75 ? "Radio" : "Other", desc: r < 0.75 ? pick(["KPI degradation", "Cell parameter mismatch", "Neighbour list issue", "Software alarm"]) + ` ${s.s}` : pick(["Door open alarm", "High temperature alarm", "Alarm cleared without action"]) + ` ${s.s}`, ci: r < 0.75 ? `${s.s}-RAN` : "", grp: r < 0.75 ? "RAN-L2" : "NOC-L1", site: s.s, prio: "P4" }); }
    });
    return {
      tickets: [{ name: "incident_tickets_q2_q3_2026.csv", data: tk.join("\r\n") }],
      hist: [{ name: "ticket_state_history.csv", data: hi.join("\r\n") }],
      inv: [{ name: "site_node_inventory.csv", data: inv.join("\r\n") }],
      teams: [{ name: "group_to_team.csv", data: teams.join("\r\n") }],
    };
  }

  /* ---------- readers ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  const g = (r, i) => (i >= 0 ? String(r[i] === undefined || r[i] === null ? "" : r[i]).trim() : "");
  const zoneOfValues = (vals) => { const v = vals.filter(Boolean); if (!v.length) return "no time column"; if (v.every((s) => /z$/i.test(s))) return "UTC (Z) in the file"; const m = v.map((s) => /([+-]\d{2}):?(\d{2})$/.exec(s)).find(Boolean); if (m && v.every((s) => /[+-]\d{2}:?\d{2}$/.test(s))) return `${m[1]}:${m[2]} in the file`; return `no zone: read as ${zoneLabel()}`; };
  const worked = (v, head) => { const s = String(v).trim(); if (!s) return NaN; const m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(s); if (m) return Number(m[1]) + Number(m[2]) / 60 + (m[3] ? Number(m[3]) / 3600 : 0); const d = /1970-01-0(\d)[ T](\d{2}):(\d{2}):(\d{2})/.exec(s); if (d) return (Number(d[1]) - 1) * 24 + Number(d[2]) + Number(d[3]) / 60 + Number(d[4]) / 3600; const n = TK.num(s); if (!Number.isFinite(n)) return NaN; return /min/i.test(head) ? n / 60 : /sec/i.test(head) ? n / 3600 : n; };

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const need = (id, label) => { const v = TK.num(o[id]); if (!Number.isFinite(v) || v <= 0) ctx.fail(`Set "${label}": duplicates and repeats are counted on your rule, never on a default.`, [{ what: label, how: "Your NOC's rule; the sample value is only an example." }]); return v; };
    const S = { dup: need("dup", "Duplicate window"), rep: need("rep", "Repeat window"), off: Math.max(2, Math.round(need("off", "Repeat offender"))) };
    ctx.step(0, "run");
    // inventory and teams
    const INV = new Map(), SITES = new Map();
    for (const f of F.inv || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re), c = { n: I([/^(node|ci|cmdb[ _]?ci|name|element|ne|ne[ _]?name|node[ _]?name)$/i, /node|element/i]), s: I([/^(site|site[ _]?id|site[ _]?name|location)$/i, /site/i]), d: I([/^(domain|layer|technology|type|class)$/i, /domain/i]), v: I([/^(vendor|supplier|manufacturer|oem)$/i, /vendor/i]), r: I([/^(region|area|zone|cluster)$/i]) }; if (c.n < 0 && c.s < 0) continue; tb.rows.forEach((r) => { const n = g(r, c.n) || g(r, c.s), s = g(r, c.s) || n; if (!n) return; const x = { node: n, site: s, dom: domOf(g(r, c.d)), domRaw: g(r, c.d), vendor: g(r, c.v), region: g(r, c.r) }; INV.set(n.toUpperCase(), x); if (!SITES.has(s.toUpperCase())) SITES.set(s.toUpperCase(), { site: s, region: x.region, nodes: [] }); SITES.get(s.toUpperCase()).nodes.push(x); }); }
    const TEAM = new Map(); for (const f of F.teams || []) for (const tb of await tablesOf(f)) { const gi = tb.idx([/^(assignment[ _]?group|group|resolver[ _]?group|queue)$/i, /group/i]), ti = tb.idx([/^(team|department|unit|organisation|organization)$/i, /team/i]); if (gi < 0 || ti < 0) continue; tb.rows.forEach((r) => { if (g(r, gi)) TEAM.set(g(r, gi).toUpperCase(), g(r, ti)); }); }
    // tickets
    const raw = [], zones = [];
    for (const f of F.tickets || []) for (const tb of await tablesOf(f)) {
      const I = (re) => tb.idx(re), c = { n: I([/^(number|ticket|incident|id|ticket[ _]?(id|number)|incident[ _]?(id|number))$/i]), op: I([/^(opened([ _]?at)?|created([ _]?at)?|open(ed)?[ _]?(time|date)|reported([ _]?at)?|sys_created_on|start[ _]?time)$/i, /open|created/i]), rs: I([/^(resolved([ _]?at)?|resolution[ _]?(time|date)|restored([ _]?at)?|fixed([ _]?at)?|end[ _]?time)$/i, /resolv|restor/i]), cl: I([/^(closed([ _]?at)?|close[ _]?(time|date))$/i]), pr: I([/^(priority|severity|impact|urgency)$/i]), cat: I([/^(category|subcategory|type|fault[ _]?type|service)$/i]), ds: I([/^(short[ _]?description|description|summary|title|subject)$/i, /descr|summary/i]), ci: I([/^(cmdb[ _]?ci|ci|configuration[ _]?item|affected[ _]?ci|node|element|site)$/i]), gr: I([/^(assignment[ _]?group|group|resolver[ _]?group|queue|team)$/i, /group/i]), tw: I([/^(time[ _]?worked|effort|work[ _]?hours|hours[ _]?worked|time[ _]?spent|labou?r[ _]?hours)$/i, /worked|effort/i]), cb: I([/^(caused[ _]?by|caused[ _]?by[ _]?change|related[ _]?change|change[ _]?(id|number|ref))$/i, /caused/i]), pa: I([/^(parent[ _]?incident|parent|duplicate[ _]?of|master[ _]?(incident|ticket)?)$/i]), ev: I([/^(event[ _]?time|alarm[ _]?time|fault[ _]?start|outage[ _]?start|first[ _]?occurr?ence|detected[ _]?at)$/i]) };
      if (c.n < 0 || c.op < 0) { ctx.log(`${f.name}: no ticket number or opened time (columns: ${tb.headers.slice(0, 12).join(", ")})`, "w"); continue; }
      zones.push({ f: f.name, zone: zoneOfValues(tb.rows.slice(0, 30).map((r) => g(r, c.op))) });
      tb.rows.forEach((r) => raw.push({ num: g(r, c.n), opened: TK.parseTime(g(r, c.op)), resolved: TK.parseTime(g(r, c.rs)), closed: TK.parseTime(g(r, c.cl)), prio: g(r, c.pr), cat: g(r, c.cat), desc: g(r, c.ds), ci: g(r, c.ci), grp: g(r, c.gr), hours: c.tw >= 0 ? worked(r[c.tw], tb.headers[c.tw]) : NaN, chg: g(r, c.cb), par: g(r, c.pa), ev: c.ev >= 0 ? TK.parseTime(g(r, c.ev)) : NaN, src: f.name }));
    }
    if (!raw.length) ctx.fail("No ticket came in: the insight is built from your incident tickets.", [{ what: "Incident tickets", how: "ITSM export (ServiceNow, Remedy or similar): number, opened, resolved, group, configuration item, description, time worked; a quarter or more." }]);
    // the same ticket exported twice keeps its latest row
    const byN = new Map(); let rowDup = 0; raw.forEach((t) => { if (!t.num || !Number.isFinite(t.opened)) return; if (byN.has(t.num)) { rowDup++; const p = byN.get(t.num); if ((t.closed || t.resolved || 0) >= (p.closed || p.resolved || 0)) byN.set(t.num, t); } else byN.set(t.num, t); });
    const T = Array.from(byN.values()), noTime = raw.length - T.length - rowDup;
    // state history
    const HS = new Map(); let hRows = 0;
    for (const f of F.hist || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re), c = { n: I([/^(number|ticket|incident|id|document[ _]?key|ticket[ _]?(id|number))$/i]), t: I([/^(changed[ _]?at([ _]?utc)?|sys_updated_on|sys_created_on|time(stamp)?|date|changed|updated([ _]?at)?|update[ _]?time)$/i, /time|date|changed|updated/i]), fl: I([/^(field|fieldname|attribute)$/i]), nv: I([/^(new[ _]?value|newvalue|to|to[ _]?state|new[ _]?state)$/i, /^(state|status)$/i]) }; if (c.n < 0 || c.t < 0 || c.nv < 0) continue; zones.push({ f: f.name, zone: zoneOfValues(tb.rows.slice(0, 30).map((r) => g(r, c.t))) }); tb.rows.forEach((r) => { if (c.fl >= 0 && !/state|status/i.test(g(r, c.fl))) return; const n = g(r, c.n), t = TK.parseTime(g(r, c.t)); if (!n || !Number.isFinite(t)) return; hRows++; if (!HS.has(n)) HS.set(n, []); HS.get(n).push({ t, st: g(r, c.nv) }); }); }
    HS.forEach((a) => a.sort((x, y) => x.t - y.t));
    // focus: the last full quarter, against the one before
    const qOf = (t) => Math.floor(lmon(t) / 3), qN = new Map(); T.forEach((t) => qN.set(qOf(t.opened), (qN.get(qOf(t.opened)) || 0) + 1));
    const lastT = Math.max(...T.map((t) => t.opened)), qs = Array.from(qN.keys()).sort((a, b) => a - b); let fq = qs[qs.length - 1]; if (lastT < monStart(fq * 3 + 3) - 7 * DAY && qs.length > 1) fq = qs[qs.length - 2];
    const pq = qs.includes(fq - 1) ? fq - 1 : null;
    ctx.step(0, "ok", `${TK.fmt(T.length)} tickets${rowDup ? ` (${TK.fmt(rowDup)} exported twice, latest row kept)` : ""}${noTime ? `; ${TK.fmt(noTime)} without number or opened time left out` : ""}; ${TK.fmt(hRows)} state changes for ${TK.fmt(HS.size)} tickets; inventory: ${TK.fmt(INV.size)} nodes on ${TK.fmt(SITES.size)} sites; ${TEAM.size ? `${TEAM.size} groups mapped to teams` : "no team mapping: groups shown as teams"}; focus ${qLab(fq)}${pq !== null ? ` against ${qLab(pq)}` : ", no earlier quarter in the export"}`);

    // step 1: time to UTC, and the history checked against the tickets
    ctx.step(1, "run");
    let firstOff = 0, before = 0, n1 = 0; T.forEach((t) => { const h = HS.get(t.num); if (!h || !h.length) return; n1++; const d = h[0].t - t.opened; if (Math.abs(d) > 30 * MIN) firstOff++; if (h[0].t < t.opened - 5 * MIN) before++; });
    ctx.step(1, firstOff > n1 * 0.2 ? "warn" : "ok", `${zones.map((z) => `${z.f}: ${z.zone}`).join("; ")}; every time held in UTC${n1 ? `; the first state change sits within 30 min of the ticket's opening for ${TK.fmt(n1 - firstOff)} of ${TK.fmt(n1)} tickets` : ""}${before ? `, ${TK.fmt(before)} start before it` : ""}`);

    // step 3 first (ties are needed to find duplicates): each ticket tied to its node, site, domain and vendor
    const word = /\b[A-Z0-9][A-Z0-9_.-]{2,}\b/gi;
    let byCi = 0, byText = 0, untied = 0;
    T.forEach((t) => {
      let x = t.ci ? INV.get(t.ci.toUpperCase()) : null, how = "";
      if (x) how = "ci"; else if (t.ci && SITES.has(t.ci.toUpperCase())) { const s = SITES.get(t.ci.toUpperCase()); x = { node: t.ci, site: s.site, dom: "", vendor: "", region: s.region }; how = "ci"; }
      if (!x) { const words = `${t.desc} ${t.ci}`.match(word) || []; for (const w of words) { const W = w.toUpperCase().replace(/[.,;:]+$/, ""); if (INV.has(W)) { x = INV.get(W); how = "text"; break; } if (SITES.has(W)) { const s = SITES.get(W); x = { node: W, site: s.site, dom: "", vendor: "", region: s.region }; how = "text"; break; } } }
      if (x) { Object.assign(t, { node: x.node, site: x.site, dom: x.dom, vendor: x.vendor, region: x.region, tie: how }); if (how === "ci") byCi++; else byText++; } else { Object.assign(t, { node: "", site: "", dom: "", vendor: "", region: "", tie: "" }); untied++; }
      // fault area: a change behind it first, then the words of the ticket, then the domain of its node
      const txt = `${t.cat} ${t.desc}`, kw = KW.find(([, re]) => re.test(txt));
      const dom = t.dom || domOf(t.cat);
      t.area = t.chg ? `chg:${dom === "core" || dom === "ran" || dom === "transmission" ? dom : "other"}` : kw ? kw[0] : dom === "power" ? "power" : dom === "transmission" ? "transmission" : dom === "core" ? "core" : dom === "ran" ? "ransw" : "other";
      t.team = TEAM.get(String(t.grp).toUpperCase()) || t.grp || "unassigned";
    });

    // step 2: duplicates merged: parent links, and tickets on one site opened inside your window while another is open
    ctx.step(2, "run");
    const P = new Map(T.map((t) => [t, t])), find = (t) => { while (P.get(t) !== t) { P.set(t, P.get(P.get(t))); t = P.get(t); } return t; }, union = (a, b) => { const x = find(a), y = find(b); if (x !== y) P.set(x, y); };
    const byNum = new Map(T.map((t) => [t.num, t])); let viaPar = 0, viaWin = 0;
    T.forEach((t) => { if (t.par && byNum.has(t.par) && byNum.get(t.par) !== t) { union(t, byNum.get(t.par)); t.dupHow = "parent link"; viaPar++; } });
    TK.groupBy(T.filter((t) => t.site), (t) => t.site).forEach((ts) => { ts.sort((a, b) => a.opened - b.opened); let cl = null; ts.forEach((t) => { if (cl && t.opened - cl.first <= S.dup * MIN && t.opened <= cl.until) { if (find(t) !== find(cl.head)) { union(t, cl.head); if (!t.dupHow) { t.dupHow = `same site within ${S.dup} min`; viaWin++; } } cl.until = Math.max(cl.until, Number.isFinite(t.resolved) ? t.resolved : t.opened); } else cl = { head: t, first: t.opened, until: Number.isFinite(t.resolved) ? t.resolved : t.opened }; }); });
    const groups = TK.groupBy(T, (t) => find(t)); let merged = 0, inc = 0;
    groups.forEach((ts) => { inc++; if (ts.length < 2) { ts[0].master = true; return; } ts.sort((a, b) => (AREA[a.area] ? AREA[a.area].r : 9) - (AREA[b.area] ? AREA[b.area].r : 9) || a.opened - b.opened); ts[0].master = true; ts.slice(1).forEach((d) => { d.master = false; d.dupOf = ts[0]; if (!d.dupHow) d.dupHow = "same incident"; merged++; }); ts[0].dups = ts.slice(1); });
    const inQ = (t, q) => qOf(t.opened) === q, FQ = T.filter((t) => inQ(t, fq)), PQ = pq !== null ? T.filter((t) => inQ(t, pq)) : [];
    const fDup = FQ.filter((t) => !t.master);
    ctx.step(2, "ok", `${TK.fmt(fDup.length)} tickets in ${qLab(fq)} merged into the incident they duplicate: ${TK.fmt(fDup.filter((t) => t.dupHow === "parent link").length)} by their parent link, ${TK.fmt(fDup.filter((t) => t.dupHow !== "parent link").length)} on the same site within ${S.dup} min of an open ticket; the ticket on the root domain stays the master (power, then transmission, then radio)`);
    ctx.step(3, untied ? "warn" : "ok", `${TK.fmt(byCi)} tied by their configuration item, ${TK.fmt(byText)} by a site or node named in the text, ${TK.fmt(untied)} tied to nothing: kept in their own group`);

    // step 4: repair time split by stage from the state history
    ctx.step(4, "run");
    const stages = (t) => {
      const hs = HS.get(t.num); if (!hs || !hs.length || !Number.isFinite(t.resolved)) return null;
      const end = t.resolved, out = { det: Number.isFinite(t.ev) && t.ev <= t.opened + MIN ? (t.opened - t.ev) / HOUR : NaN, wait: 0, vwait: 0, travel: 0, work: 0 };
      if (hs[0].t > t.opened) out.wait += (Math.min(hs[0].t, end) - t.opened) / HOUR;
      for (let i = 0; i < hs.length; i++) { const a = Math.max(hs[i].t, t.opened), b = Math.min(i + 1 < hs.length ? hs[i + 1].t : end, end), st = hs[i].st; if (/resolv|closed|cancel|restor/i.test(st)) break; if (!(b > a)) continue; const k = /vendor|supplier|third|3rd|rma|oem/i.test(st) ? "vwait" : /await|pending|hold|wait/i.test(st) ? "wait" : /dispatch|travel|route|driv/i.test(st) ? "travel" : /progress|site|work|investig|diagnos|fix|repair/i.test(st) ? "work" : "wait"; out[k] += (b - a) / HOUR; }
      out.total = (end - t.opened) / HOUR + (Number.isFinite(out.det) ? out.det : 0); return out;
    };
    T.forEach((t) => { if (t.master) t.stg = stages(t); });
    const hrs = (t) => (Number.isFinite(t.hours) ? t.hours : t.stg ? t.stg.work + t.stg.travel : NaN), hoursFrom = T.some((t) => Number.isFinite(t.hours)) ? "time worked" : "work and travel stages";
    const statsOf = (ts) => { const w = ts.filter((t) => t.master && t.stg); const m = (k) => TK.mean(w.map((t) => t.stg[k])); return { n: ts.filter((t) => t.master).length, nh: w.length, det: m("det"), wait: m("wait"), vwait: m("vwait"), travel: m("travel"), work: m("work"), mttr: TK.mean(w.map((t) => t.stg.total)), med: TK.median(w.map((t) => t.stg.total)), hours: TK.sum(ts.map(hrs)) }; };
    const fm = FQ.filter((t) => t.master), withH = fm.filter((t) => t.stg), detK = withH.filter((t) => Number.isFinite(t.stg.det)).length, st0 = statsOf(FQ);
    ctx.step(4, withH.length ? "ok" : "warn", withH.length ? `${TK.fmt(withH.length)} of ${TK.fmt(fm.length)} incidents split by stage: detection ${TK.fmt(st0.det, 2)} h${detK < withH.length ? ` (event time on ${TK.fmt(detK)})` : ""}, waiting ${TK.fmt(st0.wait, 2)} h, waiting on vendor ${TK.fmt(st0.vwait, 2)} h, travel ${TK.fmt(st0.travel, 2)} h, work ${TK.fmt(st0.work, 2)} h; mean ${TK.fmt(st0.mttr, 1)} h, median ${TK.fmt(st0.med, 1)} h; hours from ${hoursFrom}` : "no state history matched the tickets: repair time as one total, no stage split");

    // hours by fault area, repeats and patterns
    const total = TK.sum(FQ.map(hrs)), areaKey = (t) => (t.master ? t.area : "dup");
    const rows = []; TK.groupBy(FQ, areaKey).forEach((ts, k) => rows.push({ k, n: AREA[k] ? AREA[k].n : k, ts, hours: TK.sum(ts.map(hrs)) }));
    rows.forEach((r) => (r.share = (100 * r.hours) / total)); rows.sort((a, b) => b.hours - a.hours);
    // repeats: the same fault area on the same site, back within your window after the last one was resolved
    const chains = []; TK.groupBy(T.filter((t) => t.master && t.site && !t.area.startsWith("chg:")), (t) => `${t.dom === "core" ? t.node : t.site}|${t.area}`).forEach((ts) => { ts.sort((a, b) => a.opened - b.opened); ts.forEach((t, i) => { const p = ts[i - 1]; t.repeat = !!(p && Number.isFinite(p.resolved) && t.opened - p.resolved <= S.rep * DAY); }); const q = ts.filter((t) => inQ(t, fq)); if (q.length) chains.push({ site: ts[0].dom === "core" ? ts[0].node : ts[0].site, area: ts[0].area, ts: q, n: q.length, rep: q.filter((t) => t.repeat).length, hours: TK.sum(q.map(hrs)), dupH: TK.sum(q.flatMap((t) => (t.dups || []).filter((d) => inQ(d, fq)).map(hrs))), vendor: TK.uniq(q.map((t) => t.vendor).filter(Boolean)).join(", "), region: q[0].region, desc: TK.uniq(q.map((t) => t.desc.replace(/\s+\S*\d\S*$/, ""))).slice(0, 2).join("; ") }); });
    const offenders = chains.filter((c) => c.n >= S.off).sort((a, b) => b.hours - a.hours);
    const prevStats = (k) => (pq === null ? null : statsOf(PQ.filter((t) => t.master && t.area === k)));
    rows.forEach((r) => {
      if (r.k === "dup") { r.tag = "DUPLICATES"; r.sub = "same fault, several tickets"; r.st = statsOf([]); return; }
      r.st = statsOf(r.ts); r.prev = prevStats(r.k); const off = offenders.filter((c) => c.area === r.k), offH = TK.sum(off.map((c) => c.hours));
      r.off = off; r.offH = offH;
      const up = r.prev && r.prev.nh >= 5 && r.st.mttr / r.prev.mttr; r.ratio = up;
      if (r.k.startsWith("chg:")) { r.tag = "CHANGES"; r.sub = "incidents after changes"; }
      else if (off.length && offH >= 0.5 * r.hours) { r.tag = "REPEATS"; r.sub = `same ${off.length} sites, again and again`; }
      else if (up && up >= 1.5) { const dv = r.st.vwait - r.prev.vwait, byV = TK.groupBy(r.ts.filter((t) => t.master && t.stg), (t) => t.vendor || "no vendor"), topV = Array.from(byV, ([v, ts]) => ({ v, w: TK.sum(ts.map((t) => t.stg.vwait)) })).sort((a, b) => b.w - a.w)[0]; r.tag = "WAITING"; r.sub = `repair time ${up >= 1.9 && up <= 2.2 ? "doubled" : `×${TK.fmt(up, 1)}`}${dv > 0.4 * (r.st.mttr - r.prev.mttr) && topV ? ` · waiting on ${topV.v}` : ""}`; r.topV = topV; }
      else if (up && up > 0.85 && up < 1.15) { r.tag = "STEADY"; r.sub = "steady repair times"; r.good = true; }
      else { r.tag = ""; r.sub = `${plural(r.st.n, "incident")}, mean repair ${TK.fmt(r.st.mttr, 1)} h`; }
    });
    // what fixing the worst repeat group and merging duplicates frees
    const byArea = TK.groupBy(offenders, (c) => c.area), topRep = Array.from(byArea, ([k, cs]) => ({ k, cs, h: TK.sum(cs.map((c) => c.hours)) })).sort((a, b) => b.h - a.h)[0];
    const dupH = TK.sum(fDup.map(hrs)), freeH = (topRep ? topRep.h : 0) + dupH;
    // teams, vendors, domains
    const teamsL = TK.uniq(FQ.map((t) => t.team)), areasL = rows.map((r) => r.k);
    const vend = []; TK.groupBy(FQ, (t) => t.vendor || (t.site ? "no vendor in the inventory" : "not tied")).forEach((ts, v) => vend.push({ v, hours: TK.sum(ts.map(hrs)), n: ts.filter((t) => t.master).length, vwait: TK.sum(ts.filter((t) => t.master && t.stg).map((t) => t.stg.vwait)), prevVwait: pq === null ? NaN : TK.sum(PQ.filter((t) => t.master && t.stg && (t.vendor || (t.site ? "no vendor in the inventory" : "not tied")) === v).map((t) => t.stg.vwait)) })); vend.sort((a, b) => b.hours - a.hours);
    const untiedL = FQ.filter((t) => !t.site);
    ctx.step(5, untiedL.length ? "warn" : "ok", untiedL.length ? `${plural(untiedL.length, "ticket")} in ${qLab(fq)} tied to no site or node: ${TK.fmt(TK.sum(untiedL.map(hrs)), 0)} h in their own group, ${TK.uniq(untiedL.map((t) => t.desc.replace(/ in .*$/, ""))).slice(0, 3).join("; ")}` : "every ticket tied to a site or node");

    // what the quarter says
    const fd = [];
    const r0 = rows[0]; if (r0) fd.push({ t: `${r0.n} took the most engineer hours: ${TK.fmt(r0.share, 0)} %`, x: `${TK.fmt(r0.hours, 0)} of ${TK.fmt(total, 0)} h in ${qLab(fq)}${r0.off && r0.off.length ? `; ${plural(r0.off.length, "site")} account for ${TK.fmt((100 * r0.offH) / total, 1)} % of all hours, ${TK.fmt(TK.sum(r0.off.map((c) => c.n)))} tickets: ${r0.off.slice(0, 12).map((c) => c.site).join(", ")}` : ""}.`, tone: "amber" });
    rows.filter((r) => r.tag === "WAITING").forEach((r) => fd.push({ t: `${r.n}: ${r.sub}`, x: `Mean repair ${TK.fmt(r.prev.mttr, 1)} h in ${qLab(pq)}, ${TK.fmt(r.st.mttr, 1)} h in ${qLab(fq)}; waiting on vendors ${TK.fmt(r.prev.vwait, 1)} h before, ${TK.fmt(r.st.vwait, 1)} h per incident${r.topV ? `, most of it on ${r.topV.v} (${TK.fmt(r.topV.w, 0)} h in the quarter)` : ""}.`, tone: "red" }));
    rows.filter((r) => r.tag === "STEADY").slice(0, 1).forEach((r) => fd.push({ t: `${r.n} held steady`, x: `Mean repair ${TK.fmt(r.prev.mttr, 1)} h before, ${TK.fmt(r.st.mttr, 1)} h, ${plural(r.st.n, "incident")}.`, tone: "green" }));
    rows.filter((r) => r.tag === "CHANGES").forEach((r) => { const pv = PQ.filter((t) => t.master && t.area === r.k).length; fd.push({ t: `${r.n}: ${plural(r.st.n, "incident")} after changes`, x: `${TK.fmt(r.share, 0)} % of the hours, ${TK.fmt(r.hours / Math.max(1, r.st.n), 1)} h each${pq !== null ? `; ${TK.fmt(pv)} in ${qLab(pq)}` : ""}. Each carries the change that caused it: ${TK.uniq(r.ts.filter((t) => t.master).map((t) => t.chg)).slice(0, 4).join(", ")}…`, tone: "navy" }); });
    if (fDup.length) fd.push({ t: `One hour in ${Math.round(total / Math.max(dupH, 1e-9))} went on duplicate tickets`, x: `${plural(fDup.length, "duplicate")} in ${qLab(fq)}, ${TK.fmt(dupH, 0)} h; ${TK.fmt(fDup.filter((t) => t.dupHow === "parent link").length)} carried a parent link, the rest were found on the same site within ${S.dup} min of an open ticket.`, tone: "red" });
    if (topRep) fd.push({ t: `${plural(topRep.cs.length, "site")} with repeating ${an(topRep.k).toLowerCase()} faults and the duplicates took ${TK.fmt((100 * freeH) / total, 0)} % of the hours`, x: `${TK.fmt(topRep.h, 0)} h on those sites plus ${TK.fmt(dupH, 0)} h of duplicates: ${TK.fmt(freeH, 0)} of ${TK.fmt(total, 0)} h in ${qLab(fq)}.`, tone: "teal" });
    if (untiedL.length) fd.push({ t: `${plural(untiedL.length, "ticket")} tied to no site or node`, x: `${TK.fmt(TK.sum(untiedL.map(hrs)), 0)} h, kept in their own group: ${TK.uniq(untiedL.map((t) => t.desc)).slice(0, 3).join("; ")}.`, tone: "amber" });
    return { S, T, FQ, PQ, fq, pq, rows, total, offenders, chains, topRep, dupH, freeH, fDup, vend, teamsL, areasL, untiedL, fd, hrs, hoursFrom, zones, st0, INV, TEAM };
  }

  /* ---------- visuals ---------- */
  function rankSvg(res) {
    const R = res.rows.slice(0, 8), w = 800, lw = 270, bw = 300, tagw = 110, rh = 52, T = 34, h = T + R.length * rh + (res.topRep ? 44 : 10), mx = Math.max(...R.map((r) => r.share), 1);
    let s = `<text x="0" y="18" class="vt">Engineer hours by fault area · ${qLab(res.fq)}</text>`;
    R.forEach((r, i) => { const y = T + i * rh, wd = Math.max(3, (bw * r.share) / mx), tc = r.good ? "var(--green)" : r.tag ? "var(--red)" : "var(--muted)"; s += `<text x="0" y="${y + 20}" class="vl">${TK.esc(r.n)}</text><text x="0" y="${y + 37}" class="vs">${TK.esc(TK.viz.clip(r.sub || "", 44))}</text><rect x="${lw}" y="${y + 9}" width="${bw}" height="22" rx="5" fill="var(--soft)"/><rect x="${lw}" y="${y + 9}" width="${wd}" height="22" rx="5" fill="${i === 0 && res.topRep ? "var(--red)" : r.k === "dup" ? "var(--red)" : ac(r.k)}" opacity="${i === 0 || r.k === "dup" ? 1 : 0.85}"/><text x="${lw + bw + 10}" y="${y + 25}" class="vv">${TK.fmt(r.share, 0)} %</text>${r.tag ? `<rect x="${w - tagw}" y="${y + 8}" width="${tagw}" height="24" rx="12" fill="none" stroke="${tc}" stroke-width="1.6"/><text x="${w - tagw / 2}" y="${y + 24}" text-anchor="middle" class="vtag" fill="${tc}">${r.tag}</text>` : ""}`; });
    if (res.topRep) s += `<rect x="0" y="${h - 36}" width="${w}" height="30" rx="8" fill="color-mix(in srgb, var(--teal) 14%, var(--surface))"/><text x="${w / 2}" y="${h - 16}" text-anchor="middle" class="vl" fill="var(--teal)">${TK.esc(`${res.topRep.cs.length} ${an(res.topRep.k).toLowerCase().replace(/^site /, "")} sites + duplicates = ${TK.fmt((100 * res.freeH) / res.total, 0)} % of all hours`)}</text>`;
    return TK.viz.svg(w, h, s);
  }
  function mttrSvg(res) {
    const R = res.rows.filter((r) => r.k !== "dup" && r.st && r.st.nh >= 3).slice(0, 8), w = 800, lw = 200, rw = 80, rh = 44, T = 50, h = T + R.length * rh + 14; if (!R.length) return "";
    const mx = Math.max(...R.map((r) => Math.max(r.st.mttr, r.prev ? r.prev.mttr : 0)), 1), nk = TK.viz.nice(0, mx * 1.05, 5), X = (v) => lw + ((w - lw - rw) * v) / nk.hi;
    let s = "", lx = lw; STG.forEach(([k, n, c]) => { s += `<rect x="${lx}" y="4" width="12" height="12" rx="3" fill="${c}" stroke="${k === "wait" ? "var(--muted)" : "none"}"/><text x="${lx + 17}" y="14" class="vs">${n}</text>`; lx += n.length * 6.6 + 36; }); if (res.pq !== null) s += `<path d="M${lx + 6},4 v12" stroke="var(--ink)" stroke-width="2.5"/><text x="${lx + 14}" y="14" class="vs">${qLab(res.pq)}</text>`;
    nk.ticks.forEach((t) => (s += `<line x1="${X(t)}" x2="${X(t)}" y1="${T - 12}" y2="${h - 8}" stroke="var(--line)"/><text x="${X(t)}" y="${T - 16}" text-anchor="middle" class="vs">${TK.viz.tick(t, nk.step)} h</text>`));
    R.forEach((r, i) => { const y = T + i * rh; s += `<text x="0" y="${y + 18}" class="vl">${TK.esc(TK.viz.clip(r.n, 26))}</text><text x="0" y="${y + 34}" class="vs">${plural(r.st.nh, "incident")}</text>`; let acc = 0; STG.forEach(([k, , c]) => { const v = Number.isFinite(r.st[k]) ? r.st[k] : 0; if (v <= 0) return; s += `<rect x="${X(acc)}" y="${y + 6}" width="${Math.max(0.5, X(acc + v) - X(acc))}" height="24" fill="${c}"/>`; acc += v; }); s += `<text x="${Math.max(X(acc), r.prev && Number.isFinite(r.prev.mttr) ? X(r.prev.mttr) : 0) + 8}" y="${y + 23}" class="vv">${TK.fmt(r.st.mttr, 1)} h</text>`; if (r.prev && Number.isFinite(r.prev.mttr)) s += `<path d="M${X(r.prev.mttr)},${y + 1} v34" stroke="var(--ink)" stroke-width="2.5"/>`; });
    return TK.viz.svg(w, h, s);
  }
  function teamHeat(res) {
    const A = res.rows.slice(0, 8), Tm = res.teamsL.slice().sort((a, b) => TK.sum(res.FQ.filter((t) => t.team === b).map(res.hrs)) - TK.sum(res.FQ.filter((t) => t.team === a).map(res.hrs))).slice(0, 10);
    const v = Tm.map((tm) => A.map((r) => TK.sum(r.ts.filter((t) => t.team === tm).map(res.hrs)))), mx = Math.max(...v.flat(), 1);
    return TK.viz.heat(Tm, A.map((r) => (AREA[r.k] ? AREA[r.k].s : TK.viz.clip(r.n, 10))), v.map((row) => row.map((x) => (x > 0 ? 0.08 + 0.6 * (x / mx) : NaN))), v.map((row) => row.map((x) => (x > 0 ? TK.fmt(x, 0) : ""))), { lw: 200, cw: 76, rh: 32 });
  }
  function offSvg(res) {
    const O = res.offenders.slice(0, 12); if (!O.length) return "";
    return TK.viz.bars(O.map((c) => ({ label: `${c.site} · ${an(c.area)}`, sub: `${plural(c.n, "ticket")}, ${c.rep} repeats${c.region ? ` · ${c.region}` : ""}`, value: c.hours, text: `${TK.fmt(c.hours, 0)} h`, color: ac(c.area) })), { lw: 330, vw: 70 });
  }
  function vendorSvg(res) {
    const V = res.vend.slice(0, 6); if (!V.length) return "";
    return TK.viz.bars(V.map((x) => ({ label: x.v, sub: `${plural(x.n, "incident")} · waiting ${TK.fmt(x.vwait, 0)} h${Number.isFinite(x.prevVwait) ? ` (was ${TK.fmt(x.prevVwait, 0)} h)` : ""}`, value: x.hours, text: `${TK.fmt(x.hours, 0)} h`, color: x.vwait > 2 * (x.prevVwait || Infinity) ? "var(--red)" : "var(--navy)" })), { lw: 330, vw: 70 });
  }
  function tilesOf(res) {
    const r0 = res.rows[0];
    return [
      { k: "Engineer hours", v: TK.fmt(res.total, 0), d: `${plural(res.FQ.filter((t) => t.master).length, "incident")} · ${qLab(res.fq)}`, state: "info" },
      { k: "Most hours", v: r0 ? `${TK.fmt(r0.share, 0)} %` : "–", d: r0 ? r0.n : "", state: "warn" },
      { k: "Repeat offenders", v: String(res.offenders.length), d: res.topRep ? `${res.topRep.cs.length} sites on ${an(res.topRep.k).toLowerCase()}` : "none", state: res.offenders.length ? "bad" : "good" },
      { k: "Duplicates", v: `${TK.fmt((100 * res.dupH) / res.total, 0)} %`, d: `${plural(res.fDup.length, "ticket")} merged`, state: res.fDup.length ? "bad" : "good" },
      { k: "Repeats and duplicates", v: `${TK.fmt((100 * res.freeH) / res.total, 0)} %`, d: `${TK.fmt(res.freeH, 0)} h of the quarter on the worst repeating fault and on duplicates`, state: res.freeH ? "warn" : "good" },
    ];
  }
  function render(res, el) {
    el.append(TK.ui.tiles(tilesOf(res)));
    const rk = rankSvg(res); el.appendChild(TK.ui.card("Where the hours went", rk, { svg: rk, png: "Hours_By_Fault_Area", src: `${res.hoursFrom} per ticket · duplicates counted on their own line` }));
    if (res.fd.length) el.appendChild(TK.ui.card("What the quarter says", TK.ui.findings(res.fd)));
    const mt = mttrSvg(res); if (mt) el.appendChild(TK.ui.card("Repair time by stage", mt, { svg: mt, png: "MTTR_Breakdown", src: `mean hours per incident from the state history${res.pq !== null ? ` · black mark: ${qLab(res.pq)}` : ""}` }));
    const hm = teamHeat(res); el.appendChild(TK.ui.card("Hours per fault area and team", hm, { svg: hm, png: "Hours_By_Team", src: `engineer hours in ${qLab(res.fq)}` }));
    const of = offSvg(res); if (of) el.appendChild(TK.ui.card("Repeat offenders", of, { svg: of, png: "Repeat_Offenders", src: `${res.S.off} or more tickets of one fault area on one site in the quarter`, note: "Each one is worth a proper fix instead of another visit." }));
    const vd = vendorSvg(res); if (vd) el.appendChild(TK.ui.card("Hours and vendor waiting per vendor", vd, { svg: vd, png: "Hours_By_Vendor", src: "vendor of the node each ticket is tied to" }));
    el.appendChild(TK.ui.card("Every fault area", TK.ui.table(["Fault area", "Pattern", "Incidents", "Hours", "Share", "Mean repair", "Before", "Median", "On vendor"], res.rows.map((r) => [r.n, r.tag ? TK.ui.pill(r.tag, r.good ? "green" : "red") : "", r.k === "dup" ? res.fDup.length : r.st.n, TK.fmt(r.hours, 0), `${TK.fmt(r.share, 1)}\u00a0%`, r.k === "dup" ? "–" : `${TK.fmt(r.st.mttr, 1)} h`, r.prev ? `${TK.fmt(r.prev.mttr, 1)} h` : "–", r.k === "dup" ? "–" : `${TK.fmt(r.st.med, 1)} h`, r.k === "dup" ? "–" : `${TK.fmt(r.st.vwait, 2)} h`]))));
    if (res.untiedL.length) el.appendChild(TK.ui.card("Tickets tied to no site or node", TK.ui.table(["Ticket", "Opened", "Group", "Description", "Hours"], res.untiedL.slice(0, 12).map((t) => [t.num, ldate(t.opened), t.grp, t.desc, TK.fmt(res.hrs(t), 1)]), { max: 12 }), { note: res.untiedL.length > 12 ? `12 of ${res.untiedL.length} shown. They are counted in a group of their own.` : "They are counted in a group of their own." }));
  }

  /* ---------- deliverables ---------- */
  async function dashboard(res) {
    const blocks = [{ tiles: tilesOf(res).map((t) => ({ k: t.k, v: t.v, d: t.d, state: t.state })) }, { svg: rankSvg(res), caption: "Engineer hours by fault area" }, { h: "What the quarter says" }, { bullets: res.fd.map((f) => `${f.t}. ${f.x}`) }, { svg: teamHeat(res), caption: "Hours per fault area and team" }];
    const vd = vendorSvg(res); if (vd) blocks.push({ svg: vd, caption: "Hours and vendor waiting per vendor" });
    const mt = mttrSvg(res); if (mt) blocks.push({ svg: mt, caption: "Repair time by stage" });
    blocks.push({ h: "Hours per team" }, { table: { headers: ["Team"].concat(res.rows.slice(0, 8).map((r) => r.n), ["Total"]), rows: res.teamsL.map((tm) => [tm].concat(res.rows.slice(0, 8).map((r) => Math.round(TK.sum(r.ts.filter((t) => t.team === tm).map(res.hrs)))), [Math.round(TK.sum(res.FQ.filter((t) => t.team === tm).map(res.hrs)))])) } });
    blocks.push({ h: "Hours per vendor" }, { table: { headers: ["Vendor", "Incidents", "Hours", "Waiting on vendor (h)", res.pq !== null ? `Waiting on vendor ${qLab(res.pq)} (h)` : "Previous quarter"], rows: res.vend.map((v) => [v.v, v.n, Math.round(v.hours), Math.round(v.vwait), Number.isFinite(v.prevVwait) ? Math.round(v.prevVwait) : "–"]) } });
    blocks.push({ h: "Hours per domain" }, { table: { headers: ["Domain", "Incidents", "Hours", "Share"], rows: Array.from(TK.groupBy(res.FQ, (t) => t.dom || (t.site ? "no domain" : "not tied")), ([d, ts]) => [d === "ran" ? "RAN" : d === "core" ? "Core" : d === "transmission" ? "Transmission" : d === "power" ? "Power" : d, ts.filter((t) => t.master).length, Math.round(TK.sum(ts.map(res.hrs))), `${TK.fmt((100 * TK.sum(ts.map(res.hrs))) / res.total, 1)} %`]).sort((a, b) => b[2] - a[2]) } });
    return TK.makeDoc({ title: `Hours by domain · ${qLab(res.fq)}`, subtitle: "Engineer hours per fault area, team and vendor", meta: TK.reportMeta(TK.S.ctx), blocks }, "html");
  }
  const mttrXlsx = (res) => TK.xlsx.write([
    { name: "MTTR by stage", headers: ["Fault area", "Incidents", "With history", "Detection (h)", "Waiting (h)", "Waiting on vendor (h)", "Travel (h)", "Work (h)", "Mean repair (h)", "Median repair (h)", `Mean repair ${res.pq !== null ? qLab(res.pq) : "previous"} (h)`, "Change"], rows: res.rows.filter((r) => r.k !== "dup").map((r, i) => { const n = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : ""); return [r.n, r.st.n, r.st.nh, n(r.st.det), n(r.st.wait), n(r.st.vwait), n(r.st.travel), n(r.st.work), n(r.st.mttr), n(r.st.med), r.prev ? n(r.prev.mttr) : "", r.prev && Number.isFinite(r.prev.mttr) ? { f: `IF(K${i + 2}="","",I${i + 2}/K${i + 2}-1)`, v: r.st.mttr / r.prev.mttr - 1 } : ""]; }) },
    { name: "Per incident", headers: ["Ticket", "Opened", "Fault area", "Site", "Node", "Vendor", "Team", "Detection (h)", "Waiting (h)", "Waiting on vendor (h)", "Travel (h)", "Work (h)", "Repair (h)", "Hours worked", "Duplicates merged"], rows: res.FQ.filter((t) => t.master).map((t) => { const s = t.stg || {}, n = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : ""); return [t.num, TK.fmtTime(t.opened + OFF(), { noZone: true }), an(t.area), t.site || "not tied", t.node, t.vendor, t.team, n(s.det), n(s.wait), n(s.vwait), n(s.travel), n(s.work), n(s.total), n(res.hrs(t)), (t.dups || []).map((d) => d.num).join(" ")]; }) },
    { name: "Waiting on vendors", headers: ["Vendor", "Incidents", "Waiting on vendor (h)", `Previous quarter (h)`], rows: res.vend.map((v) => [v.v, v.n, Math.round(v.vwait * 10) / 10, Number.isFinite(v.prevVwait) ? Math.round(v.prevVwait * 10) / 10 : ""]) },
  ], { title: `MTTR breakdown · ${qLab(res.fq)}` });
  const repXlsx = (res) => TK.xlsx.write([
    { name: "Repeat offenders", headers: ["Site", "Fault area", "Region", "Vendor", "Tickets", "Back within the window", "Hours", "Hours on their duplicates", "What fails", "Tickets"], rows: res.offenders.map((c) => [c.site, an(c.area), c.region, c.vendor, c.n, c.rep, Math.round(c.hours * 10) / 10, Math.round(c.dupH * 10) / 10, c.desc, c.ts.map((t) => t.num).join(" ")]) },
    { name: "Duplicates", headers: ["Duplicate", "Master", "How found", "Site", "Opened", "Description", "Hours"], rows: res.fDup.map((t) => [t.num, t.dupOf ? t.dupOf.num : "", t.dupHow, t.site, TK.fmtTime(t.opened + OFF(), { noZone: true }), t.desc, Math.round(res.hrs(t) * 100) / 100]) },
    { name: "Not tied", headers: ["Ticket", "Opened", "Group", "Description", "Hours"], rows: res.untiedL.map((t) => [t.num, TK.fmtTime(t.opened + OFF(), { noZone: true }), t.grp, t.desc, Math.round(res.hrs(t) * 100) / 100]) },
  ], { title: `Repeat offenders · ${qLab(res.fq)}` });

  TK.tool({
    code: "MG-06", name: "Ticket and MTTR Insight", cat: "Management & Decisions", kit: "RAN · RF · Core Toolkit", value: "Shows where your engineers' hours went last quarter: which faults took the time, what repairs were waiting for, and which sites keep failing.",
    intro: "Load the incident tickets of at least one quarter from your service desk. With the state history, repair time is split into detection, waiting, travel and work. With the site inventory and the group list, hours are also shown by site, vendor and team.",
    /*who*/ who: "For NOC managers and field operations leads.", /*end*/
    /*limits*/ limits: [
      "It reads the times people wrote in the tickets. Hours booked late or not at all change the result.",
      "The fault area comes from the change reference, the words in the ticket or the domain of its node. A vague description can land in the wrong area.",
      "The hours shown for repeats and duplicates are what those tickets took. Fixing the sites would free part of them, not all.",
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const a = r.rows[0]; if (!a || !(r.total > 0)) return `${plural(r.FQ.length, "ticket")} in ${qLab(r.fq)}, but no hours: the files hold neither time worked nor a state history.`;
      const w = TK.sortBy(r.rows.filter((x) => x.tag === "WAITING"), (x) => -x.ratio)[0], n = r.FQ.filter((t) => t.master).length;
      return `<b>${a.n}</b> took ${TK.fmt(a.share, 0)} % of the ${TK.fmt(r.total, 0)} engineer hours in ${qLab(r.fq)}, over ${plural(n, "incident")}. ${r.topRep || r.fDup.length ? `${r.topRep ? `${plural(r.topRep.cs.length, "site")} with repeating ${an(r.topRep.k).toLowerCase()} faults` : ""}${r.topRep && r.fDup.length ? " and " : ""}${r.fDup.length ? plural(r.fDup.length, "duplicate ticket") : ""} took <b>${TK.fmt((100 * r.freeH) / r.total, 0)} %</b>.` : "No site reached your repeat limit and no ticket was a duplicate."}${w ? ` ${w.n} repairs went from ${TK.fmt(w.prev.mttr, 1)} h to <b>${TK.fmt(w.st.mttr, 1)} h</b> on average.` : ""}`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { quarter: qLab(r.fq), hours: r.total, incidents: r.FQ.filter((t) => t.master).length, duplicates: r.fDup.length, by_parent: r.fDup.filter((t) => t.dupHow === "parent link").length, no_site: r.untiedL.length, offenders: r.offenders.map((c) => `${c.site}/${c.area}`).sort().join(", "), order: r.rows.map((x) => x.k).join(", "), repair_h: r.st0.mttr, repair_median_h: r.st0.med };
      STG.forEach(([k]) => { f[`stage ${k}`] = r.st0[k]; }); r.rows.forEach((x) => { f[`hours ${x.k}`] = x.hours; if (x.k !== "dup") { f[`repair ${x.k}`] = x.st.mttr; f[`repair before ${x.k}`] = x.prev ? x.prev.mttr : "none"; } }); r.vend.forEach((v) => { f[`waiting ${v.v}`] = v.vwait; }); return f;
    }, /*end*/
    seeHint: "Where the engineer hours went, what slowed repairs, and which sites keep failing",
    tz: 120,
    inputs: [
      { id: "tickets", name: "Incident tickets", get: "ITSM export (ServiceNow, Remedy or similar)", fmt: "CSV · a quarter or more · number, opened, resolved, group, item, description, time worked", accept: ".csv,.xlsx,.txt" },
      { id: "hist", name: "State history", get: "Same service desk (audit or state history)", fmt: "CSV · each state change, timestamped", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "inv", name: "Site and node inventory", get: "OSS inventory", fmt: "CSV · node, site, domain, vendor, region", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "teams", name: "Teams and groups", get: "Service desk configuration", fmt: "CSV · assignment group, team", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "dup", name: "Duplicate window", get: "Your NOC's rule", fmt: "Tickets on one site opened this close together, while one is open, are one fault", field: { type: "number", value: 120, unit: "min", step: 5, min: 1, sample: true } },
      { id: "rep", name: "Repeat window", get: "Your NOC's rule", fmt: "A fault back on the same site within this many days is a repeat", field: { type: "number", value: 30, unit: "days", step: 1, min: 1, sample: true } },
      { id: "off", name: "Repeat offender", get: "Your NOC's rule", fmt: "Tickets of one fault area on one site in a quarter that make it an offender", field: { type: "number", value: 4, unit: "tickets", step: 1, min: 2, sample: true } },
    ],
    steps: ["Integrity check", "Time to UTC", "Duplicates merged", "Tied to site and node", "Repair time split", "Untied tickets grouped"],
    miss: "If a ticket names no site or node, it is counted in a group of its own. Without the state history, repair time is shown as one total.",
    sample, run, render,
    deliver: [
      { name: "Hours_By_Domain", fmt: ["html"], desc: "Hours by fault area, team and vendor, as a page that opens in any browser.", make: async (res) => dashboard(res) },
      { name: "MTTR_Breakdown", fmt: ["xlsx", "png"], desc: "Detection, waiting, travel and work for each fault area.", make: async (res, f) => (f === "png" ? (await TK.svgRaster(mttrSvg(res), "png", 2)).bytes : mttrXlsx(res)) },
      { name: "Repeat_Offenders", fmt: ["xlsx"], desc: "The sites and faults that keep coming back, with their tickets and hours.", make: async (res) => repXlsx(res) },
    ],
    money: { terms: [{ id: "a", label: "Hours in repeats and duplicates", auto: (res) => Math.round(res.freeH) }, { id: "b", label: "Loaded hourly cost" }, { id: "c", label: "Hours waiting on vendors", auto: (res) => Math.round(TK.sum(res.vend.map((v) => v.vwait))) }, { id: "d", label: "Outage cost it added, per hour" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per quarter", note: "Hours in repeats and duplicates, and hours waiting on vendors, are filled in from the result. Lower them to the part you expect to save." },
    tech: [
      "The quarterly operations review, to show which few sites and faults take the crew's time.",
      "Showing a vendor how long repairs waited for them, compared with the quarter before.",
      "Setting the duplicate rule of the service desk, by seeing how many tickets describe the same fault.",
      "Choosing which repeating faults deserve a proper fix instead of another visit.",
    ],
  });
})();
