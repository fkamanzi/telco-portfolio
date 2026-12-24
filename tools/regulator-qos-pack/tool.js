
/* MG-05 Regulator QoS Pack */
(function () {
  const DAY = 86400000, HOUR = 3600000, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p2 = (n) => String(n).padStart(2, "0"), OFF = () => TK.time.defaultOffset * 60000;
  const lday = (t) => Math.floor((t + OFF()) / DAY), ldate = (t) => (Number.isFinite(t) ? TK.fmtTime(t + OFF(), { dateOnly: true }) : "–");
  const lmon = (t) => { const d = new Date(t + OFF()); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  const monStart = (mi) => Date.UTC(Math.floor(mi / 12), mi % 12, 1) - OFF();
  const monLabel = (mi) => `${MON[mi % 12]} ${Math.floor(mi / 12)}`;
  const zoneLabel = () => { const m = TK.time.defaultOffset, a = Math.abs(m); return `UTC${m >= 0 ? "+" : "−"}${p2(Math.floor(a / 60))}:${p2(a % 60)}`; };
  const ST = { pass: { l: "PASS", c: "var(--green)", p: "green" }, risk: { l: "AT RISK", c: "var(--amber)", p: "amber" }, breach: { l: "BREACH", c: "var(--red)", p: "red" }, nc: { l: "NOT COMPUTED", c: "var(--muted)", p: "gray" } };
  const RANK = { breach: 4, risk: 3, nc: 2, pass: 1 };
  const cap = (s) => String(s || "").replace(/^[a-z]/, (c) => c.toUpperCase());
  const plural = (n, w) => `${n} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : w + "s"}`;
  const CAUSE = [["power", /mains|power|battery|rectifier|generator|\bac\b|dc low/i], ["transmission", /transmission|link|backhaul|microwave|fib(er|re)|\be1\b|\bs1\b|\bng\b|ethernet|sync/i], ["hardware", /board|hardware|module|card|radio unit|\brru\b|\brrh\b|\baau\b|baseband/i]];
  const evName = (ev) => (ev.kind === "missing" ? `the missing PM of ${ev.site} on ${ev.day}` : ev.kind === "blips" ? "short interruptions" : `the ${CN[ev.kind] === "cause not in the alarm history" ? "" : CN[ev.kind] + " "}outage at ${ev.site} on ${ev.day}`);
  const causeOf = (name) => { for (const [k, re] of CAUSE) if (re.test(name)) return k; return ""; };
  const CN = { power: "mains power", transmission: "transmission", hardware: "hardware", missing: "PM missing, counted as unavailable", other: "cause not in the alarm history", blips: "short interruptions" };
  const CC = { power: "var(--amber)", transmission: "var(--purple)", hardware: "var(--navy)", missing: "var(--muted)", other: "var(--teal)", blips: "var(--line)" };

  /* ---------- sample: a fictional licence with six obligations, its QoS rules, a quarter of daily PM for 72 cells in four regions, drive and crowd tests, urban areas, alarm history; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(705), LOC = 2 * HOUR;
    const T = (mo, d, hh, mm) => Date.UTC(2026, mo - 1, d, hh, mm || 0) - LOC;
    const loc = (t) => { const d = new Date(t + LOC); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`; };
    const isoOff = (t) => loc(t).replace(" ", "T") + "+02:00", isoZ = (t) => new Date(Math.round(t / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const REG = [{ r: "North", p: "N", d: ["Hillside", "Lakeview"], la: -1.9, lo: 30.06 }, { r: "Central", p: "C", d: ["Old Town", "Harbour"], la: -1.95, lo: 30.065 }, { r: "East", p: "E", d: ["Riverbend", "Airport"], la: -1.948, lo: 30.14 }, { r: "West", p: "W", d: ["Westgate", "Pine Ridge"], la: -1.958, lo: 29.99 }];
    const sites = [], cells = [];
    REG.forEach((R) => R.d.forEach((dn, di) => { const cla = R.la + (di ? 0.012 : -0.012), clo = R.lo + (di ? 0.016 : -0.016); for (let k = 1; k <= 3; k++) { const s = { site: `${R.p}${p2(di * 3 + k)}`, region: R.r, district: dn, lat: cla + (rnd() - 0.5) * 0.022, lon: clo + (rnd() - 0.5) * 0.022 }; sites.push(s); [1, 2, 3].forEach((c) => cells.push({ cell: `${s.site}-${c}`, s })); } }));
    const RUR = new Set(["N05-2", "N05-3", "N06-1", "N06-3", "W05-1", "W05-2", "W06-2", "W06-3", "E06-1", "E06-2"]);
    cells.forEach((c) => { c.rural = RUR.has(c.cell); c.base = c.rural ? 110 + rnd() * 80 : 1250 + rnd() * 650; c.p = c.rural ? 0.944 : 0.9905; });
    const cellCsv = ["cell,site,region,district,area_type,lat,lon"].concat(cells.map((c) => `${c.cell},${c.s.site},${c.s.region},${c.s.district},${c.rural ? "rural" : "urban"},${c.s.lat.toFixed(5)},${c.s.lon.toFixed(5)}`));
    // outages: [site, cell or all, cause, cause start, cause end, cells down from, cells up at]
    const EV = [["W04", "", "power", T(7, 14, 1, 30), T(7, 14, 8, 20), T(7, 14, 4, 0), T(7, 14, 8, 25)], ["W02", "W02-2", "hardware", T(7, 22, 9, 10), T(7, 22, 18, 5), T(7, 22, 9, 11), T(7, 22, 18, 5)], ["W03", "", "power", T(8, 9, 2, 10), T(8, 9, 16, 40), T(8, 9, 5, 52), T(8, 9, 16, 45)], ["W01", "W01-2", "hardware", T(8, 15, 11, 0), T(8, 15, 17, 5), T(8, 15, 11, 1), T(8, 15, 17, 5)], ["W05", "", "transmission", T(8, 21, 10, 4), T(8, 21, 18, 35), T(8, 21, 10, 5), T(8, 21, 18, 36)], ["W03", "", "power", T(8, 27, 19, 30), T(8, 28, 6, 0), T(8, 27, 23, 6), T(8, 28, 6, 5)], ["W03", "", "power", T(9, 12, 13, 20), T(9, 13, 3, 10), T(9, 12, 16, 50), T(9, 13, 3, 15)], ["W02", "W02-1", "hardware", T(9, 18, 7, 40), T(9, 19, 5, 55), T(9, 18, 7, 41), T(9, 19, 5, 56)], ["W06", "", "transmission", T(9, 25, 14, 29), T(9, 25, 22, 5), T(9, 25, 14, 30), T(9, 25, 22, 6)], ["N03", "", "power", T(8, 3, 12, 0), T(8, 3, 15, 10), T(8, 3, 14, 35), T(8, 3, 15, 14)], ["C05", "", "transmission", T(9, 6, 9, 15), T(9, 6, 11, 22), T(9, 6, 9, 16), T(9, 6, 11, 23)], ["E02", "E02-1", "hardware", T(7, 19, 6, 0), T(7, 19, 11, 4), T(7, 19, 6, 1), T(7, 19, 11, 5)], ["E04", "", "power", T(9, 2, 1, 0), T(9, 2, 7, 2), T(9, 2, 5, 1), T(9, 2, 7, 5)]].map(([site, cell, kind, c0, c1, d0, d1]) => ({ site, cell, kind, c0, c1, d0, d1 }));
    const cellsOf = (e) => (e.cell ? [e.cell] : [1, 2, 3].map((k) => `${e.site}-${k}`)), cellEv = new Map();
    EV.forEach((e) => cellsOf(e).forEach((c) => { if (!cellEv.has(c)) cellEv.set(c, []); cellEv.get(c).push(e); }));
    const DQ = { North: 0.0066, Central: 0.0079, East: 0.0112, West: 0.0087 }, D0 = T(7, 1, 0, 0), ND = 92, MISSING = new Set(["W01-3|2026-09-29"]);
    const pm = ["date,cell,voice_setup_att,voice_setup_succ,voice_drop,cell_unavail_s"];
    for (let d = 0; d < ND; d++) {
      const t0 = D0 + d * DAY, t1 = t0 + DAY, ds = loc(t0).slice(0, 10), wd = new Date(t0 + LOC).getUTCDay(), wf = wd === 0 || wd === 6 ? 0.85 : 1;
      cells.forEach((c) => {
        if (MISSING.has(`${c.cell}|${ds}`)) return;
        let un = 0; (cellEv.get(c.cell) || []).forEach((e) => (un += Math.max(0, Math.min(t1, e.d1) - Math.max(t0, e.d0)) / 1000));
        if (rnd() < 0.02) un += 60 + rnd() * 840; un = Math.min(86400, Math.round(un));
        const att = Math.round(c.base * wf * (0.9 + 0.2 * rnd()) * (1 - un / 86400)), p = Math.min(1, c.p + (c.rural ? 0.006 : 0.0015) * rnd.norm(0, 1)), succ = Math.round(att * p);
        pm.push(`${ds},${c.cell},${att},${succ},${Math.round(succ * DQ[c.s.region] * (0.9 + 0.2 * rnd()))},${un}`);
      });
    }
    const NAME = { power: ["Mains power failure", "major"], transmission: ["Transmission link down", "critical"], hardware: ["Board fault", "major"] };
    const al = ["raised,cleared,site,object,alarm,severity"];
    EV.forEach((e) => { const [nm, sv] = NAME[e.kind]; al.push(`${loc(e.c0)},${loc(e.c1)},${e.site},${e.cell || e.site},${nm},${sv}`); if (e.kind === "power") al.push(`${loc(e.d0 - 20 * 60000)},${loc(e.c1)},${e.site},${e.site},Battery low,critical`); cellsOf(e).forEach((c) => al.push(`${loc(e.d0)},${loc(e.d1)},${e.site},${c},Cell out of service,critical`)); });
    for (let i = 0; i < 30; i++) { const s = sites[Math.floor(rnd() * sites.length)], t = D0 + rnd() * ND * DAY; al.push(`${loc(t)},${loc(t + (10 + rnd() * 200) * 60000)},${s.site},${s.site},${rnd() < 0.5 ? "High temperature" : "Door open"},${rnd() < 0.5 ? "minor" : "warning"}`); }
    // drive tests: one route per district, rsrp from distance to its sites with correlated shadowing; weak stretches in two western districts
    const SHARE = { Hillside: 98.1, Lakeview: 96.4, "Old Town": 99.2, Harbour: 97.7, Riverbend: 96.9, Airport: 98.6, Westgate: 91.8, "Pine Ridge": 93.6 }, WEAK = { Westgate: 4, "Pine Ridge": 3 };
    const drv = [];
    TK.uniq(sites.map((s) => s.district)).forEach((dn, di) => {
      const ss = sites.filter((s) => s.district === dn), cla = TK.mean(ss.map((s) => s.lat)), clo = TK.mean(ss.map((s) => s.lon)), pr = TK.geo.proj(cla, clo), day0 = T(7, 6 + di * 9, 9, 0), pts = [];
      let x = 0, y = 0, hd = rnd() * 2 * Math.PI, sh = 0;
      for (let i = 0; i < 650; i++) {
        hd += (rnd() - 0.5) * 0.5; if (Math.hypot(x, y) > 2600) hd = Math.atan2(-y, -x) + (rnd() - 0.5) * 0.6;
        x += 45 * Math.cos(hd); y += 45 * Math.sin(hd); const [la, lo] = pr.ll(x, y), dm = Math.min(...ss.map((s) => TK.haversine(la, lo, s.lat, s.lon))) * 1000;
        sh = 0.9 * sh + 0.436 * 6 * rnd.norm(0, 1);
        pts.push({ t: day0 + i * 6000 + Math.floor(i / 100) * 40 * 60000, la, lo, rs: -58 - 30 * Math.log10(Math.max(dm, 50) / 50) + sh, road: rnd() < 0.92 ? 1 : 0, dn });
      }
      for (let k = 0; k < (WEAK[dn] || 0); k++) { const a = 40 + Math.floor(rnd() * 560), n = 20 + Math.floor(rnd() * 22); for (let i = a; i < Math.min(650, a + n); i++) pts[i].rs -= 13; }
      const q = TK.quantile(pts.filter((p) => p.road).map((p) => p.rs), 1 - SHARE[dn] / 100), sft = -110 - q + 0.05; pts.forEach((p) => { p.rs += sft; p.dl = Math.min(150, Math.max(0.4, 1.25 * Math.pow(2, (p.rs + 118) / 7.5) * Math.exp(0.35 * rnd.norm(0, 1)))); });
      drv.push(...pts);
    });
    // urban areas: Central around its region, East around Riverbend; East kept small enough that its drive samples stay below the rule's minimum
    const ring = (la, lo, rm) => { const pr = TK.geo.proj(la, lo); return [0, 1, 2, 3, 4, 5, 6, 7].map((k) => pr.ll(rm * Math.cos((k * Math.PI) / 4 + 0.3), rm * 0.85 * Math.sin((k * Math.PI) / 4 + 0.3))); };
    const inP = (la, lo, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [yi, xi] = P[i], [yj, xj] = P[j]; if (yi > la !== yj > la && lo < ((xj - xi) * (la - yi)) / (yj - yi) + xi) c = !c; } return c; };
    const cS = sites.filter((s) => s.region === "Central"), rS = sites.filter((s) => s.district === "Riverbend");
    const UA = [{ name: "Central urban", la: TK.mean(cS.map((s) => s.lat)), lo: TK.mean(cS.map((s) => s.lon)), r: 2300 }, { name: "East urban", la: TK.mean(rS.map((s) => s.lat)), lo: TK.mean(rS.map((s) => s.lon)), r: 1500 }];
    UA.forEach((u) => { for (let k = 0; k < 12; k++) { u.coords = ring(u.la, u.lo, u.r); if (u.name !== "East urban" || drv.filter((p) => inP(p.la, p.lo, u.coords)).length < 280) break; u.r *= 0.9; } });
    const drive = ["time,lat,lon,district,on_road,rsrp_dbm,dl_mbps"].concat(drv.map((p) => `${isoOff(p.t)},${p.la.toFixed(6)},${p.lo.toFixed(6)},${p.dn},${p.road},${p.rs.toFixed(1)},${p.dl.toFixed(1)}`));
    // crowd tests in UTC, around the clock, a few near the quarter edges
    const crowd = ["timestamp_utc,lat,lon,dl_mbps,test_s,device_class"], Q0 = T(7, 1, 0, 0), Q1 = T(10, 1, 0, 0);
    const inU = (u) => { const pr = TK.geo.proj(u.la, u.lo); for (;;) { const [la, lo] = pr.ll((rnd() - 0.5) * 2 * u.r, (rnd() - 0.5) * 2 * u.r); if (inP(la, lo, u.coords)) return [la, lo]; } };
    const add = (n, where, med, sg, tFn) => { for (let i = 0; i < n; i++) { const [la, lo] = where(); crowd.push(`${isoZ(tFn())},${la.toFixed(6)},${lo.toFixed(6)},${Math.min(300, med * Math.exp(sg * rnd.norm(0, 1))).toFixed(1)},${(3 + rnd() * 27).toFixed(1)},${rnd() < 0.62 ? "smartphone" : rnd() < 0.7 ? "tablet" : "router"}`); } };
    const any = () => Q0 + rnd() * (Q1 - Q0);
    add(1250, () => inU(UA[0]), 22, 0.75, any); add(860, () => inU(UA[1]), 14, 0.7, any);
    add(300, () => { const s = sites[Math.floor(rnd() * sites.length)]; return [s.lat + (rnd() - 0.5) * 0.02, s.lon + (rnd() - 0.5) * 0.02]; }, 10, 0.8, any);
    add(26, () => inU(UA[0]), 22, 0.75, () => Q0 + rnd() * 2 * HOUR); add(19, () => inU(UA[1]), 14, 0.7, () => Q1 + rnd() * 2 * HOUR);
    const kml = TK.geo.kml("Urban areas (illustrative)", { polys: UA.map((u) => ({ name: u.name, desc: "urban area", coords: u.coords })) });
    const obl = TK.xlsx.write([{ name: "Obligations", headers: ["id", "obligation", "kpi", "method", "area", "period", "target", "direction", "breach_rule", "applies_from", "clause"], rows: [
      ["OB-1", "Call setup success", "Call setup success rate", "M1", "national", "month", 98.5, "at least", "any period", "", "Annex B 2.1"],
      ["OB-2", "Dropped calls", "Dropped call rate", "M2", "each region", "month", 1.5, "at most", "any period", "", "Annex B 2.2"],
      ["OB-3", "Data speed in urban areas", "Downlink speed, 10th percentile", "M3", "urban areas", "quarter", 5, "at least", "any period", "", "Annex B 3.1"],
      ["OB-4", "Road coverage", "Road coverage", "M4", "each district", "quarter", 95, "at least", "any period", "2027-06-30", "Annex C 1.4"],
      ["OB-5", "Network availability", "Network availability", "M5", "each region", "month", 99.5, "at least", "any period", "", "Annex B 4.1"],
      ["OB-6", "Voice quality on drive routes", "Voice quality (MOS)", "M6", "drive routes", "quarter", 3.5, "at least", "any period", "", "Annex B 2.4"],
    ] }], { title: "Licence obligations, transcribed from a fictional licence (illustrative)" });
    const rules = TK.xlsx.write([{ name: "Methods", headers: ["method", "kpi", "source", "formula", "metric", "statistic", "threshold", "percentile", "filter", "min_samples", "combine", "missing_data", "unit", "reference"], rows: [
      ["M1", "Call setup success rate", "pm", "100*voice_setup_succ/voice_setup_att", "", "ratio of sums", "", "", "", "", "", "", "%", "Sample QoS rules, art. 5"],
      ["M2", "Dropped call rate", "pm", "100*voice_drop/voice_setup_succ", "", "ratio of sums", "", "", "", "", "", "", "%", "Sample QoS rules, art. 6"],
      ["M3", "Downlink speed", "drive+crowd", "", "dl_mbps", "percentile", "", 10, "crowd: test_s >= 5", 300, "both sources when each has the minimum; otherwise a single source with the minimum", "", "Mbps", "Sample QoS rules, art. 9"],
      ["M4", "Road coverage", "drive", "", "rsrp_dbm", "share at or above", -110, "", "on_road = 1", 500, "", "", "%", "Sample QoS rules, art. 11"],
      ["M5", "Network availability", "pm", "100*(1-cell_unavail_s/period_s)", "", "ratio of sums", "", "", "", "", "", "missing PM counts as unavailable", "%", "Sample QoS rules, art. 12"],
      ["M6", "Voice quality", "drive", "", "mos", "mean", "", "", "", 200, "", "", "MOS", "Sample QoS rules, art. 7"],
    ] }], { title: "Regulator QoS rules, transcribed from fictional rules (illustrative)" });
    return {
      lic: [{ name: "licence_obligations_sample.xlsx", data: obl }],
      rules: [{ name: "qos_rules_sample.xlsx", data: rules }],
      pm: [{ name: "pm_daily_q3_2026.csv", data: pm.join("\r\n") }],
      cells: [{ name: "cell_list_with_areas.csv", data: cellCsv.join("\r\n") }],
      meas: [{ name: "drive_test_q3.csv", data: drive.join("\r\n") }, { name: "crowd_tests_q3.csv", data: crowd.join("\r\n") }, { name: "urban_areas.kml", data: kml }],
      alarms: [{ name: "alarm_history_q3.csv", data: al.join("\r\n") }],
    };
  }

  /* ---------- readers ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  const g = (r, i) => (i >= 0 ? String(r[i] === undefined || r[i] === null ? "" : r[i]).trim() : "");
  const unx = (s) => String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();
  const readPolys = (txt, src) => { const out = []; String(txt).replace(/<Placemark[\s>][\s\S]*?<\/Placemark>/gi, (b) => { const cm = /<Polygon>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/i.exec(b); if (!cm) return b; const pts = cm[1].trim().split(/\s+/).map((s) => s.split(",").map(Number)).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => [p[1], p[0]]); if (pts.length >= 3) out.push({ name: unx((/<name>([\s\S]*?)<\/name>/i.exec(b) || [])[1] || `area ${out.length + 1}`), desc: unx((/<description>([\s\S]*?)<\/description>/i.exec(b) || [])[1] || ""), pts, src }); return b; }); return out; };
  const inPoly = (la, lo, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [yi, xi] = P[i], [yj, xj] = P[j]; if (yi > la !== yj > la && lo < ((xj - xi) * (la - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const zoneOfValues = (vals) => { const v = vals.filter(Boolean); if (!v.length) return "no time column"; if (v.every((s) => /z$/i.test(s))) return "UTC (Z) in the file"; const m = v.map((s) => /([+-]\d{2}):?(\d{2})$/.exec(s)).find(Boolean); if (m && v.every((s) => /[+-]\d{2}:?\d{2}$/.test(s))) return `${m[1]}:${m[2]} in the file`; return `no zone: read as ${zoneLabel()}`; };
  async function readBook(files) {
    const obls = [], meths = [], refs = [];
    for (const f of files || []) {
      if (/\.pdf$/i.test(f.name)) { refs.push(f.name); continue; }
      for (const tb of await tablesOf(f)) {
        const I = (re) => tb.idx(re);
        const mc = { m: I([/^(method|method[ _]?id|id)$/i]), kpi: I([/^(kpi|indicator|parameter)$/i]), src: I([/^(source|data|measured[ _]?by|data[ _]?source)$/i]), fx: I([/^(formula|expression|computation|counters)$/i]), met: I([/^(metric|sample[ _]?metric|column|field)$/i]), st: I([/^(statistic|aggregation|stat|computed[ _]?as)$/i]), th: I([/^(threshold|sample[ _]?threshold)$/i]), pc: I([/^(percentile|pct)$/i]), fl: I([/^(filter|filters|validity|samples[ _]?accepted)$/i]), mn: I([/^(min[ _]?samples|minimum[ _]?samples)$/i]), cb: I([/^(combine|combination|sources[ _]?rule)$/i]), hr: I([/^(hours|time[ _]?window|window)$/i]), mi: I([/^(missing|missing[ _]?data|missing[ _]?pm|gaps)$/i]), un: I([/^(unit|units)$/i]), rf: I([/^(reference|article|decision|rule[ _]?reference)$/i]) };
        if (mc.m >= 0 && (mc.fx >= 0 || mc.st >= 0 || mc.met >= 0)) { tb.rows.forEach((r) => { const id = g(r, mc.m); if (!id) return; const st = g(r, mc.st).toLowerCase(); meths.push({ id, kpi: g(r, mc.kpi), src: g(r, mc.src).toLowerCase(), fx: g(r, mc.fx), met: g(r, mc.met).toLowerCase(), st, th: TK.num(r[mc.th]), pc: TK.num(r[mc.pc]), fl: g(r, mc.fl), mn: TK.num(r[mc.mn]), cb: g(r, mc.cb), hr: g(r, mc.hr), mi: g(r, mc.mi), un: g(r, mc.un), rf: g(r, mc.rf), file: f.name }); }); continue; }
        const c = { id: I([/^(id|ref|obligation[ _]?id|no\.?|item)$/i]), ob: I([/^(obligation|requirement|description|commitment)$/i]), kpi: I([/^(kpi|indicator|parameter|measure)$/i]), m: I([/^(method|method[ _]?id|measurement[ _]?method)$/i]), area: I([/^(area|scope|geography|where)$/i]), per: I([/^(period|frequency|reporting[ _]?period|granularity)$/i]), tg: I([/^(target|threshold|level|limit|obligation[ _]?level)$/i]), dir: I([/^(direction|comparison|operator|condition)$/i]), br: I([/^(breach|breach[ _]?rule|non[ _-]?compliance)$/i]), ms: I([/^(applies[ _]?from|milestone|deadline|due|due[ _]?date|in[ _]?force[ _]?from)$/i]), cl: I([/^(clause|section|annex|licen[cs]e[ _]?clause)$/i, /clause/i]) };
        if (c.tg < 0 || (c.area < 0 && c.kpi < 0 && c.ob < 0)) continue;
        tb.rows.forEach((r) => {
          const tgS = g(r, c.tg), tg = TK.num(tgS.replace(/[^\d.\-]/g, "")); if (!Number.isFinite(tg)) return;
          const dirS = `${g(r, c.dir)} ${tgS}`.toLowerCase(), le = /≤|<=|at most|maximum|\bmax\b|not exceed|no more|below/.test(dirS), brm = /(\d+)\s*consecutive/i.exec(g(r, c.br)), perS = g(r, c.per).toLowerCase();
          obls.push({ id: g(r, c.id) || `OB-${obls.length + 1}`, name: g(r, c.ob) || g(r, c.kpi), kpi: g(r, c.kpi) || g(r, c.ob), m: g(r, c.m), area: g(r, c.area) || "national", per: /month/.test(perS) ? "month" : /quarter|q[1-4]|3 ?month/.test(perS) || !perS ? "quarter" : perS, tg, le, breachN: brm ? Number(brm[1]) : 1, ms: g(r, c.ms) ? TK.parseTime(g(r, c.ms)) : NaN, clause: g(r, c.cl), file: f.name });
        });
      }
    }
    return { obls, meths, refs };
  }
  const parseStat = (M) => { const s = M.st || ""; if (M.fx && (/ratio|sum/.test(s) || !s)) return { k: "ratio" }; const pm = /p(?:ercentile)?\s*(\d+)/.exec(s); if (/percentile|^p\d/.test(s)) return { k: "pct", p: Number.isFinite(M.pc) ? M.pc : pm ? Number(pm[1]) : NaN }; if (/median/.test(s)) return { k: "pct", p: 50 }; if (/share|proportion|fraction|percentage/.test(s)) return { k: "share", th: M.th, le: /below|at or below|≤|<=|at most/.test(s) }; if (/mean|average/.test(s)) return { k: "mean" }; return { k: "" }; };
  const parseFilters = (s) => String(s || "").split(/;|\band\b/i).map((x) => x.trim()).filter(Boolean).map((x) => { const m = /^(?:(drive|crowd|probe)\s*:\s*)?([\w.]+)\s*(>=|<=|==|!=|=|>|<)\s*(-?[\w.]+)$/i.exec(x); return m ? { src: m[1] ? m[1].toLowerCase() : "", col: m[2].toLowerCase(), op: m[3], v: TK.num(m[4]), raw: x } : { bad: true, raw: x }; });
  const testF = (fl, s) => { const v = s.v[fl.col]; if (!Number.isFinite(v)) return false; switch (fl.op) { case ">=": return v >= fl.v; case "<=": return v <= fl.v; case ">": return v > fl.v; case "<": return v < fl.v; case "!=": return v !== fl.v; default: return v === fl.v; } };
  const srcList = (s) => ["drive", "crowd", "probe"].filter((k) => s.includes(k));

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files;
    ctx.step(0, "run");
    const book = await readBook((F.lic || []).concat(F.rules || []));
    if (!book.obls.length) ctx.fail("No obligation came in: the checks are built from your licence obligations, one row each.", [{ what: "Licence obligations", how: "Your licence and its annexes, transcribed once: id, obligation, KPI, method, area, period, target, direction, clause." }]);
    if (!book.meths.length) ctx.fail("No measurement method came in: each obligation is computed the way the regulator's rules define it, never by a default.", [{ what: "Regulator QoS rules", how: "Decisions or guidelines, transcribed once: method, source, formula or metric, statistic, filters, minimum samples, reference." }]);
    // cell list with areas
    const CA = new Map();
    for (const f of F.cells || []) for (const tb of await tablesOf(f)) { const c = TK.geo.cellCols(tb), ri = tb.idx([/^(region|province|zone|state)$/i, /region/i]), di = tb.idx([/^(district|county|municipality|city|commune)$/i, /district/i]), ai = tb.idx([/^(area[ _]?type|clutter|environment|morphology|urban[ _]?rural)$/i]); if (c.cell < 0) continue; tb.rows.forEach((r) => { const cl = g(r, c.cell); if (cl) CA.set(cl, { site: g(r, c.site) || TK.alarm.siteOf(cl), region: g(r, ri), district: g(r, di), type: g(r, ai).toLowerCase(), lat: TK.num(r[c.lat]), lon: TK.num(r[c.lon]) }); }); }
    // PM
    let pm = null, pmZone = "";
    if ((F.pm || []).length) { pm = await TK.kpi.load(ctx, F.pm); const f0 = F.pm[0]; pmZone = /\.xml$/i.test(f0.name) ? "zone in the 3GPP file" : await (async () => { try { const tb = await f0.table(); const ti = tb.idx([/time|date/i]); return zoneOfValues(tb.rows.slice(0, 30).map((r) => g(r, ti))); } catch (e) { return ""; } })(); }
    if (pm) pm.rows.forEach((r) => { if (CA.has(r.obj) || !r.extra) return; const k = Object.keys(r.extra), rk = k.find((q) => /region/i.test(q)), dk = k.find((q) => /district/i.test(q)); if (rk || dk) CA.set(r.obj, { site: TK.alarm.siteOf(r.obj), region: rk ? String(r.extra[rk]) : "", district: dk ? String(r.extra[dk]) : "", type: "", lat: NaN, lon: NaN }); });
    // measurements and areas
    const SM = [], polys = [], mz = [];
    for (const f of F.meas || []) {
      if (/\.kml$/i.test(f.name)) { polys.push(...readPolys(await f.text(), f.name)); continue; }
      for (const tb of await tablesOf(f)) {
        const I = (re) => tb.idx(re), c = { t: I([/^(time|timestamp|date[ _]?time|utc|timestamp[ _]?utc|time[ _]?utc|start[ _]?time)$/i, /time|date/i]), la: I([/^(lat|latitude)$/i, /lat/i]), lo: I([/^(lon|lng|long|longitude)$/i, /lon/i]), src: I([/^(source|origin|test[ _]?source|collection)$/i]), dist: I([/^(district|area|zone|area[ _]?name)$/i]) };
        if (c.la < 0 || c.lo < 0) { ctx.log(`${f.name}: no latitude/longitude columns; its samples cannot be placed in an area`, "w"); }
        const fsrc = /crowd/i.test(f.name) ? "crowd" : /probe/i.test(f.name) ? "probe" : "drive", num = tb.headers.map((h, i) => i).filter((i) => ![c.t, c.la, c.lo, c.src, c.dist].includes(i));
        mz.push({ f: f.name, src: fsrc, zone: zoneOfValues(tb.rows.slice(0, 30).map((r) => g(r, c.t))), n: tb.rows.length, cols: num.filter((i) => tb.rows.slice(0, 60).some((r) => Number.isFinite(TK.num(r[i])))).map((i) => tb.headers[i].toLowerCase()) });
        tb.rows.forEach((r) => { const sv = g(r, c.src).toLowerCase(), s = { t: TK.parseTime(g(r, c.t)), lat: TK.num(r[c.la]), lon: TK.num(r[c.lo]), src: /crowd/.test(sv) ? "crowd" : /probe/.test(sv) ? "probe" : /drive/.test(sv) ? "drive" : fsrc, dist: g(r, c.dist), v: {} }; num.forEach((i) => (s.v[tb.headers[i].toLowerCase()] = TK.num(r[i]))); SM.push(s); });
      }
    }
    const AL = (F.alarms || []).length ? await TK.alarm.load(ctx, F.alarms) : null;
    if (!pm && !SM.length) ctx.fail("No measurement came in: PM for the period or drive, crowd or probe results are needed to compute anything.", [{ what: "PM for the period", how: "OSS PM export (ENM, U2020/MAE, NetAct, UME): 3GPP XML or CSV per cell." }, { what: "Drive, crowd or probe results", how: "CSV with time, latitude, longitude and the measured values; areas in a column or a KML." }]);
    const regions = TK.uniq(Array.from(CA.values()).map((x) => x.region).filter(Boolean)), districts = TK.uniq(Array.from(CA.values()).map((x) => x.district).filter(Boolean));
    const srcN = TK.groupBy(SM, (s) => s.src);
    ctx.step(0, "ok", `${plural(book.obls.length, "obligation")} and ${plural(book.meths.length, "method")} read${book.refs.length ? `; ${book.refs.join(", ")} kept as the reference text` : ""}; cell list: ${CA.size} cells, ${plural(regions.length, "region")}, ${plural(districts.length, "district")}; PM: ${pm ? `${pm.objs.length} cells, ${pm.counters.length} counters, ${TK.fmt((pm.to - pm.from) / DAY + pm.step / 86400, 0)} days` : "none"}; measurements: ${Array.from(srcN, ([k, v]) => `${k} ${TK.fmt(v.length)}`).join(", ") || "none"}${polys.length ? `, ${plural(polys.length, "area")} from KML` : ""}; alarms: ${AL ? TK.fmt(AL.events.length) : "none"}`);

    // step 1: each obligation becomes a check
    ctx.step(1, "run");
    const MM = new Map(book.meths.map((m) => [m.id.toLowerCase(), m]));
    const checks = book.obls.map((ob) => { const M = MM.get(String(ob.m).toLowerCase()) || book.meths.find((m) => m.kpi && ob.kpi && m.kpi.toLowerCase() === ob.kpi.toLowerCase()) || null; return { ob, M, stat: M ? parseStat(M) : null, filters: M ? parseFilters(M.fl) : [] }; });
    const tgS = (ob, M) => `${ob.le ? "≤" : "≥"} ${TK.fmt(ob.tg, Math.abs(ob.tg) < 10 ? 1 : ob.tg % 1 ? 1 : 0)}${M && M.un ? (M.un === "%" ? " %" : ` ${M.un}`) : ""}`;
    ctx.step(1, checks.some((c) => !c.M) ? "warn" : "ok", `${plural(checks.length, "check")}, each with its rule's method, area and period: ${checks.map((c) => `${c.ob.id} ${c.M ? c.M.id : "no method"}, ${c.ob.area}, ${c.ob.per === "month" ? "monthly" : c.ob.per === "quarter" ? "quarterly" : c.ob.per}`).join("; ")}`);

    // step 2: time to UTC, periods on the licence calendar
    ctx.step(2, "run");
    const dayCount = new Map(); if (pm) pm.times.forEach((t) => { const q = Math.floor(lmon(t) / 3); dayCount.set(q, (dayCount.get(q) || 0) + 1); }); SM.forEach((s) => { if (!Number.isFinite(s.t)) return; const q = Math.floor(lmon(s.t) / 3); dayCount.set(q, (dayCount.get(q) || 0) + (pm ? 0.001 : 1)); });
    const qi = Array.from(dayCount).sort((a, b) => b[1] - a[1])[0][0], m0 = qi * 3, months = [m0, m0 + 1, m0 + 2], qFrom = monStart(m0), qTo = monStart(m0 + 3), qLabel = `Q${(m0 % 12) / 3 + 1} ${Math.floor(m0 / 12)}`;
    const uq = (t) => { const d = new Date(t); return Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / 3); };
    const edge = SM.filter((s) => Number.isFinite(s.t) && uq(s.t) !== Math.floor(lmon(s.t) / 3)), edgeIn = edge.filter((s) => s.t >= qFrom && s.t < qTo).length, edgeOut = edge.length - edgeIn;
    const pmDays = pm ? [lday(pm.from), lday(pm.to)] : null, complete = !pm || (pmDays[0] <= lday(qFrom) && pmDays[1] >= lday(qTo - 1));
    ctx.step(2, complete ? "ok" : "warn", `${qLabel} on the licence calendar (${zoneLabel()}): ${monLabel(m0)} to ${monLabel(m0 + 2)}; PM ${pmZone || "none"}; ${mz.map((m) => `${m.f}: ${m.zone}`).join("; ")}${edge.length ? `; ${plural(edge.length, "sample")} fall in a different quarter in UTC than on the licence calendar: ${edgeIn} counted in ${qLabel}, ${edgeOut} left out` : ""}${complete ? "" : `; PM covers ${ldate(pm.from)} to ${ldate(pm.to)} only`}`);

    // step 3: computed as defined
    ctx.step(3, "run");
    const cd = new Map(), seenT = new Set();
    if (pm) pm.rows.forEach((r) => { if (r.t < qFrom || r.t >= qTo) return; const di = lday(r.t); let m = cd.get(r.obj); if (!m) cd.set(r.obj, (m = new Map())); let e = m.get(di); if (!e) m.set(di, (e = { c: {} })); e.c[r.counter] = (e.c[r.counter] || 0) + r.value; const k = r.obj + "|" + r.t; if (!seenT.has(k)) { seenT.add(k); e.c.period_s = (e.c.period_s || 0) + r.dur; } });
    const noArea = pm ? pm.objs.filter((o) => !CA.has(o)) : [], listedNoPm = Array.from(CA.keys()).filter((cl) => pm && !cd.has(cl));
    const instOf = (ck) => {
      const ob = ck.ob, M = ck.M, a = ob.area.toLowerCase(), isPm = M && /pm|counter|oss|performance/.test(M.src);
      const pmCells = Array.from(cd.keys()), each = /each|per|every|by|all/.test(a);
      const byCells = (name, f) => ({ name, cells: pmCells.filter((cl) => { const x = CA.get(cl); return x && f(x); }), samp: (s) => f({ region: distRegion.get(s.dist) || "", district: s.dist, type: "" }) });
      if (/national|country|whole|network|nationwide/.test(a)) return [{ name: "National", cells: pmCells, samp: () => true }];
      if (/region/.test(a) && each) return regions.map((rg) => Object.assign(byCells(`Region ${rg}`, (x) => x.region === rg), { key: rg }));
      if (/district/.test(a) && each) return districts.map((d) => Object.assign(byCells(d, (x) => x.district === d), { key: d }));
      if (/urban/.test(a)) { const ps = polys.filter((p) => /urban/i.test(`${p.name} ${p.desc}`)); if (ps.length) return ps.map((p) => ({ name: p.name, cells: pmCells.filter((cl) => { const x = CA.get(cl); return x && Number.isFinite(x.lat) && inPoly(x.lat, x.lon, p.pts); }), samp: (s) => Number.isFinite(s.lat) && inPoly(s.lat, s.lon, p.pts), poly: p })); if (isPm) return [{ name: "Urban cells", cells: pmCells.filter((cl) => /urban/.test((CA.get(cl) || {}).type || "")), samp: () => false }]; return []; }
      if (/route|road|drive/.test(a)) return [{ name: "Drive routes", cells: pmCells, samp: () => true }];
      const nm = ob.area.trim().toLowerCase(), rg = regions.find((x) => nm.includes(x.toLowerCase())), ds = districts.find((x) => nm.includes(x.toLowerCase())), pp = polys.find((p) => nm.includes(p.name.toLowerCase()));
      if (ds) return [byCells(ds, (x) => x.district === ds)]; if (rg) return [byCells(`Region ${rg}`, (x) => x.region === rg)]; if (pp) return [{ name: pp.name, cells: pmCells.filter((cl) => { const x = CA.get(cl); return x && Number.isFinite(x.lat) && inPoly(x.lat, x.lon, pp.pts); }), samp: (s) => Number.isFinite(s.lat) && inPoly(s.lat, s.lon, pp.pts), poly: pp }];
      return [];
    };
    const distRegion = new Map(); CA.forEach((x) => { if (x.district && x.region) distRegion.set(x.district, x.region); });
    const periodsOf = (ob) => (ob.per === "month" ? months.map((mi) => ({ key: MON[mi % 12], label: monLabel(mi), from: monStart(mi), to: monStart(mi + 1) })) : ob.per === "quarter" ? [{ key: qLabel, label: qLabel, from: qFrom, to: qTo }] : []);
    const pmCounters = pm ? pm.counters.concat(["period_s"]) : [];
    const pmEval = (ck, cells, P, opt) => {
      const M = ck.M, def = { formula: M.fx }, miss = TK.kpi.missing(def, pmCounters);
      if (miss.length) return { nc: `${miss.join(", ")} not in the PM files (counters: ${pm ? pm.counters.slice(0, 8).join(", ") : "none"})` };
      if (M.hr && !/^(all|24|any|all hours)?$/i.test(M.hr.trim()) && pm.step >= 86400) return { nc: `the rule counts hours ${M.hr} only; the PM files are daily` };
      const d0 = lday(P.from), d1 = lday(P.to - 1), ex = opt && opt.ex, sums = {}, vals = []; let cellDays = 0, missing = 0; const missList = [];
      cells.forEach((cl) => { if (ex && ex.cells && ex.cells.has(cl)) return; const m = cd.get(cl); if (!m) return; for (let d = d0; d <= d1; d++) { const e = m.get(d); if (!e) { if (pmDays && d >= pmDays[0] && d <= pmDays[1]) { missing++; missList.push([cl, d]); } continue; } cellDays++; for (const k in e.c) sums[k] = (sums[k] || 0) + e.c[k]; const v = TK.kpi.val(def, { c: e.c }); if (Number.isFinite(v)) vals.push(v); } });
      if (!cellDays) return { nc: "no PM for these cells in the period" };
      const ids = TK.expr.compile(M.fx).ids, unK = ids.find((id) => /unavail|outage|down/i.test(id)); let addMiss = 0;
      if (missing && /unavailable/i.test(M.mi) && unK && ids.includes("period_s") && !(opt && opt.noMiss)) { addMiss = missing * 86400; sums[unK] = (sums[unK] || 0) + addMiss; sums.period_s += addMiss; }
      if (ex && ex.sub) for (const k in ex.sub) sums[k] = Math.max(0, (sums[k] || 0) - ex.sub[k]);
      const v = TK.kpi.val(def, { c: sums });
      return { value: v, n: cellDays, unit: "cell-days", sums, missing, missList, addMiss, unK, alt: vals.length ? TK.mean(vals) : NaN, how: `${M.fx} on the sums of ${TK.fmt(cellDays)} cell-days${missing ? `; ${plural(missing, "cell-day")} without PM${addMiss ? " counted as unavailable, as the rule says" : ""}` : ""}` };
    };
    const metricCols = new Set(); mz.forEach((m) => m.cols.forEach((c) => metricCols.add(c)));
    const measEval = (ck, inst, P) => {
      const M = ck.M, st = ck.stat, met = M.met, want = srcList(M.src);
      if (!want.length) return { nc: `source "${M.src}" is not drive, crowd or probe` };
      if (!metricCols.has(met)) return { nc: `no "${met}" column in the measurement files; they carry ${Array.from(metricCols).slice(0, 8).join(", ") || "no measured value"}` };
      if (!st.k) return { nc: `statistic "${M.st}" is not one the tool can compute exactly` };
      if (ck.filters.some((f) => f.bad)) return { nc: `filter "${ck.filters.find((f) => f.bad).raw}" could not be read` };
      const pool = SM.filter((s) => s.t >= P.from && s.t < P.to && want.includes(s.src) && inst.samp(s));
      let excl = 0; const ok = pool.filter((s) => { const pass = ck.filters.every((fl) => (fl.src && fl.src !== s.src) || testF(fl, s)); if (!pass) excl++; return pass && Number.isFinite(s.v[met]); });
      const by = {}; want.forEach((w) => (by[w] = ok.filter((s) => s.src === w))); const mn = Number.isFinite(M.mn) ? M.mn : 1;
      let use = ok, how = "";
      if (want.length > 1) { const enough = want.filter((w) => by[w].length >= mn); if (enough.length === want.length) how = `${want.join(" and ")} combined (${want.map((w) => `${w} ${TK.fmt(by[w].length)}`).join(", ")})`; else if (enough.length && /single|alone|either|any|otherwise/i.test(M.cb)) { use = ok.filter((s) => enough.includes(s.src)); how = `${enough.join(" and ")} alone, as the rule allows: ${want.filter((w) => !enough.includes(w)).map((w) => `${w} has ${TK.fmt(by[w].length)} samples, below ${mn}`).join("; ")}`; } else return { nc: `${want.map((w) => `${w} ${TK.fmt(by[w].length)}`).join(", ")} samples; the rule needs ${mn} from ${/single|alone|either|any|otherwise/i.test(M.cb) ? "at least one source" : "each source"}` }; }
      else if (use.length < mn) return { nc: `${TK.fmt(use.length)} samples; the rule needs ${mn}` };
      const vals = use.map((s) => s.v[met]);
      const value = st.k === "pct" ? TK.quantile(vals, st.p / 100) : st.k === "mean" ? TK.mean(vals) : (100 * vals.filter((v) => (st.le ? v <= st.th : v >= st.th)).length) / vals.length;
      return { value, n: use.length, unit: "samples", how: `${st.k === "pct" ? `${st.p}th percentile` : st.k === "mean" ? "mean" : `share ${st.le ? "at or below" : "at or above"} ${st.th}`} of ${met} over ${TK.fmt(use.length)} samples${how ? `, ${how}` : ""}${excl ? `; ${TK.fmt(excl)} left out by the rule's filter (${M.fl})` : ""}`, used: use, excl };
    };
    const R = checks.map((ck) => {
      const ob = ck.ob, ps = periodsOf(ob);
      if (!ck.M) return Object.assign(ck, { insts: [], status: "nc", why: `method ${ob.m || "(none)"} is not in the rules` });
      if (!ps.length) return Object.assign(ck, { insts: [], status: "nc", why: `period "${ob.per}" is not part of a quarterly filing` });
      const isPm = /pm|counter|oss|performance/.test(ck.M.src); if (isPm && !pm) return Object.assign(ck, { insts: [], status: "nc", why: "the method uses PM; no PM came in" });
      const insts = instOf(ck); if (!insts.length) return Object.assign(ck, { insts: [], status: "nc", why: `area "${ob.area}" not found in the cell list, the sample areas or the KML` });
      insts.forEach((it) => { it.res = ps.map((P) => { const r = isPm ? (it.cells.length ? pmEval(ck, it.cells, P) : { nc: "no cell of the PM files is in this area" }) : measEval(ck, it, P); r.P = P; if (!r.nc) r.ok = ob.le ? r.value <= ob.tg + 1e-9 : r.value >= ob.tg - 1e-9; return r; }); });
      return Object.assign(ck, { insts, isPm, ps });
    });
    const nRes = TK.sum(R.map((c) => TK.sum((c.insts || []).map((it) => it.res.filter((r) => !r.nc).length))));
    ctx.step(3, "ok", `${TK.fmt(nRes)} results computed exactly as the rules define them; ${R.filter((c) => c.isPm).length} from PM sums, ${R.filter((c) => c.M && !c.isPm).length} from measurement samples${pm ? `; period_s: the seconds each PM row covers` : ""}${noArea.length ? `; ${plural(noArea.length, "PM cell")} with no area in the cell list: national only` : ""}${listedNoPm.length ? `; ${plural(listedNoPm.length, "listed cell")} without any PM in the quarter` : ""}`);

    // step 4: compared per area
    ctx.step(4, "run");
    const fmtV = (ck, v) => { if (!Number.isFinite(v)) return "–"; const pc = ck.M && ck.M.un === "%"; let t = TK.fmt(v, pc ? 2 : 1); if (pc && v < 100 && t === TK.fmt(100, 2)) t = TK.fmt(Math.floor(v * 1000) / 1000, 3); return `${t}${ck.M && ck.M.un ? (pc ? " %" : ` ${ck.M.un}`) : ""}`; };
    R.forEach((ck) => {
      if (!ck.insts.length) return;
      const ob = ck.ob;
      ck.insts.forEach((it) => {
        const rs = it.res, done = rs.filter((r) => !r.nc);
        if (!done.length) { it.status = "nc"; it.why = rs[0].nc; return; }
        const fails = done.filter((r) => !r.ok); let run = 0, maxRun = 0; rs.forEach((r) => { run = r.ok === false ? run + 1 : 0; maxRun = Math.max(maxRun, run); });
        const due = !Number.isFinite(ob.ms) || ob.ms <= qTo;
        if (fails.length) {
          if (!due) { it.status = "risk"; it.why = `${fmtV(ck, fails[fails.length - 1].value)} against ${tgS(ob, ck.M)} required from ${ldate(ob.ms)}`; }
          else if (maxRun >= ob.breachN) { it.status = "breach"; it.why = `below the obligation in ${fails.map((r) => r.P.key).join(" and ")}${fails.length > 1 && maxRun === fails.length ? ", running" : ""}: ${fails.map((r) => fmtV(ck, r.value)).join(", ")}`; }
          else { it.status = "risk"; it.why = `outside in ${fails.map((r) => r.P.key).join(", ")}; the licence counts a breach after ${ob.breachN} consecutive periods`; }
        } else if (done.length >= 3) {
          const xs = done.map((r, i) => i), lr = TK.linreg(xs, done.map((r) => r.value)), nx = done[done.length - 1].value + lr.slope;
          if (Number.isFinite(nx) && (ob.le ? nx > ob.tg : nx < ob.tg)) { it.status = "risk"; it.why = `inside every month, but the trend reaches ${fmtV(ck, nx)} next month against ${tgS(ob, ck.M)}`; }
          else { it.status = "pass"; it.why = `${done.map((r) => fmtV(ck, r.value)).join(", ")}`; }
        } else { it.status = "pass"; it.why = done.map((r) => fmtV(ck, r.value)).join(", "); }
        if (rs.some((r) => r.nc) && it.status === "pass") { it.status = "nc"; it.why = rs.find((r) => r.nc).nc; }
      });
      const worst = ck.insts.slice().sort((a, b) => RANK[b.status] - RANK[a.status])[0]; ck.status = worst.status;
      const cnt = (s) => ck.insts.filter((it) => it.status === s);
      ck.why = ck.status === "pass" ? (ck.insts.length > 1 ? `every ${/district/i.test(ob.area) ? "district" : /region/i.test(ob.area) ? "region" : "area"} inside the obligation` : `${worst.why}, computed with the licence's method`) : ck.status === "nc" ? `${cnt("nc").map((it) => it.name).join(", ")}: ${cnt("nc")[0].why}` : `${cnt(ck.status).map((it) => `${it.name}: ${it.why}`).join("; ")}`;
      ck.short = ck.status === "nc" ? String(cnt("nc")[0].why).split(";")[0] : ck.status === "pass" ? ck.why : `${cnt(ck.status).map((it) => { const f = it.res.filter((r) => !r.nc); return `${it.name} ${fmtV(ck, (f.filter((r) => !r.ok).pop() || f[f.length - 1]).value)}`; }).join(", ")} against ${tgS(ob, ck.M)}${Number.isFinite(ob.ms) && ob.ms > qTo ? ` from ${ldate(ob.ms)}` : ""}`;
    });
    const all = R.flatMap((c) => (c.insts || []).map((it) => it.status)), cntS = (s) => all.filter((x) => x === s).length;
    ctx.step(4, R.some((c) => c.status === "breach") ? "warn" : "ok", `${all.length} obligation-area checks: ${cntS("pass")} pass, ${cntS("breach")} breach, ${cntS("risk")} at risk, ${cntS("nc")} not computed; ${R.filter((c) => c.status === "breach" || c.status === "risk").map((c) => `${c.ob.kpi}: ${c.why}`).join("; ")}`);

    // breach and risk explanations
    const EXP = [];
    R.filter((c) => c.status === "breach" || c.status === "risk").forEach((ck) => ck.insts.filter((it) => it.status === ck.status || it.status === "breach" || it.status === "risk").forEach((it) => {
      const fails = it.res.filter((r) => !r.nc && !r.ok);
      if (ck.isPm) {
        const mk = (r) => {
          const out = { r, events: [], fixes: null }; if (!r.unK) { if (!r.ok) out.loo = siteLoo(ck, it, r); return out; }
          out.events = outages(ck, it, r); out.allow = allowOf(ck, r); out.have = r.sums[r.unK]; out.excess = out.have - out.allow;
          let acc = 0; const pick = []; out.events.filter((x) => x.kind !== "blips").forEach((x) => { if (acc < out.excess) { pick.push(x); acc += x.s; } }); out.fixes = acc >= out.excess ? pick : null;
          out.events.forEach((x) => (x.wo = TK.kpi.val({ formula: ck.M.fx }, { c: Object.assign({}, r.sums, { [r.unK]: r.sums[r.unK] - x.s }) })));
          return out;
        };
        const all = it.res.filter((r) => !r.nc).map(mk);
        EXP.push({ ck, it, kind: "pm", per: all.filter((p) => !p.r.ok), all });
      } else if (ck.stat.k === "share" && fails.length) { const r = fails[fails.length - 1]; EXP.push({ ck, it, kind: "share", r, seg: weakSegments(ck, it, r) }); }
      else EXP.push({ ck, it, kind: "other", fails });
    }));
    function allowOf(ck, r) { const f = (x) => TK.kpi.val({ formula: ck.M.fx }, { c: Object.assign({}, r.sums, { [r.unK]: x }) }), P = r.sums.period_s || 1, v0 = f(0), v1 = f(P); return Number.isFinite(v0) && Number.isFinite(v1) && v1 !== v0 ? ((ck.ob.tg - v0) / (v1 - v0)) * P : NaN; }
    function siteLoo(ck, it, r) { const bySite = TK.groupBy(it.cells, (cl) => (CA.get(cl) || {}).site || TK.alarm.siteOf(cl)); const out = []; bySite.forEach((cs, site) => { const x = pmEval(ck, it.cells, r.P, { ex: { cells: new Set(cs) } }); if (!x.nc) out.push({ site, v: x.value, gain: ck.ob.le ? r.value - x.value : x.value - r.value }); }); return out.sort((a, b) => b.gain - a.gain).slice(0, 5); }
    function outages(ck, it, r) {
      const d0 = lday(r.P.from), d1 = lday(r.P.to - 1), evs = [], cellSet = new Set(it.cells);
      // unavailable time per site and day, from PM
      const bySiteDay = new Map(); it.cells.forEach((cl) => { const m = cd.get(cl); if (!m) return; const site = (CA.get(cl) || {}).site || TK.alarm.siteOf(cl); for (let d = d0; d <= d1; d++) { const e = m.get(d); if (!e) continue; const u = e.c[r.unK] || 0; if (u <= 0) continue; const k = site + "|" + d; if (!bySiteDay.has(k)) bySiteDay.set(k, { site, d, s: 0, cells: new Set() }); const x = bySiteDay.get(k); x.s += u; x.cells.add(cl); } });
      // merge consecutive days per site, then attach the cause from the alarm history
      const groups = []; TK.groupBy(Array.from(bySiteDay.values()), (x) => x.site).forEach((xs, site) => { xs.sort((a, b) => a.d - b.d); let cur = null; xs.forEach((x) => { if (cur && x.d === cur.d1 + 1 && x.s > 600) { cur.d1 = x.d; cur.s += x.s; x.cells.forEach((c) => cur.cells.add(c)); } else { cur = { site, d0: x.d, d1: x.d, s: x.s, cells: new Set(x.cells) }; groups.push(cur); } }); });
      const big = groups.filter((x) => x.s >= 3600), small = groups.filter((x) => x.s < 3600);
      big.forEach((x) => {
        const from = x.d0 * DAY - OFF(), to = (x.d1 + 1) * DAY - OFF();
        const al = AL ? AL.events.filter((e) => e.site === x.site && e.raise < to && (Number.isFinite(e.clear) ? e.clear : to) > from - 3 * HOUR) : [];
        const oos = al.filter((e) => /out of service|cell down|unavailable|disabled/i.test(e.name) && cellSet.has(e.obj)), causes = al.filter((e) => causeOf(e.name)).sort((a, b) => a.raise - b.raise);
        const down0 = oos.length ? Math.min(...oos.map((e) => e.raise)) : NaN, cz = causes.find((e) => !Number.isFinite(down0) || (e.raise <= down0 + 5 * 60000 && e.raise >= down0 - 12 * HOUR)) || causes[0];
        const kind = cz ? causeOf(cz.name) : "other", hrs = oos.length ? TK.mean(oos.map((e) => (Number.isFinite(e.clear) ? e.clear : to) - e.raise)) / HOUR : x.s / x.cells.size / 3600;
        evs.push({ site: x.site, from: Number.isFinite(down0) ? down0 : from, day: ldate(from), cells: x.cells.size, s: x.s, hrs, kind, alarm: cz ? cz.name : "", auto: kind === "power" && cz && Number.isFinite(down0) ? (down0 - cz.raise) / HOUR : NaN, causeHrs: cz && Number.isFinite(cz.clear) ? (cz.clear - cz.raise) / HOUR : NaN });
      });
      if (small.length) evs.push({ site: `${plural(small.length, "short interruption")}`, from: NaN, day: "", cells: TK.uniq(small.flatMap((x) => Array.from(x.cells))).length, s: TK.sum(small.map((x) => x.s)), hrs: NaN, kind: "blips", alarm: "" });
      if (r.addMiss) { const byC = TK.groupBy(r.missList, (m) => m[0]); evs.push({ site: Array.from(byC.keys()).join(", "), from: NaN, day: TK.uniq(r.missList.map((m) => ldate(m[1] * DAY - OFF() + HOUR))).join(", "), cells: byC.size, s: r.addMiss, hrs: 24, kind: "missing", alarm: "" }); }
      return evs.sort((a, b) => b.s - a.s);
    }
    function weakSegments(ck, it, r) {
      const st = ck.stat, met = ck.M.met, use = r.used || [], bad = (s) => (st.le ? s.v[met] > st.th : s.v[met] < st.th);
      const pts = use.filter((s) => Number.isFinite(s.lat)); if (!pts.length) return null;
      const pr = TK.geo.proj(TK.mean(pts.map((s) => s.lat)), TK.mean(pts.map((s) => s.lon))), B = 250, bins = new Map();
      pts.forEach((s) => { const [x, y] = pr.xy(s.lat, s.lon), k = `${Math.floor(x / B)},${Math.floor(y / B)}`; if (!bins.has(k)) bins.set(k, { k, n: 0, f: 0, ss: [] }); const b = bins.get(k); b.n++; b.ss.push(s); if (bad(s)) b.f++; });
      const weak = new Set(Array.from(bins.values()).filter((b) => b.n >= 4 && b.f / b.n >= 0.5).map((b) => b.k)), segs = [], seen = new Set();
      weak.forEach((k) => { if (seen.has(k)) return; const q = [k], seg = { bins: [] }; seen.add(k); while (q.length) { const c = q.pop(); seg.bins.push(bins.get(c)); const [x, y] = c.split(",").map(Number); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const nk = `${x + dx},${y + dy}`; if (weak.has(nk) && !seen.has(nk)) { seen.add(nk); q.push(nk); } } } segs.push(seg); });
      segs.forEach((sg) => { const ss = sg.bins.flatMap((b) => b.ss); sg.n = ss.length; sg.f = ss.filter(bad).length; sg.km = (sg.bins.length * B) / 1000; sg.lat = TK.mean(ss.map((s) => s.lat)); sg.lon = TK.mean(ss.map((s) => s.lon)); sg.worst = TK.quantile(ss.map((s) => s.v[met]), st.le ? 0.9 : 0.1); sg.ss = ss.filter(bad); });
      segs.sort((a, b) => b.f - a.f); segs.forEach((sg, i) => (sg.id = `${it.name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase()}-${i + 1}`));
      const totalBad = use.filter(bad).length, n = use.length, need = Math.ceil(((st.le ? 100 - ck.ob.tg : ck.ob.tg) / 100) * n) - (n - totalBad);
      let acc = 0, k = 0; while (k < segs.length && acc < need) { acc += segs[k].f; k++; }
      const after = (100 * (n - totalBad + acc)) / n;
      return { segs, need, close: acc >= need ? segs.slice(0, k) : null, after, scattered: totalBad - TK.sum(segs.map((s) => s.f)) };
    }
    ctx.step(5, "run");
    const NC = R.flatMap((c) => (!c.insts.length ? [{ ck: c, name: c.ob.area, why: c.why }] : c.insts.filter((it) => it.status === "nc").map((it) => ({ ck: c, name: it.name, why: it.why }))));
    ctx.step(5, NC.length ? "warn" : "ok", NC.length ? `${NC.map((x) => `${x.ck.ob.id} ${x.ck.ob.kpi} · ${x.name}: ${x.why}`).join("; ")}; flagged for your regulatory team, never approximated` : "every method supported by the data");

    // what the filing says
    const find = [];
    EXP.filter((e) => e.ck.status === "breach" && e.it.status === "breach").forEach((e) => {
      const fl = e.per || []; const x = fl.map((p) => { if (p.loo && p.loo.length) return `${p.r.P.label} ${fmtV(e.ck, p.r.value)}: the largest contributor is ${p.loo[0].site}, without it ${fmtV(e.ck, p.loo[0].v)}`; if (!p.events || !p.events.length) return `${p.r.P.label}: ${fmtV(e.ck, p.r.value)}`; const top = p.events[0]; const one = p.events.find((ev) => (e.ck.ob.le ? ev.wo <= e.ck.ob.tg : ev.wo >= e.ck.ob.tg) && ev.kind !== "blips"); return `${p.r.P.label} ${fmtV(e.ck, p.r.value)}: ${one ? `${evName(one)} alone moved it below` : p.fixes ? `no single event explains it; ${p.fixes.map(evName).join(" and ")} together moved it below` : `largest: ${evName(top)}`}`; });
      find.push({ t: `${e.ck.ob.kpi} · ${e.it.name}: breach`, x: `${cap(e.it.why)}. ${x.join("; ")}. Causes and remedy plan in the breach explanation.`, tone: "red", ref: `${e.ck.ob.clause} · ${e.ck.M.rf}` });
    });
    EXP.filter((e) => e.kind === "share").forEach((e) => { const sg = e.seg; find.push({ t: `${e.ck.ob.kpi} · ${e.it.name}: ${ST[e.it.status].l.toLowerCase()}`, x: `${cap(e.it.why)}.${sg && sg.close ? ` Closing ${plural(sg.close.length, "weak segment")} (about ${TK.fmt(TK.sum(sg.close.map((s) => s.km)), 1)} km of road) lifts it to ${TK.fmt(sg.after, 1)} %.` : sg && sg.segs.length ? ` ${plural(sg.segs.length, "weak segment")} found; closing all of them is not enough on its own.` : ""}`, tone: e.it.status === "breach" ? "red" : "amber", ref: `${e.ck.ob.clause} · ${e.ck.M.rf}` }); });
    R.filter((c) => c.isPm && c.ps && c.insts.length).forEach((c) => c.insts.forEach((it) => it.res.forEach((r) => { if (r.nc || !Number.isFinite(r.alt)) return; const altOk = c.ob.le ? r.alt <= c.ob.tg : r.alt >= c.ob.tg; if (altOk !== r.ok && !find.some((f) => f.key === c.ob.id)) find.push({ key: c.ob.id, t: `${c.ob.kpi}: computed as the licence defines it`, x: `${it.name}, ${r.P.label}: the rule's ${c.M.st || "ratio of sums"} gives ${fmtV(c, r.value)}; an average of daily cell values would give ${fmtV(c, r.alt)}, ${altOk ? "inside" : "outside"} ${tgS(c.ob, c.M)}. The filing uses the rule's method.`, tone: "navy", ref: c.M.rf }); })));
    const missAll = R.filter((c) => c.isPm).flatMap((c) => c.insts.flatMap((it) => it.res.filter((r) => r.addMiss).map((r) => ({ c, it, r }))));
    if (missAll.length) { const m = missAll[0], wo = pmEval(m.c, m.it.cells, m.r.P, { noMiss: true }); find.push({ t: `${plural(m.r.missing, "cell-day")} without PM counted as unavailable`, x: `${m.it.name}, ${m.r.P.label}: ${m.r.missList.map((x) => `${x[0]} on ${ldate(x[1] * DAY - OFF() + HOUR)}`).join(", ")}, as ${m.c.M.rf} requires: ${TK.fmt(Math.abs(m.r.value - wo.value), 2)} points. Recover the PM from the OSS before filing if it exists.`, tone: "amber", ref: m.c.M.rf }); }
    NC.forEach((x) => find.push({ t: `${x.ck.ob.kpi} · ${x.name}: not computed`, x: `${cap(x.why)}. Flagged for your regulatory team, never approximated.`, tone: "amber", ref: x.ck.ob.clause }));
    if (edge.length) find.push({ t: `${plural(edge.length, "sample")} near the quarter edges placed by the licence calendar`, x: `Their UTC date falls in another quarter: ${edgeIn} counted in ${qLabel}, ${edgeOut} left out, by ${zoneLabel()} as the licence period runs.`, tone: "teal" });
    const passN = R.filter((c) => c.status === "pass").length; if (passN) find.push({ t: `${plural(passN, "obligation")} met in full`, x: R.filter((c) => c.status === "pass").map((c) => `${c.ob.kpi} · ${c.ob.area}`).join("; ") + ".", tone: "green" });
    return { R, EXP, NC, find, qLabel, months, qFrom, qTo, pm, CA, SM, polys, AL, book, mz, edge, edgeIn, edgeOut, tgS, fmtV, pmZone };
  }

  /* ---------- visuals ---------- */
  const icon = (st, x, y) => { const c = ST[st].c; return `<circle cx="${x}" cy="${y}" r="13" fill="${c}"/>` + (st === "pass" ? `<path d="M${x - 6},${y} l4,4.5 l8,-9" fill="none" stroke="var(--surface)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>` : st === "breach" ? `<path d="M${x - 5},${y - 5} l10,10 M${x + 5},${y - 5} l-10,10" stroke="var(--surface)" stroke-width="2.6" stroke-linecap="round"/>` : st === "risk" ? `<path d="M${x},${y - 7} v8" stroke="var(--surface)" stroke-width="2.8" stroke-linecap="round"/><circle cx="${x}" cy="${y + 6}" r="1.7" fill="var(--surface)"/>` : `<path d="M${x - 6},${y} h12" stroke="var(--surface)" stroke-width="2.8" stroke-linecap="round"/>`); };
  function checkSvg(res) {
    const R = res.R, w = 800, rh = 62, h = 44 + R.length * rh + 46; let s = `<text x="0" y="22" class="vt">Licence obligations · ${res.qLabel} · measured as defined</text>`;
    R.forEach((c, i) => {
      const y = 44 + i * rh, st = c.status, lab = ST[st].l, lw = lab.length * 7.4 + 22;
      s += `<rect x="0" y="${y}" width="${w}" height="${rh - 8}" rx="10" fill="var(--surface)" stroke="var(--line)"/>${icon(st, 26, y + (rh - 8) / 2)}<text x="52" y="${y + 22}" class="vl">${TK.esc(TK.viz.clip(`${c.ob.kpi} · ${c.ob.area}`, 70))}</text><text x="52" y="${y + 41}" class="vs">${TK.esc(TK.viz.clip(c.short || c.why || "", 92))}</text><rect x="${w - lw - 12}" y="${y + 15}" width="${lw}" height="24" rx="12" fill="${ST[st].c}"/><text x="${w - 12 - lw / 2}" y="${y + 31}" text-anchor="middle" class="vtag" fill="var(--surface)">${lab}</text>`;
    });
    const n = (k) => R.filter((c) => c.status === k).length, v = [n("breach") ? plural(n("breach"), "breach").replace("breachs", "breaches") : "", n("risk") ? `${n("risk")} at risk` : "", n("nc") ? `${n("nc")} not computed` : "", n("pass") ? `${n("pass")} met` : ""].filter(Boolean).join(" · ");
    s += `<text x="${w / 2}" y="${h - 14}" text-anchor="middle" class="vt" fill="${n("breach") ? "var(--red)" : n("risk") ? "var(--amber)" : "var(--green)"}">${TK.esc(v)}</text>`;
    return TK.viz.svg(w, h, s);
  }
  function heatSvg(res) {
    const R = res.R.filter((c) => c.insts && c.insts.length), cols = res.months.map((mi) => MON[mi % 12]).concat([res.qLabel]), rows = [], vals = [], txt = [], marks = [];
    R.forEach((c) => c.insts.forEach((it) => { const short = TK.viz.clip(c.ob.kpi.split(/[,(]/)[0].replace(/\s+(rate|ratio)$/i, "").trim(), 20); rows.push(`${short} · ${it.key || it.name}`); const rv = [], tv = []; cols.forEach((col, j) => { const r = it.res.find((x) => x.P.key === col); if (!r) { rv.push(NaN); tv.push(""); return; } if (r.nc) { rv.push(NaN); tv.push("n/c"); return; } const m = c.ob.le ? c.ob.tg - r.value : r.value - c.ob.tg; rv.push(!r.ok ? (Number.isFinite(c.ob.ms) && c.ob.ms > res.qTo ? 0.5 : 0.9) : m < Math.abs(c.ob.tg) * 0.002 ? 0.45 : 0.12); tv.push(res.fmtV(c, r.value).replace(" %", "")); if (!r.ok) marks.push({ r: rows.length - 1, c: j }); }); vals.push(rv); txt.push(tv); }));
    return TK.viz.heat(rows, cols, vals, txt, { lw: 262, cw: 104, rh: 30, marks });
  }
  function breachSvg(res) {
    const e = res.EXP.find((x) => x.kind === "pm" && x.all.some((p) => p.events.length)); if (!e) return "";
    const ck = e.ck, it = e.it, data = e.all.filter((p) => p.r.unK).map((p) => { const parts = {}; p.events.forEach((x) => (parts[x.kind] = (parts[x.kind] || 0) + x.s / 3600)); return { p, allow: p.allow / 3600, parts, tot: TK.sum(Object.values(parts)) }; });
    const w = 760, h = 300, L = 54, B = 46, T = 40, Rr = 150, mx = Math.max(...data.map((d) => Math.max(d.tot, d.allow)), 1), nk = TK.viz.nice(0, mx * 1.15, 4), Y = (v) => T + (h - T - B) * (1 - v / nk.hi), cw = (w - L - Rr) / data.length, order = ["power", "transmission", "hardware", "missing", "other", "blips"];
    let s = `<text x="${L}" y="${T - 22}" class="vs">cell-hours unavailable · ${TK.esc(it.name)}</text>`;
    nk.ticks.forEach((t) => (s += `<line x1="${L}" x2="${w - Rr}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.viz.tick(t, nk.step)}</text>`));
    data.forEach((d, i) => { const x = L + i * cw + cw * 0.25, bw = cw * 0.5; let acc = 0; order.forEach((k) => { const v = d.parts[k]; if (!v) return; s += `<rect x="${x}" y="${Y(acc + v)}" width="${bw}" height="${Math.max(0.5, Y(acc) - Y(acc + v))}" fill="${CC[k]}"/>`; acc += v; }); s += `<line x1="${x - 12}" x2="${x + bw + 12}" y1="${Y(d.allow)}" y2="${Y(d.allow)}" stroke="var(--red)" stroke-width="2.5" stroke-dasharray="6 4"/><text x="${x + bw / 2}" y="${Math.min(Y(d.tot), Y(d.allow)) - 8}" text-anchor="middle" class="vv">${TK.fmt(d.tot, 0)} h</text><text x="${x + bw / 2}" y="${h - 24}" text-anchor="middle" class="vl">${TK.esc(d.p.r.P.label)}</text><text x="${x + bw / 2}" y="${h - 8}" text-anchor="middle" class="vs" fill="${d.p.r.ok ? "var(--green)" : "var(--red)"}">${res.fmtV(ck, d.p.r.value)}</text>`; });
    let ly = T; const wrap = (t) => { const o = []; let c = ""; t.split(" ").forEach((wd) => { if (c && (c + " " + wd).length > 18) { o.push(c); c = wd; } else c = c ? c + " " + wd : wd; }); if (c) o.push(c); return o; };
    order.filter((k) => data.some((d) => d.parts[k])).forEach((k) => { const ls = wrap(CN[k]); s += `<rect x="${w - Rr + 18}" y="${ly}" width="12" height="12" rx="3" fill="${CC[k]}"/>`; ls.forEach((ln, j) => (s += `<text x="${w - Rr + 36}" y="${ly + 10 + j * 14}" class="vs">${TK.esc(ln)}</text>`)); ly += 14 * ls.length + 10; });
    s += `<line x1="${w - Rr + 18}" x2="${w - Rr + 32}" y1="${ly + 6}" y2="${ly + 6}" stroke="var(--red)" stroke-width="2.5" stroke-dasharray="4 3"/><text x="${w - Rr + 36}" y="${ly + 10}" class="vs">allowed at</text><text x="${w - Rr + 36}" y="${ly + 24}" class="vs">${TK.esc(res.tgS(ck.ob, ck.M))}</text>`;
    return TK.viz.svg(w, h, s);
  }
  function areaBarsSvg(res) {
    const c = res.R.find((x) => x.insts && x.insts.length >= 3 && x.ps && x.ps.length === 1 && x.insts.some((it) => it.status === "risk" || it.status === "breach")) || res.R.find((x) => x.insts && x.insts.length >= 3 && x.ps && x.ps.length === 1); if (!c) return "";
    const its = c.insts.filter((it) => !it.res[0].nc).slice().sort((a, b) => a.res[0].value - b.res[0].value), vals = its.map((it) => it.res[0].value), lo = Math.floor(Math.min(c.ob.tg, ...vals) - 2), hi = Math.ceil(Math.max(c.ob.tg, ...vals) + 0.5), w = 760, lw = 150, rw = 110, rh = 34, T = 34, h = T + its.length * rh + 24, X = (v) => lw + ((w - lw - rw) * (v - lo)) / (hi - lo);
    let s = `<text x="0" y="16" class="vs">${TK.esc(`${c.ob.kpi} · ${c.ob.area} · ${res.qLabel}`)}</text>`;
    its.forEach((it, i) => { const y = T + i * rh, r = it.res[0], col = ST[it.status].c; s += `<text x="0" y="${y + 21}" class="vl">${TK.esc(TK.viz.clip(it.name, 20))}</text><rect x="${lw}" y="${y + 6}" width="${w - lw - rw}" height="20" rx="5" fill="var(--soft)"/><rect x="${lw}" y="${y + 6}" width="${Math.max(2, X(r.value) - lw)}" height="20" rx="5" fill="${col}"/><text x="${w - rw + 10}" y="${y + 21}" class="vv">${res.fmtV(c, r.value)}</text>`; });
    s += `<line x1="${X(c.ob.tg)}" x2="${X(c.ob.tg)}" y1="${T - 4}" y2="${T + its.length * rh}" stroke="var(--red)" stroke-width="2.5" stroke-dasharray="6 4"/><text x="${X(c.ob.tg)}" y="${T - 10}" text-anchor="middle" class="vs" fill="var(--red)">${TK.esc(res.tgS(c.ob, c.M))}${Number.isFinite(c.ob.ms) ? ` by ${ldate(c.ob.ms)}` : ""}</text><text x="${lw}" y="${h - 4}" class="vs">${lo}</text><text x="${w - rw}" y="${h - 4}" text-anchor="end" class="vs">${hi}</text>`;
    return TK.viz.svg(w, h, s);
  }
  function tilesOf(res) {
    const R = res.R, n = (k) => R.filter((c) => c.status === k).length, checksN = R.reduce((a, c) => a + (c.insts ? c.insts.length : 0), 0);
    return [
      { k: "Obligations checked", v: String(R.length), d: `${checksN} area checks · ${res.qLabel}`, state: "info" },
      { k: "Met", v: String(n("pass")), d: "computed with the licence's method", state: "good" },
      { k: "Breach", v: String(n("breach")), d: n("breach") ? R.filter((c) => c.status === "breach").map((c) => c.ob.kpi).join(", ") : "none", state: n("breach") ? "bad" : "good" },
      { k: "At risk", v: String(n("risk")), d: n("risk") ? R.filter((c) => c.status === "risk").map((c) => c.ob.kpi).join(", ") : "none", state: n("risk") ? "warn" : "good" },
      { k: "Not computed", v: String(n("nc")), d: n("nc") ? "flagged, never approximated" : "every method supported", state: n("nc") ? "warn" : "good" },
    ];
  }
  const resultRows = (res) => res.R.flatMap((c) => (c.insts && c.insts.length ? c.insts.flatMap((it) => it.res.map((r) => ({ c, it, r }))) : [{ c, it: { name: c.ob.area, status: "nc", why: c.why }, r: { nc: c.why, P: { label: res.qLabel } } }]));
  function render(res, el) {
    el.append(TK.ui.tiles(tilesOf(res)));
    const ch = checkSvg(res); el.appendChild(TK.ui.card("Compliance per obligation", ch, { svg: ch, png: "Compliance_Check", src: `each obligation computed with its rule's method · ${res.qLabel}` }));
    if (res.find.length) el.appendChild(TK.ui.card("What the filing says", TK.ui.findings(res.find)));
    const hm = heatSvg(res); el.appendChild(TK.ui.card("Every obligation, area and period", hm, { svg: hm, png: "Compliance_Matrix", src: "value per area and period · outlined: outside the obligation · n/c: not computed" }));
    const bs = breachSvg(res); if (bs) { const e = res.EXP.find((x) => x.kind === "pm"); el.appendChild(TK.ui.card(`What moved it · ${e.ck.ob.kpi} · ${e.it.name}`, bs, { svg: bs, png: "Breach_Causes", src: "unavailable time per month by cause, from PM and the alarm history · dashed: what the obligation allows" })); }
    const ab = areaBarsSvg(res); if (ab) el.appendChild(TK.ui.card("Per area against the obligation", ab, { svg: ab, png: "Area_Results", src: "the quarter's value per area" }));
    res.EXP.filter((e) => e.kind === "pm").forEach((e) => e.per.filter((p) => p.events.length).forEach((p) => el.appendChild(TK.ui.card(`Outages behind ${p.r.P.label} · ${e.it.name}`, TK.ui.table(["Site", "Date", "Cause", "Cells", "Hours down", "Cell-hours", "Without it"], p.events.map((ev) => [ev.site, ev.day || "–", ev.kind === "blips" || ev.kind === "missing" || ev.kind === "other" ? CN[ev.kind] : `${ev.alarm}${Number.isFinite(ev.auto) ? ` · on battery ${TK.fmt(ev.auto, 1)} h` : ""}`, ev.cells, Number.isFinite(ev.hrs) ? TK.fmt(ev.hrs, 1) : "–", TK.fmt(ev.s / 3600, 1), Number.isFinite(ev.wo) ? res.fmtV(e.ck, ev.wo) : "–"]), { max: 12 }), { note: `${res.fmtV(e.ck, p.r.value)} against ${res.tgS(e.ck.ob, e.ck.M)}: the obligation allows ${TK.fmt(p.allow / 3600, 1)} cell-hours, ${TK.fmt(p.have / 3600, 1)} were lost.` }))));
    res.EXP.filter((e) => e.kind === "share" && e.seg && e.seg.segs.length).forEach((e) => el.appendChild(TK.ui.card(`Weak road segments · ${e.it.name}`, TK.ui.table(["Segment", "About km", "Samples", "Below the threshold", `Worst decile, ${e.ck.M.met}`, "Centre"], e.seg.segs.slice(0, 10).map((sg) => [sg.id, TK.fmt(sg.km, 2), sg.n, sg.f, TK.fmt(sg.worst, 1), `${sg.lat.toFixed(5)}, ${sg.lon.toFixed(5)}`]), { max: 10 }), { note: e.seg.close ? `Closing ${e.seg.close.length === 1 ? "the first segment" : `the first ${e.seg.close.length} segments`} lifts ${e.it.name} to ${TK.fmt(e.seg.after, 1)} %.` : "The weak segments alone do not close the gap; the remaining samples below the threshold are scattered." })));
    el.appendChild(TK.ui.card("Every result", TK.ui.table(["Clause", "Obligation", "Area", "Period", "Result", "Obligation level", "Status", "Basis"], resultRows(res).map(({ c, it, r }) => [c.ob.clause || c.ob.id, c.ob.kpi, it.name, r.P.label, r.nc ? "not computed" : res.fmtV(c, r.value), c.M ? res.tgS(c.ob, c.M) : "–", TK.ui.pill(r.nc ? "NOT COMPUTED" : r.ok ? "MEETS" : ST[it.status].l, r.nc ? "gray" : r.ok ? "green" : ST[it.status].p), String(r.nc || r.how).replace(/([/*+])(?=\w)/g, "$1\u200b")]), { max: 20 })));
  }

  /* ---------- deliverables ---------- */
  const methodText = (c) => !c.M ? "no method in the rules" : `${c.M.id}: ${c.M.fx ? `${c.M.fx}, ${c.M.st || "ratio of sums"}` : `${c.M.st}${c.stat && c.stat.k === "pct" ? ` ${c.stat.p}` : ""}${c.stat && c.stat.k === "share" ? ` ${c.M.th}` : ""} of ${c.M.met}`} from ${c.M.src}${c.M.fl ? `; filter ${c.M.fl}` : ""}${Number.isFinite(c.M.mn) ? `; at least ${c.M.mn} samples` : ""}${c.M.mi ? `; ${c.M.mi}` : ""}${c.M.rf ? ` (${c.M.rf})` : ""}`;
  function complianceXlsx(res) {
    const rows = resultRows(res), n = rows.length;
    return TK.xlsx.write([
      { name: "Compliance", headers: ["Clause", "Obligation", "KPI", "Method", "Area", "Period", "Result", "Obligation level", "Direction", "Meets (formula)", "Status as filed", "Samples or cell-days", "Basis"], rows: rows.map(({ c, it, r }, i) => { const ok = r.nc ? "" : r.ok ? "meets" : "outside"; return [c.ob.clause || c.ob.id, c.ob.name, c.ob.kpi, c.M ? c.M.id : "", it.name, r.P.label, r.nc ? "not computed" : Math.round(r.value * 1000) / 1000, c.ob.tg, c.ob.le ? "at most" : "at least", r.nc ? "" : { f: `IF(G${i + 2}="not computed","",IF(I${i + 2}="at most",IF(G${i + 2}<=H${i + 2},"meets","outside"),IF(G${i + 2}>=H${i + 2},"meets","outside")))`, v: ok }, r.nc ? "not computed" : r.ok ? "met" : ST[it.status].l.toLowerCase(), r.nc ? "" : r.n, r.nc || r.how]; }), flagCol: 10 },
      { name: "Per obligation", headers: ["Clause", "Obligation", "Area scope", "Period", "Obligation level", "Status", "Why", "Method"], rows: res.R.map((c) => [c.ob.clause, c.ob.kpi, c.ob.area, c.ob.per, c.M ? res.tgS(c.ob, c.M) : c.ob.tg, ST[c.status].l.toLowerCase(), c.why, methodText(c)]) },
      { name: "Not computed", headers: ["Clause", "Obligation", "Area", "What is missing"], rows: res.NC.map((x) => [x.ck.ob.clause, x.ck.ob.kpi, x.name, x.why]) },
      { name: "Breach events", headers: ["Obligation", "Area", "Period", "Site", "Date", "Cause", "Alarm", "Cells", "Hours down", "Cell-hours", "Result without it"], rows: res.EXP.filter((e) => e.kind === "pm").flatMap((e) => e.per.flatMap((p) => p.events.map((ev) => [e.ck.ob.kpi, e.it.name, p.r.P.label, ev.site, ev.day, CN[ev.kind], ev.alarm, ev.cells, Number.isFinite(ev.hrs) ? Math.round(ev.hrs * 10) / 10 : "", Math.round((ev.s / 3600) * 10) / 10, Number.isFinite(ev.wo) ? Math.round(ev.wo * 1000) / 1000 : ""]))) },
      { name: "Weak segments", headers: ["Obligation", "Area", "Segment", "About km", "Samples", "Below the threshold", "Latitude", "Longitude"], rows: res.EXP.filter((e) => e.kind === "share" && e.seg).flatMap((e) => e.seg.segs.map((sg) => [e.ck.ob.kpi, e.it.name, sg.id, Math.round(sg.km * 100) / 100, sg.n, sg.f, Math.round(sg.lat * 1e6) / 1e6, Math.round(sg.lon * 1e6) / 1e6])) },
      { name: "Methods as read", headers: ["Method", "KPI", "Source", "Formula", "Metric", "Statistic", "Threshold", "Percentile", "Filter", "Min samples", "Combine", "Missing data", "Unit", "Reference"], rows: res.book.meths.map((m) => [m.id, m.kpi, m.src, m.fx, m.met, m.st, Number.isFinite(m.th) ? m.th : "", Number.isFinite(m.pc) ? m.pc : "", m.fl, Number.isFinite(m.mn) ? m.mn : "", m.cb, m.mi, m.un, m.rf]) },
    ], { title: `Compliance sheet · ${res.qLabel}` });
  }
  async function filingDoc(res, fmt) {
    const R = res.R, blocks = [{ callout: { tone: "amber", text: "Draft for review and signature by your regulatory team. It follows the order, wording and clause numbers of your obligations sheet; nothing is sent from this tool." } }, { h: "1. Summary" }, { table: { headers: ["Clause", "Obligation", "Area", "Obligation level", "Result"], rows: R.map((c) => [c.ob.clause || c.ob.id, c.ob.kpi, c.ob.area, c.M ? res.tgS(c.ob, c.M) : "–", c.status === "pass" ? "Met" : c.status === "breach" ? "Not met" : c.status === "risk" ? (Number.isFinite(c.ob.ms) && c.ob.ms > res.qTo && c.insts.some((it) => it.res.some((r) => !r.nc && !r.ok)) ? `Not yet due (from ${ldate(c.ob.ms)}) · short today` : "Met · at risk") : "Not computed"]) } }, { svg: checkSvg(res), caption: `Compliance per obligation · ${res.qLabel}` }, { h: "2. Results per obligation" }];
    R.forEach((c) => { blocks.push({ h: `${c.ob.clause || c.ob.id} · ${c.ob.kpi}`, level: 2 }, { kv: [["Obligation", `${c.ob.name}, ${c.ob.area}, ${c.ob.per === "month" ? "each month" : "the quarter"}, ${c.M ? res.tgS(c.ob, c.M) : c.ob.tg}${Number.isFinite(c.ob.ms) ? `, from ${ldate(c.ob.ms)}` : ""}`], ["Method", methodText(c)], ["Result", `${ST[c.status].l.toLowerCase()}: ${c.why}`]] }); if (c.insts && c.insts.length) blocks.push({ table: { headers: ["Area"].concat(c.ps.map((p) => p.label)), rows: c.insts.map((it) => [it.name].concat(it.res.map((r) => (r.nc ? "not computed" : `${res.fmtV(c, r.value)}${r.ok ? "" : " (outside)"}`)))) } }); });
    const sh = res.EXP; if (sh.length) { blocks.push({ h: "3. Shortfalls and plans" }); sh.forEach((e) => { if (e.kind === "pm") blocks.push({ h: `${e.ck.ob.kpi} · ${e.it.name}`, level: 2 }, { p: `${e.it.why}. ${e.per.map((p) => `${p.r.P.label}: ${TK.fmt(p.have / 3600, 1)} cell-hours unavailable against ${TK.fmt(p.allow / 3600, 1)} allowed; largest: ${p.events.slice(0, 3).map((ev) => `${ev.site} ${ev.day} (${CN[ev.kind]}, ${TK.fmt(ev.s / 3600, 1)} cell-hours)`).join(", ")}`).join(". ")}. The breach explanation with causes and the remedy plan is attached.` }); else if (e.kind === "share") blocks.push({ h: `${e.ck.ob.kpi} · ${e.it.name}`, level: 2 }, { p: `${e.it.why}.${e.seg && e.seg.close ? ` The rollout closes ${plural(e.seg.close.length, "weak road segment")}, about ${TK.fmt(TK.sum(e.seg.close.map((s) => s.km)), 1)} km, which lifts the district to ${TK.fmt(e.seg.after, 1)} % on the quarter's samples.` : ""}` }); if (e.kind === "share" && e.seg && e.seg.segs.length) blocks.push({ table: { headers: ["Segment", "About km", "Samples below", "Centre"], rows: e.seg.segs.slice(0, 8).map((sg) => [sg.id, TK.fmt(sg.km, 2), sg.f, `${sg.lat.toFixed(5)}, ${sg.lon.toFixed(5)}`]) } }); }); }
    blocks.push({ h: `${sh.length ? 4 : 3}. Data and method notes` }, { bullets: [`Period ${res.qLabel} on the licence calendar, ${zoneLabel()}; every timestamp converted to UTC first.`, `PM: ${res.pm ? `${res.pm.objs.length} cells, ${res.pm.counters.join(", ")}; ${res.pmZone}` : "none"}.`].concat(res.mz.map((m) => `${m.f}: ${TK.fmt(m.n)} samples, ${m.zone}.`), res.edge.length ? [`${plural(res.edge.length, "sample")} near the quarter edges: ${res.edgeIn} counted, ${res.edgeOut} left out by the licence calendar.`] : [], res.find.filter((f) => /cell-day/.test(f.t)).map((f) => `${f.t}: ${f.x}`)) });
    if (res.NC.length) blocks.push({ h: `${sh.length ? 5 : 4}. Not computed, for your regulatory team` }, { table: { headers: ["Clause", "Obligation", "Area", "What is missing"], rows: res.NC.map((x) => [x.ck.ob.clause, x.ck.ob.kpi, x.name, x.why]) } });
    return TK.makeDoc({ title: `Quarterly QoS report · ${res.qLabel}`, subtitle: "Draft filing · computed as the licence and the QoS rules define", meta: TK.reportMeta(TK.S.ctx), blocks }, fmt);
  }
  function remedies(res, e) {
    const evs = e.per.flatMap((p) => p.events.map((ev) => Object.assign({ month: p.r.P.label }, ev))), out = [];
    TK.groupBy(evs.filter((ev) => ev.kind === "power"), (ev) => ev.site).forEach((xs, site) => { const au = xs.map((x) => x.auto).filter(Number.isFinite), mo = xs.map((x) => x.causeHrs).filter(Number.isFinite); out.push({ what: `${site}: backup power`, why: `mains failed ${plural(xs.length, "time")} (${xs.map((x) => x.day).join(", ")})${au.length ? `; the battery held ${TK.fmt(Math.min(...au), 1)} to ${TK.fmt(Math.max(...au), 1)} h` : ""}${mo.length ? ` against mains outages of up to ${TK.fmt(Math.max(...mo), 1)} h` : ""}; ${TK.fmt(TK.sum(xs.map((x) => x.s)) / 3600, 1)} cell-hours lost`, act: `Extend backup autonomy or add a generator so the site rides through ${mo.length ? `${TK.fmt(Math.max(...mo), 1)} h` : "the longest mains outage seen"}`, owner: "Field operations · power" }); });
    TK.groupBy(evs.filter((ev) => ev.kind === "transmission"), (ev) => ev.site).forEach((xs, site) => out.push({ what: `${site}: transmission`, why: `link down ${plural(xs.length, "time")} (${xs.map((x) => `${x.day}, ${TK.fmt(x.hrs, 1)} h`).join("; ")}); ${TK.fmt(TK.sum(xs.map((x) => x.s)) / 3600, 1)} cell-hours lost`, act: "Second transmission path, or a shorter restoration time on this link", owner: "Transmission" }));
    TK.groupBy(evs.filter((ev) => ev.kind === "hardware"), (ev) => ev.site).forEach((xs, site) => out.push({ what: `${site}: hardware`, why: `${xs.map((x) => `${x.alarm} ${x.day}, ${TK.fmt(x.hrs, 1)} h down`).join("; ")}`, act: "Review spares holding and restoration time for this unit type", owner: "Field operations" }));
    evs.filter((ev) => ev.kind === "missing").forEach((ev) => out.push({ what: `${ev.site}: PM missing`, why: `${ev.day}: counted as unavailable as the rule requires`, act: "Recover the PM from the OSS if it exists, before filing; fix the collection gap", owner: "OSS team" }));
    evs.filter((ev) => ev.kind === "other").forEach((ev) => out.push({ what: `${ev.site}: cause not in the alarm history`, why: `${ev.day}, ${TK.fmt(ev.s / 3600, 1)} cell-hours`, act: "Check the fault records for this outage", owner: "NOC" }));
    return out;
  }
  async function breachDoc(res) {
    const qEnd = new Date(res.qTo + OFF()), next = `Q${Math.floor(qEnd.getUTCMonth() / 3) + 1} ${qEnd.getUTCFullYear()}`, blocks = [];
    const B = res.EXP.filter((e) => e.it.status === "breach" || e.it.status === "risk").sort((a, b) => RANK[b.it.status] - RANK[a.it.status]); let charted = false;
    if (!B.length) blocks.push({ callout: { tone: "green", text: `No breach and nothing at risk in ${res.qLabel}.` } });
    B.forEach((e) => {
      blocks.push({ h: `${e.it.status === "breach" ? "Breach" : "At risk"} · ${e.ck.ob.kpi} · ${e.it.name}` }, { kv: [["Obligation", `${e.ck.ob.clause} · ${e.ck.ob.name}, ${res.tgS(e.ck.ob, e.ck.M)}${Number.isFinite(e.ck.ob.ms) ? ` from ${ldate(e.ck.ob.ms)}` : ""}`], ["Measured as", methodText(e.ck)], ["Result", e.it.res.map((r) => `${r.P.label} ${r.nc ? "not computed" : res.fmtV(e.ck, r.value)}`).join(" · ")], ["Status", `${ST[e.it.status].l.toLowerCase()}: ${e.it.why}`]] });
      if (e.kind === "pm") {
        if (!charted) { charted = true; const bs = breachSvg(res); if (bs) blocks.push({ svg: bs, caption: "Unavailable time per month by cause, against the allowance" }); }
        e.per.forEach((p) => { blocks.push({ h: `Causes · ${p.r.P.label}`, level: 2 }, { p: `The obligation allows ${TK.fmt(p.allow / 3600, 1)} cell-hours unavailable; ${TK.fmt(p.have / 3600, 1)} were lost, ${TK.fmt(p.excess / 3600, 1)} over. ${p.fixes ? `Without ${p.fixes.map((ev) => `${ev.site} ${ev.day}`.trim()).join(" and ")} the month would have been inside the obligation.` : ""}` }, { table: { headers: ["Site", "Date", "Cause", "Cells", "Hours down", "Cell-hours", "Without it"], rows: p.events.slice(0, 10).map((ev) => [ev.site, ev.day || "–", ev.kind === "blips" || ev.kind === "missing" || ev.kind === "other" ? CN[ev.kind] : ev.alarm, ev.cells, Number.isFinite(ev.hrs) ? TK.fmt(ev.hrs, 1) : "–", TK.fmt(ev.s / 3600, 1), Number.isFinite(ev.wo) ? res.fmtV(e.ck, ev.wo) : "–"]) } }); if (p.loo) blocks.push({ table: { headers: ["Site", "Result without the site"], rows: p.loo.map((x) => [x.site, res.fmtV(e.ck, x.v)]) } }); });
        const rm = remedies(res, e); if (rm.length) blocks.push({ h: "Remedy plan", level: 2 }, { table: { headers: ["Where", "Evidence", "Action", "Owner (proposed)", "By"], rows: rm.map((x) => [x.what, x.why, x.act, x.owner, `end of ${next}`]) } });
      } else if (e.kind === "share" && e.seg) {
        const ab = areaBarsSvg(res); if (ab && !blocks.some((b) => b.caption === "Per district against the obligation")) blocks.push({ svg: ab, caption: "Per district against the obligation" });
        blocks.push({ p: `${TK.fmt(e.r.n)} samples, ${TK.fmt(e.r.n - Math.round((e.r.value * e.r.n) / 100))} below the threshold. ${e.seg.close ? `Closing ${e.seg.close.length === 1 ? "the first segment" : `the first ${e.seg.close.length} segments`} below (about ${TK.fmt(TK.sum(e.seg.close.map((s) => s.km)), 1)} km) lifts ${e.it.name} to ${TK.fmt(e.seg.after, 1)} %.` : "The weak segments alone do not close the gap."}${e.seg.scattered ? ` ${plural(e.seg.scattered, "sample")} below the threshold are scattered outside the segments.` : ""}` }, { table: { headers: ["Segment", "About km", "Samples", "Below", "Centre"], rows: e.seg.segs.slice(0, 10).map((sg) => [sg.id, TK.fmt(sg.km, 2), sg.n, sg.f, `${sg.lat.toFixed(5)}, ${sg.lon.toFixed(5)}`]) } }, { h: "Remedy plan", level: 2 }, { table: { headers: ["Where", "Action", "Owner (proposed)", "By"], rows: (e.seg.close || e.seg.segs.slice(0, 3)).map((sg) => [`${sg.id}, around ${sg.lat.toFixed(4)}, ${sg.lon.toFixed(4)}`, "New site or sector in the rollout, or a coverage change to serve this road segment", "Radio planning", Number.isFinite(e.ck.ob.ms) ? `before ${ldate(e.ck.ob.ms)}` : `end of ${next}`]) } });
      }
      blocks.push({ p: `Monitoring: the same check runs every month on the same method; the next result follows the close of each month.` });
    });
    return TK.makeDoc({ title: `Breach explanation · ${res.qLabel}`, subtitle: `${B.filter((e) => e.it.status === "breach").length} breach, ${B.filter((e) => e.it.status === "risk").length} at risk · causes and remedy plan`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }

  TK.tool({
    code: "MG-05", name: "Regulator QoS Pack", cat: "Management & Decisions", kit: "RAN · RF · Core Toolkit", value: "Checks a quarter of measurements against each quality obligation in your licence, calculated the way the regulator defines it, and drafts the filing.",
    intro: "Load your licence obligations and the regulator's measurement rules as two tables, typed in once with their clause numbers. Then add the PM of the quarter, the cell list and any drive or crowd tests. The alarm history is used to explain a breach.",
    /*who*/ who: "For regulatory affairs teams and the performance engineers who supply their figures.", /*end*/
    /*limits*/ limits: [
      "It works from your transcription of the licence. A target or rule typed in wrongly gives a wrong answer, so have the tables checked once by your legal team.",
      "It covers one calendar quarter at a time, in the time zone you choose.",
      "The filing is a draft for your regulatory team to read, correct and sign. It is not legal advice.",
      "The cause of a breach is matched from alarm names and times, and should be confirmed with operations before it goes into a letter.",
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const n = r.R.length, by = (s) => r.R.filter((c) => c.status === s), b = by("breach"), k = by("risk"), nc = by("nc"), ok = by("pass").length, where = (c, s) => c.insts.filter((i) => i.status === s).map((i) => i.name).join(" and ");
      return `${b.length ? `<b>${b[0].ob.kpi}</b> is in breach in ${where(b[0], "breach")} for ${r.qLabel}${b.length > 1 ? `, with ${b.length - 1} more ${b.length > 2 ? "obligations" : "obligation"} in breach` : ""}.` : `No obligation that could be computed is in breach for ${r.qLabel}.`} <b>${ok} of ${n}</b> obligations are met${k.length ? `, and ${k.length === 1 ? `${k[0].ob.kpi} is` : `${k.length} are`} at risk` : ""}.${nc.length ? ` ${nc.length === 1 ? `${nc[0].ob.kpi} was` : `${nc.length} were`} not computed because your files do not hold what the rule asks for.` : ""}`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { quarter: r.qLabel, edge_in: r.edgeIn, edge_out: r.edgeOut }; r.R.forEach((c) => { f[`${c.ob.id} status`] = c.status; f[`${c.ob.id} areas`] = c.insts.map((i) => `${i.name}=${i.status}`).sort().join(", "); c.insts.forEach((i) => i.res.forEach((x) => { if (!x.nc) f[`${c.ob.id} ${i.name} ${x.P.key}`] = x.value; })); });
      r.EXP.filter((x) => x.per && x.it.status === "breach").forEach((e) => e.per.forEach((p) => { if (!p.events || p.r.ok) return; f[`${e.it.name} hours lost ${p.r.P.key}`] = p.have / 3600; f[`${e.it.name} hours allowed ${p.r.P.key}`] = p.allow / 3600; })); return f;
    }, /*end*/
    seeHint: "Every obligation met, at risk or breached, per area and period, with what moved it",
    tz: 120,
    inputs: [
      { id: "lic", name: "Licence obligations", get: "Your licence and its annexes, transcribed once", fmt: "XLSX or CSV · one row per obligation with its clause · the PDF can sit beside it as the reference", accept: ".xlsx,.csv,.txt,.pdf" },
      { id: "rules", name: "Regulator QoS rules", get: "Regulator decisions or guidelines, transcribed once", fmt: "XLSX or CSV · method, source, formula or metric, statistic, filter, minimum samples, reference", accept: ".xlsx,.csv,.txt,.pdf" },
      { id: "pm", name: "PM for the period", get: "OSS PM exports · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV · per cell, daily or finer", accept: ".xml,.csv,.zip,.gz,.xlsx,.txt" },
      { id: "cells", name: "Cell list with areas", get: "CM export or your planning tool", fmt: "CSV · cell, site, region, district, area type, latitude, longitude", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "meas", name: "Drive, crowd or probe results", get: "Drive tools, crowd data, probes", fmt: "CSV with time, latitude, longitude and values · areas in a column or a KML", accept: ".csv,.kml,.xlsx,.txt", optional: true },
      { id: "alarms", name: "Alarm history", get: "OSS fault export for the period", fmt: "CSV · raised, cleared, site, object, alarm · used to explain any breach", accept: ".csv,.xlsx,.txt", optional: true },
    ],
    steps: ["Integrity check", "Obligations as checks", "Time to UTC", "Computed as defined", "Compared per area", "Unsupported methods flagged"],
    miss: "If the files cannot support a method, for example because a column is absent, the obligation is marked not computed and the missing item is named.",
    sample, run, render,
    deliver: [
      { name: "Compliance_Sheet", fmt: ["xlsx"], desc: "Every obligation with its method, area, period and result.", make: async (res) => complianceXlsx(res) },
      { name: "Draft_QoS_Filing", fmt: ["docx", "pdf"], desc: "A draft filing in the order of your obligations, for your team to correct.", make: async (res, f) => filingDoc(res, f) },
      { name: "Breach_Explanation", fmt: ["pdf"], desc: "The causes behind each breach or risk, with a proposed remedy plan.", make: async (res) => breachDoc(res) },
    ],
    money: { terms: [{ id: "a", label: "Penalties avoided" }, { id: "b", label: "Reporting days saved per filing" }, { id: "c", label: "Filings a year", auto: () => 4 }, { id: "d", label: "Day rate" }], ops: ["+", "×", "×"], expr: "a+b*c*d", result: "Value per year", note: "Penalties and rates are yours. Four filings a year are filled in because the pack covers one quarter." },
    tech: [
      "The quarterly filing, when each obligation has its own formula, area and minimum number of samples.",
      "An early warning before the quarter closes, for an area that is still inside its limit but moving out of it.",
      "Answering a letter about a breach, with the outages behind it and what the month would have been without each one.",
      "Checking which road segments have to be fixed before a coverage deadline.",
    ],
  });
})();
