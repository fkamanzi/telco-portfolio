
/* OM-06 Site Energy Baseline */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  const H = 3600000, DAY = 86400000, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const IPCC = { ef: 74.1, ncv: 43.0, ref: "IPCC 2006 Guidelines for National Greenhouse Gas Inventories, Vol. 2, Ch. 1, Table 1.4 (gas/diesel oil 74.1 t CO2/TJ) and Table 1.2 (net calorific value 43.0 TJ/Gg); the same values are in Regulation (EU) 2018/2066, Annex VI, Table 1" };
  const SRC = { grid: { n: "Grid", c: "var(--navy)" }, gen: { n: "Diesel generator", c: "var(--amber)" }, pv: { n: "Solar", c: "var(--green)" } };
  const TYPE = { sleep: { t: "Sleep", c: "var(--blue)", p: "navy" }, mains: { t: "Fuel: mains up", c: "var(--amber)", p: "amber" }, burn: { t: "Fuel: burn rate", c: "var(--red)", p: "red" }, cool: { t: "Review: cooling", c: "var(--purple)", p: "purple" } };
  const pctT = (v) => (v > 0 && v < 0.1 ? "under 0.1" : TK.fmt(v, 1));
  const p2 = (n) => String(n).padStart(2, "0"), hh = (h) => `${p2(((h % 24) + 24) % 24)}:00`;
  const OFF = () => TK.time.defaultOffset * 60000, lhour = (t) => new Date(t + OFF()).getUTCHours(), lday = (t) => Math.floor((t + OFF()) / DAY);
  const mkey = (t) => { const d = new Date(t + OFF()); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}`; }, mlab = (k) => { const [y, m] = k.split("-"); return `${MON[Number(m) - 1]} ${y}`; };
  const ldate = (t) => TK.fmtTime(t + OFF(), { dateOnly: true });
  const dlab = (d) => { const t = new Date(d * DAY); return `${p2(t.getUTCDate())} ${MON[t.getUTCMonth()]}`; };
  const r0 = (v) => (Number.isFinite(v) ? Math.round(v) : ""), r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : ""), r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : "");
  const inWin = (w, h) => (w.h1 > w.h0 ? h >= w.h0 && h < w.h1 : h >= w.h0 || h < w.h1);
  const mad = (a) => { const m = TK.median(a); return TK.median(a.map((x) => Math.abs(x - m))); };

  /* ---------- sample: 24 sites, three months of hourly meter data, generator runs, tank dips, solar yield, two weeks of hourly traffic; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(606), tz = 2 * H, T0 = Date.UTC(2026, 6, 1) - tz, ND = 92, NH = ND * 24;
    const lt = (t) => { const d = new Date(t + tz); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; }, iso = (t) => lt(t).replace(" ", "T") + ":00+02:00";
    const BACKUP = ["S205", "S207", "S212", "S216", "S219", "S221"], OFFG = ["S209", "S218"], BIZ = ["S202", "S206", "S210", "S215", "S220", "S224"], L26 = ["S201", "S204", "S208", "S211", "S214", "S217", "S222", "S223"];
    const D214 = [22, 12, 6, 4, 4, 7, 18, 38, 55, 63, 68, 72, 75, 74, 72, 74, 78, 84, 92, 100, 96, 80, 58, 36];
    const sites = TK.range(24).map((i) => { const id = `S${201 + i}`; return { id, type: OFFG.includes(id) ? "off" : BACKUP.includes(id) ? "backup" : "grid", biz: BIZ.includes(id), base: 2.2 + rnd() * 2.4, cool: 0.5 + rnd() * 1.0, lph: 2.3 + rnd() * 0.6, size: 0.6 + rnd() * 0.9 }; });
    const S = (id) => sites.find((s) => s.id === id);
    Object.assign(S("S214"), { base: 5.4, size: 1.8 }); S("S208").cool = 3.4; S("S217").cool = 3.0;
    const g = (h, c, w) => { const d = Math.min(Math.abs(h - c), 24 - Math.abs(h - c)); return Math.exp(-((d / w) ** 2)); };   // a bump on the 24-hour circle
    const prof = (s, h) => (s.id === "S214" ? D214[h] / 100 : s.biz ? 0.05 + 0.95 * g(h, 13, 4.2) : 0.04 + 0.6 * g(h, 12, 3.5) + 0.96 * g(h, 20.5, 2.6) + 0.35 * g(h, 7.5, 1.5));
    sites.forEach((s) => { s.pmax = Math.max(...TK.range(24).map((h) => prof(s, h))); });
    const tn = (s, h) => prof(s, h) / s.pmax;
    const cells = [];
    sites.forEach((s) => { const bands = [["L800", "coverage"], ["L1800", "capacity"]].concat(L26.includes(s.id) ? [["L2600", "capacity"]] : []).concat(s.id === "S214" ? [["L2100", "capacity"]] : []); bands.forEach(([b, layer]) => [1, 2, 3].forEach((k) => cells.push({ name: `${s.id}_${b}_${k}`, s, band: b, layer }))); });
    const TRIAL = { site: "S203", on: Date.UTC(2026, 8, 1) - tz, cells: 3, kw: 0.19 };
    const cool = (s, t) => { const h = new Date(t + tz).getUTCHours(), day = (t - T0) / DAY; return s.cool * (0.55 + 0.45 * Math.max(0, Math.sin(((h - 9) / 24) * 2 * Math.PI))) * (1.1 - (0.25 * day) / ND); };
    const dcOf = (s, t) => { const h = new Date(t + tz).getUTCHours(); let dc = s.base + 0.5 * s.size * tn(s, h); if (s.id === TRIAL.site && t >= TRIAL.on && h >= 1 && h < 6) dc -= TRIAL.cells * TRIAL.kw * 0.94; return dc; };
    // grid outages at the backup sites; the generator covers them, and at S219 it keeps running after the mains return
    const runs = new Map();
    sites.filter((s) => s.type === "backup").forEach((s) => { const list = []; let t = T0 + rnd() * 3 * DAY, k = 0; while (t < T0 + ND * DAY - DAY) { const a = Math.floor(t / H) * H, b = a + (1 + Math.floor(rnd() * 6)) * H; list.push({ a, b, stop: s.id === "S219" && k % 2 === 1 && k < 18 ? b + (4 + Math.floor(rnd() * 3)) * H : b }); t += (1.5 + rnd() * 4) * DAY; k++; } runs.set(s.id, list); });
    sites.filter((s) => s.type === "off").forEach((s) => { const list = []; for (let d = 0; d < ND; d++) { const d0 = T0 + d * DAY; list.push({ a: d0 + 5 * H, b: d0 + 9 * H, stop: d0 + 9 * H }, { a: d0 + 18 * H, b: d0 + 22 * H, stop: d0 + 22 * H }); } runs.set(s.id, list); });
    const outage = (s, t) => (runs.get(s.id) || []).some((r) => t >= r.a && t < r.b), running = (s, t) => (runs.get(s.id) || []).some((r) => t >= r.a && t < r.stop);
    const met = ["time,site,grid_kwh,gen_kwh,dc_load_kw"], gap211 = [Date.UTC(2026, 7, 10) - tz, Date.UTC(2026, 7, 19) - tz], glitch = Date.UTC(2026, 7, 3, 14) - tz;
    for (let k = 0; k < NH; k++) {
      const t = T0 + k * H, ts = lt(t);
      for (const s of sites) {
        if (s.id === "S211" && t >= gap211[0] && t < gap211[1]) continue;
        const dc = dcOf(s, t), ac = dc / 0.94 + cool(s, t), nz = 1 + 0.03 * rnd.norm(0, 1);
        let g = 0, d = 0;
        if (s.type === "off") d = running(s, t) ? (ac + 2.6) * nz : 0; else if (s.type === "backup" && outage(s, t)) d = (ac + 1.5) * nz; else g = ac * nz;
        if (s.id === "S223" && t === glitch) g = 480;
        met.push(`${ts},${s.id},${g.toFixed(2)},${d.toFixed(2)},${(dc * (1 + 0.02 * rnd.norm(0, 1))).toFixed(2)}`);
      }
    }
    const gen = ["site,start,stop"]; runs.forEach((list, id) => list.forEach((r) => gen.push(`${id},${iso(r.a)},${iso(r.stop)}`)));
    // tank dips at each delivery; S207 loses fuel between deliveries
    const fuel = ["time,site,level_before_l,delivered_l,level_after_l"];
    runs.forEach((list, id) => {
      const s = S(id); let lvl = 640 + Math.floor(rnd() * 100); fuel.push(`${lt(T0 + 8 * H)},${id},${lvl},0,${lvl}`);
      for (let d = 0; d < ND; d++) {
        for (let h = 0; h < 24; h++) { const t = T0 + d * DAY + h * H; if (running(s, t)) lvl -= outage(s, t) || s.type === "off" ? s.lph + 0.06 * (dcOf(s, t) / 0.94 + cool(s, t)) : 1.1; }
        if (id === "S207" && d % 30 === 12) lvl -= 90 + Math.floor(rnd() * 30);
        if (lvl < 300 && d < ND - 1) { const before = Math.round(lvl), del = Math.round((960 - lvl) / 10) * 10; fuel.push(`${lt(T0 + d * DAY + 10 * H + Math.floor(rnd() * 3) * H)},${id},${before},${del},${before + del}`); lvl = before + del; }
      }
      fuel.push(`${lt(T0 + (ND - 1) * DAY + 20 * H)},${id},${Math.round(lvl)},0,${Math.round(lvl)}`);
    });
    const solar = ["date,site,pv_kwh"]; sites.filter((s) => s.type === "off").forEach((s) => { for (let d = 0; d < ND; d++) solar.push(`${lt(T0 + d * DAY).slice(0, 10)},${s.id},${(7 * (3.6 + rnd() * 2.0)).toFixed(1)}`); });
    // hourly traffic per cell, 17 to 30 September; at S203 the capacity cells sleep 01:00 to 06:00
    const P0 = Date.UTC(2026, 8, 17) - tz, pm = ["time,site,cell,dl_volume_mb"];
    for (let k = 0; k < 14 * 24; k++) {
      const t = P0 + k * H, d = new Date(t + tz), h = d.getUTCHours(), we = d.getUTCDay() === 0 || d.getUTCDay() === 6 ? 0.9 : 1, ts = lt(t);
      sites.forEach((s) => { const tot = s.size * 900 * tn(s, h) * we * (1 + 0.08 * rnd.norm(0, 1)); const cs = cells.filter((c) => c.s === s), cov = cs.filter((c) => c.layer === "coverage"), cap = cs.filter((c) => c.layer === "capacity"); const asleep = s.id === TRIAL.site && h >= 1 && h < 6; cs.forEach((c) => { const share = asleep ? (c.layer === "coverage" ? 1 / cov.length : 0) : c.layer === "coverage" ? 0.45 / cov.length : 0.55 / cap.length; pm.push(`${ts},${s.id},${c.name},${Math.max(0, tot * share * (0.85 + 0.3 * rnd())).toFixed(1)}`); }); });
    }
    return {
      meter: [{ name: "site_power_hourly_jul-sep.csv", data: met.join("\r\n") }],
      gen: [{ name: "generator_runs_jul-sep.csv", data: gen.join("\r\n") }],
      fuel: [{ name: "fuel_tank_dips_and_deliveries.csv", data: fuel.join("\r\n") }, { name: "solar_controller_daily.csv", data: solar.join("\r\n") }],
      pm: [{ name: "lte_hourly_traffic_per_cell_2w.csv", data: pm.join("\r\n") }],
      cells: [{ name: "cells_and_layers.csv", data: TK.csv.stringify(["cell", "site", "band", "layer"], cells.map((c) => [c.name, c.s.id, c.band, c.layer])) }],
      trials: [{ name: "energy_feature_trials.csv", data: TK.csv.stringify(["site", "feature", "switched_on", "cells"], [[TRIAL.site, "capacity cells sleep at night", "2026-09-01", TRIAL.cells]]) }],
    };
  }

  /* ---------- readers ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  const siteCol = (tb) => tb.idx([/^(site|site[ _]?(id|name|code)|station|tower|location)$/i, /site/i]);
  const timeCol = (tb) => tb.idx([/^(time|timestamp|date[ _]?time|start[ _]?time|reading[ _]?time|interval[ _]?start|date)$/i, /time|date/i]);
  const meterCols = (Hd) => Hd.map((h, i) => { const x = String(h).toLowerCase(); const src = /solar|(^|[^a-z])pv([^a-z]|$)/.test(x) ? "pv" : /gen|(^|[^a-z])dg([^a-z]|$)|diesel/.test(x) ? "gen" : /grid|mains|utility|(^|[^a-z])eb([^a-z]|$)|ac[ _]?in/.test(x) ? "grid" : /(^|[^a-z])dc([^a-z]|$)|load|rectifier|telecom/.test(x) ? "load" : ""; const kind = /kwh|energy|(^|[^a-z])wh([^a-z]|$)/.test(x) ? "E" : /kw([^a-z]|$)|power/.test(x) ? "P" : /amp|current|(^|_)a$/.test(x) ? "A" : ""; return src && kind ? { i, h: String(h), src, kind } : null; }).filter(Boolean);
  async function readMeters(ctx, files) {
    const raw = new Map(), info = { files: [], cols: [], rows: 0, noTime: 0 };
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const ti = timeCol(tb), si = siteCol(tb), Hd = tb.headers.map(String); let mc = meterCols(Hd); const vi = Hd.findIndex((h) => /volt|(^|_)v$/i.test(h));
      mc = mc.filter((c) => !(c.kind !== "E" && mc.some((x) => x.src === c.src && x.kind === "E")));   // an energy column wins over a power column for the same source
      if (ti < 0 || si < 0 || !mc.length) { info.files.push(`${f.name}: needs time, site and energy or power columns`); continue; }
      mc.forEach((c) => info.cols.push(`${c.h} as ${c.src === "load" ? "DC load" : SRC[c.src].n} ${c.kind === "E" ? "kWh" : c.kind === "P" ? "kW" : "A × V"}`));
      tb.rows.forEach((r) => {
        const t = TK.parseTime(r[ti]); if (!Number.isFinite(t)) { info.noTime++; return; } const s = String(r[si] === undefined ? "" : r[si]).trim(); if (!s) return;
        info.rows++; let a = raw.get(s); if (!a) { a = []; raw.set(s, a); }
        const v = {}; mc.forEach((c) => { let x = TK.num(r[c.i]); if (c.kind === "A") x = Number.isFinite(x) && vi >= 0 ? (x * Math.abs(TK.num(r[vi]))) / 1000 : NaN; if (Number.isFinite(x)) v[c.src + (c.kind === "E" ? "E" : "P")] = x; }); a.push({ t, v });
      });
      info.files.push(`${f.name}: ${TK.fmt(tb.rows.length)} rows`);
    }
    const sites = new Map();
    raw.forEach((a, id) => {
      a.sort((x, y) => x.t - y.t);
      const dts = []; for (let i = 1; i < Math.min(a.length, 800); i++) if (a[i].t > a[i - 1].t) dts.push(a[i].t - a[i - 1].t);
      const step = TK.median(dts) || H, slot = step > 6 * H ? DAY : H;
      const st = { id, step, slot, hours: new Map(), flags: [], resets: 0, spread: 0, cum: [] };
      const put = (t, src, e) => { const k = slot === DAY ? lday(t) * DAY - OFF() : Math.floor(t / H) * H; let x = st.hours.get(k); if (!x) { x = {}; st.hours.set(k, x); } x[src] = (x[src] || 0) + e; };
      TK.uniq(a.flatMap((x) => Object.keys(x.v))).forEach((key) => {
        const src = key.slice(0, -1), isE = key.endsWith("E"), ser = a.filter((x) => Number.isFinite(x.v[key])).map((x) => [x.t, x.v[key]]); if (!ser.length) return;
        let cum = false;
        if (isE && ser.length > 10) { const d = []; for (let i = 1; i < ser.length; i++) d.push(ser[i][1] - ser[i - 1][1]); const pos = d.filter((x) => x > 0); cum = d.filter((x) => x >= 0).length / d.length >= 0.95 && pos.length > 0 && TK.median(ser.map((x) => x[1])) > 20 * TK.median(pos); }
        if (cum) { st.cum.push(src); for (let i = 1; i < ser.length; i++) { const dt = ser[i][0] - ser[i - 1][0], de = ser[i][1] - ser[i - 1][1]; if (de < 0) { st.resets++; st.flags.push({ t: ser[i][0], src, kind: "register reset", v: de }); continue; } const n = Math.max(1, Math.round(dt / step)); if (n > 1) st.spread++; for (let k = 0; k < n; k++) put(ser[i - 1][0] + k * step, src, de / n); } }
        else ser.forEach(([t, v]) => put(t, src, isE ? v : (v * step) / H));
      });
      ["grid", "gen", "pv", "load"].forEach((src) => { const pos = Array.from(st.hours.values()).map((x) => x[src]).filter((v) => v > 0); if (pos.length < 24) return; const lim = Math.max(3 * TK.quantile(pos, 0.95), 10 * TK.median(pos)); st.hours.forEach((x, k) => { const v = x[src]; if (v === undefined) return; if (v < 0 || v > lim) { st.flags.push({ t: k, src, kind: v < 0 ? "negative" : "impossible jump", v }); delete x[src]; x.bad = true; } }); });
      sites.set(id, st);
    });
    return { sites, info };
  }
  async function readGen(ctx, files) {
    const ev = new Map(), cnt = new Map(), info = { files: [], form: "" };
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const si = siteCol(tb), a = tb.idx([/^(start|start[ _]?time|started|on|from|begin)$/i, /start/i]), b = tb.idx([/^(stop|stop[ _]?time|stopped|end|end[ _]?time|off|to)$/i, /stop|end/i]), rh = tb.idx([/run[ _]?hours?|hour[ _]?meter|engine[ _]?hours|(^|[^a-z])hrs([^a-z]|$)/i]), ti = timeCol(tb);
      if (si >= 0 && a >= 0 && b >= 0) { info.form = info.form || "events"; tb.rows.forEach((r) => { const s = String(r[si] || "").trim(), x = TK.parseTime(r[a]), y = TK.parseTime(r[b]); if (!s || !Number.isFinite(x) || !Number.isFinite(y) || y <= x) return; if (!ev.has(s)) ev.set(s, []); ev.get(s).push({ a: x, b: y }); }); info.files.push(`${f.name}: ${tb.rows.length} runs`); }
      else if (si >= 0 && rh >= 0 && ti >= 0) { info.form = info.form || "counter"; tb.rows.forEach((r) => { const s = String(r[si] || "").trim(), t = TK.parseTime(r[ti]), v = TK.num(r[rh]); if (!s || !Number.isFinite(t) || !Number.isFinite(v)) return; if (!cnt.has(s)) cnt.set(s, []); cnt.get(s).push([t, v]); }); info.files.push(`${f.name}: run-hour counter readings`); }
      else info.files.push(`${f.name}: needs site with start and stop, or site, time and run hours`);
    }
    ev.forEach((l) => l.sort((x, y) => x.a - y.a));
    return { ev, cnt, info };
  }
  async function readFuelSolar(ctx, files) {
    const fuel = new Map(), pv = new Map(), info = { files: [] };
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const Hd = tb.headers.map((h) => String(h).toLowerCase()), fi = (fn) => Hd.findIndex(fn), si = siteCol(tb), ti = timeCol(tb);
      const pc = fi((h) => /pv|solar/.test(h) && /kwh|energy|yield/.test(h)), lb = fi((h) => /before|pre|opening/.test(h) && /level|tank|dip|stock/.test(h)), la = fi((h) => /after|post|closing/.test(h) && /level|tank|dip|stock/.test(h)), lv = fi((h) => /^(level|tank[ _]?level|dip|stock)([ _]?l(itres)?)?$/.test(h)), dl = fi((h) => /deliver|refill|filled|supplied|quantity|qty/.test(h) && !/level/.test(h));
      if (si < 0 || ti < 0) { info.files.push(`${f.name}: needs site and date columns`); continue; }
      if (pc >= 0) { tb.rows.forEach((r) => { const s = String(r[si] || "").trim(), t = TK.parseTime(r[ti]), v = TK.num(r[pc]); if (!s || !Number.isFinite(t) || !Number.isFinite(v) || v < 0) return; if (!pv.has(s)) pv.set(s, []); pv.get(s).push([t, v]); }); info.files.push(`${f.name}: solar yield, ${tb.rows.length} rows`); }
      if (dl >= 0 || lb >= 0 || lv >= 0) { tb.rows.forEach((r) => { const s = String(r[si] || "").trim(), t = TK.parseTime(r[ti]); if (!s || !Number.isFinite(t)) return; if (!fuel.has(s)) fuel.set(s, []); fuel.get(s).push({ t, del: dl >= 0 ? TK.num(r[dl]) || 0 : 0, before: lb >= 0 ? TK.num(r[lb]) : NaN, after: la >= 0 ? TK.num(r[la]) : NaN, level: lv >= 0 ? TK.num(r[lv]) : NaN }); }); info.files.push(`${f.name}: fuel records, ${tb.rows.length} rows${lb >= 0 || lv >= 0 ? " with tank levels" : ""}`); }
      if (pc < 0 && dl < 0 && lb < 0 && lv < 0) info.files.push(`${f.name}: neither fuel deliveries or tank levels nor solar yield`);
    }
    fuel.forEach((l) => l.sort((x, y) => x.t - y.t));
    return { fuel, pv, info };
  }
  const fuelUse = (recs) => {
    let used = 0, unrec = 0, spans = []; const lvl = (r, k) => (Number.isFinite(r[k]) ? r[k] : Number.isFinite(r.level) ? r.level : NaN);
    let tank = false;
    for (let i = 0; i + 1 < recs.length; i++) { const a = recs[i], b = recs[i + 1]; const x = Number.isFinite(lvl(a, "after")) ? lvl(a, "after") : Number.isFinite(a.before) ? a.before + a.del : NaN, y = lvl(b, "before"); if (Number.isFinite(x) && Number.isFinite(y)) { tank = true; if (y > x + 5) unrec++; else { used += x - y; spans.push([a.t, b.t]); } } }
    if (!tank) { used = TK.sum(recs.slice(1).map((r) => r.del)); spans = [[recs[0].t, recs[recs.length - 1].t]]; }   /* a stretch with an unrecorded delivery counts neither litres nor hours */
    return { used, tank, unrec, spans, cover: TK.sum(spans.map(([a, z]) => z - a)), from: recs[0].t, to: recs[recs.length - 1].t, delivered: TK.sum(recs.map((r) => r.del)), n: recs.length };
  };
  async function readCells(ctx, files) {
    const m = new Map();
    for (const f of files || []) for (const tb of await tablesOf(f)) { const c = tb.idx([/^(cell|cell[ _]?name|cellname)$/i, /cell/i]), s = siteCol(tb), b = tb.idx([/^(band|freq(uency)?[ _]?band|layer[ _]?band|carrier)$/i, /band/i]), l = tb.idx([/^(layer|role|function|type)$/i]); if (c < 0) continue; tb.rows.forEach((r) => { const n = String(r[c] || "").trim(); if (n) m.set(n.toUpperCase(), { name: n, site: s >= 0 ? String(r[s] || "").trim() : "", band: b >= 0 ? String(r[b] || "").trim() : "", layer: l >= 0 ? String(r[l] || "").trim().toLowerCase() : "" }); }); }
    return m;
  }
  async function readTraffic(ctx, files, cells, want, siteSet) {
    const per = new Map(), cellsOf = new Map(), info = { files: [], counter: "", days: 0, from: Infinity, to: -Infinity };
    for (const f of files || []) {
      const ds = await TK.kpi.load(ctx, [f]); if (!ds.rows.length) { info.files.push(`${f.name}: no rows`); continue; }
      const c = (want && ds.counters.find((x) => x.toLowerCase() === want.toLowerCase())) || (want ? null : ds.counters.find((x) => /volume|(^|[^a-z])mb([^a-z]|$)|byte|prb|users|traffic|erl/i.test(x)));
      if (!c) ctx.fail(want ? `The traffic counter ${want} is not in ${f.name}.` : `No traffic counter was recognised in ${f.name}.`, [{ what: "Traffic counter", how: `Name one of these in that setting: ${ds.counters.slice(0, 8).join(", ")}.` }]); info.counter = c;
      ds.rows.forEach((r) => {
        if (r.counter !== c || !Number.isFinite(r.value) || !Number.isFinite(r.t)) return;
        const xk = r.extra ? Object.keys(r.extra).find((k) => /site|station|node|enodeb|gnodeb/i.test(k)) : null;
        const cl = cells.get(String(r.obj).toUpperCase()); const me = /(?:ManagedElement|MeContext|ENodeBFunction|NE)=([^,]+)/i.exec(r.ldn || "");
        const site = (xk && String(r.extra[xk] || "").trim()) || (cl && cl.site) || (me && me[1]) || (siteSet.has(String(r.obj)) ? String(r.obj) : ""); if (!site) return;
        const hT = Math.floor(r.t / H) * H; let m = per.get(site); if (!m) { m = new Map(); per.set(site, m); } m.set(hT, (m.get(hT) || 0) + r.value);
        if (!cellsOf.has(site)) cellsOf.set(site, new Set()); cellsOf.get(site).add(String(r.obj));
        if (r.t < info.from) info.from = r.t; if (r.t > info.to) info.to = r.t;
      });
      info.files.push(`${f.name}: ${TK.fmt(ds.rows.length)} values`);
    }
    info.days = Number.isFinite(info.from) ? Math.round((info.to + H - info.from) / DAY) : 0;
    return { per, cellsOf, info };
  }
  async function readTrials(ctx, files) {
    const out = [];
    for (const f of files || []) for (const tb of await tablesOf(f)) { const s = siteCol(tb), fe = tb.idx([/^(feature|name|function|measure)$/i, /feature/i]), d = tb.idx([/switched[ _]?on|activat|enabled|start|date|from/i]), c = tb.idx([/^(cells|cell[ _]?count|cells[ _]?asleep|n[ _]?cells)$/i, /cells/i]); if (s < 0 || d < 0) continue; tb.rows.forEach((r) => { const site = String(r[s] || "").trim(), on = TK.parseTime(r[d]); if (site && Number.isFinite(on)) out.push({ site, feature: fe >= 0 ? String(r[fe] || "").trim() : "energy feature", on, cells: c >= 0 ? TK.num(r[c]) : NaN }); }); }
    return out;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const need = (id, label) => { const v = TK.num(o[id]); if (!Number.isFinite(v)) ctx.fail(`Set "${label}": the baseline uses your value, never a default.`, [{ what: label, how: "Your figure; the sample value is only an example." }]); return v; };
    const S = { gef: need("gef", "Grid emission factor"), gsrc: String(o.gsrc || "").trim(), dens: need("dens", "Diesel density"), sleep: need("sleep", "Sleep threshold"), minH: need("minH", "Shortest sleep window"), kw: need("kw", "Power saved per sleeping cell") };
    if (!S.gsrc) ctx.fail("Name the source and year of your grid emission factor: every factor in the CO2 report is cited.", [{ what: "Grid factor source and year", how: "For example your national grid emission factor publication and its year." }]);
    S.dkg = (IPCC.ef * IPCC.ncv / 1000) * S.dens;   // t CO2/TJ × TJ/Gg = kg CO2 per kg of fuel, × kg per litre
    ctx.step(0, "run");
    if (!(F.meter || []).length) ctx.fail("Rectifier and meter readings are needed: the baseline is built on them.", [{ what: "Rectifier and meter readings", how: "Power monitoring system or smart meters: CSV, hourly or daily, 3 to 12 months, with site, time and energy (kWh) or power (kW) per source." }]);
    const M = await readMeters(ctx, F.meter), G = await readGen(ctx, F.gen), FS = await readFuelSolar(ctx, F.fuel), CL = await readCells(ctx, F.cells), TR = await readTraffic(ctx, F.pm, CL, String(o.ctr || "").trim(), new Set(M.sites.keys())), TRI = await readTrials(ctx, F.trials);
    if (!M.sites.size) ctx.fail("No meter reading could be read.", [{ what: "Rectifier and meter readings", how: `Columns needed: site, time, and energy (kWh) or power (kW) per source. ${M.info.files.join("; ")}` }]);
    const all = Array.from(M.sites.values()), from = Math.min(...all.map((s) => Math.min(...s.hours.keys()))), to = Math.max(...all.map((s) => Math.max(...s.hours.keys())));
    ctx.step(0, "ok", `${M.sites.size} sites, ${TK.fmt(M.info.rows)} readings from ${ldate(from)} to ${ldate(to)} local; columns: ${M.info.cols.join(", ")}; ${G.ev.size + G.cnt.size} sites with generator runs; ${FS.fuel.size} with fuel records; ${FS.pv.size} with solar yield; ${TR.per.size ? `traffic (${TR.info.counter}) for ${TR.per.size} sites over ${TR.info.days} days` : "no traffic, so no sleep windows"}`);
    // step 1: gaps and jumps
    ctx.step(1, "run");
    const B = new Map();
    all.forEach((st) => {
      const slot = st.slot, exp = Math.round((to - from) / slot) + 1;
      const hod = {}; ["grid", "gen", "pv", "load"].forEach((src) => { const s = new Array(24).fill(0), n = new Array(24).fill(0); st.hours.forEach((x, k) => { if (x[src] === undefined) return; const h = slot === DAY ? 0 : lhour(k); s[h] += x[src]; n[h]++; }); hod[src] = n.some((v) => v) ? s.map((v, i) => (n[i] ? v / n[i] : NaN)) : null; });
      const srcs = ["grid", "gen", "pv", "load"].filter((s) => hod[s]);
      const est = { grid: 0, gen: 0, pv: 0, load: 0 }, kwh = { grid: 0, gen: 0, pv: 0, load: 0 }, gaps = [], months = new Map();
      let miss = 0, blank = 0, run0 = null;
      const addM = (k, src, v) => { const mk = mkey(k); let m = months.get(mk); if (!m) { m = { grid: 0, gen: 0, pv: 0, load: 0, est: 0 }; months.set(mk, m); } m[src] += v; };
      for (let i = 0; i < exp; i++) {
        const k = from + i * slot, x = st.hours.get(k), h = slot === DAY ? 0 : lhour(k);
        const present = x && srcs.some((s) => x[s] !== undefined);
        if (!present) { miss++; if (run0 === null) run0 = k; } else if (run0 !== null) { gaps.push([run0, k]); run0 = null; }
        srcs.forEach((s) => { const v = x && x[s] !== undefined ? x[s] : null; if (v !== null) { kwh[s] += v; addM(k, s, v); } else if (present && !x.bad && (s === "gen" || s === "pv")) blank++; else { const f = hod[s][h]; if (Number.isFinite(f)) { est[s] += f; kwh[s] += f; addM(k, s, f); addM(k, "est", s === "load" ? 0 : f); } } });
      }
      if (run0 !== null) gaps.push([run0, to + slot]);
      B.set(st.id, { id: st.id, st, slot, exp, miss, cover: 1 - miss / exp, gaps: gaps.filter(([a, b]) => b - a >= 3 * H || slot === DAY), kwh, est, months, hod, days: (exp * slot) / DAY, blank, flags: st.flags });
    });
    // solar from the controllers, by day, when the meters carry none
    FS.pv.forEach((l, id) => { const b = B.get(id); if (!b) return; const inP = l.filter(([t]) => t >= from - DAY && t <= to + DAY); if (b.kwh.pv > 0) { b.pvNote = "solar from the meters; controller yield kept for reconciliation"; b.pvCtl = TK.sum(inP.map((x) => x[1])); return; } inP.forEach(([t, v]) => { b.kwh.pv += v; const mk = mkey(t); const m = b.months.get(mk); if (m) m.pv += v; }); b.pvCtl = TK.sum(inP.map((x) => x[1])); b.pvNote = "solar from the controller logs"; });
    const flagsN = TK.sum(all.map((s) => s.flags.length)), gapSites = Array.from(B.values()).filter((b) => b.miss);
    ctx.step(1, gapSites.length || flagsN ? "warn" : "ok", `${Array.from(B.values()).filter((b) => !b.miss).length} of ${B.size} sites complete; ${gapSites.length} with gaps (${gapSites.slice(0, 4).map((b) => `${b.id} ${TK.fmt(100 * (1 - b.cover), 1)} % missing`).join(", ")}); ${flagsN} reading${nS(flagsN)} flagged and left out (${TK.uniq(all.flatMap((s) => s.flags.map((f) => f.kind))).join(", ") || "none"}); gaps filled from the site's own hour-of-day profile and marked estimated${TK.sum(Array.from(B.values()).map((b) => b.blank)) ? `; ${TK.fmt(TK.sum(Array.from(B.values()).map((b) => b.blank)))} blank generator or solar readings next to other readings counted as zero` : ""}`);
    // step 2: time
    const ts = TK.time.stats; ctx.step(2, "ok", `${TK.fmt(ts.withZone)} timestamps with a zone, ${TK.fmt(ts.noZone)} without, read in ${TK.fmtOffset(TK.time.defaultOffset)}; hours and days counted in local time; interval timestamps read as the start of each interval`);
    // step 3: sources reconciled
    ctx.step(3, "run");
    const genSites = new Set([...G.ev.keys(), ...G.cnt.keys(), ...FS.fuel.keys(), ...Array.from(B.values()).filter((b) => b.kwh.gen > 0).map((b) => b.id)]);
    const fuelR = [];
    genSites.forEach((id) => {
      const b = B.get(id); const recs = FS.fuel.get(id); const ev = G.ev.get(id) || []; const fu = recs && recs.length >= 2 ? fuelUse(recs) : null;
      const runIn = (a, z) => TK.sum(ev.map((e) => Math.max(0, Math.min(e.b, z) - Math.max(e.a, a)))) / H;
      let runH = ev.length ? runIn(from, to + H) : NaN; const cn = G.cnt.get(id); if (!ev.length && cn && cn.length > 1) { cn.sort((x, y) => x[0] - y[0]); runH = TK.sum(cn.slice(1).map((x, i) => Math.max(0, x[1] - cn[i][1]))); }
      const runF = fu && ev.length ? TK.sum(fu.spans.map(([a, z]) => runIn(a, z))) : fu && Number.isFinite(runH) && cn[cn.length - 1][0] > cn[0][0] ? (runH * fu.cover) / (cn[cn.length - 1][0] - cn[0][0]) : runH;
      let mainsH = 0; if (b && ev.length) { const gmed = TK.median(Array.from(b.st.hours.values()).map((x) => x.grid).filter((v) => v > 0)); ev.forEach((e) => { for (let k = Math.ceil(e.a / H) * H; k + H <= e.b; k += H) { const x = b.st.hours.get(k); if (x && x.grid > 0.5 * gmed) mainsH++; } }); }
      const r = { id, b, fu, runH, runF, lph: fu && runF > 0 ? fu.used / runF : NaN, ev: ev.length, mainsH, genKwh: b ? b.kwh.gen : NaN };
      r.lpk = fu && b && b.kwh.gen > 0 ? (fu.used * ((to + H - from) / (fu.cover || 1))) / b.kwh.gen : NaN;
      fuelR.push(r);
    });
    const lphs = fuelR.filter((r) => Number.isFinite(r.lph) && r.runF >= 20).map((r) => r.lph), medL = TK.median(lphs), madL = mad(lphs);
    fuelR.forEach((r) => { r.burnFlag = Number.isFinite(r.lph) && lphs.length >= 4 && r.lph > medL + 3 * Math.max(madL, 0.05 * medL) && r.lph > 1.25 * medL; });
    const loadSites = Array.from(B.values()).filter((b) => b.kwh.load > 0 && b.kwh.grid + b.kwh.gen + b.kwh.pv > 0); loadSites.forEach((b) => (b.dcShare = b.kwh.load / (b.kwh.grid + b.kwh.gen + b.kwh.pv)));
    const shares = loadSites.map((b) => b.dcShare), medS = TK.median(shares), madS = mad(shares);
    loadSites.forEach((b) => { b.coolFlag = shares.length >= 6 && b.dcShare < medS - 3 * Math.max(madS, 0.01) ; if (b.dcShare > 1.02) b.balanceFlag = true; });
    ctx.step(3, fuelR.some((r) => r.burnFlag || r.mainsH) ? "warn" : "ok", `${fuelR.length} generator site${nS(fuelR.length)}: fleet median ${TK.fmt(medL, 2)} L per run hour${fuelR.filter((r) => r.burnFlag).length ? `; ${fuelR.filter((r) => r.burnFlag).map((r) => `${r.id} ${TK.fmt(r.lph, 2)} L/h`).join(", ")} far above it` : ""}${fuelR.filter((r) => r.mainsH).length ? `; generator running with the mains up: ${fuelR.filter((r) => r.mainsH).map((r) => `${r.id} ${r.mainsH} h`).join(", ")}` : ""}; DC load is ${TK.fmt(100 * medS, 0)} % of the site input at the median site${loadSites.filter((b) => b.balanceFlag).length ? `; ${loadSites.filter((b) => b.balanceFlag).length} site${nS(loadSites.filter((b) => b.balanceFlag).length)} with more DC energy than input: meter check` : ""}`);
    // step 4: energy per source
    ctx.step(4, "run");
    const ann = (b) => 365 / b.days;
    const BL = Array.from(B.values()).map((b) => {
      const fr = fuelR.find((r) => r.id === b.id) || null; const litres = fr && fr.fu && fr.fu.cover > 0 ? fr.fu.used * ((to + H - from) / Math.max(DAY, fr.fu.cover)) : NaN;
      const total = b.kwh.grid + b.kwh.gen + b.kwh.pv, estE = b.est.grid + b.est.gen + b.est.pv;
      const type = b.kwh.gen > 0 && b.kwh.grid <= 0.02 * total ? "off-grid" : b.kwh.gen > 0 ? "grid with generator" : "grid";
      const s2 = (b.kwh.grid * S.gef) / 1000, s1 = Number.isFinite(litres) ? (litres * S.dkg) / 1000 : (b.kwh.gen > 0 ? NaN : 0);
      return Object.assign(b, { fr, litres, total, estE, estShare: total ? estE / total : 0, type: type + (b.kwh.pv > 0 ? " + solar" : ""), s1, s2, co2: (Number.isFinite(s1) ? s1 : 0) + s2, kwhYr: total * ann(b), co2Yr: ((Number.isFinite(s1) ? s1 : 0) + s2) * ann(b) });
    }).sort((a, b) => b.kwhYr - a.kwhYr);
    const sumE = (k) => TK.sum(BL.map((b) => b.kwh[k])), litresAll = TK.sum(BL.map((b) => (Number.isFinite(b.litres) ? b.litres : 0)));
    const noLit = BL.filter((b) => b.kwh.gen > 0 && !Number.isFinite(b.litres));
    ctx.step(4, BL.some((b) => b.estE > 0) || noLit.length ? "warn" : "ok", `${TK.fmt(sumE("grid") / 1000, 1)} MWh grid, ${TK.fmt(sumE("gen") / 1000, 1)} MWh generator, ${TK.fmt(sumE("pv") / 1000, 1)} MWh solar; ${TK.fmt(litresAll, 0)} L diesel from the fuel records${fuelR.some((r) => r.fu && r.fu.unrec) ? `, without ${TK.sum(fuelR.map((r) => (r.fu ? r.fu.unrec : 0)))} stretch${nS(TK.sum(fuelR.map((r) => (r.fu ? r.fu.unrec : 0))), "es")} where the tank rose with no delivery recorded` : ""}; ${BL.filter((b) => b.estE > 0).length} site${nS(BL.filter((b) => b.estE > 0).length)} partly estimated (${TK.fmt((100 * TK.sum(BL.map((b) => b.estE))) / Math.max(1, TK.sum(BL.map((b) => b.total))), 1)} % of all kWh)${noLit.length ? `; ${noLit.length} generator site${nS(noLit.length)} with no fuel records: Scope 1 not computed for them` : ""}`);
    // step 5: CO2
    const s1 = TK.sum(BL.map((b) => (Number.isFinite(b.s1) ? b.s1 : 0))), s2 = TK.sum(BL.map((b) => b.s2));
    ctx.step(5, "ok", `${TK.fmt(s1 + s2, 1)} t CO2 over ${TK.fmt((to + H - from) / DAY, 0)} days: ${TK.fmt(s1, 1)} t from diesel (${TK.fmt(S.dkg, 3)} kg/L: IPCC 2006 default with your density ${S.dens} kg/L) and ${TK.fmt(s2, 1)} t from the grid (${S.gef} kg/kWh: ${S.gsrc})`);
    // sleep windows from traffic
    const profiles = new Map();
    TR.per.forEach((m, id) => {
      const s = new Array(24).fill(0), n = new Array(24).fill(0); m.forEach((v, t) => { const h = lhour(t); s[h] += v; n[h]++; }); const tr = s.map((v, i) => (n[i] ? v / n[i] : NaN)); const mx = Math.max(...tr.filter(Number.isFinite)); if (!(mx > 0)) return;
      const pct = tr.map((v) => (100 * v) / mx), low = pct.map((v) => Number.isFinite(v) && v < S.sleep);
      let best = null; for (let h0 = 0; h0 < 24; h0++) { if (!low[h0] || low[(h0 + 23) % 24]) continue; let L = 0; while (L < 24 && low[(h0 + L) % 24]) L++; if (!best || L > best.n) best = { h0, h1: (h0 + L) % 24, n: L }; }
      const b = B.get(id); let pw = null; if (b && b.slot === H) { const ps = new Array(24).fill(0), pn = new Array(24).fill(0); const useLoad = b.kwh.load > 0; b.st.hours.forEach((x, k) => { if (k < TR.info.from - 14 * DAY) return; const v = useLoad ? x.load : (x.grid || 0) + (x.gen || 0); if (useLoad ? v === undefined : x.grid === undefined && x.gen === undefined) return; ps[lhour(k)] += v; pn[lhour(k)]++; }); const pwr = ps.map((v, i) => (pn[i] ? v / pn[i] : NaN)), pmx = Math.max(...pwr.filter(Number.isFinite)); pw = pwr.map((v) => (100 * v) / pmx); }
      profiles.set(id, { pct, pw, win: best && best.n >= S.minH && best.n < 24 ? best : null, tr });
    });
    // energy feature trials: before and after, with the hours outside the window as the control
    const trials = TRI.map((t) => {
      const b = B.get(t.site), p = profiles.get(t.site), w = p && p.win; const x = Object.assign({}, t);
      if (!b || b.slot !== H) return Object.assign(x, { ok: false, why: "no hourly meter data for the site" }); if (!w) return Object.assign(x, { ok: false, why: "no sleep window found in the site's traffic" });
      const mean = (a, z, inside) => { let e = 0, n = 0; for (let k = Math.floor(a / H) * H; k < z; k += H) { const y = b.st.hours.get(k); if (!y || y.bad || (y.grid === undefined && y.gen === undefined)) continue; if (inWin(w, lhour(k)) !== inside) continue; e += (y.grid || 0) + (y.gen || 0); n++; } return n >= 10 ? e / n : NaN; };
      const Wb = mean(t.on - 14 * DAY, t.on, true), Wa = mean(t.on + DAY, t.on + 15 * DAY, true), Ob = mean(t.on - 14 * DAY, t.on, false), Oa = mean(t.on + DAY, t.on + 15 * DAY, false), save = Wb - Wa - (Ob - Oa);
      const daily = TK.range(28).map((i) => { const d0 = lday(t.on) - 14 + i; let e = 0, n = 0; for (let k = d0 * DAY - OFF(); k < (d0 + 1) * DAY - OFF(); k += H) { const y = b.st.hours.get(k); if (!y || (y.grid === undefined && y.gen === undefined) || !inWin(w, lhour(k))) continue; e += (y.grid || 0) + (y.gen || 0); n++; } return { d: d0, v: n >= w.n - 1 ? e : NaN }; });
      if (!Number.isFinite(save)) return Object.assign(x, { ok: false, why: "the meter data does not cover 14 days on both sides", w, daily });
      return Object.assign(x, { ok: save > 0 && Number.isFinite(t.cells) && t.cells > 0, Wb, Wa, Ob, Oa, save, w, daily, kwCell: Number.isFinite(t.cells) && t.cells > 0 ? save / t.cells : NaN, why: save > 0 ? "" : "no saving measured" });
    });
    const okT = trials.filter((t) => t.ok), kwUsed = okT.length ? TK.median(okT.map((t) => t.kwCell)) : S.kw, kwSrc = okT.length ? `measured before and after at ${okT.map((t) => t.site).join(", ")}` : "from your setting";
    // candidates
    const cands = [], winNoCells = [];
    const capOf = (id) => { const cs = Array.from(CL.values()).filter((c) => c.site === id); if (!cs.length) { const n = TR.cellsOf.get(id); return { n: NaN, why: n ? `${n.size} cells in the traffic, layers unknown: add the cell list` : "cells unknown" }; } if (cs.some((c) => /cap/.test(c.layer))) return { n: cs.filter((c) => /cap/.test(c.layer)).length, why: "capacity layer from your cell list", bands: TK.uniq(cs.filter((c) => /cap/.test(c.layer)).map((c) => c.band)) }; const fq = (b) => { const m = /(\d{3,4})/.exec(b); return m ? Number(m[1]) : NaN; }; const lowB = Math.min(...cs.map((c) => fq(c.band)).filter(Number.isFinite)); if (!Number.isFinite(lowB)) return { n: NaN, why: "layers unknown: add a layer column" }; const cap = cs.filter((c) => fq(c.band) !== lowB); return { n: cap.length, why: `lowest band ${lowB} MHz kept as the coverage layer`, bands: TK.uniq(cap.map((c) => c.band)) }; };
    profiles.forEach((p, id) => {
      if (!p.win) return; const b = BL.find((x) => x.id === id); const tri = trials.find((t) => t.site === id && t.ok);
      if (tri) return; const cap = capOf(id); if (!(cap.n > 0)) { winNoCells.push({ id, win: p.win, why: cap.why }); return; }
      const kwhYr = cap.n * kwUsed * p.win.n * 365, gshare = b && b.total ? b.kwh.gen / (b.kwh.grid + b.kwh.gen || 1) : 0, lpk = b && b.fr && Number.isFinite(b.fr.lpk) ? b.fr.lpk : NaN;
      const litresYr = gshare > 0 && Number.isFinite(lpk) ? kwhYr * gshare * lpk : 0, co2Yr = (kwhYr * (1 - gshare) * S.gef) / 1000 + (litresYr * S.dkg) / 1000;
      const trW = TK.mean(p.pct.filter((v, h) => inWin(p.win, h))), pwW = p.pw ? TK.mean(p.pw.filter((v, h) => inWin(p.win, h))) : NaN;
      cands.push({ type: "sleep", site: id, what: `${cap.n} capacity cells sleep ${hh(p.win.h0)} to ${hh(p.win.h1)}`, hours: p.win.n, cells: cap.n, kwhYr: kwhYr * (1 - gshare), kwhAll: kwhYr, litresYr, co2Yr, evShort: `traffic ${TK.fmt(trW, 0)} % of the peak, power ${Number.isFinite(pwW) ? TK.fmt(pwW, 0) + " %" : "not hourly"}${gshare > 0 ? `; ${TK.fmt(100 * gshare, 0)} % of the input from diesel` : ""}`, ev: `traffic ${TK.fmt(trW, 0)} % of the daily peak in the window; site power ${Number.isFinite(pwW) ? TK.fmt(pwW, 0) + " %" : "not hourly"}; ${cap.why}; ${TK.fmt(kwUsed, 2)} kW per cell, ${kwSrc}`, verify: "Switch on in the window, then run this again with 14 days of meter data on both sides", win: p.win });
    });
    fuelR.forEach((r) => {
      const k = 365 / ((to + H - from) / DAY);
      if (r.mainsH > 0) { const rate = Number.isFinite(r.lph) ? r.lph : medL, L = Number.isFinite(rate) ? r.mainsH * rate * k : 0; cands.push({ type: "mains", site: r.id, what: `generator ran ${r.mainsH} h with the mains up`, kwhYr: 0, litresYr: L, co2Yr: (L * S.dkg) / 1000, ev: `${r.mainsH} full hours inside generator runs with grid import on the meter; ${L ? "litres at the average burn of the site, an upper bound because an idling engine burns less" : "the litres are unknown without fuel records"}`, verify: "Check the transfer switch and the generator controller's stop logic; run this again after the fix" }); }
      if (r.burnFlag) { const L = (r.lph - medL) * r.runF * ((to + H - from) / Math.max(DAY, r.fu.cover)) * k; cands.push({ type: "burn", site: r.id, what: `${TK.fmt(r.lph, 2)} L per run hour against the fleet's ${TK.fmt(medL, 2)}`, kwhYr: 0, litresYr: L, co2Yr: (L * S.dkg) / 1000, ev: `${TK.fmt(r.fu.used, 0)} L used by the tank dips over ${TK.fmt(r.runF, 0)} run hours; the litres above the fleet median rate have no explanation in the files`, verify: "Inspect the tank, lines and delivery records; fit a fuel sensor; run this again on the next quarter" }); }
    });
    loadSites.filter((b) => b.coolFlag).forEach((b) => { const kwh = (b.total * ann(b) * (medS - b.dcShare)) / medS; cands.push({ type: "cool", site: b.id, what: `DC load only ${TK.fmt(100 * b.dcShare, 0)} % of the site input (median ${TK.fmt(100 * medS, 0)} %)`, kwhYr: 0, kwhStake: kwh, litresYr: 0, co2Yr: 0, co2Stake: (kwh * S.gef) / 1000, ev: `${TK.fmt(kwh, 0)} kWh a year if the site matched the median share: cooling and losses to review, not a measured saving`, verify: "Check the cooling set point, filters and free-cooling; meter the cooling separately" }); });
    cands.sort((a, b) => (b.co2Yr || b.co2Stake * 0.001 || 0) - (a.co2Yr || a.co2Stake * 0.001 || 0) || a.site.localeCompare(b.site));
    const fixes = cands.filter((c) => c.type === "mains" || c.type === "burn"), fixL = TK.sum(fixes.map((c) => c.litresYr)); const sleepKwh = TK.sum(cands.filter((c) => c.type === "sleep").map((c) => c.kwhYr)), fuelL = TK.sum(cands.map((c) => c.litresYr || 0));
    const qual = BL.map((b) => ({ id: b.id, cover: b.cover, gaps: b.gaps, flags: b.flags, est: b.estShare, days: TK.range(Math.round((to + H - from) / DAY)).map((i) => { const d0 = lday(from) + i; let n = 0, bad = 0; for (let k = d0 * DAY - OFF(); k < (d0 + 1) * DAY - OFF(); k += b.slot) { const x = b.st.hours.get(k); if (x && ["grid", "gen", "pv", "load"].some((s) => x[s] !== undefined)) n++; if (x && x.bad) bad++; } return { n, bad, exp: b.slot === DAY ? 1 : 24 }; }) }));
    return { winNoCells, S, IPCC, BL, from, to, days: (to + H - from) / DAY, fuelR, medL, medS, loadSites, profiles, trials, kwUsed, kwSrc, cands, sleepKwh, fuelL, fixL, fixes, s1, s2, TR: TR.info, G: G.info, FS: FS.info, M: M.info, qual, months: TK.uniq(BL.flatMap((b) => Array.from(b.months.keys()))).sort() };
  }

  /* ---------- visuals ---------- */
  function tilesOf(res) {
    const tot = TK.sum(res.BL.map((b) => b.total)), kYr = (365 / res.days);
    const mix = ["grid", "gen", "pv"].map((k) => [k, TK.sum(res.BL.map((b) => b.kwh[k]))]).filter((x) => x[1] > 0);
    return [
      { k: "Sites in the baseline", v: String(res.BL.length), d: `${res.BL.filter((b) => b.estE > 0).length} partly estimated, ${TK.fmt(res.days, 0)} days of data`, state: res.BL.some((b) => b.estE > 0) ? "warn" : "good" },
      { k: "Energy per year", v: `${TK.fmt((tot * kYr) / 1000, 0)} MWh`, d: mix.map(([k, v]) => `${SRC[k].n.split(" ")[0].toLowerCase()} ${TK.fmt((100 * v) / tot, 0)} %`).join(", "), state: "info" },
      { k: "CO2 per year", v: `${TK.fmt((res.s1 + res.s2) * kYr, 0)} t`, d: `diesel ${TK.fmt(res.s1 * kYr, 0)} t, grid ${TK.fmt(res.s2 * kYr, 0)} t`, state: "info" },
      { k: "Sleep windows", v: String(res.cands.filter((c) => c.type === "sleep").length), d: `${TK.fmt(res.sleepKwh / 1000, 1)} MWh a year at ${TK.fmt(res.kwUsed, 2)} kW per cell`, state: "good" },
      { k: "Fuel fixes", v: String(res.fixes.length), d: `${TK.fmt(res.fixL, 0)} L of diesel a year`, state: res.fixL ? "bad" : "good" },
      { k: "Diesel burn, fleet median", v: Number.isFinite(res.medL) ? `${TK.fmt(res.medL, 2)} L/h` : "–", d: `${res.fuelR.length} generator site${nS(res.fuelR.length)}`, state: "info" },
    ];
  }
  function profileSvg(res, site) {
    const p = res.profiles.get(site); if (!p) return "";
    const w = p.win, rot = w && w.h1 <= w.h0 ? 12 : 0, order = TK.range(24).map((i) => (i + rot) % 24);
    const series = [{ name: "Traffic", values: order.map((h) => p.pct[h]), color: "var(--blue)", area: true }]; if (p.pw) series.push({ name: "Site power", values: order.map((h) => p.pw[h]), color: "var(--navy)" });
    const bi = w ? [order.indexOf(w.h0), order.indexOf((w.h1 + 23) % 24)] : null;
    return TK.viz.line(series, order.map((h) => `${p2(h)}h`), { h: 280, ylabel: "% of the daily peak", ymin: 0, ymax: 100, xstep: 2, band: bi ? { from: bi[0], to: bi[1], label: "sleep window" } : undefined, limit: { v: res.S.sleep, label: "" } });
  }
  function candSvg(res) {
    const cs = res.cands.slice(0, 12); if (!cs.length) return "";
    return TK.viz.bars(cs.map((c) => ({ label: c.site, sub: c.what, value: c.co2Yr || (c.co2Stake || 0), text: c.type === "cool" ? `${TK.fmt(c.kwhStake, 0)} kWh at stake` : `${TK.fmt(c.co2Yr, 1)} t, ${c.type === "sleep" ? `${TK.fmt(c.kwhAll, 0)} kWh` : `${TK.fmt(c.litresYr, 0)} L`}`, color: TYPE[c.type].c, tag: c.type === "sleep" ? `Sleep ${hh(c.win.h0).slice(0, 2)} to ${hh(c.win.h1).slice(0, 2)} h` : TYPE[c.type].t, tagColor: TYPE[c.type].c })), { lw: 290, vw: 160, tagw: 150 });
  }
  function mixSvg(res) {
    const rows = res.BL.slice(0, 24); const w = 760, lw = 150, rh = 22, T = 30, h = T + rows.length * rh + 6, vw = 96, bw = w - lw - vw - 10, mx = Math.max(...rows.map((b) => b.kwhYr));
    let s = "", lx = lw; ["grid", "gen", "pv"].forEach((k) => { s += `<rect x="${lx}" y="6" width="12" height="12" rx="3" fill="${SRC[k].c}"/><text x="${lx + 17}" y="16" class="vs">${SRC[k].n}</text>`; lx += SRC[k].n.length * 6.6 + 34; }); s += `<rect x="${lx}" y="6" width="12" height="12" rx="3" fill="url(#est)"/><text x="${lx + 17}" y="16" class="vs">estimated</text>`;
    s += `<defs><pattern id="est" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--soft)"/><line x1="0" y1="0" x2="0" y2="6" stroke="var(--muted)" stroke-width="2.5"/></pattern></defs>`;
    rows.forEach((b, i) => { const y = T + i * rh; s += `<text x="0" y="${y + 15}" class="vl">${TK.esc(b.id)}</text><text x="52" y="${y + 15}" class="vs">${TK.esc(b.type.replace("grid with generator", "grid, generator"))}</text>`; let x = lw; const k = 365 / b.days; ["grid", "gen", "pv"].forEach((src) => { const v = b.kwh[src] * k; if (!(v > 0)) return; const ww = (bw * v) / mx, ew = (bw * b.est[src] * k) / mx; s += `<rect x="${x}" y="${y + 3}" width="${ww}" height="15" fill="${SRC[src].c}"/>`; if (ew > 0.5) s += `<rect x="${x + ww - ew}" y="${y + 3}" width="${ew}" height="15" fill="url(#est)"/>`; x += ww; }); s += `<text x="${x + 6}" y="${y + 15}" class="vv">${TK.fmt(b.kwhYr / 1000, 1)} MWh</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function qualSvg(res) {
    const q = res.qual; if (!q.length) return ""; const nd = q[0].days.length, w = 760, lw = 64, T = 22, rh = 13, cw = (w - lw - 4) / nd, h = T + q.length * rh + 22;
    let s = ""; q.forEach((r, i) => { const y = T + i * rh; s += `<text x="0" y="${y + 10}" class="vs">${TK.esc(r.id)}</text>`; r.days.forEach((d, j) => { const f = d.n / d.exp; const c = d.bad ? "var(--red)" : f >= 0.999 ? "var(--green)" : f > 0 ? "var(--amber)" : "var(--muted)"; s += `<rect x="${(lw + j * cw).toFixed(1)}" y="${y + 1}" width="${Math.max(1, cw - 0.6).toFixed(1)}" height="${rh - 2}" fill="${c}" opacity="${f >= 0.999 && !d.bad ? 0.55 : 1}"/>`; }); });
    const d0 = lday(res.from); [0, Math.floor(nd / 3), Math.floor((2 * nd) / 3), nd - 1].forEach((j, q) => (s += `<text x="${(lw + (q === 3 ? (j + 1) * cw : j * cw)).toFixed(1)}" y="${T - 6}" class="vs" text-anchor="${q === 3 ? "end" : "start"}">${dlab(d0 + j)}</text>`));
    let lx = lw; [["complete", "var(--green)"], ["partial", "var(--amber)"], ["missing", "var(--muted)"], ["reading left out", "var(--red)"]].forEach(([t, c]) => { s += `<rect x="${lx}" y="${h - 14}" width="11" height="11" rx="2" fill="${c}"/><text x="${lx + 15}" y="${h - 4}" class="vs">${t}</text>`; lx += t.length * 6.6 + 34; });
    return TK.viz.svg(w, h, s);
  }
  function co2Svg(res) {
    const rows = res.BL.slice().sort((a, b) => b.co2Yr - a.co2Yr).slice(0, 14); if (!rows.length) return ""; const w = 760, lw = 70, rh = 24, T = 28, h = T + rows.length * rh + 4, vw = 90, bw = w - lw - vw - 10, mx = Math.max(...rows.map((b) => b.co2Yr), 1e-9);
    let s = `<rect x="${lw}" y="6" width="12" height="12" rx="3" fill="var(--amber)"/><text x="${lw + 17}" y="16" class="vs">Diesel burned on site</text><rect x="${lw + 170}" y="6" width="12" height="12" rx="3" fill="var(--navy)"/><text x="${lw + 187}" y="16" class="vs">Grid electricity, location-based</text>`;
    rows.forEach((b, i) => { const y = T + i * rh, k = 365 / b.days; s += `<text x="0" y="${y + 16}" class="vl">${TK.esc(b.id)}</text>`; let x = lw; [[Number.isFinite(b.s1) ? b.s1 * k : 0, "var(--amber)"], [b.s2 * k, "var(--navy)"]].forEach(([v, c]) => { const ww = (bw * v) / mx; if (ww > 0.3) s += `<rect x="${x}" y="${y + 4}" width="${ww}" height="16" fill="${c}"/>`; x += ww; }); s += `<text x="${x + 6}" y="${y + 17}" class="vv">${TK.fmt(b.co2Yr, 1)} t</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function fuelSvg(res) {
    const rs = res.fuelR.filter((r) => Number.isFinite(r.lph)).sort((a, b) => b.lph - a.lph); if (!rs.length) return "";
    return TK.viz.bars(rs.map((r) => ({ label: r.id, sub: `${TK.fmt(r.runF, 0)} run hours, ${TK.fmt(r.fu.used, 0)} L${r.mainsH ? `, ${r.mainsH} h with mains up` : ""}`, value: r.lph, text: `${TK.fmt(r.lph, 2)} L/h`, color: r.burnFlag ? "var(--red)" : r.mainsH ? "var(--amber)" : "var(--blue)", tag: r.burnFlag ? "Burn rate" : r.mainsH ? "Mains up" : "", tagColor: r.burnFlag ? "var(--red)" : "var(--amber)" })), { lw: 330, vw: 90, tagw: 110 });
  }
  function trialSvg(t) {
    if (!t || !t.daily) return ""; const i0 = t.daily.findIndex((d) => d.d >= lday(t.on));
    return TK.viz.line([{ name: `kWh in the sleep window per day at ${t.site}`, values: t.daily.map((d) => d.v), color: "var(--navy)", dots: true }], t.daily.map((d, i) => (i % 7 === 0 || i === i0 ? dlab(d.d) : "")), { h: 240, ylabel: "kWh per day, window hours", xstep: 1, band: i0 >= 0 ? { from: i0, to: t.daily.length - 1, label: `${t.feature} from ${dlab(lday(t.on))}` } : undefined, legend: true });
  }

  function render(res, el) {
    el.append(TK.ui.tiles(tilesOf(res)));
    const top = res.cands.filter((c) => c.type === "sleep").sort((a, b) => b.kwhAll - a.kwhAll)[0];
    const pf = top ? profileSvg(res, top.site) : ""; if (pf) el.appendChild(TK.ui.card(`Largest sleep window: site ${top.site}`, pf, { svg: pf, png: `Sleep_Window_${top.site}`, src: `dashed line: your sleep threshold of ${res.S.sleep} %`, note: `${top.what.charAt(0).toUpperCase() + top.what.slice(1)}. In those hours ${top.evShort.replace("traffic", "traffic is at").replace("power", "site power at")}, from ${res.TR.days} days of traffic.` }));
    const cs = candSvg(res); if (cs) el.appendChild(TK.ui.card("Saving candidates by CO2 a year", cs, { svg: cs, png: "Saving_Candidates", src: `sleep at ${TK.fmt(res.kwUsed, 2)} kW per cell, ${res.kwSrc}`, note: "Cooling reviews show the kWh at stake, not a measured saving, and stay out of the value formula." }));
    if (res.trials.length) { const t = res.trials.find((x) => x.ok) || res.trials[0]; const tv = trialSvg(t); if (tv) el.appendChild(TK.ui.card(`Before and after at ${t.site}`, tv, { svg: tv, png: `Trial_${t.site}`, src: "site input in the window hours, 14 days either side of the switch-on", note: t.ok ? `${TK.fmt(t.save, 2)} kWh less per window hour after the drift outside the window is taken out. That is ${TK.fmt(t.kwCell, 2)} kW per sleeping cell.` : `Not verified: ${t.why}.` })); }
    if (res.winNoCells.length) el.appendChild(TK.ui.card("Sleep windows waiting for the cell list", TK.ui.findings(res.winNoCells.slice(0, 12).map((w) => ({ t: `${w.id}, ${hh(w.win.h0)} to ${hh(w.win.h1)}`, x: `${w.why}; no kWh is claimed until the capacity cells are known`, tone: "amber" }))), { note: `${res.winNoCells.length} site${nS(res.winNoCells.length)} show a sleep window in the traffic.` }));
    const mx = mixSvg(res); el.appendChild(TK.ui.card("Energy per site and source, per year", mx, { svg: mx, png: "Energy_Mix_Per_Site", src: `${TK.fmt(res.days, 0)} days scaled to a year; hatched: filled gaps` }));
    const co = co2Svg(res); if (co) el.appendChild(TK.ui.card("CO2 per site, per year", co, { svg: co, png: "CO2_Per_Site", src: `diesel ${TK.fmt(res.S.dkg, 3)} kg CO2 per litre, grid ${res.S.gef} kg CO2 per kWh` }));
    const fu = fuelSvg(res); if (fu) el.appendChild(TK.ui.card("Diesel burned per run hour", fu, { svg: fu, png: "Diesel_Burn_Rate", src: `fleet median ${TK.fmt(res.medL, 2)} litres per hour` }));
    const qv = qualSvg(res); el.appendChild(TK.ui.card("Meter data per site and day", qv, { svg: qv, png: "Meter_Data_Quality", src: "one square per day" }));
    el.appendChild(TK.ui.card("Candidates", TK.ui.table(["#", "Site", "Type", "What", "kWh a year", "Diesel L a year", "CO2 t a year", "Evidence"], res.cands.map((c, i) => [i + 1, c.site, TK.ui.pill(TYPE[c.type].t, TYPE[c.type].p), c.what, c.type === "cool" ? `${TK.fmt(c.kwhStake, 0)} at stake` : TK.fmt(c.kwhYr, 0), TK.fmt(c.litresYr, 0), c.type === "cool" ? "–" : TK.fmt(c.co2Yr, 1), c.evShort || c.ev]), { num: [4, 5, 6] }), { note: `Sleep windows: capacity layer from your cell list, ${TK.fmt(res.kwUsed, 2)} kW per sleeping cell ${res.kwSrc}; kWh a year is the grid share, diesel litres the generator share. The workbook carries the full evidence and how to verify each one.` }));
    el.appendChild(TK.ui.card("Baseline per site", TK.ui.table(["Site", "Type", "Days", "Data", "Grid kWh", "Generator kWh", "Solar kWh", "Diesel L", "Run h", "L per run h", "DC share", "CO2 t"], res.BL.map((b) => [b.id, b.type, TK.fmt(b.days, 0), b.estE > 0 ? TK.ui.pill(`estimated ${pctT(100 * b.estShare)} %`, "amber") : b.flags.length ? TK.ui.pill(`${b.flags.length} left out`, "red") : TK.ui.pill("measured", "green"), TK.fmt(b.kwh.grid, 0), TK.fmt(b.kwh.gen, 0), TK.fmt(b.kwh.pv, 0), TK.fmt(b.litres, 0), b.fr ? TK.fmt(b.fr.runH, 0) : "–", b.fr ? TK.fmt(b.fr.lph, 2) : "–", Number.isFinite(b.dcShare) ? `${TK.fmt(100 * b.dcShare, 0)} %` : "–", TK.fmt(b.co2, 1)]), { num: [2, 4, 5, 6, 7, 8, 9, 10, 11], max: 30 }), { note: "Totals over the period in the files; the workbook adds cost with your tariff and fuel price, and the months." }));
    const dq = res.BL.filter((b) => b.gaps.length || b.flags.length); if (dq.length) el.appendChild(TK.ui.card("Gaps and readings left out", TK.ui.findings(dq.map((b) => ({ t: `${b.id}: ${b.estE > 0 ? `${pctT(100 * b.estShare)} % of its kWh is estimated` : "nothing estimated"}`, x: [b.gaps.length ? `gaps: ${b.gaps.slice(0, 3).map(([a, z]) => `${TK.fmtTime(a)} to ${TK.fmtTime(z)}`).join("; ")}` : "", b.flags.length ? `left out: ${b.flags.slice(0, 3).map((f) => `${f.kind} on ${f.src === "load" ? "the DC load" : SRC[f.src].n.toLowerCase()}, ${TK.fmt(f.v, 1)} kWh at ${TK.fmtTime(f.t)}`).join("; ")}` : ""].filter(Boolean).join(". "), tone: b.flags.length ? "red" : "amber" })))));
  }

  /* ---------- deliverables ---------- */
  const dom = (id) => { try { const e = document.getElementById("m_" + id); return e ? TK.num(e.value) : NaN; } catch (e) { return NaN; } };
  const factorRows = (res) => [["Grid electricity", res.S.gef, "kg CO2 per kWh", res.S.gsrc, "your figure"], ["Diesel burned in generators", Math.round(res.S.dkg * 1000) / 1000, "kg CO2 per litre", `${IPCC.ref}; × your density ${res.S.dens} kg/L`, "IPCC 2006 default (Tier 1)"], ["Solar", 0, "kg CO2 per kWh", "no combustion on site", ""]];
  const methodRows = (res) => [
    ["Period", `${ldate(res.from)} to ${ldate(res.to)}, ${TK.fmt(res.days, 0)} days; per-year figures scale the period to 365 days`, ""],
    ["Energy", "kWh per source from the meter readings; cumulative registers turned into intervals; readings below zero or far beyond the site's own range left out", "your meters"],
    ["Gaps", "filled from the same site's mean for that hour of the day, per source, and marked estimated", ""],
    ["Diesel", "litres used between tank dips (level after one record minus level before the next); per run hour over the same span", "your fuel records"],
    ["Sleep windows", `the longest run of hours with the site's traffic under ${res.S.sleep} % of its peak hour, ${res.S.minH} hours or more; the capacity layer sleeps, the coverage layer stays on`, "your traffic and cell list"],
    ["Power per sleeping cell", `${TK.fmt(res.kwUsed, 3)} kW, ${res.kwSrc}`, ""],
    ["Before and after", "window-hour input energy 14 days before and after the switch-on, minus the change in the other hours over the same days", ""],
    ["Scopes", "diesel burned on site is Scope 1 and grid electricity Scope 2 (location-based) for the party that controls the sites (GHG Protocol Corporate Standard and Scope 2 Guidance)", ""],
    ["Gases", "CO2 only; CH4 and N2O from combustion are not included", ""],
  ];
  const baselineXlsx = (res) => {
    const tar = dom("b"), fp = dom("d");
    const hd = ["Site", "Type", "Days", "Data", "Estimated share (%)", "Grid kWh", "Generator kWh", "Solar kWh", "Total kWh", "kWh per year", "Diesel litres", "Run hours", "Litres per run hour", "DC load share (%)", "CO2 diesel (t)", "CO2 grid (t)", "CO2 total (t)", "Cost over the period", "Cost per year"];
    const ci = (n) => TK.xlsx.colName(hd.indexOf(n));
    const rows = res.BL.map((b, i) => { const r = i + 2; return [b.id, b.type, r1(b.days), b.estE > 0 ? "estimated" : b.flags.length ? "readings left out" : "measured", r1(100 * b.estShare), r0(b.kwh.grid), r0(b.kwh.gen), r0(b.kwh.pv), r0(b.total), r0(b.kwhYr), r0(b.litres), b.fr ? r1(b.fr.runH) : "", b.fr ? r2(b.fr.lph) : "", Number.isFinite(b.dcShare) ? r1(100 * b.dcShare) : "", r2(b.s1), r2(b.s2), r2(b.co2), { f: `${ci("Grid kWh")}${r}*'Your inputs'!$B$2+N(${ci("Diesel litres")}${r})*'Your inputs'!$B$3` }, { f: `${ci("Cost over the period")}${r}*365/${ci("Days")}${r}` }]; });
    const months = []; res.BL.forEach((b) => res.months.forEach((mk) => { const m = b.months.get(mk); if (!m) return; const lit = Number.isFinite(b.litres) && b.kwh.gen > 0 ? (b.litres * m.gen) / b.kwh.gen : ""; months.push([b.id, mlab(mk), r0(m.grid), r0(m.gen), r0(m.pv), r0(m.load), r0(m.est), r0(lit), r2((m.grid * res.S.gef) / 1000), lit === "" ? "" : r2((lit * res.S.dkg) / 1000)]); }));
    return TK.xlsx.write([
      { name: "Baseline per site", headers: hd, rows, flagCol: 3 },
      { name: "Monthly per site", headers: ["Site", "Month", "Grid kWh", "Generator kWh", "Solar kWh", "DC load kWh", "Estimated kWh", "Diesel litres", "CO2 grid (t)", "CO2 diesel (t)"], rows: months },
      { name: "Data quality", headers: ["Site", "Hours or days expected", "Missing", "Coverage (%)", "Gaps (3 h or more)", "Readings left out", "Estimated share (%)"], rows: res.BL.map((b) => [b.id, b.exp, b.miss, r1(100 * b.cover), b.gaps.map(([a, z]) => `${TK.fmtTime(a)} to ${TK.fmtTime(z)}`).join("; "), b.flags.map((f) => `${TK.fmtTime(f.t)} ${f.src} ${f.kind} ${r1(f.v)}`).join("; "), r1(100 * b.estShare)]) },
      { name: "Your inputs", headers: ["Input", "Value", "Unit", "Where it comes from"], rows: [["Grid tariff", Number.isFinite(tar) ? tar : "", "your currency per kWh", "Your electricity contract"], ["Diesel price", Number.isFinite(fp) ? fp : "", "your currency per litre", "Your fuel contract, delivered to site"]] },
      { name: "Factors and method", headers: ["Item", "Value", "Unit or source", "Reference", "Basis"], rows: factorRows(res).concat(methodRows(res).map((m) => [m[0], m[1], m[2], "", ""])) },
    ], { title: "Energy baseline per site" });
  };
  const candXlsx = (res) => TK.xlsx.write([
    { name: "Candidates", headers: ["Rank", "Site", "Type", "What", "Window", "Cells", "kWh a year from the grid", "kWh a year in all", "Diesel litres a year", "CO2 t a year", "kWh at stake (review)", "Evidence", "How to verify"], rows: res.cands.map((c, i) => [i + 1, c.site, TYPE[c.type].t, c.what, c.win ? `${hh(c.win.h0)} to ${hh(c.win.h1)}` : "", c.cells || "", r0(c.kwhYr), r0(c.kwhAll), r0(c.litresYr), c.type === "cool" ? "" : r2(c.co2Yr), r0(c.kwhStake), c.ev, c.verify]) },
    { name: "Sleep windows", headers: ["Site", "Window", "Hours", "Traffic in the window (% of peak)", "Site power in the window (% of peak)"].concat(TK.range(24).map((h) => `${p2(h)}h traffic %`)), rows: Array.from(res.profiles.entries()).map(([id, p]) => [id, p.win ? `${hh(p.win.h0)} to ${hh(p.win.h1)}` : "none", p.win ? p.win.n : 0, p.win ? r1(TK.mean(p.pct.filter((v, h) => inWin(p.win, h)))) : "", p.win && p.pw ? r1(TK.mean(p.pw.filter((v, h) => inWin(p.win, h)))) : ""].concat(p.pct.map(r1))) },
    { name: "Trials", headers: ["Site", "Feature", "Switched on", "Cells", "Window", "Window kWh per hour before", "After", "Other hours before", "After", "Saving per window hour (kWh)", "kW per sleeping cell", "Verified"], rows: res.trials.map((t) => [t.site, t.feature, ldate(t.on), Number.isFinite(t.cells) ? t.cells : "", t.w ? `${hh(t.w.h0)} to ${hh(t.w.h1)}` : "", r2(t.Wb), r2(t.Wa), r2(t.Ob), r2(t.Oa), r2(t.save), r2(t.kwCell), t.ok ? "yes" : `no: ${t.why}`]) },
    { name: "Fuel", headers: ["Site", "Run hours", "Litres by tank dips", "Litres per run hour", "Fleet median", "Hours run with the mains up", "Generator kWh", "Flag"], rows: res.fuelR.map((r) => [r.id, r1(r.runF), r.fu ? r0(r.fu.used) : "", r2(r.lph), r2(res.medL), r.mainsH, r0(r.genKwh), r.burnFlag ? "burn rate" : r.mainsH ? "mains up" : ""]) },
  ], { title: "Saving candidates" });
  async function candDoc(res, fmt) {
    const top = res.cands.filter((c) => c.type === "sleep").sort((a, b) => b.kwhAll - a.kwhAll)[0], blocks = [{ tiles: tilesOf(res).map((t) => ({ k: t.k, v: t.v, d: t.d })) }];
    blocks.push({ callout: { tone: "navy", text: `Sleep windows found: ${res.cands.filter((c) => c.type === "sleep").length}, worth ${TK.fmt(res.sleepKwh, 0)} kWh a year from the grid and ${TK.fmt(res.fuelL - res.fixL, 0)} L of diesel. Fuel fixes found: ${res.fixes.length}, worth up to ${TK.fmt(res.fixL, 0)} L of diesel a year.` } });
    const cs = candSvg(res); if (cs) blocks.push({ h: "Candidates, ranked by CO2 a year" }, { svg: cs, caption: "Sleep windows, fuel fixes and cooling reviews" });
    if (top) blocks.push({ h: `Site ${top.site} through the day` }, { svg: profileSvg(res, top.site), caption: top.what });
    blocks.push({ table: { headers: ["#", "Site", "Type", "What", "kWh/yr", "L/yr", "t CO2/yr"], rows: res.cands.map((c, i) => [String(i + 1), c.site, TYPE[c.type].t, c.what, c.type === "cool" ? `${TK.fmt(c.kwhStake, 0)} at stake` : TK.fmt(c.kwhAll || 0, 0), TK.fmt(c.litresYr, 0), c.type === "cool" ? "–" : TK.fmt(c.co2Yr, 1)]) } });
    const t = res.trials.find((x) => x.ok); if (t) blocks.push({ h: `Before and after at ${t.site}` }, { svg: trialSvg(t), caption: `${TK.fmt(t.kwCell, 2)} kW per sleeping cell, measured` });
    const fu = fuelSvg(res); if (fu) blocks.push({ h: "Diesel per run hour" }, { svg: fu, caption: `Fleet median ${TK.fmt(res.medL, 2)} L/h` });
    blocks.push({ h: "How each candidate is verified" }, { bullets: res.cands.slice(0, 10).map((c) => `${c.site}: ${c.verify}`) }, { h: "Method" }, { bullets: methodRows(res).map((m) => `${m[0]}: ${m[1]}`) });
    return TK.makeDoc({ title: "Energy saving candidates", subtitle: `${res.BL.length} sites, ${res.cands.length} candidates, ${TK.fmt(res.days, 0)} days of meter data`, meta: TK.reportMeta(TK.S.ctx), blocks }, fmt);
  }
  async function co2Doc(res, fmt) {
    const k = 365 / res.days, est = TK.sum(res.BL.map((b) => b.estE)) / Math.max(1, TK.sum(res.BL.map((b) => b.total)));
    const blocks = [{ kv: [["Period", `${ldate(res.from)} to ${ldate(res.to)} (${TK.fmt(res.days, 0)} days)`], ["Sites", String(res.BL.length)], ["CO2 over the period", `${TK.fmt(res.s1 + res.s2, 1)} t (diesel ${TK.fmt(res.s1, 1)} t, grid ${TK.fmt(res.s2, 1)} t)`], ["CO2 per year", `${TK.fmt((res.s1 + res.s2) * k, 0)} t`], ["Estimated activity data", `${TK.fmt(100 * est, 1)} % of the kWh, filled from each site's own profile`]] }];
    blocks.push({ h: "Emission factors" }, { table: { headers: ["Source", "Factor", "Unit", "Reference"], rows: factorRows(res).map((f) => [f[0], String(f[1]), f[2], f[3]]) } });
    if (/sample|illustrative/i.test(res.S.gsrc)) blocks.push({ callout: { tone: "amber", text: "The grid factor here is a sample value: set your country's published grid factor and its year before using this report." } });
    const co = co2Svg(res); if (co) blocks.push({ h: "CO2 per site, per year" }, { svg: co, caption: "Diesel burned on site and grid electricity" });
    blocks.push({ h: "By month" }, { table: { headers: ["Month", "Grid kWh", "Generator kWh", "Solar kWh", "Diesel L", "CO2 diesel t", "CO2 grid t"], rows: res.months.map((mk) => { let g = 0, d = 0, p = 0, l = 0; res.BL.forEach((b) => { const m = b.months.get(mk); if (!m) return; g += m.grid; d += m.gen; p += m.pv; if (Number.isFinite(b.litres) && b.kwh.gen > 0) l += (b.litres * m.gen) / b.kwh.gen; }); return [mlab(mk), TK.fmt(g, 0), TK.fmt(d, 0), TK.fmt(p, 0), TK.fmt(l, 0), TK.fmt((l * res.S.dkg) / 1000, 2), TK.fmt((g * res.S.gef) / 1000, 2)]; }) } });
    blocks.push({ h: "By site" }, { table: { headers: ["Site", "Type", "Data", "Grid kWh", "Diesel L", "CO2 diesel t", "CO2 grid t", "CO2 t"], rows: res.BL.map((b) => [b.id, b.type, b.estE > 0 ? `estimated ${pctT(100 * b.estShare)} %` : "measured", TK.fmt(b.kwh.grid, 0), TK.fmt(b.litres, 0), TK.fmt(b.s1, 2), TK.fmt(b.s2, 2), TK.fmt(b.co2, 2)]) } });
    blocks.push({ h: "Method" }, { bullets: methodRows(res).map((m) => `${m[0]}: ${m[1]}`) });
    return TK.makeDoc({ title: "CO2 report", subtitle: `${res.BL.length} sites, ${TK.fmt(res.s1 + res.s2, 1)} t CO2 over ${TK.fmt(res.days, 0)} days, each factor with its source`, meta: TK.reportMeta(TK.S.ctx), blocks }, fmt);
  }

  TK.tool({
    code: "OM-06", name: "Site Energy Baseline", cat: "Operations & Maintenance",
    value: "Works out what each site uses from grid, diesel and solar, the CO2 that follows, and where energy can be saved: cells that could sleep at night and generators that burn or run more than they should.",
    who: "For site energy managers and for anyone who has to report site emissions.",
    intro: "Meter readings are enough for a baseline. Generator runs, tank dips and hourly traffic add the diesel and the sleep windows, and a trial with a known switch-on date replaces the assumed saving per cell by a measured one.",
    seeHint: "Energy and CO2 per site, the hours in which cells could sleep, and the diesel nobody can explain",
    tz: 120,
    inputs: [
      { id: "meter", name: "Rectifier and meter readings", get: "power monitoring system or smart meters", fmt: "CSV or Excel, hourly or daily for 3 to 12 months: site, time, kWh or kW for grid, generator, solar and DC load", accept: ".csv,.xlsx,.txt" },
      { id: "gen", name: "Generator run hours", get: "generator controllers", fmt: "CSV or Excel: site with start and stop of each run, or site, time and the run-hour counter", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "fuel", name: "Fuel and solar records", get: "fuel delivery logs and solar controllers", fmt: "CSV or Excel: site, time, tank level before, litres delivered, level after. Solar in its own file: date, site, kWh", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "pm", name: "Hourly traffic per cell", get: "performance export of your management system (ENM, U2020/MAE, NetAct, UME)", fmt: "3GPP XML, CSV or Excel for two weeks or more of the same months: time, site, cell, traffic", accept: ".csv,.xml,.xlsx,.zip,.txt", optional: true },
      { id: "cells", name: "Cells and layers", get: "planning tool or configuration export", fmt: "CSV or Excel: cell, site, band, layer (coverage or capacity)", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "trials", name: "Energy feature trials", get: "your radio energy team", fmt: "CSV or Excel: site, feature, date switched on, number of cells asleep", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "gef", name: "Grid emission factor", get: "your country's published grid factor", fmt: "kg CO2 per kWh from the grid", field: { type: "number", value: 0.4, unit: "kg/kWh", step: 0.01, min: 0, sample: true } },
      { id: "gsrc", name: "Grid factor source and year", get: "the publication you take it from", fmt: "Printed in the CO2 report next to the factor", field: { type: "text", value: "Sample value (illustrative): set your national factor and its year", sample: true } },
      { id: "dens", name: "Diesel density", get: "your fuel supplier's specification", fmt: "Turns litres into mass for the IPCC 2006 diesel factor", field: { type: "number", value: 0.84, unit: "kg/L", step: 0.005, min: 0.7, sample: true } },
      { id: "sleep", name: "Sleep threshold", get: "your energy-saving policy", fmt: "Traffic under this share of the site's peak hour", field: { type: "number", value: 15, unit: "%", step: 1, min: 1, sample: true } },
      { id: "minH", name: "Shortest sleep window", get: "your energy-saving policy", fmt: "Hours in a row under the threshold", field: { type: "number", value: 3, unit: "h", step: 1, min: 1, sample: true } },
      { id: "kw", name: "Power saved per sleeping cell", get: "your vendor's documentation for that release, or your trial sites", fmt: "kW at the site input. A trial that shows a saving replaces it.", field: { type: "number", value: 0.15, unit: "kW", step: 0.01, min: 0, sample: true } },
      { id: "ctr", name: "Traffic counter", get: "your counter names", fmt: "Volume, PRB use or users. Leave it empty to find it by name.", field: { type: "text", value: "dl_volume_mb", sample: true } },
    ],
    steps: ["Integrity check", "Gaps and jumps found", "Time to UTC", "Sources reconciled", "Energy per source", "CO2 with cited factors"],
    miss: "Gaps in the meter data are filled from the site's own average for that hour and marked estimated. A generator site without fuel records gets no diesel CO2 and is named.",
    limits: ["Sleep windows come from average traffic. Check events, neighbours and emergency coverage before a cell sleeps.", "Yearly figures scale the days in your files to 365, so seasons outside them are not seen.", "Only CO2 is counted. Methane, nitrous oxide, refrigerants and the footprint of the equipment are left out.", "Cooling is flagged from the share of the DC load in the site input. It is a reason to visit the site, not a measured loss."],
    sources: [["IPCC 2006 Guidelines, volume 2, chapter 1", "https://www.ipcc-nggip.iges.or.jp/public/2006gl/pdf/2_Volume2/V2_1_Ch1_Introduction.pdf", "calorific value and CO2 factor of diesel"], ["Regulation (EU) 2018/2066, Annex VI", "https://www.legislation.gov.uk/eur/2018/2066/annex/VI", "the same diesel values in law"], ["GHG Protocol Scope 2 Guidance", "https://ghgprotocol.org/sites/default/files/2023-03/Scope%202%20Guidance.pdf", "the location-based method for grid electricity"]],
    sample, run, render,
    facts: (r) => { const T = (k) => TK.sum(r.BL.map((b) => b.kwh[k])), W = r.cands.filter((c) => c.type === "sleep"); return { sites: r.BL.length, grid_kwh: T("grid"), generator_kwh: T("gen"), solar_kwh: T("pv"), estimated_kwh: TK.sum(r.BL.map((b) => b.estE)), left_out: r.BL.flatMap((b) => b.flags.map((f) => `${b.id}/${f.src}/${f.v}`)).join(" "), co2_diesel_t: r.s1, co2_grid_t: r.s2, largest_site: r.BL[0].id, median_l_per_h: r.medL, burn_too_much: r.fuelR.filter((x) => x.burnFlag).map((x) => x.id).sort().join(" "), hours_mains_up: r.fuelR.filter((x) => x.mainsH).map((x) => `${x.id}/${x.mainsH}`).sort().join(" "), fix_litres: r.fixL, windows: W.map((c) => `${c.site}/${c.win.h0}-${c.win.h1}/${c.cells}`).sort().join(" "), kw_per_cell: r.kwUsed, sleep_kwh: r.sleepKwh, cooling: r.cands.filter((c) => c.type === "cool").map((c) => c.site).sort().join(" ") }; },
    verdict: (r) => {
      const k = 365 / r.days, tot = TK.sum(r.BL.map((b) => b.total)) * k, W = r.cands.filter((c) => c.type === "sleep"), cool = r.cands.filter((c) => c.type === "cool").length, F = r.fixes, noL = r.BL.filter((b) => b.kwh.gen > 0 && !Number.isFinite(b.litres)).length;
      const a = `<b>${r.BL.length} site${nS(r.BL.length)} use${r.BL.length === 1 ? "s" : ""} ${TK.fmt(tot / 1000, 0)} MWh a year</b>, which makes ${TK.fmt((r.s1 + r.s2) * k, 0)} t of CO2${noL ? ` without the diesel of ${noL} site${nS(noL)} that ${noL === 1 ? "has" : "have"} no fuel records` : ""}.`;
      const b = W.length ? ` Letting capacity cells sleep at ${W.length} site${nS(W.length)} saves about <b>${TK.fmt(r.sleepKwh / 1000, 1)} MWh a year</b> from the grid.` : "";
      const c = F.length ? ` ${F.map((f) => (f.type === "burn" ? `${f.site} burns ${f.what.replace("L per run hour against the fleet's", "litres per run hour against a fleet median of")}` : `the generator at ${f.site} ran ${TK.fmt(r.fuelR.find((x) => x.id === f.site).mainsH)} hours although the mains were up`)).slice(0, 2).join(", and ").replace(/^./, (x) => x.toUpperCase())}.` : "";
      return a + b + c + (!W.length && !F.length ? (cool ? ` ${cool} site${nS(cool)} need${cool === 1 ? "s" : ""} a look at the cooling.` : " The files show no saving to go after.") : "");
    },
    deliver: [
      { name: "Energy_Baseline_Per_Site", fmt: ["xlsx"], desc: "Energy, litres and CO2 per site and month, with formulas that add the cost once you enter tariff and fuel price.", make: async (res) => baselineXlsx(res) },
      { name: "Saving_Candidates", fmt: ["xlsx", "pdf"], desc: "Every sleep window, fuel fix and cooling review with its evidence and how to prove it.", make: async (res, f) => (f === "xlsx" ? candXlsx(res) : candDoc(res, f)) },
      { name: "CO2_Report", fmt: ["pdf"], desc: "Emissions per month and site, with the factors used and where they come from.", make: async (res, f) => co2Doc(res, f) },
    ],
    money: { terms: [{ id: "a", label: "Grid kWh saved per year", auto: (res) => res.sleepKwh }, { id: "b", label: "Tariff" }, { id: "c", label: "Diesel litres saved per year", auto: (res) => res.fuelL }, { id: "d", label: "Fuel price" }, { id: "e", label: "Other income per year" }], ops: ["×", "+", "×", "+"], expr: "a*b+c*d+e", result: "Value per year", note: "Tariff and fuel price come from your contracts. Use the last term only for income you can document, for example from certificates." },
    tech: ["Before an energy project, to fix the figures it will be judged against", "After a sleep feature trial, to measure what it saved", "When the fuel bill and the run hours do not match", "For the yearly CO2 return of the network"],
  });
})();
