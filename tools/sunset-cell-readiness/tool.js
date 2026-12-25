
/* OM-05 Sunset Readiness */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  const H = 3600000, DAY = 86400000;
  const ST = {
    w1: { t: "Wave 1", c: "var(--green)", x: "#0B7F4B", p: "green", o: 1, g: "wave" },
    w2: { t: "Wave 2", c: "var(--purple)", x: "#027172", p: "purple", o: 2, g: "wave" },
    w3: { t: "Wave 3", c: "var(--blue)", x: "#0B7EAC", p: "navy", o: 3, g: "wave" },
    m2m: { t: "Risk: machines", s: "machines", c: "var(--red)", x: "#C8322C", p: "red", o: 4, g: "risk" },
    users: { t: "Risk: users", s: "users", c: "var(--red)", x: "#C8322C", p: "red", o: 5, g: "risk" },
    unk: { t: "Risk: unknown devices", s: "unknown devices", c: "var(--red)", x: "#C8322C", p: "red", o: 6, g: "risk" },
    cov: { t: "Hold: 4G coverage", s: "4G coverage", c: "var(--amber)", x: "#B0890A", p: "amber", o: 7, g: "hold" },
    volte: { t: "Hold: VoLTE", s: "VoLTE", c: "var(--amber)", x: "#B0890A", p: "amber", o: 8, g: "hold" },
    nocov: { t: "Off the list: no coverage data", s: "no coverage data", c: "var(--muted)", x: "#5B6573", p: "gray", o: 9, g: "off" },
    nopm: { t: "Off the list: no traffic data", s: "no traffic data", c: "var(--muted)", x: "#5B6573", p: "gray", o: 10, g: "off" },
  };
  const TAG = { w1: "Wave 1", w2: "Wave 2", w3: "Wave 3", m2m: "Risk: machines", users: "Risk: users", unk: "Risk: unknown", cov: "Hold: coverage", volte: "Hold: VoLTE", nocov: "Off: no coverage data", nopm: "Off: no traffic data" };
  const halo = (svg) => svg.replace(/<text /g, '<text paint-order="stroke" stroke="var(--mapbg)" stroke-width="3" stroke-linejoin="round" ');
  const LBL = { w1: "wave 1", w2: "wave 2", w3: "indoor", m2m: "machines", users: "users", unk: "unknown devices", cov: "4G gap", volte: "VoLTE off", nocov: "no data", nopm: "no PM" };
  const KEYS = ["legacy", "novolte", "fwt", "machine", "unknown"];
  const CLS = { ok: "can move", legacy: "phones without 4G", novolte: "4G phones without VoLTE", fwt: "fixed wireless terminals", machine: "machines", unknown: "type code not in your list" };
  const CLC = { legacy: "var(--red)", novolte: "var(--amber)", fwt: "var(--navy)", machine: "var(--purple)", unknown: "var(--muted)" };
  const MHZ = { "2G": 0.2, "3G": 5 };   // carrier spacing: TS 45.005 clause 2 (200 kHz), TS 25.101 clause 5.4 (5 MHz nominal)
  const UB = { 1: "UMTS 2100", 2: "UMTS 1900", 4: "UMTS 1700/2100", 5: "UMTS 850", 8: "UMTS 900" };
  const yn = (v) => { const s = String(v === undefined || v === null ? "" : v).trim(); return /^(y|yes|true|1|on|enabled?|active|supported|capable)$/i.test(s) ? true : /^(n|no|false|0|off|disabled?|inactive|not supported|none)$/i.test(s) ? false : null; };
  const techTxt = (s) => { const t = " " + String(s || "").toLowerCase().replace(/[_\-.,=/;:()]+/g, " ") + " "; if (/ (2g|bts|dcs) |gsm|geran/.test(t)) return "2G"; if (/ (3g|nodeb|hspa) |[^e]utran|umts|wcdma/.test(t)) return "3G"; return ""; };
  const gsmBand = (a) => ((a >= 0 && a <= 124) || (a >= 975 && a <= 1023) ? "GSM 900" : a >= 128 && a <= 251 ? "GSM 850" : a >= 512 && a <= 810 ? "DCS 1800 or PCS 1900" : a > 810 && a <= 885 ? "DCS 1800" : "");
  const bandOf = (tech, txt, chans) => {
    const t = String(txt || "").trim();
    if (t) {
      if (tech === "2G") { if (/900/.test(t)) return "GSM 900"; if (/1800|dcs/i.test(t)) return "DCS 1800"; if (/850/.test(t)) return "GSM 850"; if (/1900|pcs/i.test(t)) return "PCS 1900"; }
      if (tech === "3G") { const m = /(?:^|[^a-z])(?:band|b)\s*(\d{1,2})(?!\d)/i.exec(t); if (m && UB[m[1]]) return UB[m[1]]; if (/2100/.test(t)) return "UMTS 2100"; if (/900/.test(t)) return "UMTS 900"; if (/850/.test(t)) return "UMTS 850"; if (/1900/.test(t)) return "UMTS 1900"; }
      return t;
    }
    const c = (chans || []).find(Number.isFinite); if (!Number.isFinite(c)) return "";
    if (tech === "2G") return gsmBand(c);
    if (tech === "3G") { const b = TK.cfg.bandsOfT(c, "UMTS"); return b.length ? UB[b[0]] || `UMTS band ${b[0]}` : ""; }
    return "";
  };
  const parseCtr = (s) => { const out = {}; String(s || "").split(/[;\n]+/).forEach((p) => { const m = /^\s*(voice|data)\s*[:=]\s*([^()]+?)\s*(?:\(([^)]*)\))?\s*$/i.exec(p); if (m) out[m[1].toLowerCase()] = { name: m[2].trim(), unit: (m[3] || "").trim() }; }); return out; };
  const vUnitOf = (u, n) => (/erl/i.test(u) ? "Erl" : /^(s|sec|secs|seconds?)$/i.test(u) ? "s" : /^min/i.test(u) ? "min" : /erl/i.test(n) ? "Erl" : /(^|[_\s])(s|sec|secs|seconds)$/i.test(n) || /seconds/i.test(n) ? "s" : /(^|[_\s])min(utes?)?($|[_\s])/i.test(n) ? "min" : "");
  const dUnitOf = (u, n) => { const x = u || n; return /gb|gbyte|gigabyte/i.test(x) ? "GB" : /mb|mbyte|megabyte/i.test(x) ? "MB" : /kb|kbyte|kilobyte/i.test(x) ? "kB" : /byte|octet/i.test(x) ? "B" : ""; };
  const MBK = { GB: 1000, MB: 1, kB: 0.001, B: 1e-6 };
  const cap = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1);
  const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : "");
  const r0 = (v) => (Number.isFinite(v) ? Math.round(v) : "");
  const classify = (d, keep) => {
    if (!d || !d.known) return "unknown";
    const k = keep ? d[keep] : false, voice = (d.l && d.volte) || k, data = d.l || k;
    if (d.type === "machine") return data ? "ok" : "machine";
    if (d.type === "fwt") return voice && data ? "ok" : "fwt";
    return voice ? "ok" : d.l ? "novolte" : "legacy";
  };

  /* ---------- sample: 20 sites, 60 2G and 36 3G cells, four weeks of hourly PM, a 125 m 4G prediction, a week of registrations; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(505), tz = 2 * H, p2 = (n) => String(n).padStart(2, "0");
    const P = TK.geo.proj(-1.952, 30.061);
    const IDS = ["03", "05", "07", "09", "11", "12", "14", "16", "18", "20", "22", "24", "26", "28", "30", "31", "33", "35", "37", "39"];
    const BASE = { "09": 12, "11": 4, "14": 50, "22": 10, "24": 10, "30": 17 };
    const U3G = ["03", "05", "07", "11", "12", "14", "18", "22", "24", "28", "31", "35"], U900 = ["03", "05", "07"];
    const sites = IDS.map((id, k) => { const col = k % 5, row = Math.floor(k / 5); const [la, lo] = P.ll((col - 2) * 1600 + rnd.norm(0, 150), (1.5 - row) * 1500 + rnd.norm(0, 150)); const lat = Math.round(la * 1e6) / 1e6, lon = Math.round(lo * 1e6) / 1e6; const [x, y] = P.xy(lat, lon); return { id, k, lat, lon, x, y, cl: row === 0 ? "North" : row === 3 ? "South" : "Central", rot: Math.round(rnd.norm(0, 10)), base: BASE[id] || 20 + ((Number(id) * 7) % 60) }; });
    const cells = [];
    sites.forEach((s) => [0, 1, 2].forEach((k) => cells.push({ name: `G-${s.id}${p2(s.base + k)}`, tech: "2G", s, k })));
    sites.filter((s) => U3G.includes(s.id)).forEach((s) => [0, 1, 2].forEach((k) => cells.push({ name: `U-${s.id}0${k + 1}`, tech: "3G", s, k })));
    cells.forEach((c) => { c.az = (c.k * 120 + c.s.rot + 360) % 360; c.bh = c.tech === "2G" ? (rnd() < 0.6 ? 0.3 + rnd() * 1.05 : 1.65 + rnd() * 1.15) : rnd() < 0.7 ? 0.25 + rnd() * 1.05 : 1.65 + rnd() * 0.9; c.r = 0.008 + rnd() * 0.022; c.peak = c.tech === "2G" ? 3 + rnd() * 15 : 120 + rnd() * 600; });
    const C = (n) => cells.find((c) => c.name === n);
    [["G-1104", 0.6, 0.02], ["G-2210", 1.1, 0.015], ["G-3017", 2.4, 0.002], ["G-1450", 4.2, 0], ["G-0912", 3.0, 0.004]].forEach(([n, v, r]) => { const c = C(n); c.bh = v; c.r = r; });
    cells.filter((c) => c.tech === "2G" && ((c.s.id === "18" && c.k === 1) || (c.s.id === "28" && c.k === 0))).forEach((c, i) => (c.bh = [3.4, 3.7][i]));
    // PM: hourly voice in Erlang and data in MB, local time, four weeks to Saturday 10 Oct; two cells with holes
    const D0 = Date.UTC(2026, 8, 13) - tz, NH = 28 * 24;
    const load = (h) => 0.07 + 0.93 * Math.exp(-(((h - 19.2) / 3.1) ** 2)) + 0.42 * Math.exp(-(((h - 12.5) / 2.3) ** 2));
    let lmax = 0; for (let x = 0; x < 24; x += 0.25) lmax = Math.max(lmax, load(x));
    const gapC = cells.find((c) => c.tech === "2G" && c.s.id === "35" && c.k === 1).name;
    const GAP = { [gapC]: [Date.UTC(2026, 9, 2, 6) - tz, Date.UTC(2026, 9, 2, 20) - tz], "U-2402": [Date.UTC(2026, 8, 20) - tz, Date.UTC(2026, 8, 23) - tz] };
    const lt = (t) => { const d = new Date(t + tz); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:00`; };
    const g2 = ["start_time,cell,voice_traffic_erl,data_volume_mb"], g3 = [g2[0]];
    for (let h = 0; h < NH; h++) {
      const t = D0 + h * H, d = new Date(t + tz), hl = d.getUTCHours(), wd = d.getUTCDay(), we = wd === 0 || wd === 6 ? 0.9 : 1, back = Math.floor((NH - 1 - h) / 168), L = load(hl + 0.5) / lmax, ts = lt(t);
      for (const c of cells) {
        const g = GAP[c.name]; if (g && t >= g[0] && t < g[1]) continue;
        const f = Math.pow(1 + c.r, back) * we * (1 + 0.1 * rnd.norm(0, 1));
        (c.tech === "2G" ? g2 : g3).push(`${ts},${c.name},${Math.max(0, (c.bh / 1.04) * L * f).toFixed(3)},${Math.max(0, c.peak * L * f * (0.9 + 0.2 * rnd())).toFixed(1)}`);
      }
    }
    // 4G prediction: best 2G, 3G and 4G server per 125 m bin, outdoor and indoor RSRP, VoLTE on the 4G server
    const bear = (dx, dy) => ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360, dAz = (a, b) => { const q = Math.abs((((a - b) % 360) + 360) % 360); return q > 180 ? 360 - q : q; };
    const sec = (s, x, y) => { const b = bear(x - s.x, y - s.y); let k = 0, ph = 999; [0, 1, 2].forEach((i) => { const q = dAz(b, (i * 120 + s.rot + 360) % 360); if (q < ph) { ph = q; k = i; } }); return { k, ph }; };
    const near = (list, x, y) => { let s0 = null, d0 = Infinity; list.forEach((s) => { const q = Math.hypot(x - s.x, y - s.y); if (q < d0) { d0 = q; s0 = s; } }); return { s: s0, d: d0 }; };
    const s3 = sites.filter((s) => U3G.includes(s.id)), s4 = sites.filter((s) => s.id !== "26");
    const xs = sites.map((s) => s.x), ys = sites.map((s) => s.y), B = 125;
    const grid = ["lat,lon,gsm_best_server,umts_best_server,lte_best_server,rsrp_outdoor_dbm,rsrp_indoor_dbm,volte"];
    for (let y = Math.min(...ys) - 650 + B / 2; y < Math.max(...ys) + 650; y += B) for (let x = Math.min(...xs) - 650 + B / 2; x < Math.max(...xs) + 650; x += B) {
      const g = near(sites, x, y); if (g.s.id === "37" || g.s.id === "39") continue;      // the prediction run stops short of the south-east
      const gName = `G-${g.s.id}${p2(g.s.base + sec(g.s, x, y).k)}`;
      const u = near(s3, x, y), uName = u.d < 1500 ? `U-${u.s.id}0${sec(u.s, x, y).k + 1}` : "";
      let best = -999, bs = null, bk = 0;
      s4.forEach((s) => { const q = sec(s, x, y), v = -78 - 32 * Math.log10(Math.max(0.03, Math.hypot(x - s.x, y - s.y) / 1000)) - Math.min(20, 12 * (q.ph / 65) ** 2); if (v > best) { best = v; bs = s; bk = q.k; } });
      const out = best + rnd.norm(0, 2) - (g.s.id === "26" ? 28 : 0), pen = gName === "G-0912" ? 31 : 12 + rnd.norm(0, 1);
      const [la, lo] = P.ll(x, y);
      grid.push(`${la.toFixed(6)},${lo.toFixed(6)},${gName},${uName},L-${bs.id}${bk + 1},${out.toFixed(1)},${(out - pen).toFixed(1)},${bs.id === "33" && bk > 0 ? "no" : "yes"}`);
    }
    // registrations on the legacy layers over seven days: identities in clear here, masked on read
    const LAC = { North: 1101, Central: 1102, South: 1103 }, LAC3 = { North: 2101, Central: 2102, South: 2103 };
    const ciOf = (c) => (c.tech === "2G" ? Number(c.name.slice(2)) : 30000 + Number(c.s.id) * 10 + c.k + 1), lacOf = (c) => (c.tech === "2G" ? LAC : LAC3)[c.s.cl];
    const W0 = Date.UTC(2026, 9, 4) - tz, iso = (t) => { const d = new Date(t + tz); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}+02:00`; };
    const EV = { "2G": ["location update", "call", "sms", "attach"], "3G": ["location update", "call", "attach", "routing area update"] };
    const MOVE = [["35123456", 0.33], ["35987654", 0.25], ["35670012", 0.18], ["86990011", 0.13], ["35881100", 0.08], ["35440088", 0.03]], STRAND = ["35411234", "86123456", "35220011", "35220022", "35440077"];
    const pickT = () => { let r = rnd(); for (const [t, p] of MOVE) { if (r < p) return t; r -= p; } return MOVE[0][0]; };
    const rec = ["event_time,imsi,imei,msisdn,rat,lac,ci,event,apn"]; let seq = 0;
    const dev = (c, tac, o) => {
      o = o || {}; const i = seq++;
      const imsi = o.pre ? `${o.pre}${String(1000000 + i).slice(-7)}` : `00101${2100000000 + i * 97}`, imei = `${tac}${String(100000 + ((i * 7919) % 899999))}${i % 10}`, ms = `+1555010${String(i % 10000).padStart(4, "0")}`;
      const other = !o.pre && !o.stay && rnd() < 0.18 ? cells.filter((x) => x.s === c.s && x.tech === c.tech && x !== c)[Math.floor(rnd() * 2)] : null;
      const n0 = o.n || 1 + Math.floor(rnd() * 3), n = other ? Math.max(2, n0) : n0;
      for (let e = 0; e < n; e++) { const cc = other && e === n - 1 ? other : c; rec.push(`${iso(W0 + Math.floor(rnd() * 7 * DAY))},${imsi},${imei},${ms},${cc.tech === "2G" ? "GERAN" : "UTRAN"},${lacOf(cc)},${ciOf(cc)},${o.ev || EV[cc.tech][Math.floor(rnd() * 4)]},${o.apn || (rnd() < 0.3 ? "internet" : "")}`); }
    };
    cells.forEach((c) => { const nd = Math.round(c.tech === "2G" ? 10 + 30 * c.bh : 8 + 16 * c.bh + c.peak / 60); for (let i = 0; i < nd; i++) dev(c, pickT()); const ns = [0, 1, 1, 2, 2, 3, 4][Math.floor(rnd() * 7)]; for (let i = 0; i < ns; i++) dev(c, STRAND[Math.floor(rnd() * STRAND.length)], { stay: true }); });
    const add = (n, k, tac, o) => { for (let i = 0; i < k; i++) dev(C(n), tac, Object.assign({ stay: true }, o)); };
    add("G-1450", 58, "35220011"); add("G-1450", 9, "35411234"); add("U-1401", 7, "35220022");
    add("G-3017", 38, "35330044", { pre: "00101900", apn: "pos.sample", n: 14, ev: "location update" });
    add("G-3018", 9, "35330055", { pre: "00101920", apn: "meter.sample", n: 7, ev: "location update" });
    ["86000077", "86000077", "86000077", "86000077", "35771234", "35771234", "35771234"].forEach((t) => add("G-2411", 1, t));
    cells.filter((c) => c.tech === "2G" && !/^G-(1450|3017|3018|2411)$/.test(c.name)).filter((c, i) => i % 11 === 3).forEach((c) => add(c.name, 1, "35999901"));
    cells.filter((c) => c.tech === "2G" && ["05", "16", "20", "28", "31", "35"].includes(c.s.id) && c.k === 2).forEach((c) => add(c.name, 3 + Math.floor(rnd() * 2), "35330066", { pre: "00101910", apn: "alarm.sample", n: 7, ev: "location update" }));
    const devList = [["35123456", "Sample", "Phone A1", "smartphone", "2G/3G/4G/5G", "yes"], ["35987654", "Sample", "Phone A2", "smartphone", "2G/3G/4G", "yes"], ["35670012", "Sample", "Phone B1", "smartphone", "2G/3G/4G", "yes"], ["86990011", "Sample", "Phone D1", "smartphone", "2G/3G/4G", "yes"], ["35881100", "Sample", "Feature F4", "feature phone", "2G/3G/4G", "yes"], ["35440088", "Sample", "Desk phone R4", "fixed wireless terminal", "3G/4G", "yes"], ["35411234", "Sample", "Phone C3", "smartphone", "2G/3G/4G", "no"], ["86123456", "Sample", "Phone D2", "smartphone", "2G/3G/4G", "no"], ["35220011", "Sample", "Feature F1", "feature phone", "2G", "no"], ["35220022", "Sample", "Feature F2", "feature phone", "2G/3G", "no"], ["35440077", "Sample", "Desk phone R3", "fixed wireless terminal", "2G/3G", "no"], ["35330044", "Sample", "Module M2 (payment terminal)", "module", "2G", "no"], ["35330055", "Sample", "Module M3 (meter)", "module", "2G/3G", "no"], ["35330066", "Sample", "Module M5", "module", "2G/4G LTE-M", "no"]];
    const cust = TK.xlsx.write([{ name: "M2M customers", headers: ["customer", "service", "imsi_prefix", "apn", "devices_contracted", "account_team", "migration_status"], rows: [["Customer A (sample)", "payment terminals", "00101900", "pos.sample", 412, "Enterprise team East", "No plan yet"], ["Customer B (sample)", "alarm panels", "00101910", "alarm.sample", 1250, "Enterprise team Central", "Moving to LTE-M modules, 70 % done"], ["Customer C (sample)", "smart meters", "00101920", "meter.sample", 3400, "IoT team", "4G module tender open"]] }], { title: "Machine customers (illustrative)" });
    const cl = ["cell,site,technology,band,channels,trx,lac,ci,lat,lon,azimuth,cluster"];
    cells.forEach((c) => { let ch; if (c.tech === "2G") { const i = IDS.indexOf(c.s.id); ch = [((i * 3 + c.k) % 14) + 1, ((i * 5 + c.k * 3) % 26) + 15]; if (c.bh > 2) ch.push(((i * 5 + c.k * 3 + 9) % 26) + 15); } else ch = [U900.includes(c.s.id) ? 3011 : 10612]; cl.push(`${c.name},S${c.s.id},${c.tech === "2G" ? "GSM" : "UMTS"},${c.tech === "2G" ? "GSM 900" : U900.includes(c.s.id) ? "UMTS 900" : "UMTS 2100"},${ch.join(";")},${ch.length},${lacOf(c)},${ciOf(c)},${c.s.lat},${c.s.lon},${c.az},${c.s.cl}`); });
    return {
      pm: [{ name: "pm_2g_hourly_4w.csv", data: g2.join("\r\n") }, { name: "pm_3g_hourly_4w.csv", data: g3.join("\r\n") }],
      cov: [{ name: "volte_coverage_prediction_125m.csv", data: grid.join("\r\n") }],
      rec: [{ name: "legacy_registrations_7d.csv", data: rec.join("\r\n") }],
      dev: [{ name: "device_capability_tac.csv", data: "# device capability list (illustrative) from your device database or a GSMA TAC database extract\r\n" + TK.csv.stringify(["tac", "brand", "model", "device_type", "technologies", "volte"], devList) }],
      cust: [{ name: "m2m_customers.xlsx", data: cust }],
      cells: [{ name: "legacy_cell_list.csv", data: cl.join("\r\n") }],
    };
  }

  /* ---------- readers ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  async function readCells(ctx, files) {
    const list = [], tech = new Map(), lteVolte = new Map(), names = [];
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const I = (re) => tb.idx(re);
      const c = { cell: I([/^(cell|cell[ _]?name|cellname|name)$/i, /cell[ _]?name/i]), site: I([/^(site|site[ _]?(id|name)|bts|nodeb|node)$/i, /site/i]), tech: I([/^(tech|technology|rat|system|layer)$/i]), band: I([/^(band|freq(uency)?[ _]?band)$/i, /band/i]), ch: I([/^(channels?|arfcns?|uarfcns?|bcch|frequenc(y|ies)|freq[ _]?list)$/i, /arfcn|channel/i]), lac: I([/^(lac|lai|location[ _]?area([ _]?code)?)$/i]), ci: I([/^(ci|cell[ _]?id|sac|cid|service[ _]?area([ _]?code)?)$/i]), lat: I([/^(lat|latitude)$/i, /lat/i]), lon: I([/^(lon|lng|long|longitude)$/i, /lon/i]), az: I([/^(azimuth|az|bearing|direction)$/i, /azimuth/i]), cl: I([/^(cluster|area|region|zone|market)$/i, /cluster/i]), vo: I([/volte/i]) };
      if (c.cell < 0) continue; names.push(f.name);
      tb.rows.forEach((r) => {
        const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); const name = g(c.cell); if (!name) return;
        const t0 = g(c.tech), t = /lte|4g|e-?utra/i.test(t0) ? "4G" : /(^|[^a-z])nr([^a-z]|$)|5g/i.test(t0) ? "5G" : techTxt(t0);
        if (t === "4G") { const v = yn(g(c.vo)); if (v !== null) lteVolte.set(name.toUpperCase(), v); return; }
        if (t === "5G") return;
        const chans = g(c.ch).split(/[;,|\s]+/).map((x) => TK.num(x)).filter(Number.isFinite);
        const x = { name, site: g(c.site), tech: t, chans, lac: TK.num(g(c.lac)), ci: TK.num(g(c.ci)), lat: TK.num(g(c.lat)), lon: TK.num(g(c.lon)), az: TK.num(g(c.az)), cluster: g(c.cl) };
        x.band = bandOf(t, g(c.band), chans); list.push(x); if (t) tech.set(name.toUpperCase(), t);
      });
    }
    return { list, tech, lteVolte, names, by: new Map(list.map((x) => [x.name.toUpperCase(), x])) };
  }
  async function readPm(ctx, files, want, cellTech) {
    const per = new Map(), info = { files: [], notes: [], vals: 0, assumed: [] };
    for (const f of files || []) {
      const ds = await TK.kpi.load(ctx, [f]); if (!ds.rows.length) { info.notes.push(`${f.name}: no PM rows read`); continue; }
      const find = (w, res, not) => { if (w && w.name) { const x = ds.counters.find((c) => c.toLowerCase() === w.name.toLowerCase()); if (x) return x; } for (const re of res) { const x = ds.counters.find((c) => re.test(c) && c !== not); if (x) return x; } return ""; };
      const vc = find(want.voice, [/erl/i, /(voice|speech|cs|tch)[^a-z]*(traffic|usage|time|sec|min)/i, /traffic/i]);
      if (!vc) { info.notes.push(`${f.name}: no voice traffic counter among ${ds.counters.slice(0, 6).join(", ")}`); continue; }
      const dc = find(want.data, [/(^|[_\s])(mb|mbyte|kb|kbyte|gb|gbyte|bytes?|octets?)($|[_\s])/i, /volume/i], vc);
      let vu = vUnitOf(want.voice && want.voice.name.toLowerCase() === vc.toLowerCase() ? want.voice.unit : "", vc); if (!vu) ctx.fail(`The unit of the voice counter ${vc} is not known, and the waves depend on it.`, [{ what: "Counters used", how: `Write the unit behind the name in that setting, for example voice: ${vc} (Erl), (s) or (min).` }]);
      let du = dc ? dUnitOf(want.data && want.data.name.toLowerCase() === dc.toLowerCase() ? want.data.unit : "", dc) : ""; if (dc && !du) ctx.fail(`The unit of the data counter ${dc} is not known.`, [{ what: "Counters used", how: `Write the unit behind the name in that setting, for example data: ${dc} (MB).` }]);
      const ft = techTxt(f.name);
      info.files.push({ name: f.name, voice: vc, vu, data: dc, du, step: ds.step, from: ds.from, to: ds.to, cells: ds.objs.length, tech: ft });
      for (const r of ds.rows) {
        const isV = r.counter === vc, isD = dc && r.counter === dc; if ((!isV && !isD) || !Number.isFinite(r.value) || !Number.isFinite(r.t)) continue;
        let e = per.get(r.obj);
        if (!e) { e = { cell: r.obj, tech: "", techSrc: "", hours: new Map() }; per.set(r.obj, e); const ct = cellTech.get(String(r.obj).toUpperCase()), xt = r.extra ? techTxt(Object.values(r.extra).join(" ")) : "", lt = r.ldn && r.ldn !== r.obj ? techTxt(r.ldn) : ""; e.tech = ct || xt || lt || ft; e.techSrc = ct ? "cell list" : xt ? "PM column" : lt ? "object class" : ft ? "file name" : ""; }
        const hT = Math.floor(r.t / H) * H; let hv = e.hours.get(hT); if (!hv) { hv = { v: 0, d: 0, nv: 0 }; e.hours.set(hT, hv); }
        if (isV) { hv.v += vu === "Erl" ? r.value * (r.dur || ds.step) : vu === "min" ? r.value * 60 : r.value; hv.nv++; } else hv.d += r.value * MBK[du];
        info.vals++;
      }
    }
    return { per, info };
  }
  function traffic(per) {
    const off = TK.time.defaultOffset * 60000, dayOf = (t) => Math.floor((t + off) / DAY);
    let dMin = Infinity, dMax = -Infinity; per.forEach((e) => e.hours.forEach((hv, t) => { const d = dayOf(t); if (d < dMin) dMin = d; if (d > dMax) dMax = d; }));
    const nDays = Number.isFinite(dMin) ? dMax - dMin + 1 : 0, stats = new Map(), net = { "2G": new Map(), "3G": new Map() };
    per.forEach((e) => {
      const days = new Map();
      e.hours.forEach((hv, t) => { if (!hv.nv) return; const d = dayOf(t); let x = days.get(d); if (!x) { x = { max: -1, h: 0, n: 0, data: 0 }; days.set(d, x); } const erl = hv.v / 3600; x.n++; x.data += hv.d; if (erl > x.max) { x.max = erl; x.h = new Date(t + off).getUTCHours(); } if (net[e.tech]) net[e.tech].set(t, (net[e.tech].get(t) || 0) + erl); });
      const full = (d) => { const x = days.get(d); return x && x.n >= 20 ? x : null; };
      const recent = TK.range(7).map((i) => full(dMax - i)).filter(Boolean);
      const wk = [3, 2, 1, 0].map((w) => { const xs = TK.range(7).map((i) => full(dMax - 7 * w - i)).filter(Boolean); return xs.length >= 3 ? TK.mean(xs.map((x) => x.max)) : NaN; });
      const pts = wk.map((v, i) => [i, v]).filter((p) => Number.isFinite(p[1]));
      let trend = NaN; if (pts.length >= 3) { const mx = TK.mean(pts.map((p) => p[0])), my = TK.mean(pts.map((p) => p[1])); const sl = TK.sum(pts.map((p) => (p[0] - mx) * (p[1] - my))) / TK.sum(pts.map((p) => (p[0] - mx) ** 2)); trend = my > 0 ? (100 * sl) / my : NaN; }
      const hc = {}; recent.forEach((x) => (hc[x.h] = (hc[x.h] || 0) + 1)); const bhH = Object.keys(hc).sort((a, b) => hc[b] - hc[a])[0];
      const hrs = TK.sum(Array.from(days.values()).map((x) => x.n));
      stats.set(e.cell, { bh: recent.length >= 3 ? TK.mean(recent.map((x) => x.max)) : NaN, dataDay: recent.length >= 3 ? TK.mean(recent.map((x) => x.data)) : NaN, recent: recent.length, wk, trend, compl: nDays ? hrs / (nDays * 24) : 0, hours: hrs, bhHour: bhH === undefined ? NaN : Number(bhH) });
    });
    const netDays = {}; Object.entries(net).forEach(([k, m]) => { if (!m.size) return; const dd = new Map(); m.forEach((v, t) => { const d = dayOf(t); dd.set(d, Math.max(dd.get(d) || 0, v)); }); netDays[k] = TK.range(nDays).map((i) => (dd.has(dMin + i) ? dd.get(dMin + i) : NaN)); });
    return { stats, dMin, dMax, nDays, netDays };
  }
  async function readCov(ctx, files, thr, lteVolte) {
    const cell = new Map(), bins = [], info = { files: [], form: "", noVolte: false, noIndoor: false };
    const get = (name, form) => { const k = String(name).trim(); let e = cell.get(k.toUpperCase()); if (!e) { e = { name: k, form, n: 0, out: 0, in: 0, inKnown: 0, weak: 0, vNo: 0, vUnk: 0, lteNo: new Map(), la: 0, lo: 0, pOut: NaN, pIn: NaN, volte: null, vImplied: false }; cell.set(k.toUpperCase(), e); } return e; };
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const Hd = tb.headers.map((h) => String(h)), fi = (fn) => Hd.findIndex(fn);
      const la = tb.idx([/^(lat|latitude)$/i, /lat/i]), lo = tb.idx([/^(lon|lng|long|longitude)$/i, /lon/i]);
      const srv = Hd.map((h, i) => ({ i, t: /(^|[^e])utran|umts|wcdma|3g/i.test(h) ? "3G" : /gsm|geran|2g|bcch/i.test(h) ? "2G" : /legacy/i.test(h) ? "?" : "" })).filter((x) => x.t && /cell|server|serving|best/i.test(Hd[x.i]));
      const lte = fi((h) => /lte|4g|eutran/i.test(h) && /cell|server|serving|best/i.test(h));
      const ro = fi((h) => /rsrp|level|signal/i.test(h) && /out/i.test(h)), ri = fi((h) => /rsrp|level|signal/i.test(h) && /indoor|(^|[^a-z])in([^a-z]|$)|deep/i.test(h) && !/out/i.test(h));
      const ra = ro >= 0 ? ro : Hd.findIndex((h, i) => /rsrp/i.test(h) && i !== ri);
      const vo = fi((h) => /volte|ims[ _]?voice/i.test(h) && !/%|pct|percent|share/i.test(h));
      const cc = tb.idx([/^(cell|legacy[ _]?cell|cell[ _]?name|2g[ _]?cell|3g[ _]?cell)$/i]);
      const po = fi((h) => /out/i.test(h) && /%|pct|percent|share|cov/i.test(h)), pi = fi((h) => /indoor|(^|[^a-z])in([^a-z]|$)/i.test(h) && /%|pct|percent|share|cov/i.test(h));
      if (la >= 0 && lo >= 0 && srv.length && ra >= 0) {
        info.form = info.form || "grid"; if (vo < 0 && !lteVolte.size) info.noVolte = true; if (ri < 0) info.noIndoor = true;
        tb.rows.forEach((r) => {
          const b = { lat: TK.num(r[la]), lon: TK.num(r[lo]), out: TK.num(r[ra]), in: ri >= 0 ? TK.num(r[ri]) : NaN, lte: lte >= 0 ? String(r[lte] || "").trim() : "", srv: {} };
          if (!Number.isFinite(b.lat) || !Number.isFinite(b.lon) || !Number.isFinite(b.out)) return;
          b.volte = vo >= 0 ? yn(r[vo]) : null; if (b.volte === null && b.lte && lteVolte.has(b.lte.toUpperCase())) b.volte = lteVolte.get(b.lte.toUpperCase());
          b.okOut = b.out >= thr && b.volte === true; b.okIn = Number.isFinite(b.in) ? b.in >= thr && b.volte === true : null;
          srv.forEach((s) => { const v = String(r[s.i] || "").trim(); if (!v) return; b.srv[s.t] = v; const e = get(v, "grid"); e.n++; e.la += b.lat; e.lo += b.lon; if (b.okOut) e.out++; if (b.okIn !== null) { e.inKnown++; if (b.okIn) e.in++; } if (!(b.out >= thr)) e.weak++; else if (b.volte === false) { e.vNo++; if (b.lte) e.lteNo.set(b.lte, (e.lteNo.get(b.lte) || 0) + 1); } else if (b.volte === null) e.vUnk++; });
          bins.push(b);
        });
        info.files.push(`${f.name}: grid, ${TK.fmt(tb.rows.length)} bins`);
      } else if (cc >= 0 && (po >= 0 || pi >= 0)) {
        info.form = info.form || "table";
        const share = (i) => { const vs = i >= 0 ? tb.rows.map((r) => TK.num(r[i])).filter(Number.isFinite) : []; return vs.length > 0 && Math.max(...vs.slice(0, 5000)) <= 1; }, fr = [share(po), share(pi)];   /* a whole column at or below 1 holds fractions, not percentages */
        const pct = (v, k) => { const x = TK.num(v); return !Number.isFinite(x) ? NaN : fr[k] ? x * 100 : x; };
        const implied = [po, pi].some((i) => i >= 0 && /volte/i.test(Hd[i]));
        tb.rows.forEach((r) => { const v = String(r[cc] || "").trim(); if (!v) return; const e = get(v, "table"); e.n = 1; e.pOut = po >= 0 ? pct(r[po], 0) : NaN; e.pIn = pi >= 0 ? pct(r[pi], 1) : NaN; e.volte = vo >= 0 ? yn(r[vo]) : null; e.vImplied = implied && e.volte !== false; });
        if (pi < 0) info.noIndoor = true; if (!implied && vo < 0) info.noVolte = true;
        info.files.push(`${f.name}: per-cell table, ${TK.fmt(tb.rows.length)} cells`);
      } else info.files.push(`${f.name}: neither a coverage grid (latitude, longitude, legacy best server, RSRP) nor a per-cell table (cell, outdoor %, indoor %)`);
    }
    let binM = NaN; if (bins.length > 4) { const u = TK.uniq(bins.map((b) => b.lat.toFixed(6))).map(Number).sort((a, b) => a - b); const d = []; for (let i = 1; i < u.length; i++) d.push(u[i] - u[i - 1]); binM = TK.median(d) * 110574; }
    return { cell, bins, info, binM };
  }
  const covStats = (e) => (e.form === "table"
    ? { form: "table", n: 1, pOut: e.pOut, pIn: e.pIn, weak: 0, vNo: 0, vUnk: 0, lteNo: [], volte: e.vImplied ? true : e.volte }
    : { form: "grid", n: e.n, pOut: (100 * e.out) / e.n, pIn: e.inKnown >= e.n * 0.5 ? (100 * e.in) / e.inKnown : NaN, weak: e.weak, vNo: e.vNo, vUnk: e.vUnk, lteNo: Array.from(e.lteNo.entries()).sort((a, b) => b[1] - a[1]).map((x) => x[0]), lat: e.la / e.n, lon: e.lo / e.n });
  async function readDev(ctx, files) {
    const m = new Map();
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const I = (re) => tb.idx(re);
      const c = { tac: I([/^(tac|type[ _]?allocation[ _]?code|imei[ _]?tac)$/i, /(^|[^a-z])tac([^a-z]|$)/i]), br: I([/^(brand|manufacturer|vendor|make)$/i]), mo: I([/^(model|model[ _]?name|marketing[ _]?name|device)$/i]), ty: I([/^(device[ _]?type|type|category|form[ _]?factor|class)$/i]), te: I([/^(technolog(y|ies)|rats?|radio|network[ _]?support|supported[ _]?networks)$/i, /technolog/i]), vo: I([/volte|ims[ _]?voice|voice[ _]?over[ _]?lte/i]), g: I([/^(gsm|2g)$/i]), u: I([/^(umts|wcdma|3g)$/i]), l: I([/^(lte|4g)$/i]) };
      if (c.tac < 0) continue;
      tb.rows.forEach((r) => {
        const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); const tac = g(c.tac).replace(/\D/g, "").slice(0, 8); if (tac.length !== 8) return;
        const te = g(c.te).toLowerCase(), ty = g(c.ty).toLowerCase(), has = (col, re) => (col >= 0 ? yn(g(col)) === true : re.test(te));
        const known = !!te || [c.g, c.u, c.l].some((i) => i >= 0);
        m.set(tac, { tac, brand: g(c.br), model: g(c.mo), typeTxt: g(c.ty), type: /fixed|fwt|router|cpe|desk|gateway|home ?phone/.test(ty) ? "fwt" : /module|m2m|iot|meter|terminal|pos|alarm|tracker|telematic|sensor|machine/.test(ty) ? "machine" : "phone", g: has(c.g, /2g|gsm|geran|edge|gprs/), u: has(c.u, /3g|umts|wcdma|hspa/), l: has(c.l, /4g|lte|cat-?m|nb-?iot|e-?utra/), volte: yn(g(c.vo)) === true, known, techTxt: g(c.te) });
      });
    }
    return m;
  }
  async function readCust(ctx, files) {
    const out = [];
    const pre = (v) => String(v || "").split(/[;,\s]+/).flatMap((x) => { const m = /^(\d{5,})[-–](\d{5,})$/.exec(x); if (m) { let i = 0; while (i < m[1].length && m[1][i] === m[2][i]) i++; return [m[1].slice(0, i)]; } return [x.replace(/\D/g, "")]; }).filter((x) => x.length >= 5);
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const I = (re) => tb.idx(re);
      const c = { n: I([/^(customer|client|account|company|customer[ _]?name)$/i, /customer|client/i]), s: I([/^(service|use|application|solution|device[ _]?type)$/i, /service/i]), p: I([/imsi/i]), a: I([/^(apn|dnn|apns)$/i, /apn/i]), d: I([/devices|contracted|quantity|qty/i]), tm: I([/team|owner|account[ _]?manager|contact/i]), st: I([/status|migration|plan/i]) };
      if (c.n < 0) continue;
      tb.rows.forEach((r) => { const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); if (!g(c.n)) return; out.push({ name: g(c.n), service: g(c.s), pre: pre(g(c.p)), apn: g(c.a).toLowerCase().split(/[;,\s]+/).filter(Boolean), contracted: TK.num(g(c.d)), team: g(c.tm), status: g(c.st), seen: 0, cells: new Map(), stranded: 0, movable: 0 }); });
    }
    return out;
  }
  async function readRec(ctx, files, key, custs) {
    const devs = new Map(), ids = new Map(), info = { rows: 0, used: 0, noCell: 0, noId: 0, noTime: 0, idCols: new Set(), from: Infinity, to: -Infinity, leftovers: 0, files: [], custHits: 0 };
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const Hd = tb.headers.map((h) => String(h)), I = (re) => tb.idx(re);
      const c = { t: I([/^(event[ _]?time|time|timestamp|date[ _]?time|start[ _]?time)$/i, /time|date/i]), imsi: I([/^(imsi|supi|served[ _]?imsi)$/i, /imsi|supi/i]), imei: I([/^(imei|imeisv|pei|served[ _]?imei)$/i, /imei|pei/i]), cell: I([/^(cell|cell[ _]?name|legacy[ _]?cell)$/i]), cgi: I([/cgi|global[ _]?cell/i]), lac: I([/^(lac|lai|location[ _]?area([ _]?code)?)$/i]), ci: I([/^(ci|cell[ _]?id|sac|cid|service[ _]?area([ _]?code)?)$/i]), apn: I([/^(apn|dnn|apn[ _]?name)$/i, /apn/i]) };
      const idI = Hd.map((h, i) => (TK.mask.idColumn(h) || i === c.imsi || i === c.imei ? i : -1)).filter((i) => i >= 0); idI.forEach((i) => info.idCols.add(Hd[i]));
      const skip = new Set(idI.concat([c.t, c.lac, c.ci, c.cgi]).filter((i) => i >= 0));
      info.files.push(f.name);
      tb.rows.forEach((r) => {
        info.rows++;
        const imsi = c.imsi >= 0 ? String(r[c.imsi] || "").replace(/\D/g, "") : "", apn = c.apn >= 0 ? String(r[c.apn] || "").trim().toLowerCase() : "";
        const tac = c.imei >= 0 ? TK.mask.tacOf(r[c.imei]) : "";
        const cu = custs.find((k) => (imsi && k.pre.some((p) => imsi.startsWith(p))) || (apn && k.apn.includes(apn))) || null;   // matched on the raw values, before they are masked
        const tok = {}; idI.forEach((i) => { const ty = i === c.imsi ? "imsi" : i === c.imei ? "imei" : TK.mask.typeOf(Hd[i]); const v = TK.mask.value(r[i], ty); if (v && !tok[ty]) tok[ty] = v; });
        Hd.forEach((h, i) => { if (!skip.has(i) && /(^|\D)\d{11,16}(\D|$)/.test(String(r[i] || ""))) info.leftovers++; });   // identity-like values in other columns are counted and never kept
        const k = tok.imsi || tok.msisdn || tok.imei, clear = idI.length ? (tok.imsi ? "s" + imsi : tok.msisdn ? "n" + String(r[idI.find((i) => TK.mask.typeOf(Hd[i]) === "msisdn")]) : "e" + tac + k) : ""; if (!k) { info.noId++; return; }
        const t = c.t >= 0 ? TK.parseTime(r[c.t]) : NaN; if (Number.isFinite(t)) { if (t < info.from) info.from = t; if (t > info.to) info.to = t; } else info.noTime++;
        let cell = c.cell >= 0 ? key.byName(r[c.cell]) : "";
        if (!cell && c.cgi >= 0) { const m = /(\d+)\D+(\d+)\s*$/.exec(String(r[c.cgi] || "")); if (m) cell = key.byLacCi(m[1], m[2]); }
        if (!cell && c.ci >= 0) cell = key.byLacCi(c.lac >= 0 ? r[c.lac] : "", r[c.ci]);
        if (!cell) { info.noCell++; return; }
        info.used++; if (cu) info.custHits++;
        let q = ids.get(clear); if (q === undefined) { q = ids.size; ids.set(clear, q); }   /* counted on the full identity, which is dropped here: two short masks can be the same by chance */
        let d = devs.get(q); if (!d) { d = { key: k, tac: "", cust: null, cells: new Map() }; devs.set(q, d); }
        if (tac && !d.tac) d.tac = tac; if (cu && !d.cust) d.cust = cu;
        d.cells.set(cell, (d.cells.get(cell) || 0) + 1);
      });
    }
    info.clean = Array.from(devs.values()).every((d) => /^(SUB|NUM|DEV|ID)-[0-9a-f]{6}$/.test(d.key) && (!d.tac || /^\d{8}$/.test(d.tac)));
    return { devs, info };
  }
  function cellKeyOf(per, cl) {
    const names = new Map(); per.forEach((e, k) => names.set(String(k).toUpperCase(), k)); cl.list.forEach((c) => { if (!names.has(c.name.toUpperCase())) names.set(c.name.toUpperCase(), c.name); });
    const lc = new Map(), ciOnly = new Map();
    cl.list.forEach((c) => { if (!Number.isFinite(c.ci)) return; if (Number.isFinite(c.lac)) lc.set(`${c.lac}|${c.ci}`, c.name); ciOnly.set(c.ci, ciOnly.has(c.ci) ? null : c.name); });
    return { byName: (v) => names.get(String(v === undefined || v === null ? "" : v).trim().toUpperCase()) || "", byLacCi: (lac, ci) => { const L = TK.num(lac), C = TK.num(ci); if (!Number.isFinite(C)) return ""; if (Number.isFinite(L) && lc.has(`${L}|${C}`)) return lc.get(`${L}|${C}`); return ciOnly.get(C) || ""; } };
  }

  /* ---------- analysis ---------- */
  function decide(c, S) {
    const cv = c.cov, d = c.dep, tl = c.tech;
    if (!Number.isFinite(c.bh)) return ["nopm", "no traffic data", "No busy-hour traffic: the PM files hold fewer than three full days in the last week for this cell", "Export this cell's hourly PM, then run this again"];
    if (!cv) return ["nocov", "no coverage data for this area", "No 4G coverage data over this cell's area: it stays off the switch-off list", "Add the area to the coverage prediction or the measurements, then run this again"];
    if (cv.form === "table" && cv.volte === false) return ["volte", "VoLTE off over this area", "4G is there but VoLTE is not enabled over this area", "Enable VoLTE on the 4G cells over the area, then run this again"];
    if (!(cv.pOut >= S.ovl)) {
      if (cv.vNo > cv.weak && cv.vNo >= cv.vUnk) { const L = cv.lteNo.slice(0, 2).join(", ") + (cv.lteNo.length > 2 ? ` and ${cv.lteNo.length - 2} more` : ""); return ["volte", `VoLTE off on ${L}`, `4G covers the area but VoLTE is not enabled on ${cv.lteNo.join(", ")}: VoLTE outdoors on ${r0(cv.pOut)} % of the area`, `Enable VoLTE on ${cv.lteNo.join(", ")}, then run this again`]; }
      if (cv.vUnk > cv.weak || cv.volte === null && cv.form === "table") return ["volte", "VoLTE not confirmed", "VoLTE on the 4G cells over this area is not stated in the coverage file", "Add a VoLTE column (yes or no per 4G server) to the coverage file, then run this again"];
      const wp = cv.form === "grid" ? (100 * cv.weak) / cv.n : 100 - cv.pOut;
      return ["cov", `4G too weak on ${r0(wp)} % of the area`, `4G under ${S.thr} dBm on ${r0(wp)} % of the cell's area; VoLTE outdoors on ${r0(cv.pOut)} % (needs ${S.ovl} %)`, "4G build or optimisation over the gap, then run this again"];
    }
    if (cv.form === "table" && cv.volte === null) return ["volte", "VoLTE not confirmed", "The coverage table does not say the 4G coverage carries VoLTE", "Add VoLTE coverage per cell to the table, then run this again"];
    if (d) {
      if (d.machine > 0) { const cs = Array.from(d.cust.entries()).sort((a, b) => b[1] - a[1]); const one = cs.length === 1 && cs[0][1] === d.machine ? c.custs.get(cs[0][0]) : null; return ["m2m", one && one.service ? `${d.machine} ${one.service} on ${tl}` : cs.length > 1 ? `${d.machine} machines of ${cs.length} customers` : `${d.machine} machine${nS(d.machine)} on ${tl}`, `${d.machine} machine${d.machine > 1 ? "s" : ""} would lose service${cs.length ? `: ${cs.map(([n, k]) => `${n} ${k}`).join(", ")}` : ""}${d.machine > TK.sum(cs.map((x) => x[1])) ? `; ${d.machine - TK.sum(cs.map((x) => x[1]))} from no listed customer` : ""}`, "Agree the migration with the customer's account team (4G or LTE-M modules) before the switch-off"]; }
      const st = d.legacy + d.novolte + d.fwt;
      if (st > S.allow) return ["users", d.fwt ? `${d.legacy + d.novolte} phones and ${d.fwt} terminal${d.fwt > 1 ? "s" : ""} lose voice` : `${st} phone${nS(st)} would lose voice`, `${st} devices would lose voice: ${d.legacy} ${S.CL.legacy}, ${d.novolte} ${S.CL.novolte}, ${d.fwt} ${S.CL.fwt} (your limit ${S.allow})`, "Device swap or VoLTE activation for the users counted, then run this again"];
      if (st + d.unknown > S.allow) return ["unk", `${d.unknown} devices of unknown type`, `${d.unknown} devices carry type codes not in your device list; with ${st} known to lose voice the cell passes your limit of ${S.allow}`, "Look the type codes up in your device database, then run this again"];
    }
    const dv = d ? (c.risk ? `, ${c.risk} stranded` : ", every device moves") : ", devices not counted";
    if (!Number.isFinite(cv.pIn)) return ["w3", "no indoor levels in the coverage file", "Outdoor VoLTE is there; indoor coverage is not in the file, so the cell waits for wave 3", "Add indoor levels to the coverage file to bring the cell forward"];
    if (cv.pIn < S.ovl) return ["w3", `indoor VoLTE ${r0(cv.pIn)} %`, `Indoor VoLTE on ${r0(cv.pIn)} % of the area (needs ${S.ovl} %); outdoors ${r0(cv.pOut)} %`, "Indoor 4G coverage (small cells, repeaters or a lower band) before wave 3"];
    const ov = cv.pOut >= 99.5 && cv.pIn >= 99.5 ? "full VoLTE overlap" : `VoLTE ${r0(cv.pOut)} % out, ${r0(cv.pIn)} % in`;
    if (c.bh <= S.w1) return ["w1", ov + dv, `${TK.fmt(c.bh, 2)} Erl left at the busy hour; VoLTE outdoors ${r0(cv.pOut)} %, indoors ${r0(cv.pIn)} %`, "Switch off in wave 1"];
    if (c.bh <= S.w2) return ["w2", ov + dv, `${TK.fmt(c.bh, 2)} Erl left at the busy hour; VoLTE outdoors ${r0(cv.pOut)} %, indoors ${r0(cv.pIn)} %`, "Switch off in wave 2"];
    return ["w3", "traffic above the wave 2 limit", `${TK.fmt(c.bh, 2)} Erl left at the busy hour, above your wave 2 limit of ${S.w2} Erl, with full VoLTE coverage`, "Find why capable devices stay on the legacy layer (VoLTE provisioning, reselection priorities) before wave 3"];
  }

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const need = (id, label) => { const v = TK.num(o[id]); if (!Number.isFinite(v)) ctx.fail(`Set "${label}": the waves are built on your value, never on a default.`, [{ what: label, how: "Your sunset policy; the sample value is only an example." }]); return v; };
    const S = { scope: o.scope || "both", ovl: need("ovl", "VoLTE overlap needed"), thr: need("thr", "VoLTE coverage level"), w1: need("w1", "Wave 1 traffic limit"), w2: need("w2", "Wave 2 traffic limit"), allow: need("allow", "Stranded devices allowed per cell") };
    const plan = S.scope === "2g" ? ["2G"] : S.scope === "3g" ? ["3G"] : ["2G", "3G"], keep = S.scope === "2g" ? "u" : S.scope === "3g" ? "g" : "";
    const planLabel = plan.length === 2 ? "2G and 3G cells" : `${plan[0]} cells`;
    const CL = Object.assign({}, CLS, keep ? { legacy: `phones on ${plan[0]} only` } : {}); S.CL = CL;
    ctx.step(0, "run");
    if (!(F.pm || []).length) ctx.fail("The 2G and 3G hourly traffic is needed: the waves are built on the traffic each cell still carries.", [{ what: "2G and 3G hourly traffic", how: "OSS PM export (ENM, U2020/MAE, NetAct, UME): 3GPP XML or CSV, hourly, four weeks or more, cell by cell, with the voice traffic and the data volume." }]);
    const cl = await readCells(ctx, F.cells);
    const pm = await readPm(ctx, F.pm, parseCtr(o.ctr), cl.tech);
    if (!pm.per.size) ctx.fail("No voice traffic counter was found in the PM files.", [{ what: "Voice traffic per cell", how: `Name your counter in the "Counters used" setting, for example voice: your_counter (Erl). ${pm.info.notes.join("; ")}` }]);
    const covR = await readCov(ctx, F.cov, S.thr, cl.lteVolte);
    const devDb = await readDev(ctx, F.dev), custs = await readCust(ctx, F.cust);
    const key = cellKeyOf(pm.per, cl);
    const rec = await readRec(ctx, F.rec, key, custs);
    const nT = (t) => Array.from(pm.per.values()).filter((e) => e.tech === t).length, unkT = Array.from(pm.per.values()).filter((e) => !e.tech).length;
    ctx.step(0, "ok", `${pm.per.size} legacy cells with traffic (2G ${nT("2G")}, 3G ${nT("3G")}${unkT ? `, ${unkT} technology unknown` : ""}) in ${pm.info.files.length} PM file${nS(pm.info.files.length)}; coverage ${covR.info.form === "grid" ? `${TK.fmt(covR.bins.length)} bins` : covR.info.form === "table" ? `${covR.cell.size} cells` : "missing"}; ${TK.fmt(rec.info.rows)} registration records; ${devDb.size} type codes; ${custs.length} machine customers; ${cl.list.length} cells in the cell list`);
    // step 1: masking
    ctx.step(1, "run");
    if ((F.rec || []).length) ctx.step(1, rec.info.clean && !rec.info.leftovers ? "ok" : "warn", `${TK.fmt(TK.mask.count)} identity values masked in ${Array.from(rec.info.idCols).join(", ") || "no identity column"}; type codes kept (first 8 IMEI digits); customers matched on IMSI prefix and APN before masking${rec.info.leftovers ? `; ${rec.info.leftovers} identity-like values in other columns left out` : "; nothing left in clear"}`);
    else ctx.step(1, "warn", "no registration records: nothing to mask, and the devices behind each cell are not counted");
    // step 2: busy hours
    ctx.step(2, "run");
    const tr = traffic(pm.per);
    const all = new Map();
    pm.per.forEach((e) => all.set(String(e.cell).toUpperCase(), { name: e.cell, tech: e.tech, techSrc: e.techSrc }));
    cl.list.forEach((x) => { if (!all.has(x.name.toUpperCase())) all.set(x.name.toUpperCase(), { name: x.name, tech: x.tech, techSrc: "cell list" }); });
    const custBy = new Map(custs.map((k) => [k.name, k]));
    const cells = Array.from(all.values()).map((c) => { const x = cl.by.get(c.name.toUpperCase()) || {}; const t = tr.stats.get(c.name) || null; const cv = covR.cell.get(c.name.toUpperCase()); return Object.assign(c, { site: x.site || "", cluster: x.cluster || "", band: x.band || "", chans: x.chans || [], lat: x.lat, lon: x.lon, az: x.az, tr: t, bh: t ? t.bh : NaN, dataDay: t ? t.dataDay : NaN, cov: cv ? covStats(cv) : null, custs: custBy }); });
    const planned = cells.filter((c) => plan.includes(c.tech)), other = cells.filter((c) => !plan.includes(c.tech));
    if (!planned.length) ctx.fail(`No ${planLabel} in the files for this plan.`, [{ what: `${planLabel} with traffic`, how: "The technology comes from the cell list, a technology column in the PM, the object class in 3GPP XML, or the file name (2g, gsm, 3g, umts)." }]);
    const pT = (t) => planned.filter((c) => c.tech === t && Number.isFinite(c.bh)).map((c) => c.bh);
    const hrMode = (() => { const hc = {}; planned.forEach((c) => { if (c.tr && Number.isFinite(c.tr.bhHour)) hc[c.tr.bhHour] = (hc[c.tr.bhHour] || 0) + 1; }); const k = Object.keys(hc).sort((a, b) => hc[b] - hc[a])[0]; return k === undefined ? "" : `${String(k).padStart(2, "0")}:00`; })();
    const lowC = planned.filter((c) => c.tr && c.tr.compl < 0.9);
    ctx.step(2, lowC.length ? "warn" : "ok", `${tr.nDays} days, ${TK.fmt(pm.info.vals)} values; busy hour mostly ${hrMode} local; median busy-hour traffic ${plan.map((t) => `${t} ${TK.fmt(TK.median(pT(t)), 2)} Erl`).join(", ")} over the last 7 days${lowC.length ? `; ${lowC.length} cell${nS(lowC.length)} under 90 % of hours` : ""}${pm.info.assumed.length ? `; ${pm.info.assumed.join("; ")}` : ""}`);
    // step 3: overlap
    ctx.step(3, "run");
    const withCov = planned.filter((c) => c.cov), okOut = withCov.filter((c) => c.cov.pOut >= S.ovl);
    ctx.step(3, withCov.length < planned.length ? "warn" : "ok", covR.info.form ? `${withCov.length} of ${planned.length} cells matched to the 4G layer over the same ground (${covR.info.form === "grid" ? `best-server bins, RSRP ≥ ${S.thr} dBm with VoLTE` : "per-cell table"}); ${okOut.length} with VoLTE outdoors on at least ${S.ovl} % of the area; ${planned.length - withCov.length} with no coverage data stay off the list` : "no coverage file: every cell stays off the switch-off list");
    // step 4: dependants
    ctx.step(4, "run");
    const depOf = new Map(), tacAll = new Map(), unkTac = new Map();
    const z = () => ({ n: 0, ok: 0, legacy: 0, novolte: 0, fwt: 0, machine: 0, unknown: 0, cust: new Map(), tc: new Map() });
    rec.devs.forEach((d) => {
      const inf = devDb.get(d.tac); let cls = classify(inf, keep); if (d.cust && cls !== "ok") cls = "machine"; d.cls = cls;
      if (d.tac && !inf) { const u = unkTac.get(d.tac) || { tac: d.tac, n: 0, cells: new Set() }; u.n++; d.cells.forEach((n, cn) => u.cells.add(cn)); unkTac.set(d.tac, u); }
      if (d.cust) { d.cust.seen++; if (cls === "ok") d.cust.movable++; else d.cust.stranded++; }
      d.cells.forEach((n, cn) => { let x = depOf.get(cn); if (!x) { x = z(); depOf.set(cn, x); } x.n++; x[cls]++; if (d.cust) { x.cust.set(d.cust.name, (x.cust.get(d.cust.name) || 0) + (cls === "ok" ? 0 : 1)); d.cust.cells.set(cn, (d.cust.cells.get(cn) || 0) + 1); } const tk = `${d.tac || "none"}|${cls}`; x.tc.set(tk, (x.tc.get(tk) || 0) + 1); const ta = tacAll.get(d.tac || "none") || { n: 0, cls, cells: new Set() }; ta.n++; ta.cells.add(cn); tacAll.set(d.tac || "none", ta); });
    });
    depOf.forEach((x) => x.cust.forEach((v, k) => { if (!v) x.cust.delete(k); }));
    const hasRec = (F.rec || []).length > 0 && rec.info.used > 0;
    planned.forEach((c) => { c.dep = hasRec ? depOf.get(c.name) || z() : null; c.stranded = c.dep ? c.dep.legacy + c.dep.novolte + c.dep.fwt : 0; c.risk = c.dep ? c.stranded + c.dep.machine + c.dep.unknown : 0; c.prov = !c.dep || (c.dep.n === 0 && c.bh >= 0.1); });
    const sum = (k) => TK.sum(planned.map((c) => (c.dep ? c.dep[k] : 0))), pset = new Set(planned.map((c) => c.name)), devP = Array.from(rec.devs.values()).filter((d) => Array.from(d.cells.keys()).some((cn) => pset.has(cn))).length;
    ctx.step(4, hasRec ? (sum("machine") + sum("legacy") + sum("novolte") ? "warn" : "ok") : "warn", hasRec ? `${TK.fmt(devP)} devices on ${planned.filter((c) => c.dep && c.dep.n).length} cells; would lose service: ${sum("legacy")} ${CL.legacy}, ${sum("novolte")} ${CL.novolte}, ${sum("fwt")} ${CL.fwt}, ${sum("machine")} ${CL.machine}${keep ? ` (the ${keep === "u" ? "3G" : "2G"} layer that stays counted for the devices that support it)` : ""}; ${unkTac.size} type code${nS(unkTac.size)} not in your device list${rec.info.noCell ? `; ${TK.fmt(rec.info.noCell)} record${nS(TK.fmt(rec.info.noCell))} matched to no cell` : ""}` : "no registration records: waves are built on traffic and coverage only and marked unchecked");
    // step 5: waves
    ctx.step(5, "run");
    planned.forEach((c) => { const [st, short, why, fix] = decide(c, S); Object.assign(c, { st, short, why, fix }); });
    const ord = (a, b) => ST[a.st].o - ST[b.st].o || (ST[a.st].g === "risk" ? b.risk - a.risk : (Number.isFinite(a.bh) ? a.bh : 99) - (Number.isFinite(b.bh) ? b.bh : 99)) || String(a.name).localeCompare(String(b.name));
    planned.sort(ord); [1, 2, 3].forEach((w) => planned.filter((c) => c.st === "w" + w).forEach((c, i) => (c.order = i + 1)));
    const cnt = (k) => planned.filter((c) => c.st === k).length, grp = (g) => planned.filter((c) => ST[c.st].g === g);
    // sites and spectrum per wave
    const waveN = (c) => (ST[c.st].g === "wave" ? Number(c.st.slice(1)) : Infinity);
    const bySite = TK.groupBy(planned.filter((c) => c.site), (c) => c.site); const siteW = new Map(); bySite.forEach((cs, s) => siteW.set(s, Math.max(...cs.map(waveN))));
    const groups = []; TK.groupBy(planned.filter((c) => c.band), (c) => `${c.cluster || "All"}|${c.band}`).forEach((cs, k) => { const [cluster, band] = k.split("|"); const ch = new Set(); cs.forEach((c) => c.chans.forEach((x) => ch.add(x))); const after = Math.max(...cs.map(waveN)); groups.push({ cluster, band, tech: cs[0].tech, cells: cs, carriers: ch.size, mhz: ch.size ? Math.round(ch.size * MHZ[cs[0].tech] * 10) / 10 : NaN, after: Number.isFinite(after) ? after : null, left: [1, 2, 3].map((w) => cs.filter((c) => waveN(c) > w).length), blockers: cs.filter((c) => ST[c.st].g !== "wave") }); });
    groups.sort((a, b) => (a.after || 9) - (b.after || 9) || a.cluster.localeCompare(b.cluster) || a.band.localeCompare(b.band));
    const waves = [1, 2, 3].map((w) => { const cs = planned.filter((c) => c.st === "w" + w); return { w, cells: cs, n: cs.length, g2: cs.filter((c) => c.tech === "2G").length, g3: cs.filter((c) => c.tech === "3G").length, erl: TK.sum(cs.map((c) => c.bh)), cum: planned.filter((c) => waveN(c) <= w).length, sites: Array.from(siteW.values()).filter((x) => x === w).length, mhz: TK.sum(groups.filter((g) => g.after === w).map((g) => g.mhz)), bands: groups.filter((g) => g.after === w) }; });
    ctx.step(5, grp("risk").length || grp("hold").length || grp("off").length ? "warn" : "ok", `wave 1: ${cnt("w1")}, wave 2: ${cnt("w2")}, wave 3: ${cnt("w3")}, risk list: ${grp("risk").length}, held: ${grp("hold").length}, off the list: ${grp("off").length}${groups.length ? `; ${groups.filter((g) => g.after).length} of ${groups.length} cluster bands cleared by wave 3` : ""}`);
    // feeds and data checks
    const feeds = [];
    if (!(F.cov || []).length || !covR.info.form) feeds.push({ t: "4G and VoLTE coverage", x: "Missing: without the overlap no cell can enter a wave; no cell is placed in a wave.", tone: "red" });
    if (!hasRec) feeds.push({ t: "Legacy registration records", x: "Missing or matched to no cell: the users and machines behind each cell are not counted; waves are marked unchecked.", tone: "amber" });
    if (hasRec && !devDb.size) feeds.push({ t: "Device capability list", x: "Missing: every type code counts as unknown, and cells with devices pass your limit as unknown.", tone: "amber" });
    if (!cl.list.length) feeds.push({ t: "Legacy cell list", x: "Missing: positions come from the coverage bins, and bands, channels and freed spectrum are not computed.", tone: "navy" });
    if (!custs.length) feeds.push({ t: "Machine customer list", x: "Not supplied: machines are found from their type codes only, with no customer named.", tone: "navy" });
    const checks = [];
    if (lowC.length) checks.push({ t: `${lowC.length} cell${nS(lowC.length)} with under 90 % of hours in the PM`, x: lowC.slice(0, 6).map((c) => `${c.name} ${TK.fmt(100 * c.tr.compl, 0)} %`).join(", "), tone: "amber" });
    if (unkT) checks.push({ t: `${unkT} cell${nS(unkT)} with no technology`, x: "Add them to the cell list with their technology, or name the technology in the PM file name.", tone: "amber" });
    if (rec.info.noCell) checks.push({ t: `${TK.fmt(rec.info.noCell)} registration record${nS(TK.fmt(rec.info.noCell))} matched to no cell`, x: "The cell name or the LAC and CI pair is not in the PM or the cell list.", tone: "amber" });
    if (unkTac.size) checks.push({ t: `${unkTac.size} type code${nS(unkTac.size)} not in your device list`, x: Array.from(unkTac.values()).sort((a, b) => b.n - a.n).slice(0, 5).map((u) => `${u.tac} (${u.n} devices)`).join(", "), tone: "amber" });
    const noDev = planned.filter((c) => c.dep && !c.dep.n && c.bh >= 0.1); if (noDev.length) checks.push({ t: `${noDev.length} cell${nS(noDev.length)} carry traffic but show no registrations`, x: "Check the records cover these cells: " + noDev.slice(0, 6).map((c) => c.name).join(", "), tone: "amber" });
    const covNames = Array.from(covR.cell.values()).filter((e) => !all.has(e.name.toUpperCase())).length; if (covNames) checks.push({ t: `${covNames} best server${nS(covNames)} in the coverage file are not in the PM or the cell list`, x: "Their bins are not counted for any cell.", tone: "navy" });
    if (pm.info.notes.length) checks.push({ t: "PM files", x: pm.info.notes.join("; "), tone: "amber" });
    checks.push({ t: "Identities", x: hasRec ? `${TK.fmt(TK.mask.count)} values masked on read; ${rec.info.leftovers ? `${rec.info.leftovers} identity-like values in other columns were never kept` : "none left in clear"}; only the 8-digit type code of each IMEI is kept.` : "No registration records, nothing to mask.", tone: "green" });
    return { S, CL, plan, keep, planLabel, cells, planned, other, tr, covR, binM: covR.binM, covForm: covR.info.form, bins: covR.bins, rec: { n: rec.devs.size, rows: rec.info.rows, from: rec.info.from, to: rec.info.to, idCols: Array.from(rec.info.idCols) }, hasRec, devDb, custs, unkTac, tacAll, groups, waves, feeds, checks, pmInfo: pm.info, nWave: cnt("w1") + cnt("w2") + cnt("w3"), masked: TK.mask.count };
  }

  /* ---------- visuals ---------- */
  function tilesOf(res) {
    const g = (k) => res.planned.filter((c) => ST[c.st].g === k), n = (k) => res.planned.filter((c) => c.st === k).length, w1 = res.planned.filter((c) => c.st === "w1");
    const risk = g("risk"), mhz = TK.sum(res.waves.map((w) => w.mhz));
    return [
      { k: `${res.planLabel} in the plan`, v: String(res.planned.length), d: res.plan.map((t) => `${res.planned.filter((c) => c.tech === t).length} on ${t}`).join(", "), state: "info" },
      { k: "Wave 1, ready now", v: String(w1.length), d: `${TK.fmt(TK.sum(w1.map((c) => c.bh)), 1)} Erl left at the busy hour`, state: w1.length ? "good" : "warn" },
      { k: "Waves 2 and 3", v: String(n("w2") + n("w3")), d: `${n("w2")} in wave 2, ${n("w3")} in wave 3`, state: "info" },
      { k: "Risk list", v: String(risk.length), d: `${TK.sum(risk.map((c) => c.stranded))} users, ${TK.sum(risk.map((c) => c.dep ? c.dep.machine : 0))} machines, ${TK.sum(risk.map((c) => c.dep ? c.dep.unknown : 0))} unknown`, state: risk.length ? "bad" : "good" },
      { k: "Held or off the list", v: String(g("hold").length + g("off").length), d: `4G coverage ${n("cov")}, VoLTE ${n("volte")}, no data ${n("nocov") + n("nopm")}`, state: g("hold").length + g("off").length ? "warn" : "good" },
      { k: "Spectrum freed by wave 3", v: res.groups.length ? `${TK.fmt(mhz, 1)} MHz` : "–", d: res.groups.length ? `${res.groups.filter((x) => x.after).length} of ${res.groups.length} cluster bands cleared` : "needs the cell list with channels", state: "info" },
    ];
  }
  function mapSvg(res) {
    const P = res.planned.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lon) || (c.cov && Number.isFinite(c.cov.lat)));
    if (!P.length && !res.bins.length) return "";
    const pos = (c) => (Number.isFinite(c.lat) ? [c.lat, c.lon] : [c.cov.lat, c.cov.lon]);
    const half = (Number.isFinite(res.binM) ? res.binM : 125) / 2000, thr = res.S.thr;
    const bcol = (b) => (b.okOut && b.okIn !== false ? ["var(--green)", 0.22] : b.okOut ? ["var(--amber)", 0.42] : b.out >= thr ? ["var(--ink)", 0.3] : ["var(--red)", 0.42]);
    const binsDrawn = res.bins.filter((b) => Object.keys(b.srv).some((t) => res.plan.includes(t) || t === "?"));
    const sites = new Map();
    P.forEach((c) => { const [la, lo] = pos(c); const k = c.site || c.name; let s = sites.get(k); if (!s) { s = { lat: la, lon: lo, sectors: [], r: 3.5, color: "var(--ink)" }; sites.set(k, s); } if (Number.isFinite(c.az)) s.sectors.push({ az: c.az, bw: 64, r: c.tech === "3G" && res.plan.length === 2 ? 12 : 21, color: ST[c.st].c, op: 0.95, tech: c.tech }); });
    sites.forEach((s) => s.sectors.sort((a, b) => b.r - a.r));
    /* one block of text under each site: a line per cell at risk, one line for what is held */
    const labels = [];
    TK.groupBy(P.filter((c) => ST[c.st].g !== "wave"), (c) => c.site || c.name).forEach((cs, k) => {
      const [la, lo] = pos(cs[0]), risk = cs.filter((c) => ST[c.st].g === "risk"), rest = cs.filter((c) => ST[c.st].g !== "risk"), lines = risk.slice(0, 2).map((c) => [`${c.name}: ${LBL[c.st]}`, ST[c.st].c]);
      if (rest.length) lines.push([`${k}: ${TK.uniq(rest.map((c) => LBL[c.st])).join(", ")}`, ST[rest[0].st].c]);
      lines.forEach(([text, color], i) => labels.push({ lat: la - 430 / 110574, lon: lo, text, color, dy: 4 + i * 15, anchor: "middle" }));
    });
    const lats = binsDrawn.map((b) => b.lat).concat(P.map((c) => pos(c)[0])), lons = binsDrawn.map((b) => b.lon).concat(P.map((c) => pos(c)[1]));
    const la0 = Math.min(...lats), la1 = Math.max(...lats), lo0 = (Math.min(...lons) + Math.max(...lons)) / 2, room = [[la0 - (la1 - la0) * 0.07, lo0], [la1 + (la1 - la0) * 0.05, lo0]];
    let svg = TK.viz.map({ w: 760, h: 580, cells: binsDrawn.map((b) => { const [c, op] = bcol(b); return { lat: b.lat, lon: b.lon, km: half, color: c, op }; }), sites: Array.from(sites.values()), labels: labels.slice(0, 24), legend: res.bins.length ? [{ label: "VoLTE in and out", color: "var(--green)" }, { label: "VoLTE outdoors only", color: "var(--amber)" }, { label: "4G, VoLTE off", color: "var(--muted)" }, { label: `4G under ${thr} dBm`, color: "var(--red)" }] : null, extra: room });
    const items = [["Wave 1", ST.w1.c], ["Wave 2", ST.w2.c], ["Wave 3", ST.w3.c], ["Risk", ST.m2m.c], ["Hold", ST.cov.c], ["Off the list", ST.nocov.c]];
    const extraT = res.plan.length === 2 ? "outer wedge 2G, inner 3G" : "";
    let lg = `<rect x="6" y="6" width="${items.reduce((a, i) => a + i[0].length * 6.6 + 30, 0) + 14 + (extraT ? extraT.length * 6.3 + 10 : 0)}" height="26" rx="7" fill="var(--surface)" opacity="0.92"/>`, lx = 14; items.forEach(([t, c]) => { lg += `<path d="M${lx},26 L${lx + 7},12 L${lx + 14},26 Z" fill="${c}"/><text x="${lx + 18}" y="24" class="vs">${t}</text>`; lx += t.length * 6.6 + 30; });
    if (extraT) lg += `<text x="${lx}" y="24" class="vs">${extraT}</text>`;
    return halo(svg).replace(/<\/svg>$/, lg + "</svg>");
  }
  function rankSvg(res) {
    const by = (k) => res.planned.filter((c) => c.st === k);
    const rows = [].concat(by("w1").slice(0, 3), by("w2").slice(0, 2), by("w3").slice(0, 2), ["m2m", "users", "unk"].flatMap(by).slice(0, 5), by("cov").slice(0, 1), by("volte").slice(0, 1), by("nocov").concat(by("nopm")).slice(0, 1));
    return TK.viz.bars(rows.map((c) => ({ label: `${c.name}${res.plan.length === 2 ? `, ${c.tech}` : ""}`, sub: c.short, value: Number.isFinite(c.bh) ? c.bh : 0, text: Number.isFinite(c.bh) ? `${TK.fmt(c.bh, 1)} Erl` : "–", color: ST[c.st].c, tag: TAG[c.st] + (c.prov && ST[c.st].g === "wave" ? ", unchecked" : ""), tagColor: ST[c.st].c })), { lw: 300, vw: 70, tagw: 170, max: Math.max(res.S.w2 * 1.4, ...rows.map((c) => (Number.isFinite(c.bh) ? c.bh : 0))) });
  }
  function wavesSvg(res) {
    const w = 760, pw = 146, gp = (w - 5 * pw) / 4, h = 186, g = (k) => res.planned.filter((c) => ST[c.st].g === k), n = (k) => res.planned.filter((c) => c.st === k).length;
    const risk = g("risk"), hold = g("hold"), off = g("off");
    const P = res.waves.map((x) => ({ t: `Wave ${x.w}`, c: ST["w" + x.w].c, n: x.n, l: [res.plan.length === 2 ? `2G ${x.g2}, 3G ${x.g3}` : `${x.n} cells`, `${TK.fmt(x.erl, 1)} Erl moved`, `${x.sites} site${x.sites === 1 ? "" : "s"} cleared`, res.groups.length ? (x.mhz ? `${TK.fmt(x.mhz, 1)} MHz freed` : "no band cleared yet") : ""] }));
    P.push({ t: "Risk list", c: ST.m2m.c, n: risk.length, l: [`${n("users")} for users`, `${n("m2m")} for machines`, `${n("unk")} for unknown devices`].slice(0, 4) });
    P.push({ t: "Held or off", c: ST.cov.c, n: hold.length + off.length, l: [`4G coverage ${n("cov")}`, `VoLTE ${n("volte")}`, `no coverage data ${n("nocov")}`, n("nopm") ? `no traffic data ${n("nopm")}` : ""] });
    let s = "";
    P.forEach((p, i) => { const x = i * (pw + gp); s += `<rect x="${x}" y="0" width="${pw}" height="${h}" rx="12" fill="var(--soft)"/><rect x="${x}" y="0" width="${pw}" height="6" rx="3" fill="${p.c}"/><text x="${x + 12}" y="30" class="vl" fill="${p.c}">${p.t}</text><text x="${x + 12}" y="70" style="font-size:32px;font-weight:800" fill="var(--ink)">${p.n}</text><text x="${x + 14 + String(p.n).length * 24}" y="70" class="vs">cells</text>`; p.l.filter(Boolean).forEach((ln, j) => (s += `<text x="${x + 12}" y="${100 + j * 21}" class="vs">${TK.esc(ln)}</text>`)); });
    return TK.viz.svg(w, h, s);
  }
  function depSvg(res) {
    const rows = res.planned.filter((c) => ST[c.st].g === "risk").slice(0, 10); if (!rows.length) return "";
    const w = 760, lw = 132, rw = 262, rh = 40, T = 34, h = T + rows.length * rh + 4, bw = w - lw - rw - 34, max = Math.max(...rows.map((c) => c.risk), 1);
    let s = "", lx = 0; KEYS.forEach((k) => { s += `<rect x="${lx}" y="8" width="12" height="12" rx="3" fill="${CLC[k]}"/><text x="${lx + 17}" y="18" class="vs">${res.CL[k]}</text>`; lx += res.CL[k].length * 6.3 + 34; });
    rows.forEach((c, i) => {
      const y = T + i * rh; s += `<text x="0" y="${y + 17}" class="vl">${TK.esc(c.name)}</text><text x="0" y="${y + 32}" class="vs" fill="${ST[c.st].c}">${TK.esc(ST[c.st].s)}</text>`;
      let x = lw; KEYS.forEach((k) => { const v = c.dep ? c.dep[k] : 0; if (!v) return; const ww = Math.max(3, (bw * v) / max); s += `<rect x="${x}" y="${y + 6}" width="${ww}" height="22" fill="${CLC[k]}"/>`; if (ww > 24) s += `<text x="${x + ww / 2}" y="${y + 21}" text-anchor="middle" class="vb">${v}</text>`; x += ww; });
      s += `<text x="${x + 8}" y="${y + 21}" class="vv">${c.risk}</text>`;
      const cs = c.dep ? Array.from(c.dep.cust.entries()) : []; const note = cs.length ? cs.map(([nm, v]) => `${nm.replace(/ \(sample\)$/, "")}: ${v}`).join("; ") : topModel(res, c);
      s += `<text x="${w - rw + 10}" y="${y + 21}" class="vs">${TK.esc(TK.viz.clip(note, 38))}</text>`;
    });
    return TK.viz.svg(w, h, s);
  }
  function topModel(res, c) { if (!c.dep) return ""; const t = Array.from(c.dep.tc.entries()).filter(([k]) => !/\|ok$/.test(k)).sort((a, b) => b[1] - a[1])[0]; if (!t) return ""; const tac = t[0].split("|")[0], d = res.devDb.get(tac); return d ? `${d.brand} ${d.model}: ${t[1]}` : `type code ${tac}: ${t[1]}`; }
  function spectrumSvg(res) {
    if (!res.groups.length) return "";
    const G = res.groups.slice(0, 12);
    const rows = G.map((g) => `${g.cluster}, ${g.band}${Number.isFinite(g.mhz) ? `, ${TK.fmt(g.mhz, 1)} MHz` : ""}`);
    const vals = G.map((g) => g.left.map((l) => (l === 0 ? 0 : g.after ? 0.5 : 0.95))), txt = G.map((g) => g.left.map((l) => (l === 0 ? "free" : `${l} left`)));
    return TK.viz.heat(rows, ["After wave 1", "After wave 2", "After wave 3"], vals, txt, { lw: 300, cw: 150 });
  }
  function profileSvg(res) {
    const cs = res.planned.filter((c) => Number.isFinite(c.bh)).sort((a, b) => a.bh - b.bh); if (!cs.length) return "";
    const w = 760, h = 270, L = 46, R = 10, T = 40, B = 24, n = cs.length, bw = (w - L - R) / n;
    const nk = TK.viz.nice(0, Math.max(res.S.w2 * 1.2, ...cs.map((c) => c.bh)), 5), Y = (v) => T + (h - T - B) * (1 - v / nk.hi);
    let s = "", lx = L;
    [["Wave 1", ST.w1.c], ["Wave 2", ST.w2.c], ["Wave 3", ST.w3.c], ["Risk", ST.m2m.c], ["Hold", ST.cov.c], ["Off the list", ST.nocov.c]].forEach(([t, c]) => { s += `<rect x="${lx}" y="6" width="12" height="12" rx="3" fill="${c}"/><text x="${lx + 17}" y="16" class="vs">${t}</text>`; lx += t.length * 6.6 + 32; });
    nk.ticks.forEach((t) => (s += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.viz.tick(t, nk.step)}</text>`));
    cs.forEach((c, i) => { const x = L + i * bw; s += `<rect x="${(x + 0.6).toFixed(1)}" y="${Y(c.bh).toFixed(1)}" width="${Math.max(1, bw - 1.2).toFixed(1)}" height="${Math.max(0, h - B - Y(c.bh)).toFixed(1)}" fill="${ST[c.st].c}"/>`; if (ST[c.st].g === "risk") s += `<text transform="translate(${(x + bw / 2 + 4).toFixed(1)} ${(Y(c.bh) - 5).toFixed(1)}) rotate(-90)" class="vs" paint-order="stroke" stroke="var(--surface)" stroke-width="3" fill="${ST[c.st].c}">${TK.esc(c.name)}</text>`; });
    [[res.S.w1, "wave 1 limit"], [res.S.w2, "wave 2 limit"]].forEach(([v, t]) => (s += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--ink)" stroke-width="1.4" stroke-dasharray="6 4"/><text paint-order="stroke" stroke="var(--surface)" stroke-width="3" x="${L + 6}" y="${Y(v) - 5}" class="vs" fill="var(--ink)">${t}: ${v} Erl</text>`));
    s += `<text x="${L}" y="${h - 6}" class="vs">${n} cells, least traffic first, in Erlang at the busy hour</text>`;
    return TK.viz.svg(w, h, s);
  }

  function riskRows(res) { return res.planned.filter((c) => ST[c.st].g === "risk"); }
  function render(res, el) {
    if (res.feeds.length) el.appendChild(TK.ui.card("Feeds missing", TK.ui.findings(res.feeds), { note: "Read this first: the waves rest on what is there." }));
    el.append(TK.ui.tiles(tilesOf(res)));
    const mp = mapSvg(res); if (mp) el.appendChild(TK.ui.card(`Switch-off map, ${res.planLabel}`, mp, { svg: mp, png: "Sunset_Map", src: res.covForm === "grid" ? `4G prediction in squares of ${TK.fmt(res.binM, 0)} m, covered from ${res.S.thr} dBm` : "cell positions", note: "Each wedge is a legacy cell coloured by its wave or risk; the squares underneath are the 4G and VoLTE coverage on the same ground." }));
    const rk = rankSvg(res); el.appendChild(TK.ui.card("Order of the switch-off", rk, { svg: rk, png: "Switch_Off_Order", src: "the first cells of each wave, then the risks and holds" }));
    const wv = wavesSvg(res); el.appendChild(TK.ui.card("Waves", wv, { svg: wv, png: "Waves", src: `wave 1 up to ${res.S.w1} Erl, wave 2 up to ${res.S.w2} Erl` }));
    const dp = depSvg(res);
    if (dp) {
      el.appendChild(TK.ui.card("Who still depends on the cells at risk", dp, { svg: dp, png: "Risk_Dependants", src: `from the type codes of ${TK.fmt(res.rec.n)} devices` }));
      el.appendChild(TK.ui.card("What to settle for each cell at risk", TK.ui.table(["Cell", "Risk", "Customers", "Before the switch-off"], riskRows(res).map((c) => [c.name, TK.ui.pill(TAG[c.st], ST[c.st].p), Array.from(c.dep.cust.entries()).map(([n, v]) => `${n.replace(/ \(sample\)$/, "")}: ${v}`).join("; "), c.fix])), { note: "Identities are masked. Users and machines are counted by device and never named; the workbook holds the counts by kind." }));
    }
    const sp = spectrumSvg(res);
    if (sp) { el.appendChild(TK.ui.card("Spectrum freed per cluster and band", sp, { svg: sp, png: "Spectrum_Per_Wave", src: `channels in use times ${MHZ["2G"] * 1000} kHz on 2G or ${MHZ["3G"]} MHz on 3G` })); const bl = res.groups.filter((g) => !g.after); if (bl.length) el.appendChild(TK.ui.card("What keeps each band in use", TK.ui.table(["Cluster", "Band", "MHz", "Cells on the band", "Blocked by"], bl.map((g) => [g.cluster, g.band, Number.isFinite(g.mhz) ? TK.fmt(g.mhz, 1) : "–", g.cells.length, g.blockers.map((c) => `${c.name} (${ST[c.st].s})`).join(", ")]), { num: [2] }), { note: "Clearing these cells frees the band in the cluster." })); }
    const pf = profileSvg(res); if (pf) el.appendChild(TK.ui.card("Traffic left per cell", pf, { svg: pf, png: "Traffic_Left_Per_Cell", src: "mean of the daily busy hour over the last 7 days", note: "Low traffic alone does not clear a cell: a red cell still carries users or machines that cannot move." }));
    el.appendChild(TK.ui.card("Every cell in the plan", TK.ui.table(["Cell", "Status", "Busy hour, Erl", "VoLTE out, %", "VoLTE in, %", "Lose service", "Why"], res.planned.map((c) => [c.name, TK.ui.pill(TAG[c.st] + (c.prov && ST[c.st].g === "wave" ? ", unchecked" : ""), ST[c.st].p), Number.isFinite(c.bh) ? TK.fmt(c.bh, 2) : "–", c.cov ? TK.fmt(c.cov.pOut, 0) : "–", c.cov && Number.isFinite(c.cov.pIn) ? TK.fmt(c.cov.pIn, 0) : "–", c.dep ? c.stranded + c.dep.machine : "–", c.short]), { max: 40, num: [2, 3, 4, 5] }), { note: "Sorted by wave, then by traffic left. The Sunset_Waves workbook adds site, band, trend and data volume." }));
    if (res.other.length) el.appendChild(TK.ui.card("Layers that stay", TK.ui.findings([{ t: `${res.other.length} cell${nS(res.other.length)} on layers that stay`, x: `${TK.uniq(res.other.map((c) => c.tech || "technology unknown")).join(", ")}: ${res.other.slice(0, 8).map((c) => c.name).join(", ")}${res.other.length > 8 ? " and more" : ""}`, tone: "navy" }])));
    if (res.checks.length) el.appendChild(TK.ui.card("Data checks", TK.ui.findings(res.checks)));
  }

  /* ---------- deliverables ---------- */
  const methodRows = (res) => [
    ["Plan", res.S.scope === "both" ? "2G and 3G switched off together" : res.S.scope === "2g" ? "2G first, 3G stays" : "3G first, 2G stays", "your choice"],
    ["VoLTE overlap needed", `${res.S.ovl} % of the cell's area, outdoors and indoors`, "your setting"],
    ["VoLTE coverage level", `RSRP of ${res.S.thr} dBm or more on a 4G server with VoLTE`, "your setting"],
    ["Wave 1 traffic limit", `${res.S.w1} Erl at the busy hour`, "your setting"],
    ["Wave 2 traffic limit", `${res.S.w2} Erl at the busy hour`, "your setting"],
    ["Stranded devices allowed per cell", String(res.S.allow), "your setting; machines are never allowed"],
    ["Busy-hour traffic", "mean of the daily busy hour over the last 7 full days; trend from the weekly means", "computed from your PM"],
    ["Overlap", res.covForm === "grid" ? "share of the cell's best-server bins with VoLTE at the level, outdoors and indoors" : "per-cell percentages from your coverage table", "computed from your coverage file"],
    ["Dependants", "distinct devices seen on the cell; a device that cannot keep voice (or data, for machines) on the layers left is stranded; capability from your device list by type code", "computed from your records"],
    ["Carrier bandwidth", "2G 200 kHz per ARFCN (3GPP TS 45.005 clause 2); 3G 5 MHz per UARFCN (3GPP TS 25.101 clause 5.4)", "standard"],
    ["Band from channel", "ARFCN ranges per 3GPP TS 45.005 clause 2; UARFCN ranges per 3GPP TS 25.101", "standard"],
    ["Reissue", "run it again with the next weeks of PM and records: cells move between waves as traffic and devices move", ""],
  ];
  const wavesXlsx = (res) => TK.xlsx.write([
    { name: "Waves", headers: ["Status", "Order in wave", "Cell", "Technology", "Site", "Cluster", "Band", "Busy-hour traffic (Erl)", "Trend (% per week)", "Data per day (MB)", "VoLTE outdoors (%)", "VoLTE indoors (%)", "Devices seen", "Stranded users", "Machines", "Unknown devices", "Why", "Before the switch-off", "Dependants checked"], rows: res.planned.map((c) => [ST[c.st].t, c.order || "", c.name, c.tech, c.site, c.cluster, c.band, Number.isFinite(c.bh) ? Math.round(c.bh * 100) / 100 : "", c.tr ? r1(c.tr.trend) : "", r0(c.dataDay), c.cov ? r1(c.cov.pOut) : "", c.cov ? r1(c.cov.pIn) : "", c.dep ? c.dep.n : "", c.dep ? c.stranded : "", c.dep ? c.dep.machine : "", c.dep ? c.dep.unknown : "", c.why, c.fix, c.prov ? "no" : "yes"]), flagCol: 0 },
    { name: "Per wave", headers: ["Wave", "Cells", "2G cells", "3G cells", "Busy-hour traffic moved (Erl)", "Cells off after the wave", "Sites with the planned layers gone", "Bands cleared", "MHz freed"], rows: res.waves.map((w) => [`Wave ${w.w}`, w.n, w.g2, w.g3, r1(w.erl), w.cum, w.sites, w.bands.map((g) => `${g.cluster} ${g.band}`).join("; "), Math.round(w.mhz * 10) / 10]) },
    { name: "Not in this plan", headers: ["Cell", "Technology", "Why"], rows: res.other.map((c) => [c.name, c.tech || "unknown", c.tech ? `${c.tech} stays in this plan` : "technology not found: add it to the cell list"]) },
    { name: "Settings and method", headers: ["Item", "Value", "Source"], rows: methodRows(res) },
  ], { title: "Sunset waves" });
  const wavesKml = (res) => {
    const st = Object.keys(ST).map((k) => ({ id: k, color: ST[k].x }));
    const polys = [], points = [];
    res.planned.forEach((c) => { const la = Number.isFinite(c.lat) ? c.lat : c.cov && c.cov.lat, lo = Number.isFinite(c.lon) ? c.lon : c.cov && c.cov.lon; if (!Number.isFinite(la)) return; const desc = `${ST[c.st].t}. ${Number.isFinite(c.bh) ? TK.fmt(c.bh, 2) + " Erl" : "No traffic data"}. ${c.why}`; if (Number.isFinite(c.az)) polys.push({ name: c.name, desc, style: c.st, coords: TK.geo.sector(la, lo, c.az, 60, c.tech === "3G" ? 0.25 : 0.4, 10) }); else points.push({ name: c.name, desc, style: c.st, lat: la, lon: lo }); });
    return TK.geo.kml("Sunset waves", { styles: st, polys, points });
  };
  const riskXlsx = (res) => {
    const row = (c) => [c.name, c.tech, c.site, ST[c.st].t, c.dep.n, c.dep.legacy, c.dep.novolte, c.dep.fwt, c.dep.machine, c.dep.unknown, Array.from(c.dep.cust.entries()).map(([n, v]) => `${n} ${v}`).join("; "), c.fix];
    const cellRows = res.planned.filter((c) => c.dep && ST[c.st].g === "risk").map(row);
    const within = res.planned.filter((c) => c.dep && c.risk && ST[c.st].g !== "risk").map((c) => row(c).slice(0, 11).concat([ST[c.st].g === "wave" ? "Within your limit: these devices still lose voice at the switch-off; reach them before it" : c.fix]));
    const devRows = []; res.planned.forEach((c) => { if (!c.dep) return; c.dep.tc.forEach((n, k) => { const [tac, cls] = k.split("|"); if (cls === "ok") return; const d = res.devDb.get(tac); devRows.push([c.name, ST[c.st].t, tac, d ? d.brand : "", d ? d.model : "", d ? d.typeTxt : "", d ? d.techTxt : "", d ? (d.volte ? "yes" : "no") : "", res.CL[cls], n]); }); });
    return TK.xlsx.write([
      { name: "Risk cells", headers: ["Cell", "Technology", "Site", "Status", "Devices seen", cap(res.CL.legacy), "4G phones without VoLTE", "Fixed wireless terminals", "Machines", "Unknown type codes", "Customers", "Before the switch-off"], rows: cellRows, flagCol: 3 },
      { name: "Within your limit", headers: ["Cell", "Technology", "Site", "Status", "Devices seen", cap(res.CL.legacy), "4G phones without VoLTE", "Fixed wireless terminals", "Machines", "Unknown type codes", "Customers", "Note"], rows: within },
      { name: "Devices per cell", headers: ["Cell", "Status", "Type code (TAC)", "Brand", "Model", "Device type", "Technologies", "VoLTE", "Would lose", "Devices"], rows: devRows },
      { name: "Machine customers", headers: ["Customer", "Service", "Devices seen on the legacy layers", "Can move", "Would lose service", "Cells", "Contracted devices", "Account team", "Migration status"], rows: res.custs.map((k) => [k.name, k.service, k.seen, k.movable, k.stranded, Array.from(k.cells.keys()).join(", "), Number.isFinite(k.contracted) ? k.contracted : "", k.team, k.status]) },
      { name: "Type codes to look up", headers: ["Type code (TAC)", "Devices", "Cells"], rows: Array.from(res.unkTac.values()).sort((a, b) => b.n - a.n).map((u) => [u.tac, u.n, Array.from(u.cells).join(", ")]) },
      { name: "Held cells", headers: ["Cell", "Status", "Why", "Before the switch-off"], rows: res.planned.filter((c) => ["hold", "off"].includes(ST[c.st].g)).map((c) => [c.name, ST[c.st].t, c.why, c.fix]) },
    ], { title: "Sunset risk list" });
  };
  async function riskDoc(res, fmt) {
    const risk = res.planned.filter((c) => ST[c.st].g === "risk"), held = res.planned.filter((c) => ["hold", "off"].includes(ST[c.st].g));
    const users = TK.sum(risk.map((c) => c.stranded)), mach = TK.sum(risk.map((c) => (c.dep ? c.dep.machine : 0)));
    const blocks = [{ tiles: tilesOf(res).map((t) => ({ k: t.k, v: t.v, d: t.d })) }];
    if (res.feeds.length) blocks.push({ callout: { tone: "amber", text: `Feeds missing: ${res.feeds.map((f) => f.t).join(", ")}. ${res.feeds.map((f) => f.x).join(" ")}` } });
    blocks.push({ callout: { tone: risk.length ? "red" : "green", text: risk.length ? `${risk.length} cell${nS(risk.length)} cannot be switched off yet: ${users} user device${nS(users)} would lose voice and ${mach} machine${nS(mach)} would lose service.` : "No cell in the plan strands users or machines beyond your limits." } });
    const dp = depSvg(res); if (dp) blocks.push({ h: "Who depends on each risky cell" }, { svg: dp, caption: "Devices per cell by what they would lose; the customers or models behind them on the right" });
    if (risk.length) blocks.push({ table: { headers: ["Cell", "Risk", "No 4G", "No VoLTE", "Terminals", "Machines", "Unknown", "Before the switch-off"], rows: risk.map((c) => [c.name, cap(ST[c.st].s), String(c.dep.legacy), String(c.dep.novolte), String(c.dep.fwt), String(c.dep.machine), String(c.dep.unknown), c.fix]) } });
    if (res.custs.length) blocks.push({ h: "Machine customers" }, { table: { headers: ["Customer", "Service", "Seen", "Would lose", "Cells", "Team", "Status"], rows: res.custs.map((k) => [k.name, k.service, String(k.seen), String(k.stranded), Array.from(k.cells.keys()).slice(0, 6).join(", "), k.team, k.status]) } });
    const models = new Map(); risk.forEach((c) => c.dep.tc.forEach((n, k) => { const [tac, cls] = k.split("|"); if (cls === "ok") return; models.set(k, (models.get(k) || 0) + n); }));
    if (models.size) blocks.push({ h: "Device models behind the risk" }, { table: { headers: ["Type code", "Model", "Would lose", "Devices"], rows: Array.from(models.entries()).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, n]) => { const [tac, cls] = k.split("|"); const d = res.devDb.get(tac); return [tac, d ? `${d.brand} ${d.model}` : "not in your device list", res.CL[cls], String(n)]; }) } });
    if (res.unkTac.size) blocks.push({ h: "Type codes to look up" }, { table: { headers: ["Type code", "Devices", "Cells"], rows: Array.from(res.unkTac.values()).sort((a, b) => b.n - a.n).map((u) => [u.tac, String(u.n), Array.from(u.cells).slice(0, 6).join(", ")]) } });
    if (held.length) blocks.push({ h: "Cells held or off the list" }, { table: { headers: ["Cell", "Status", "Why", "Before the switch-off"], rows: held.map((c) => [c.name, ST[c.st].t, c.why, c.fix]) } });
    blocks.push({ h: "Method" }, { bullets: methodRows(res).map((r) => `${r[0]}: ${r[1]}${r[2] ? ` (${r[2]})` : ""}`) });
    return TK.makeDoc({ title: "Sunset risk list", subtitle: `${res.planLabel}: ${res.nWave} in waves, ${risk.length} at risk, ${held.length} held or off the list`, meta: TK.reportMeta(TK.S.ctx), blocks }, fmt);
  }
  const savingsXlsx = (res) => {
    const dom = (id) => { try { const el = document.getElementById("m_" + id); return el ? TK.num(el.value) : NaN; } catch (e) { return NaN; } };
    const cost = dom("b"), val = dom("c"), W = res.waves, n = W.length;
    const rows = W.map((w, i) => { const r = i + 2; return [`Wave ${w.w}`, w.n, w.cum, r1(w.erl), w.sites, Math.round(w.mhz * 10) / 10, { f: `B${r}*'Your inputs'!$B$2`, v: Number.isFinite(cost) ? w.n * cost : undefined }, { f: `IF(SUM($F$2:$F$${n + 1})>0,F${r}/SUM($F$2:$F$${n + 1})*'Your inputs'!$B$3,0)` }, { f: `G${r}+H${r}` }]; });
    rows.push(["All waves", { f: `SUM(B2:B${n + 1})` }, "", { f: `SUM(D2:D${n + 1})` }, { f: `SUM(E2:E${n + 1})` }, { f: `SUM(F2:F${n + 1})` }, { f: `SUM(G2:G${n + 1})` }, { f: `SUM(H2:H${n + 1})` }, { f: `SUM(I2:I${n + 1})` }]);
    return TK.xlsx.write([
      { name: "Your inputs", headers: ["Input", "Value", "Unit", "Where it comes from"], rows: [["Yearly running cost per legacy cell", Number.isFinite(cost) ? cost : "", "your currency per cell per year", "Site power, licences, maintenance and transmission for one cell: your finance team"], ["Value of refarmed capacity per year", Number.isFinite(val) ? val : "", "your currency per year", "The capacity the freed spectrum adds on 4G or 5G: your finance team; shared over the waves by MHz freed"]] },
      { name: "Savings per wave", headers: ["Wave", "Cells switched off", "Cells off after the wave", "Busy-hour traffic moved (Erl)", "Sites with the planned layers gone", "MHz freed", "Opex saving per year", "Refarmed capacity value per year", "Annual saving"], rows },
      { name: "Spectrum per band", headers: ["Cluster", "Band", "Technology", "Distinct channels", "MHz", "Cells on the band", "Free after", "Blocked by"], rows: res.groups.map((g) => [g.cluster, g.band, g.tech, g.carriers, Number.isFinite(g.mhz) ? g.mhz : "", g.cells.length, g.after ? `wave ${g.after}` : "blocked", g.blockers.map((c) => `${c.name} (${ST[c.st].t})`).join(", ")]) },
      { name: "Method", headers: ["Item", "Value", "Source"], rows: methodRows(res).concat([["Annual saving", "cells switched off × yearly running cost per cell + value of refarmed capacity", "your figures in 'Your inputs'; the tool supplies the order and the counts"]]) },
    ], { title: "Savings per wave" });
  };

  TK.tool({
    code: "OM-05", name: "Sunset Readiness", cat: "Operations & Maintenance",
    value: "Sorts your 2G and 3G cells into three switch-off waves from the traffic they still carry and the 4G voice coverage over the same ground, and names the cells whose users or machines cannot move yet.",
    who: "For teams that plan the 2G or 3G switch-off.",
    intro: "Load four weeks of hourly traffic and the 4G coverage over the same area. With registration records and a device list, the tool also counts the phones, terminals and machines that would lose service on each cell; subscriber identities are masked as the file is read.",
    seeHint: "The waves on a map, who still depends on each cell at risk, and the spectrum every wave frees",
    tz: 120,
    inputs: [
      { id: "pm", name: "2G and 3G hourly traffic", get: "performance export of your management system (ENM, U2020/MAE, NetAct, UME)", fmt: "3GPP XML, CSV or Excel, hourly for four weeks: time, cell, voice traffic, data volume", accept: ".xml,.csv,.xlsx,.zip,.txt,.gz" },
      { id: "cov", name: "4G and VoLTE coverage", get: "planning tool or measured coverage map", fmt: "CSV or Excel. Either a grid with latitude, longitude, best 2G or 3G server, RSRP outdoors and indoors and VoLTE yes or no, or one row per cell with VoLTE coverage in %", accept: ".csv,.xlsx,.txt" },
      { id: "rec", name: "Legacy registration records", get: "core event records or probe records", fmt: "CSV or Excel for a week: time, IMSI, IMEI, cell or LAC and CI, APN. Only the type code of the IMEI is kept", accept: ".csv,.xlsx,.txt,.zip" },
      { id: "dev", name: "Device capability list", get: "your device database", fmt: "CSV or Excel: type code (TAC), brand, model, device type, technologies, VoLTE yes or no", accept: ".csv,.xlsx,.txt" },
      { id: "cust", name: "Machine customer list", get: "enterprise and machine teams", fmt: "CSV or Excel: customer, service, IMSI prefix, APN, team, status", accept: ".xlsx,.csv,.txt", optional: true },
      { id: "cells", name: "Legacy cell list", get: "planning tool or configuration export", fmt: "CSV or Excel: cell, site, technology, band, channels, LAC, CI, latitude, longitude, azimuth, cluster", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "scope", name: "Switch-off plan", get: "your switch-off strategy", fmt: "Which legacy layers go, and which stays", choice: [["both", "2G and 3G together"], ["2g", "2G first, 3G stays"], ["3g", "3G first, 2G stays"]] },
      { id: "ovl", name: "VoLTE overlap needed", get: "your switch-off policy", fmt: "Share of the cell's area with VoLTE, outdoors and indoors", field: { type: "number", value: 95, unit: "%", step: 1, min: 0, sample: true } },
      { id: "thr", name: "VoLTE coverage level", get: "your coverage design rule", fmt: "RSRP a square needs to count as covered", field: { type: "number", value: -110, unit: "dBm", step: 1, sample: true } },
      { id: "w1", name: "Wave 1 traffic limit", get: "your switch-off policy", fmt: "Busy-hour traffic left for wave 1", field: { type: "number", value: 1.5, unit: "Erl", step: 0.1, min: 0, sample: true } },
      { id: "w2", name: "Wave 2 traffic limit", get: "your switch-off policy", fmt: "Busy-hour traffic left for wave 2", field: { type: "number", value: 3, unit: "Erl", step: 0.1, min: 0, sample: true } },
      { id: "allow", name: "Stranded devices allowed per cell", get: "your switch-off policy", fmt: "Phones and terminals that would lose voice; machines are never allowed", field: { type: "number", value: 5, unit: "devices", step: 1, min: 0, sample: true } },
      { id: "ctr", name: "Counters used", get: "your counter names", fmt: "voice: name (Erl, s or min); data: name (MB, kB or GB). Leave it empty to find them by their unit", field: { type: "text", value: "voice: voice_traffic_erl (Erl); data: data_volume_mb (MB)", sample: true } },
    ],
    steps: ["Integrity check", "Masking verified", "Busy hours per cell", "Overlap matched", "Dependants counted", "Waves sequenced"],
    miss: "A cell without coverage data never enters a wave. Without registration records the waves rest on traffic and coverage alone and are marked unchecked.",
    limits: ["A coverage prediction is a calculation. Drive or measure the first cells of a wave before you switch them off.", "A device that did not register during the days in the records is not counted, for example a meter that reports once a month.", "Roaming agreements, emergency calls and duties of your licence are not checked here.", "VoLTE support is taken from your device list. Whether the subscription has VoLTE switched on is a separate check."],
    sources: [["3GPP TS 45.005", "https://www.3gpp.org/dynareport/45005.htm", "2G channel numbers and the 200 kHz carrier spacing"], ["3GPP TS 25.101", "https://www.3gpp.org/dynareport/25101.htm", "3G channel numbers and the 5 MHz carrier spacing"], ["3GPP TS 23.003", "https://www.3gpp.org/dynareport/23003.htm", "the type allocation code in the first eight digits of an IMEI"]],
    sample, run, render,
    facts: (r) => { const L = (k) => r.planned.filter((c) => c.st === k).map((c) => c.name).sort().join(" "); return { cells: r.planned.length, wave_1: L("w1"), wave_2: L("w2"), wave_3: L("w3"), machines: L("m2m"), users: L("users"), unknown: L("unk"), held_coverage: L("cov"), held_volte: L("volte"), no_coverage_data: L("nocov"), no_traffic_data: L("nopm"), erl_wave_1: r.waves[0].erl, devices: r.rec.n, lose_service: r.hasRec ? KEYS.map((k) => TK.sum(r.planned.map((c) => c.dep[k]))).join(" ") : "", first_in_wave_1: r.waves[0].n ? r.waves[0].cells[0].name : "", bands_freed: r.groups.filter((g) => g.after).map((g) => `${g.cluster}/${g.band}/${g.mhz}/${g.after}`).sort().join(" ") }; },
    verdict: (r) => {
      const n = (k) => r.planned.filter((c) => c.st === k).length, risk = r.planned.filter((c) => ST[c.st].g === "risk"), held = r.planned.length - r.nWave - risk.length, w1 = n("w1"), N = r.planned.length;
      const a = w1 ? `<b>${w1} of ${N} cells can go in wave 1</b>${r.hasRec ? "" : ", counted on traffic and coverage only"}; ${n("w2")} follow${n("w2") === 1 ? "s" : ""} in wave 2 and ${n("w3")} in wave 3.` : `<b>None of the ${N} cells is ready for wave 1</b>${n("w2") + n("w3") ? `; ${n("w2")} fit${n("w2") === 1 ? "s" : ""} wave 2 and ${n("w3")} wave 3` : ""}.`;
      const x = risk[0], b = x ? ` <b>${risk.length} cell${nS(risk.length)} cannot be switched off yet</b> because of who still depends on ${risk.length === 1 ? "it" : "them"}, first of all ${x.name} (${x.short}).` : r.hasRec ? " No cell strands users or machines beyond your limits." : "";
      return `${a}${b}${held ? ` ${held} more wait${held === 1 ? "s" : ""} for 4G coverage, VoLTE or data.` : ""}`;
    },
    deliver: [
      { name: "Sunset_Waves", fmt: ["xlsx", "kml"], desc: "Every cell with its wave, traffic, coverage and the reason, as a workbook or as sectors on a map.", make: async (res, f) => (f === "kml" ? wavesKml(res) : wavesXlsx(res)) },
      { name: "Risk_List", fmt: ["pdf", "xlsx"], desc: "The cells that cannot go yet, with device models, customers and what to settle first.", make: async (res, f) => (f === "xlsx" ? riskXlsx(res) : riskDoc(res, f)) },
      { name: "Savings_Per_Wave", fmt: ["xlsx"], desc: "A workbook with formulas: enter your running cost and spectrum value, and read the saving per wave.", make: async (res) => savingsXlsx(res) },
    ],
    money: { terms: [{ id: "a", label: "Cells switched off", auto: (res) => res.nWave }, { id: "b", label: "Yearly running cost per cell" }, { id: "c", label: "Value of refarmed capacity" }], ops: ["×", "+"], expr: "a*b+c", result: "Annual saving", note: "Take the running cost of one cell from your own books: power, rent share, licences and support that really stop." },
    tech: ["Before the first date for a 2G or 3G switch-off is announced", "To give the enterprise team the list of machine customers to call", "To show which few cells keep a whole band in use", "Every month until the last wave, as traffic and devices move"],
  });
})();
