
/* MG-04 Capex Planner */
(function () {
  const DAY = 86400000, WEEK = 7 * DAY, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p2 = (n) => String(n).padStart(2, "0"), OFF = () => TK.time.defaultOffset * 60000;
  const TY = { capacity: { n: "Capacity", c: "var(--teal)", p: "teal" }, coverage: { n: "Coverage", c: "var(--purple)", p: "purple" }, core: { n: "Core", c: "var(--navy)", p: "navy" }, transport: { n: "Transport", c: "var(--amber)", p: "amber" } };
  const qOf = (t) => { const d = new Date(t + OFF()); return { y: d.getUTCFullYear(), q: Math.floor(d.getUTCMonth() / 3) + 1 }; }, qKey = (x) => `Q${x.q} ${x.y}`, qIdx = (x) => x.y * 4 + x.q - 1, qFromIdx = (i) => ({ y: Math.floor(i / 4), q: (i % 4) + 1 });
  const parseQ = (s) => { const m = /q\s*([1-4])\D*(\d{4})|(\d{4})\D*q\s*([1-4])/i.exec(String(s)); if (m) return m[1] ? { y: Number(m[2]), q: Number(m[1]) } : { y: Number(m[3]), q: Number(m[4]) }; const t = TK.parseTime(s); return Number.isFinite(t) ? qOf(t) : null; };
  const fit = (pts) => { const n = pts.length; if (n < 3) return null; const mx = TK.mean(pts.map((p) => p[0])), my = TK.mean(pts.map((p) => p[1])); const sxx = TK.sum(pts.map((p) => (p[0] - mx) ** 2)); if (!sxx) return null; const b = TK.sum(pts.map((p) => (p[0] - mx) * (p[1] - my))) / sxx; return { a: my - b * mx, b, mx, my }; };

  /* ---------- sample: 60 sites with a year of weekly busy-hour load, six coverage gaps, core and transport headroom by month, unit costs in illustrative cost units, a 2027 envelope; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(704);
    const W0 = Date.UTC(2025, 9, 6), NW = 53, ds = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`; };
    const hot = new Set(["S503", "S507", "S511", "S514", "S518", "S522", "S525", "S529", "S533", "S536", "S541", "S545", "S549", "S553"]), warm = { S505: 0.62, S516: 0.6, S527: 0.58, S538: 0.57, S544: 0.56, S557: 0.55 };
    const pm = ["week_start,site,cell,bh_prb_util_pct,dl_volume_gb_day"];
    for (let i = 0; i < 60; i++) {
      const site = `S${501 + i}`, area = i < 20 ? "North" : i < 40 ? "Central" : "East";
      [1, 2, 3].forEach((k) => {
        let end, slope;   // end: load in the last weeks; slope: points per week
        if (hot.has(site) && (k === 1 || (k === 2 && i % 3 === 0))) { end = 72 + rnd() * 12; slope = 0.25 + rnd() * 0.2; }
        else if (warm[site] && k === 1) { end = warm[site] * 100; slope = 0.18 + rnd() * 0.08; }
        else { end = 28 + rnd() * 26; slope = rnd() * 0.12; }
        const vol = 4 + end * 0.4 * (0.8 + rnd() * 0.4);
        for (let w = 0; w < NW; w++) { const u = end - slope * (NW - 1 - w) + 2.2 * rnd.norm(0, 1); pm.push(`${ds(W0 + w * WEEK)},${site},${site}-${k},${Math.max(3, Math.min(99, u)).toFixed(1)},${(vol * (u / end) * (0.9 + 0.2 * rnd())).toFixed(1)}`); }
      });
    }
    const gaps = ["gap,area,lat,lon,demand_gb_day,new_sites,depends_on,source", "E1,East corridor,-1.9312,30.1421,168,1,transport ring 3,coverage prediction", "E2,East corridor,-1.9405,30.1533,152,1,transport ring 3,coverage prediction", "E3,East corridor,-1.9488,30.1637,131,1,transport ring 3,coverage prediction", "S1,South industrial,-1.9921,30.0712,58,1,,drive test", "W1,West hills,-1.9644,29.9921,36,2,,coverage prediction", "N1,North farms,-1.8803,30.0605,18,1,,customer complaints"];
    const head = ["month,element,type,unit,capacity,peak,adds_per_new_site"]; const M0 = Date.UTC(2025, 9, 1);
    const el = [["SMF", "core", "sessions", 400000, 276000, 0.015, ""], ["UPF", "core", "Gbps", 200, 122, 0.024, ""], ["AMF", "core", "registrations", 1200000, 905000, 0.011, ""], ["transport ring 1", "transport", "Gbps", 10, 5.1, 0.006, ""], ["transport ring 2", "transport", "Gbps", 10, 4.4, 0.008, ""], ["transport ring 3", "transport", "Gbps", 10, 6.6, 0.010, 0.22]];
    for (let m = 0; m < 12; m++) el.forEach(([n, ty, u, cap, end, g, add]) => { const v = end / Math.pow(1 + g, 11 - m) * (1 + 0.006 * rnd.norm(0, 1)); head.push(`${ds(new Date(Date.UTC(2025, 9 + m, 1)).getTime())},${n},${ty},${u},${cap},${n.startsWith("transport") ? v.toFixed(2) : Math.round(v)},${add}`); });
    const costs = TK.xlsx.write([{ name: "Unit costs", headers: ["item", "unit", "cost", "applies_to", "note"], rows: [["Carrier add", "per sector", 1, "capacity", "illustrative cost units: use your own"], ["New site", "per site", 9, "coverage", "illustrative cost units"], ["SMF expansion step", "per step", 5, "SMF", "illustrative cost units"], ["UPF expansion step", "per step", 4, "UPF", "illustrative cost units"], ["Transport ring upgrade", "per ring", 6, "transport", "illustrative cost units"]] }, { name: "Budget envelope", headers: ["quarter", "envelope"], rows: [["Q1 2027", 22], ["Q2 2027", 30], ["Q3 2027", 14], ["Q4 2027", 14]] }], { title: "Unit costs and budget envelope (illustrative cost units)" });
    return {
      pm: [{ name: "busy_hour_load_weekly_12m.csv", data: pm.join("\r\n") }],
      cov: [{ name: "coverage_gaps.csv", data: gaps.join("\r\n") }],
      head: [{ name: "core_transport_headroom_monthly.csv", data: head.join("\r\n") }],
      costs: [{ name: "unit_costs_and_envelope.xlsx", data: costs }],
    };
  }

  /* ---------- readers ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  const g = (r, i) => (i >= 0 ? String(r[i] === undefined || r[i] === null ? "" : r[i]).trim() : "");
  async function readCosts(ctx, files) {
    const costs = [], env = [];
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const I = (re) => tb.idx(re);
      const it = I([/^(item|option|line|product)$/i]), c = I([/^(cost|unit[ _]?cost|price|capex)$/i, /cost/i]), q = I([/^(quarter|period)$/i]), e = I([/^(envelope|budget|amount)$/i, /budget|envelope/i]);
      if (it >= 0 && c >= 0) { const u = I([/^(unit|per)$/i]), ap = I([/^(applies[ _]?to|type|category|for)$/i]); tb.rows.forEach((r) => { if (!g(r, it)) return; costs.push({ item: g(r, it), unit: g(r, u), cost: TK.num(r[c]), applies: g(r, ap) || g(r, it) }); }); }
      else if (q >= 0 && e >= 0) tb.rows.forEach((r) => { const x = parseQ(g(r, q)), v = TK.num(r[e]); if (x && Number.isFinite(v)) env.push({ x, v }); });
    }
    env.sort((a, b) => qIdx(a.x) - qIdx(b.x));
    return { costs, env };
  }
  async function readGaps(ctx, files) {
    const out = [];
    for (const f of files || []) {
      if (/\.kml$/i.test(f.name)) { const t = await f.text(); t.replace(/<Placemark>([\s\S]*?)<\/Placemark>/gi, (m, b) => { const nm = (/<name>([^<]*)<\/name>/i.exec(b) || [])[1] || `gap ${out.length + 1}`; const ds = (/<description>([^<]*)<\/description>/i.exec(b) || [])[1] || ""; const co = (/<coordinates>\s*([-\d.]+),([-\d.]+)/i.exec(b) || []); const dm = /demand[^\d]*([\d.]+)/i.exec(ds), ns = /sites?[^\d]*(\d+)/i.exec(ds); out.push({ id: nm, area: "", lat: TK.num(co[2]), lon: TK.num(co[1]), demand: dm ? TK.num(dm[1]) : NaN, sites: ns ? TK.num(ns[1]) : 1, dep: "", src: f.name, due: NaN }); }); continue; }
      for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re); const c = { id: I([/^(gap|id|name|area[ _]?id)$/i]), a: I([/^(area|place|corridor|region)$/i]), la: I([/^(lat|latitude)$/i]), lo: I([/^(lon|lng|longitude)$/i]), d: I([/demand|traffic|users|subscribers/i]), s: I([/new[ _]?sites|sites[ _]?needed|sites/i]), dp: I([/depends|dependency|transport|ring/i]), so: I([/^(source|from|evidence)$/i]), nb: I([/^(needed[ _]?by|due|due[ _]?date|deadline|target[ _]?date)$/i]) }; if (c.id < 0) continue; tb.rows.forEach((r) => { if (!g(r, c.id)) return; out.push({ id: g(r, c.id), area: g(r, c.a), lat: TK.num(r[c.la]), lon: TK.num(r[c.lo]), demand: TK.num(r[c.d]), dunit: c.d >= 0 ? tb.headers[c.d] : "", sites: Number.isFinite(TK.num(r[c.s])) ? TK.num(r[c.s]) : 1, dep: g(r, c.dp), src: g(r, c.so) || f.name, due: c.nb >= 0 ? TK.parseTime(g(r, c.nb)) : NaN }); }); }
    }
    return out;
  }
  async function readHead(ctx, files) {
    const m = new Map();
    for (const f of files || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re); const c = { t: I([/^(month|date|period|time)$/i, /month|date/i]), e: I([/^(element|function|nf|link|name|resource)$/i]), ty: I([/^(type|domain|layer)$/i]), u: I([/^(unit|units)$/i]), cap: I([/^(capacity|licensed|installed|limit)$/i, /capacity/i]), pk: I([/^(peak|busy[ _]?hour|used|load|max)$/i, /peak/i]), ad: I([/adds[ _]?per|per[ _]?new[ _]?site/i]) }; if (c.e < 0 || c.cap < 0 || c.pk < 0) continue; tb.rows.forEach((r) => { const e = g(r, c.e); if (!e) return; let x = m.get(e); if (!x) { x = { name: e, type: /transport|ring|link|backhaul|ip|mpls/i.test(g(r, c.ty) + e) ? "transport" : "core", unit: g(r, c.u), pts: [], cap: NaN, add: NaN }; m.set(e, x); } const t = TK.parseTime(g(r, c.t)); const v = TK.num(r[c.pk]); if (Number.isFinite(t) && Number.isFinite(v)) x.pts.push([t, v]); const cp = TK.num(r[c.cap]); if (Number.isFinite(cp)) x.cap = cp; const ad = TK.num(r[c.ad]); if (Number.isFinite(ad)) x.add = ad; }); }
    m.forEach((x) => x.pts.sort((a, b) => a[0] - b[0]));
    return Array.from(m.values());
  }

  /* ---------- analysis ---------- */
  const MD = 30.44 * DAY, ORDER = ["capacity", "coverage", "core", "transport"];
  const fmtV = (v) => TK.fmt(v, Math.abs(v) < 100 ? 1 : 0);
  const wrapT = (t, n) => { const out = []; let cur = ""; String(t).split(/\s+/).forEach((wd) => { if (cur && (cur + " " + wd).length > n) { out.push(cur); cur = wd; } else cur = cur ? cur + " " + wd : wd; }); if (cur) out.push(cur); return out; };
  const mon = (t) => { const d = new Date(t + OFF()); return `${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
  const day = (t) => (Number.isFinite(t) ? TK.fmtTime(t + OFF(), { dateOnly: true }) : "–");
  const short = (it) => (it.type === "coverage" ? `${it.where}${it.gap ? ` (${it.gap.id})` : ""}` : it.type === "capacity" ? `${it.where} carriers` : it.what);
  const plural = (n, w) => `${n} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : w + "s"}`;

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const need = (id, label) => { const v = TK.num(o[id]); if (!Number.isFinite(v)) ctx.fail(`Set "${label}": needs are dated on your trigger, never on a default.`, [{ what: label, how: "Your planning rule; the sample value is only an example." }]); return v; };
    const S = { trig: need("trig", "Congestion trigger"), head: need("headroom", "Headroom trigger"), lead: Math.max(0, Math.round(need("lead", "Lead time"))) };
    ctx.step(0, "run");
    const { costs, env } = await readCosts(ctx, F.costs);
    if (!env.length) ctx.fail("The budget envelope per quarter is needed: the plan is scheduled inside it.", [{ what: "Unit costs and budget envelope", how: "Spreadsheet from finance: item, unit, cost; and quarter, envelope." }]);
    const gaps = await readGaps(ctx, F.cov), heads = await readHead(ctx, F.head);
    // weekly busy-hour load per cell
    const cells = new Map(); let tMax = -Infinity, tMin = Infinity, uc = "", vc = "";
    for (const f of F.pm || []) { const ds = await TK.kpi.load(ctx, [f]); uc = ds.counters.find((c) => /prb|util|load|usage/i.test(c)) || ds.counters[0]; vc = ds.counters.find((c) => /volume|gb|mb|traffic/i.test(c) && c !== uc) || ""; ds.rows.forEach((r) => { if (!Number.isFinite(r.value) || !Number.isFinite(r.t)) return; let c = cells.get(r.obj); if (!c) { const xk = r.extra ? Object.keys(r.extra).find((k) => /site|node|enodeb|gnodeb/i.test(k)) : null; c = { cell: r.obj, site: (xk && String(r.extra[xk] || "").trim()) || TK.alarm.siteOf(r.ldn || r.obj), u: [], v: [] }; cells.set(r.obj, c); } if (r.counter === uc) c.u.push([r.t, r.value]); else if (r.counter === vc) c.v.push([r.t, r.value]); if (r.t > tMax) tMax = r.t; if (r.t < tMin) tMin = r.t; }); }
    const pmInfo = `${cells.size} cells, ${uc || "no load counter"}${vc ? ` and ${vc}` : ""}, ${TK.fmt((tMax - tMin) / MD, 0)} months`;
    ctx.step(0, cells.size || gaps.length || heads.length ? "ok" : "warn", `busy-hour PM: ${cells.size ? pmInfo : "none"}; ${gaps.length} coverage gap(s)${gaps.length && gaps[0].dunit ? ` (demand from "${gaps[0].dunit}")` : ""}; ${heads.length} core or transport element(s); ${costs.length} unit cost(s); envelope for ${env.map((e) => qKey(e.x)).join(", ")}`);
    if (!cells.size && !gaps.length && !heads.length) ctx.fail("No need came in: busy-hour PM, coverage gaps or headroom figures are needed to plan anything.", [{ what: "Busy-hour PM history", how: "OSS PM export or OP-07 output: CSV, 12 months or more, busy-hour load per cell." }, { what: "Coverage gaps", how: "RF-03 or RF-04 output or your planning tool: KML or CSV with demand." }, { what: "Core headroom", how: "CO-04 output or licence reports: CSV per function by month." }]);

    // step 1: each need dated from its own trend
    ctx.step(1, "run");
    const lastHead = Math.max(...heads.flatMap((h) => h.pts.map((p) => p[0])), -Infinity), now = tMax > -Infinity ? tMax : lastHead > -Infinity ? lastHead : Date.UTC(env[0].x.y, (env[0].x.q - 1) * 3, 1) - OFF();   // the date of the data, never today's
    const Q0 = qIdx(env[0].x), QN = qIdx(env[env.length - 1].x);
    const qStart = (i) => { const x = qFromIdx(i); return Date.UTC(x.y, (x.q - 1) * 3, 1) - OFF(); };
    const horizonEnd = qStart(QN + 1), coverEnd = qStart(QN + 1 + S.lead);
    const latestOf = (when) => (Number.isFinite(when) ? qIdx(qOf(Math.max(when, now))) - S.lead : Infinity);   // the last quarter that still meets the date
    const needs = [], capCells = [];
    // capacity: per cell, the date its busy-hour load crosses your trigger
    cells.forEach((c) => {
      if (c.u.length < 8) return;
      c.u.sort((a, b) => a[0] - b[0]); c.v.sort((a, b) => a[0] - b[0]);
      const lv = TK.median(c.u.slice(-4).map((x) => x[1])), f = fit(c.u.slice(-52).map(([t, v]) => [(t - now) / DAY, v]));
      let when = NaN; if (lv >= S.trig) when = now; else if (f && f.b > 0) when = Math.max(now + DAY, now + ((S.trig - f.a) / f.b) * DAY);
      Object.assign(c, { lv, f, slope: f ? f.b * 7 : NaN, when, gb: c.v.length ? TK.median(c.v.slice(-4).map((x) => x[1])) : NaN });
      if (Number.isFinite(when) && latestOf(when) <= QN) capCells.push(c);
    });
    TK.groupBy(capCells, (c) => c.site).forEach((cs, site) => {
      const when = Math.min(...cs.map((c) => c.when)), gbs = cs.map((c) => c.gb).filter(Number.isFinite), pastN = cs.filter((c) => c.when <= now).length, fut = cs.filter((c) => c.when > now).map((c) => c.when);
      const status = [pastN ? `${pastN === cs.length ? "past" : `${pastN} past`} your ${S.trig} % trigger` : "", fut.length ? `${pastN ? "the rest " : ""}crossing it by ${day(Math.min(...fut))}` : ""].filter(Boolean).join(", ");
      needs.push({ id: `cap-${site}`, type: "capacity", where: site, what: `Carriers on ${site}`, units: cs.length, unitName: "sector", dated: true, when, now: when <= now, evidence: `${cs.map((c) => `${c.cell} at ${TK.fmt(c.lv, 0)} %`).join(", ")} busy-hour load, ${status}; trend ${TK.fmt(TK.mean(cs.map((c) => c.slope).filter(Number.isFinite)), 2)} pt a week`, traffic: gbs.length ? TK.sum(gbs) : NaN, cells: cs });
    });
    // coverage gaps: ranked by their demand, dated only when the gap file carries a needed-by date
    gaps.forEach((x) => needs.push({ id: `cov-${x.id}`, type: "coverage", where: x.area || x.id, what: `${plural(x.sites, "new site")}, ${x.area || x.id}${x.area ? ` (${x.id})` : ""}`, units: x.sites, unitName: "site", dated: Number.isFinite(x.due), when: x.due, now: false, evidence: `coverage gap ${x.id}${Number.isFinite(x.demand) ? `, demand ${TK.fmt(x.demand, 0)}${/gb/i.test(x.dunit) ? " GB a day" : ` ${x.dunit}`}` : ", no demand figure"} (${x.src})${Number.isFinite(x.due) ? `; needed by ${day(x.due)}` : ""}`, traffic: x.demand, dep: x.dep, gap: x }));
    // core and transport: the month peak reaches your headroom trigger, from the monthly trend
    heads.forEach((h) => {
      if (h.pts.length < 3 || !(h.cap > 0)) return;
      const f = fit(h.pts.map(([t, v]) => [(t - now) / MD, Math.log(Math.max(v, 1e-9))])); if (!f) return;
      const g1 = Math.exp(f.b) - 1, last = h.pts[h.pts.length - 1][1], lim = (S.head / 100) * h.cap;
      Object.assign(h, { g: g1, last, lim, mAt: (extra, fromM) => { for (let m = 0; m <= 72; m++) if (Math.exp(f.a + f.b * m) + (extra && m >= fromM ? extra : 0) >= lim) return now + m * MD; return NaN; } });
      const when = last >= lim ? now : h.mAt(0, 0);
      needs.push({ id: `${h.type}-${h.name}`, type: h.type, where: h.name, what: h.type === "transport" ? `${h.name} upgrade` : `${h.name} capacity`, units: 1, unitName: "step", dated: true, when, base: when, now: Number.isFinite(when) && when <= now, evidence: `peak ${fmtV(last)} ${h.unit} of ${fmtV(h.cap)} (${TK.fmt((100 * last) / h.cap, 0)} %), ${g1 >= 0 ? "growing" : "falling"} ${TK.fmt(100 * Math.abs(g1), 1)} % a month; reaches your ${S.head} % ${Number.isFinite(when) ? (when <= now ? "now" : `by ${day(when)}`) : "beyond six years"}`, traffic: NaN, head: h });
    });
    const capN = needs.filter((n) => n.type === "capacity"), ctN = needs.filter((n) => n.type === "core" || n.type === "transport");
    ctx.step(1, "ok", `${plural(capN.length, "site")} with ${plural(capCells.length, "sector")} crossing ${S.trig} % by ${day(coverEnd - DAY)} (${capN.filter((n) => n.now).length} already past it); ${plural(gaps.length, "coverage gap")}${gaps.some((x) => Number.isFinite(x.due)) ? `, ${gaps.filter((x) => Number.isFinite(x.due)).length} with a needed-by date` : ", ranked without a date"}; ${ctN.filter((n) => latestOf(n.when) <= QN).length} core or transport element(s) reaching ${S.head} % by then, ${ctN.filter((n) => !(latestOf(n.when) <= QN)).length} later`);

    // step 2: options priced with your unit costs only
    ctx.step(2, "run");
    const costFor = (n) => { const name = n.where.toLowerCase(); return costs.find((x) => x.applies && name.includes(x.applies.toLowerCase()) && Number.isFinite(x.cost)) || costs.find((x) => x.applies.toLowerCase() === n.type && Number.isFinite(x.cost)) || costs.find((x) => (n.type === "capacity" ? /carrier|sector|capacity/i : n.type === "coverage" ? /new site|site build/i : n.type === "transport" ? /transport|ring|link/i : new RegExp(n.where.replace(/[^\w]+/g, ".?"), "i")).test(x.item) && Number.isFinite(x.cost)) || null; };
    needs.forEach((n) => { const c = costFor(n); n.costItem = c; n.cost = c ? c.cost * n.units : NaN; n.priced = Number.isFinite(n.cost); n.perSpend = n.priced && Number.isFinite(n.traffic) && n.cost > 0 ? n.traffic / n.cost : NaN; n.latest = n.dated ? latestOf(n.when) : NaN; n.beyond = n.dated && !(n.latest <= QN); });
    const unpriced = needs.filter((n) => !n.priced && !n.beyond);
    ctx.step(2, unpriced.length ? "warn" : "ok", `${needs.filter((n) => n.priced).length} options priced with your unit costs${unpriced.length ? `; ${unpriced.map((n) => n.what).join(", ")} without a unit cost: listed, never ranked` : ""}`);

    // step 3: ranked by traffic served per unit of spend
    ctx.step(3, "run");
    const ranked = needs.filter((n) => n.priced && Number.isFinite(n.perSpend)).sort((a, b) => b.perSpend - a.perSpend); ranked.forEach((n, i) => (n.rank = i + 1));
    ctx.step(3, "ok", `${ranked.length} options ranked by ${vc ? "GB a day" : "traffic"} served per unit of spend; top: ${ranked.slice(0, 3).map((n) => `${n.what} ${TK.fmt(n.perSpend, 1)}`).join(", ")}; core and transport needs are dated, not ranked`);

    // step 4: scheduled by quarter inside the envelope, dependencies respected
    ctx.step(4, "run");
    const plan = (mult) => {
      const Q = env.map((e) => ({ x: e.x, key: qKey(e.x), qi: qIdx(e.x), env: e.v * mult, used: 0, items: [] }));
      const items = needs.filter((n) => n.priced).map((n) => Object.assign({}, n, { extra: null }));
      const fits = (q, it) => q.used + it.cost <= q.env + 1e-9, put = (it, q) => { it.q = q; q.used += it.cost; q.items.push(it); };
      let sig = "";
      for (let iter = 0; iter < 4; iter++) {
        Q.forEach((q) => { q.used = 0; q.items = []; });
        items.forEach((it) => { it.q = null; it.late = false; if (it.head) it.when = it.extra ? it.head.mAt(it.extra.add, it.extra.fromM) : it.base; it.latest = it.dated ? latestOf(it.when) : NaN; it.beyond = it.dated && !(it.latest <= QN); it.overdue = it.dated && it.latest < Q0; });
        // dated needs, earliest date first, just in time: the last quarter that still meets the date, an earlier one if it is full, a later one flagged late if none
        items.filter((it) => it.dated && !it.beyond).sort((a, b) => a.latest - b.latest || (b.perSpend || 0) - (a.perSpend || 0)).forEach((it) => {
          const by = Math.max(it.latest, Q0), q = Q.filter((x) => x.qi <= by).reverse().find((x) => fits(x, it));
          if (q) { put(it, q); return; }
          it.late = true; const l = Q.find((x) => x.qi > by && fits(x, it)); if (l) put(it, l);
        });
        // options without a date: by traffic served per unit of spend, in the earliest quarter with room
        items.filter((it) => !it.dated && Number.isFinite(it.perSpend)).sort((a, b) => b.perSpend - a.perSpend).forEach((it) => { const q = Q.find((x) => fits(x, it)); if (q) put(it, q); });
        // new sites add their load to the ring they hang off, from the quarter they go live
        items.filter((it) => it.type === "transport" && it.head && it.head.add > 0).forEach((tr) => {
          const sites = items.filter((it) => it.type === "coverage" && it.q && it.dep && it.dep.toLowerCase().includes(tr.where.toLowerCase()));
          if (!sites.length) { tr.extra = null; return; }
          const live = Math.min(...sites.map((x) => x.q.qi)) + Math.max(1, S.lead);
          tr.extra = { add: TK.sum(sites.map((x) => x.units)) * tr.head.add, fromM: Math.max(0, Math.round((qStart(live) - now) / MD)), live: qStart(live), sites: sites.map((x) => (x.gap ? x.gap.id : x.where)) };
        });
        const ns = JSON.stringify(items.filter((it) => it.extra).map((it) => [it.id, it.extra.add, it.extra.fromM]));
        if (ns === sig) break; sig = ns;
      }
      items.forEach((it) => { it.ev = it.evidence + (it.extra ? `; with ${it.extra.sites.join(", ")} live on it from ${day(it.extra.live)} it reaches ${S.head} % ${Number.isFinite(it.when) ? `by ${day(it.when)}` : "beyond six years"}` : ""); });
      return { Q, items, mult, funded: items.filter((it) => it.q), notFunded: items.filter((it) => !it.q && !it.beyond), late: items.filter((it) => it.late), beyond: items.filter((it) => it.beyond) };
    };
    const P = plan(1), pid = new Set(P.funded.map((it) => it.id)), pq = new Map(P.funded.map((it) => [it.id, it.q.qi]));
    const levels = [0.8, 1, 1.2].map((m) => {
      const p = m === 1 ? P : plan(m), fq = new Map(p.funded.map((it) => [it.id, it.q.qi])), byId = new Map(p.items.map((it) => [it.id, it]));
      return { m, p, n: p.funded.length, traffic: TK.sum(p.funded.map((it) => it.traffic).filter(Number.isFinite)), spend: TK.sum(p.Q.map((q) => q.used)), env: TK.sum(p.Q.map((q) => q.env)), late: p.late.length, adds: p.funded.filter((it) => !pid.has(it.id)), drops: P.funded.filter((it) => !fq.has(it.id) && !(byId.get(it.id) || {}).beyond), notNeeded: P.funded.filter((it) => (byId.get(it.id) || {}).beyond), later: p.funded.filter((it) => pq.has(it.id) && fq.get(it.id) > pq.get(it.id)) };
    });
    ctx.step(4, P.late.length ? "warn" : "ok", P.Q.map((q) => `${q.key}: ${plural(q.items.length, "line")}, ${TK.fmt(q.used, 1)} of ${TK.fmt(q.env, 1)}`).join("; ") + (P.late.length ? `; ${P.late.length} dated need(s) do not fit before their date` : "; every dated need placed before its date"));

    // step 5: unpriced listed
    ctx.step(5, unpriced.length ? "warn" : "ok", unpriced.length ? `${unpriced.length} need(s) without a unit cost: ${unpriced.map((n) => `${n.what} (${n.evidence.split(";").pop().trim()})`).join("; ")}` : "every need priced");

    // what the plan says
    const find = [], up = levels[2];
    const past = P.items.filter((it) => it.type === "capacity" && it.now);
    if (past.length) { const ok = past.filter((it) => it.q && it.q.qi === Q0); find.push({ t: `${plural(past.length, "site")} already past your ${S.trig} % trigger`, x: ok.length === past.length ? `All ${TK.sum(past.map((it) => it.units))} sectors get a carrier in ${P.Q[0].key}: ${TK.fmt(TK.sum(past.map((it) => it.cost)), 1)} of its ${TK.fmt(P.Q[0].env, 1)}${ranked[0] && past.some((it) => it.id === ranked[0].id) ? ", including the top-ranked option by traffic per unit of spend" : ""}.` : `${ok.length} fit in ${P.Q[0].key}; the rest wait: ${past.filter((it) => !ok.includes(it)).map((it) => `${it.where} ${it.q ? `in ${it.q.key}` : "not funded"}`).join(", ")}.`, tone: ok.length === past.length ? "green" : "red" }); }
    const lateL = P.late.filter((it) => !(it.type === "capacity" && it.now)); if (lateL.length) find.push({ t: `${plural(lateL.length, "dated need")} do not fit before ${lateL.length > 1 ? "their" : "its"} date`, x: lateL.map((it) => `${it.what}: needed by ${day(it.when)}, ${it.q ? `placed in ${it.q.key}` : "not funded"}`).join("; ") + ".", tone: "red" });
    const cov = P.funded.filter((it) => it.type === "coverage"); if (cov.length) find.push({ t: `${plural(TK.sum(cov.map((it) => it.units)), "new site")} where demand is highest`, x: cov.map((it) => `${short(it)} in ${it.q.key}, ${TK.fmt(it.traffic, 0)} GB a day for ${TK.fmt(it.cost, 1)}`).join("; ") + ".", tone: "teal" });
    const coreF = P.funded.filter((it) => it.type === "core"); if (coreF.length) find.push({ t: `${coreF.map((it) => it.where).join(" and ")} expanded before ${coreF.length > 1 ? "their" : "its"} headroom runs out`, x: coreF.map((it) => `${it.where} reaches ${S.head} % by ${day(it.when)}, funded in ${it.q.key}`).join("; ") + ".", tone: "navy" });
    P.funded.filter((it) => it.extra).forEach((it) => find.push({ t: `${it.where} is brought into the plan by the new sites on it`, x: `On its own trend it reaches ${S.head} % ${Number.isFinite(it.base) ? `by ${day(it.base)}` : "beyond six years"}; with ${it.extra.sites.join(", ")} live from ${day(it.extra.live)} it reaches it by ${day(it.when)}, so the upgrade is funded in ${it.q.key}.`, tone: "amber" }));
    const nf = P.notFunded.filter((it) => Number.isFinite(it.perSpend)).sort((a, b) => b.perSpend - a.perSpend)[0];
    if (nf) { const best = P.Q.slice().sort((a, b) => b.env - b.used - (a.env - a.used))[0], room = best.env - best.used; find.push({ t: `Next in line: ${nf.what}`, x: `${TK.fmt(nf.cost, 1)} for ${TK.fmt(nf.traffic, 0)} GB a day; the most room left is ${TK.fmt(room, 1)} in ${best.key}, ${TK.fmt(nf.cost - room, 1)} short.${up.adds.some((it) => it.id === nf.id) ? " At 120 % of your envelope it is funded." : ""}`, tone: "teal" }); }
    TK.groupBy(unpriced, (n) => n.type).forEach((ns, t) => find.push({ t: ns.length > 2 ? `${ns.length} ${TY[t].n.toLowerCase()} needs have no unit cost` : `${ns.map((n) => n.what).join(" and ")}: no unit cost`, x: `${ns.length <= 2 && (t === "core" || t === "transport") ? ns.map((n) => `${n.where} reaches your ${S.head} % ${Number.isFinite(n.when) ? `by ${day(n.when)}` : "beyond six years"}${n.latest <= QN ? ", inside this plan" : ""}`).join("; ") + ". " : ""}Add the unit cost to plan ${ns.length > 1 ? "them" : "it"}: listed, never ranked on an assumed price.`, tone: "amber" }));

    return { S, needs, ranked, unpriced, P, levels, env, now, horizonEnd, coverEnd, capCells, cells, heads, gaps, costs, uc, vc, find, Q0, QN };
  }

  /* ---------- visuals ---------- */
  function planSvg(res, P) {
    P = P || res.P; const Q = P.Q, w = 800, colW = (w - 20) / Q.length, cpl = Math.max(12, Math.floor((colW - 48) / 6.6)), top = res.ranked[0];
    const cols = Q.map((q) => {
      const grp = []; TK.groupBy(q.items, (it) => it.type).forEach((its, t) => grp.push({ t, its })); grp.sort((a, b) => ORDER.indexOf(a.t) - ORDER.indexOf(b.t));
      return grp.map(({ t, its }) => {
        const cost = TK.sum(its.map((x) => x.cost)), n = TK.sum(its.map((x) => x.units)); let L, head = true;
        if (t === "capacity") { const pastN = its.filter((x) => x.now).length, fut = its.filter((x) => !x.now); L = [`Carriers on ${plural(its.length, "site")}`, `${plural(n, "sector")} · ${TK.fmt(cost, 1)}`].concat(pastN ? [`${pastN === its.length ? "all" : pastN} past ${res.S.trig} %`] : [], fut.length ? [`${pastN ? "rest " : ""}crossing by ${mon(Math.max(...fut.map((x) => x.when)))}`] : []); }
        else if (t === "coverage") { const by = new Map(); its.forEach((x) => by.set(x.where, (by.get(x.where) || []).concat(x.gap ? [x.gap.id] : []))); L = [`${plural(n, "new site")} · ${TK.fmt(cost, 1)}`].concat(...Array.from(by, ([a, ids]) => wrapT(`${a}${ids.length ? ` (${ids.join(", ")})` : ""}`, cpl))); }
        else { head = false; L = [].concat(...its.map((x) => wrapT(`${x.where} · ${TK.fmt(x.cost, 1)}`, cpl).concat(x.extra ? wrapT(`for ${x.extra.sites.join(", ")}`, cpl) : []))); }
        return { t, L: [].concat(...L.map((l) => wrapT(l, cpl))), head, late: its.some((x) => x.late), top: !!(top && its.some((x) => x.id === top.id)) };
      });
    });
    const boxH = (g) => 28 + g.L.length * 16, h = Math.max(230, ...cols.map((gs) => 56 + TK.sum(gs.map((g) => boxH(g) + 10)) + 34));
    let s = "";
    Q.forEach((q, i) => {
      const x = 10 + i * colW, left = q.env - q.used;
      s += `<rect x="${x + 4}" y="0" width="${colW - 8}" height="${h}" rx="12" fill="var(--soft)"/><text x="${x + 16}" y="26" class="vt">${q.key}</text><text x="${x + colW - 16}" y="26" text-anchor="end" class="vs">${TK.fmt(q.used, 1)} of ${TK.fmt(q.env, 1)}</text><rect x="${x + 16}" y="36" width="${colW - 32}" height="6" rx="3" fill="var(--line)"/><rect x="${x + 16}" y="36" width="${Math.min(1, q.used / Math.max(q.env, 1e-9)) * (colW - 32)}" height="6" rx="3" fill="var(--teal)"/>`;
      let y = 56; cols[i].forEach((g) => { const bh = boxH(g); s += `<rect x="${x + 14}" y="${y}" width="${colW - 28}" height="${bh}" rx="8" fill="var(--surface)" stroke="${g.late ? "var(--red)" : TY[g.t].c}" stroke-width="2"${g.late ? ' stroke-dasharray="5 3"' : ""}/><text x="${x + 24}" y="${y + 18}" class="vtag" fill="${TY[g.t].c}">${TY[g.t].n.toUpperCase()}${g.late ? '<tspan fill="var(--red)"> · LATE</tspan>' : ""}</text>`; g.L.forEach((ln, k) => (s += `<text x="${x + 24}" y="${y + 37 + k * 16}" class="${g.head && k === 0 ? "vl" : "vs"}">${TK.esc(ln)}</text>`)); y += bh + 10; });
      s += `<text x="${x + 16}" y="${h - 13}" class="vs">${left > 0.05 ? `${TK.fmt(left, 1)} left` : "envelope used"}</text>`;
      if (cols[i].some((g) => g.top)) s += `<text x="${x + colW - 16}" y="${h - 13}" text-anchor="end" class="vtag" fill="var(--green)">HIGHEST RETURN</text>`;
    });
    return TK.viz.svg(w, h, s);
  }
  function rankItems(res) {
    const P = res.P, sch = new Map(P.funded.map((it) => [it.id, it])), byId = new Map(P.items.map((it) => [it.id, it])), rows = [], tr = res.S.trig;
    TK.groupBy(res.ranked.filter((n) => n.type === "capacity"), (n) => (sch.get(n.id) ? sch.get(n.id).q.key : "NOT FUNDED")).forEach((ns, k) => {
      const cost = TK.sum(ns.map((n) => n.cost)), gb = TK.sum(ns.map((n) => n.traffic)), pastN = ns.filter((n) => n.now).length, r0 = Math.min(...ns.map((n) => n.rank)), r1 = Math.max(...ns.map((n) => n.rank)), late = ns.some((n) => (sch.get(n.id) || {}).late);
      rows.push({ label: `Carriers on ${plural(ns.length, "site")}, ${pastN === ns.length ? `past ${tr} %` : pastN ? `${pastN} past ${tr} %` : `crossing ${tr} %`}`, sub: `${TK.fmt(cost, 1)} · ${TK.fmt(gb, 0)} GB a day · ${r0 === r1 ? `rank ${r0}` : `ranks ${r0} to ${r1}`}`, ps: gb / cost, tag: k + (late ? " · LATE" : ""), ok: k !== "NOT FUNDED" && !late, t: "capacity" });
    });
    res.ranked.filter((n) => n.type !== "capacity").forEach((n) => { const it = sch.get(n.id), pi = byId.get(n.id); rows.push({ label: n.what, sub: `${TK.fmt(n.cost, 1)} · ${TK.fmt(n.traffic, 0)} GB a day · rank ${n.rank}`, ps: n.perSpend, tag: it ? it.q.key + (it.late ? " · LATE" : "") : pi && pi.beyond ? "AFTER THE PLAN" : "NOT FUNDED", ok: !!it && !it.late, t: n.type }); });
    rows.sort((a, b) => b.ps - a.ps);
    res.unpriced.slice(0, 3).forEach((n) => rows.push({ label: n.what, sub: "no unit cost: listed, not ranked", ps: 0, text: "–", tag: "UNPRICED", ok: false, t: n.type }));
    return rows;
  }
  function rankSvg(res) {
    const rs = rankItems(res); if (!rs.length) return "";
    return TK.viz.bars(rs.slice(0, 16).map((r) => ({ label: r.label, sub: r.sub, value: r.ps, text: r.text || TK.fmt(r.ps, 1), color: TY[r.t].c, tag: r.tag, tagColor: r.ok ? "var(--ink)" : r.tag === "UNPRICED" ? "var(--amber)" : "var(--red)" })), { lw: 340, vw: 64, tagw: 130 });
  }
  function budgetSvg(res, P) {
    P = P || res.P; const Q = P.Q, w = 760, h = 260, L = 46, B = 40, T = 34, R = 10, mx = Math.max(...Q.map((q) => Math.max(q.env, q.used)), 1), nk = TK.viz.nice(0, mx * 1.12, 4), Y = (v) => T + (h - T - B) * (1 - v / nk.hi), cw = (w - L - R) / Q.length;
    let s = "", lx = L; ORDER.forEach((k) => { s += `<rect x="${lx}" y="6" width="12" height="12" rx="3" fill="${TY[k].c}"/><text x="${lx + 17}" y="16" class="vs">${TY[k].n}</text>`; lx += TY[k].n.length * 6.6 + 34; }); s += `<line x1="${lx}" x2="${lx + 22}" y1="12" y2="12" stroke="var(--red)" stroke-width="2" stroke-dasharray="5 4"/><text x="${lx + 28}" y="16" class="vs">your envelope</text>`;
    nk.ticks.forEach((t) => (s += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.viz.tick(t, nk.step)}</text>`));
    Q.forEach((q, i) => { const x = L + i * cw + cw * 0.22, bw = cw * 0.56; let acc = 0; ORDER.forEach((t) => { const v = TK.sum(q.items.filter((it) => it.type === t).map((it) => it.cost)); if (!v) return; s += `<rect x="${x}" y="${Y(acc + v)}" width="${bw}" height="${Y(acc) - Y(acc + v)}" fill="${TY[t].c}"/>`; acc += v; }); s += `<line x1="${x - 10}" x2="${x + bw + 10}" y1="${Y(q.env)}" y2="${Y(q.env)}" stroke="var(--red)" stroke-width="2.5" stroke-dasharray="6 4"/><text x="${x + bw / 2}" y="${Math.min(Y(acc), Y(q.env)) - 8}" text-anchor="middle" class="vv">${TK.fmt(q.used, 1)}</text><text x="${x + bw / 2}" y="${h - 16}" text-anchor="middle" class="vl">${q.key}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function forecastPick(res) { return res.capCells.filter((x) => x.when > res.now).sort((a, b) => a.when - b.when)[0] || res.capCells[0] || null; }
  function forecastSvg(res) {
    const c = forecastPick(res); if (!c) return "";
    const pts = c.u.slice(-52), f = c.f; const fut = []; const stop = Math.min(res.coverEnd, (Number.isFinite(c.when) ? c.when : res.now) + 70 * DAY); for (let t = res.now + 7 * DAY; t <= stop; t += 7 * DAY) fut.push(t);
    const xs = pts.map((p) => p[0]).concat(fut), xl = xs.map((t, i) => (i % 13 === 0 ? mon(t) : ""));
    const hist = pts.map((p) => p[1]).concat(fut.map(() => NaN)), proj = pts.map((p, i) => (i === pts.length - 1 ? p[1] : NaN)).concat(fut.map((t) => (f ? f.a + f.b * ((t - res.now) / DAY) : NaN)));
    const ci = c.when > res.now ? pts.length + Math.max(0, Math.round((c.when - res.now) / (7 * DAY)) - 1) : pts.length - 1;
    return TK.viz.line([{ name: `${c.cell} busy-hour load`, values: hist, color: "var(--teal)" }, { name: "trend", values: proj, color: "var(--navy)", dash: true }], xl, { h: 250, ylabel: "% busy-hour load", xstep: 1, limit: { v: res.S.trig, label: `your trigger ${res.S.trig} %` }, ymin: 0, fc: pts.length, marks: [{ i: Math.min(ci, xs.length - 1), v: res.S.trig, label: `crosses ${mon(c.when)}`, color: "var(--red)", below: true }] });
  }
  const levelNote = (l) => {
    if (l.m === 1) return `${plural(l.n, "line")} · your envelope · ${l.late ? `${plural(l.late, "dated need")} late` : "every dated need on time"}`;
    const parts = [plural(l.n, "line")];
    if (l.adds.length) parts.push(`adds ${l.adds.map(short).join(", ")}`);
    if (l.drops.length) parts.push(`drops ${l.drops.map(short).join(", ")}`);
    if (l.notNeeded.length) parts.push(`${l.notNeeded.map(short).join(", ")} no longer needed in the plan`);
    if (l.later.length) parts.push(`${plural(l.later.length, "line")} later`);
    parts.push(l.late ? `${plural(l.late, "dated need")} late` : "every dated need on time");
    return parts.join(" · ");
  };
  function levelsSvg(res) {
    const L = res.levels, w = 800, rh = 76, h = 6 + L.length * rh, mx = Math.max(...L.map((l) => l.traffic), 1), bx = 176, bw = 330; let s = "";
    L.forEach((l, i) => {
      const y = 6 + i * rh, wd = Math.max(4, (bw * l.traffic) / mx);
      s += `<text x="0" y="${y + 20}" class="vl">${TK.fmt(l.m * 100, 0)} % envelope</text><text x="0" y="${y + 38}" class="vs">${TK.fmt(l.env, 1)} to spend</text><text x="0" y="${y + 54}" class="vs">${TK.fmt(l.spend, 1)} spent</text><rect x="${bx}" y="${y + 5}" width="${wd}" height="22" rx="5" fill="${l.m === 1 ? "var(--teal)" : "var(--muted)"}"/><text x="${bx + wd + 8}" y="${y + 21}" class="vv">${TK.fmt(l.traffic, 0)} GB a day served</text>`;
      wrapT(levelNote(l), 92).slice(0, 2).forEach((ln, k) => (s += `<text x="${bx}" y="${y + 46 + k * 15}" class="vs"${l.late && k === 0 && l.m !== 1 ? "" : ""}>${TK.esc(ln)}</text>`));
    });
    return TK.viz.svg(w, h, s);
  }
  function tilesOf(res) {
    const P = res.P, spend = TK.sum(P.Q.map((q) => q.used)), env = TK.sum(P.Q.map((q) => q.env)), dated = P.items.filter((it) => it.dated && !it.beyond), onTime = dated.filter((it) => it.q && !it.late), all = optionRows(res), inPlan = all.filter((n) => !n.beyond), later = all.length - inPlan.length;
    return [
      { k: "Needs in this plan", v: String(inPlan.length), d: ORDER.map((t) => `${TY[t].n.toLowerCase()} ${inPlan.filter((n) => n.type === t).length}`).join(" · ") + (later ? ` · ${later} later` : ""), state: "info" },
      { k: "Lines funded", v: String(P.funded.length), d: `${TK.fmt(spend, 1)} of ${TK.fmt(env, 1)} spent`, state: "good" },
      { k: "Dated needs on time", v: `${onTime.length} of ${dated.length}`, d: dated.length === onTime.length ? `placed ${res.S.lead} quarter${res.S.lead === 1 ? "" : "s"} before their date` : `${dated.length - onTime.length} late`, state: dated.length === onTime.length ? "good" : "bad" },
      { k: "Not funded", v: String(P.notFunded.length), d: P.notFunded.length ? `${TK.fmt(TK.sum(P.notFunded.map((it) => it.cost)), 1)} more would fund them` : "inside the envelope", state: P.notFunded.length ? "warn" : "good" },
      { k: "Unpriced", v: String(res.unpriced.length), d: res.unpriced.length ? "listed, never ranked" : "every option priced", state: res.unpriced.length ? "warn" : "good" },
    ];
  }
  const neededBy = (it) => (!it.dated ? "no date: ranked" : !Number.isFinite(it.when) ? "beyond six years" : it.now ? "now" : day(it.when) + (it.overdue ? " (inside your lead time)" : ""));
  const quarterOf = (it) => (it.q ? it.q.key + (it.late ? " · late" : "") : it.beyond ? "after the plan" : !it.priced ? "unpriced" : "not funded");
  function optionRows(res) {
    const byId = new Map(res.P.items.map((it) => [it.id, it])), rank = (x) => (x.q ? x.q.qi * 10 : x.beyond ? 1e9 : !x.priced ? 9e8 : 8e8) + ORDER.indexOf(x.type);
    return res.needs.map((n) => byId.get(n.id) || Object.assign({}, n, { ev: n.evidence })).sort((a, b) => rank(a) - rank(b) || (a.rank || 999) - (b.rank || 999));
  }
  function render(res, el) {
    el.append(TK.ui.tiles(tilesOf(res)));
    if (res.find.length) el.appendChild(TK.ui.card("What the plan says", TK.ui.findings(res.find)));
    const pl = planSvg(res); el.appendChild(TK.ui.card("Investment plan · quarter by quarter", pl, { svg: pl, png: "Investment_Plan", src: `scheduled inside your envelope · dated needs placed ${res.S.lead} quarter${res.S.lead === 1 ? "" : "s"} before their date`, note: "Change the envelope or a unit cost and run again: the plan re-ranks." }));
    const rk = rankSvg(res); if (rk) el.appendChild(TK.ui.card("Options ranked by traffic served per unit of spend", rk, { svg: rk, png: "Ranked_Options", src: "GB a day served per unit of your cost · tag: quarter funded", note: "Carriers are grouped by the quarter they are funded in; every site is in the table below. Core and transport needs are dated, not ranked." }));
    const bg = budgetSvg(res); el.appendChild(TK.ui.card("Spend against the envelope", bg, { svg: bg, png: "Spend_By_Quarter", src: "your unit costs · dashed: your envelope" }));
    const fc = forecastSvg(res), c = forecastPick(res); if (fc) el.appendChild(TK.ui.card(`How a need is dated · ${c.cell}`, fc, { svg: fc, png: "Need_Dated_From_Trend", src: `the sector's own weekly busy-hour trend over the last year, projected to your ${res.S.trig} % trigger` }));
    const lv = levelsSvg(res); el.appendChild(TK.ui.card("What each budget level buys", lv, { svg: lv, png: "Budget_Levels", src: "the same needs re-scheduled at 80 %, 100 % and 120 % of your envelope" }));
    el.appendChild(TK.ui.card("Every option", TK.ui.table(["Quarter", "Option", "Type", "Units", "Cost", "Traffic served", "Per unit of spend", "Rank", "Needed by", "Evidence"], optionRows(res).map((it) => [quarterOf(it), it.what, TK.ui.pill(TY[it.type].n, TY[it.type].p), plural(it.units, it.unitName), it.priced ? TK.fmt(it.cost, 1) : "no unit cost", Number.isFinite(it.traffic) ? `${TK.fmt(it.traffic, 0)} GB/day` : "–", Number.isFinite(it.perSpend) ? TK.fmt(it.perSpend, 1) : "–", it.rank || "–", neededBy(it), it.ev || it.evidence]), { max: 60 })));
  }

  /* ---------- deliverables ---------- */
  const planXlsx = (res) => {
    const rows = []; res.P.Q.forEach((q) => q.items.slice().sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type)).forEach((it) => rows.push([q.key, it.what, TY[it.type].n, it.where, it.units, it.unitName, it.cost, Number.isFinite(it.traffic) ? Math.round(it.traffic * 10) / 10 : "", neededBy(it), it.late ? "yes" : "", it.ev])));
    const n = rows.length + 1;
    return TK.xlsx.write([
      { name: "Plan by quarter", headers: ["Quarter", "Line", "Type", "Where", "Units", "Unit", "Cost", "Traffic served (GB/day)", "Needed by", "Late", "Why"], rows },
      { name: "Quarter totals", headers: ["Quarter", "Envelope", "Spent", "Left", "Lines"], rows: res.P.Q.map((q, i) => [q.key, q.env, { f: `SUMIF('Plan by quarter'!$A$2:$A$${n},A${i + 2},'Plan by quarter'!$G$2:$G$${n})`, v: Math.round(q.used * 100) / 100 }, { f: `B${i + 2}-C${i + 2}`, v: Math.round((q.env - q.used) * 100) / 100 }, { f: `COUNTIF('Plan by quarter'!$A$2:$A$${n},A${i + 2})`, v: q.items.length }]) },
      { name: "Not funded", headers: ["Option", "Type", "Cost", "Traffic served (GB/day)", "Needed by", "Late against its date", "Evidence"], rows: res.P.notFunded.map((it) => [it.what, TY[it.type].n, it.cost, Number.isFinite(it.traffic) ? Math.round(it.traffic * 10) / 10 : "", neededBy(it), it.late ? "yes" : "", it.ev]) },
      { name: "After the plan", headers: ["Need", "Type", "Reaches your trigger", "Evidence"], rows: optionRows(res).filter((it) => it.beyond).map((it) => [it.what, TY[it.type].n, neededBy(it), it.ev || it.evidence]) },
      { name: "Unpriced", headers: ["Need", "Type", "Needed by", "Evidence"], rows: res.unpriced.map((n) => [n.what, TY[n.type].n, neededBy(n), n.evidence]) },
      { name: "Budget levels", headers: ["Level", "To spend", "Spent", "Lines", "Traffic served (GB/day)", "Dated needs late", "What changes"], rows: res.levels.map((l) => [`${Math.round(l.m * 100)} %`, Math.round(l.env * 100) / 100, Math.round(l.spend * 100) / 100, l.n, Math.round(l.traffic), l.late, levelNote(l)]) },
      { name: "Unit costs", headers: ["Item", "Unit", "Cost", "Applies to"], rows: res.costs.map((c) => [c.item, c.unit, Number.isFinite(c.cost) ? c.cost : "", c.applies]) },
    ], { title: "Capex plan by quarter" });
  };
  async function planDoc(res, fmt) {
    const blocks = [{ tiles: tilesOf(res).map((t) => ({ k: t.k, v: t.v, d: t.d })) }, { h: "What the plan says" }, { bullets: res.find.map((f) => `${f.t}. ${f.x}`) }, { svg: planSvg(res), caption: "What to buy, where and when" }, { svg: budgetSvg(res), caption: "Spend against your envelope" }, { svg: levelsSvg(res), caption: "What each budget level buys" }, { pagebreak: true }];
    res.P.Q.forEach((q) => blocks.push({ h: `${q.key} · ${TK.fmt(q.used, 1)} of ${TK.fmt(q.env, 1)}`, level: 2 }, { table: { headers: ["Line", "Type", "Cost", "Why"], rows: q.items.slice().sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type)).map((it) => [it.what + (it.late ? " (late)" : ""), TY[it.type].n, TK.fmt(it.cost, 1), it.ev]) } }));
    if (res.P.notFunded.length) blocks.push({ h: "Not funded in this envelope" }, { table: { headers: ["Option", "Cost", "Traffic served", "Needed by"], rows: res.P.notFunded.map((it) => [it.what, TK.fmt(it.cost, 1), Number.isFinite(it.traffic) ? `${TK.fmt(it.traffic, 0)} GB a day` : "–", neededBy(it)]) } });
    const aft = optionRows(res).filter((it) => it.beyond); if (aft.length) blocks.push({ h: "After this plan" }, { table: { headers: ["Need", "Reaches your trigger", "Evidence"], rows: aft.map((it) => [it.what, neededBy(it), it.ev || it.evidence]) } });
    if (res.unpriced.length) blocks.push({ callout: { tone: "amber", text: `Without a unit cost, listed and never ranked: ${res.unpriced.map((n) => `${n.what} (${neededBy(n)})`).join(", ")}.` } });
    blocks.push({ h: "Method" }, { bullets: [`Capacity: each sector's weekly busy-hour load trended over the last year; needed when it crosses your ${res.S.trig} % trigger.`, `Core and transport: monthly peak trended; needed when it reaches your ${res.S.head} % of capacity; new sites on a ring add their load from the quarter they go live.`, "Options priced only with your unit costs; an option without one is listed and never ranked.", `Dated needs are placed in the last quarter that still meets their date, ${res.S.lead} quarter(s) ahead; options without a date are ranked by traffic served per unit of spend and fill what is left of each quarter.`] });
    return TK.makeDoc({ title: "Capex plan by quarter", subtitle: `${plural(res.P.funded.length, "line")} · ${res.env.map((e) => qKey(e.x)).join(", ")}`, meta: TK.reportMeta(TK.S.ctx), blocks }, fmt);
  }
  const qBullets = (res, q) => { const out = []; ORDER.forEach((t) => { const its = q.items.filter((it) => it.type === t); if (!its.length) return; if (t === "capacity") { const n = TK.sum(its.map((x) => x.units)); out.push(`Carriers on ${plural(its.length, "site")}, ${plural(n, "sector")}, ${TK.fmt(TK.sum(its.map((x) => x.cost)), 1)}: ${its.map((x) => x.where).join(", ")}`); } else its.forEach((x) => out.push(`${x.what}, ${TK.fmt(x.cost, 1)}: ${x.extra ? `brought in by ${x.extra.sites.join(", ")}; reaches ${res.S.head} % by ${day(x.when)}` : x.evidence.split(";")[x.type === "coverage" ? 0 : 1].trim()}`)); }); const left = q.env - q.used; if (left > 0.05) out.push(`${TK.fmt(left, 1)} of the envelope left`); return out; };
  async function board(res) {
    const im = async (svg) => { const x = await TK.svgRaster(svg, "png", 2); return { png: x.bytes, w: x.w, h: x.h }; };
    const S = [
      { title: "Investment plan · quarter by quarter", img: await im(planSvg(res)), full: true, note: "Every line carries its traffic evidence · illustrative cost units in the sample" },
      { title: "What the plan says", bullets: res.find.slice(0, 6).map((f) => `${f.t}: ${f.x}`), small: true },
      { title: "What each budget level buys", img: await im(levelsSvg(res)), full: true, note: "The same needs re-scheduled at 80 %, 100 % and 120 % of the envelope" },
      { title: "Options ranked by traffic served per unit of spend", img: await im(rankSvg(res)), full: true, note: "Unpriced options are listed, never ranked" },
      { title: "Spend against the envelope", img: await im(budgetSvg(res)), full: true, note: "Your unit costs · dashed: your envelope" },
    ];
    res.P.Q.forEach((q) => S.push({ title: `${q.key} · ${TK.fmt(q.used, 1)} of ${TK.fmt(q.env, 1)}`, bullets: qBullets(res, q), small: true }));
    return TK.pptx.write({ title: "Board summary · capex plan", slides: S });
  }

  TK.tool({
    code: "MG-04", name: "Capex Planner", cat: "Management & Decisions", kit: "RAN · RF · Core Toolkit", value: "Turns busy-hour trends, coverage gaps and core headroom into a buying plan by quarter: what is needed, by when, and what your budget pays for first.",
    intro: "Load a year of busy-hour load per cell and the spreadsheet with your unit costs and the budget of each quarter. Coverage gaps and the monthly peaks of the core and transport are optional. They join the plan with the same rules.",
    /*who*/ who: "For planning managers and finance partners who prepare the yearly network budget.", /*end*/
    /*limits*/ limits: [
      "Dates come from a straight line through the last 52 weeks. A new offer, a price change or a season outside that year is not foreseen.",
      "Traffic served is what the cells carry now or what the coverage file states as demand. It is not a revenue forecast.",
      "One carrier per sector, one step per core function and one upgrade per ring are planned. Larger steps have to be priced as your own cost items.",
      "Options without a date are placed one after the other by traffic per unit of spend. The plan is a sound first draft, not a mathematical optimum.",
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const P = r.P, n = P.funded.length, sp = TK.sum(P.Q.map((q) => q.used)), en = TK.sum(P.Q.map((q) => q.env)), past = P.items.filter((i) => i.type === "capacity" && i.now), nf = P.notFunded.length, L = P.late.length;
      if (!n && !nf) return "No need in your files falls inside the budget quarters, so there is nothing to buy yet.";
      return `The budget pays for <b>${n} of ${n + nf}</b> priced needs and uses ${TK.fmt(sp, 1)} of ${TK.fmt(en, 1)}. ${past.length ? `<b>${past.length} ${past.length > 1 ? "sites are" : "site is"}</b> already past your ${r.S.trig} % trigger. ` : `No site is past your ${r.S.trig} % trigger yet. `}${L ? `<b>${L}</b> dated ${L > 1 ? "needs do" : "need does"} not fit before ${L > 1 ? "their" : "its"} date.` : "Every dated need that is priced is bought in time."}${r.unpriced.length ? ` ${r.unpriced.length > 1 ? `${r.unpriced.length} needs have` : `${r.unpriced[0].what} has`} no unit cost and ${r.unpriced.length > 1 ? "are" : "is"} not in the plan.` : ""}`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { past_trigger: r.P.items.filter((i) => i.type === "capacity" && i.now).length, sectors: r.capCells.length, top3: r.ranked.slice(0, 3).map((i) => i.where + (i.gap ? ` ${i.gap.id}` : "")).join(", "), top_per_spend: r.ranked.length ? r.ranked[0].perSpend : 0, unpriced: r.unpriced.map((i) => i.where).join(", "), not_funded: r.P.notFunded.map((i) => (i.gap ? i.gap.id : i.where)).sort().join(", "), late: r.P.late.length };
      r.P.Q.forEach((q) => { f[q.key] = q.items.map((i) => (i.gap ? i.gap.id : i.where)).sort().join(", "); f[`${q.key} spend`] = q.used; }); r.levels.forEach((l) => { f[`traffic at ${Math.round(l.m * 100)}`] = l.traffic; }); return f;
    }, /*end*/
    seeHint: "The quarter-by-quarter plan, the options ranked by traffic per spend, and what each budget level buys",
    tz: 120,
    inputs: [
      { id: "pm", name: "Busy-hour PM history", get: "OSS PM export or OP-07 output", fmt: "CSV · 12 months or more · busy-hour load and volume per cell", accept: ".csv,.xml,.xlsx,.zip,.txt" },
      { id: "cov", name: "Coverage gaps", get: "RF-03 or RF-04 output, or your planning tool", fmt: "KML or CSV · gap, area, demand, new sites needed, dependency, needed-by date if any", accept: ".csv,.kml,.xlsx,.txt", optional: true },
      { id: "head", name: "Core and transport headroom", get: "CO-04 output or licence reports", fmt: "CSV · month, element, capacity, peak, load per new site", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "costs", name: "Unit costs and budget envelope", get: "Finance and procurement", fmt: "XLSX · item, unit, cost; quarter, envelope", accept: ".xlsx,.csv,.txt" },
      { id: "trig", name: "Congestion trigger", get: "Your capacity planning rule", fmt: "Busy-hour load at which a sector needs a carrier", field: { type: "number", value: 70, unit: "%", step: 1, min: 1, sample: true } },
      { id: "headroom", name: "Headroom trigger", get: "Your core and transport planning rule", fmt: "Share of capacity at which an expansion is due", field: { type: "number", value: 85, unit: "%", step: 1, min: 1, sample: true } },
      { id: "lead", name: "Lead time", get: "Your procurement and rollout cycle", fmt: "Quarters between ordering and need", field: { type: "number", value: 1, unit: "quarters", step: 1, min: 0, sample: true } },
    ],
    steps: ["Integrity check", "Needs dated from trend", "Options priced", "Ranked by traffic per spend", "Scheduled by quarter", "Unpriced listed"],
    miss: "If a need has no unit cost, it is listed as unpriced and left out of the plan. Needs that fall after the last budget quarter are shown as later.",
    sample, run, render,
    deliver: [
      { name: "Capex_Plan_By_Quarter", fmt: ["xlsx", "pdf"], desc: "What to buy, where and in which quarter, with the reason for each line.", make: async (res, f) => (f === "pdf" ? planDoc(res, f) : planXlsx(res)) },
      { name: "Ranked_Options", fmt: ["xlsx"], desc: "Every option with its cost, the traffic it serves and its rank.", make: async (res) => TK.xlsx.write([{ name: "Ranked options", headers: ["Rank", "Option", "Type", "Where", "Units", "Unit", "Cost item", "Cost", "Traffic served (GB/day)", "Per unit of spend", "Needed by", "Quarter", "Evidence"], rows: optionRows(res).sort((a, b) => (a.rank || 999) - (b.rank || 999)).map((it) => [it.rank || "", it.what, TY[it.type].n, it.where, it.units, it.unitName, it.costItem ? it.costItem.item : "", it.priced ? it.cost : "no unit cost", Number.isFinite(it.traffic) ? Math.round(it.traffic * 10) / 10 : "", Number.isFinite(it.perSpend) ? Math.round(it.perSpend * 100) / 100 : "", neededBy(it), quarterOf(it), it.ev || it.evidence]) }], { title: "Ranked options" }) },
      { name: "Board_Summary", fmt: ["pptx"], desc: "What each budget level pays for, in a few slides.", make: async (res) => board(res) },
    ],
    money: { terms: [{ id: "a", label: "Spend shifted" }, { id: "b", label: "Return gap" }, { id: "c", label: "Revenue protected before congestion" }], ops: ["×", "+"], expr: "a*b+c", result: "Value per budget cycle", note: "All three values are yours. The plan gives the lines and dates to argue them with." },
    tech: [
      "Preparing the yearly budget, with a date and a reason behind each line.",
      "Showing the board what 80, 100 and 120 % of the budget would pay for.",
      "Catching a transport ring that fills up only because of the new sites planned on it.",
      "Running the plan again after a price or an envelope changes.",
    ],
  });
})();
