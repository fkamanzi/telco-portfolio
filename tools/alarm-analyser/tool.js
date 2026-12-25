
/* OM-01 Alarm Analyser */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  const MIN = 60000, DAY = 86400000;
  const CAUSE = [["power", /mains|power|battery|rectifier|generator|ac fail|dc low/i], ["transmission", /transmission|link down|backhaul|microwave|e1|ethernet|sync|clock/i], ["rf", /vswr|pim|intermod|antenna|feeder|return loss/i], ["board", /board|reset|restart|card|unit fault|hardware/i]];
  const TAG = { power: "POWER", transmission: "TRANSMISSION", rf: "VSWR / PIM", board: "BOARD RESET", other: "OTHER" };
  const CCOL = { power: "var(--red)", transmission: "var(--purple)", rf: "var(--amber)", board: "var(--blue)", other: "var(--muted)" };
  const causeOf = (name) => { for (const [k, re] of CAUSE) if (re.test(name)) return k; return "other"; };
  const sectorOf = (obj) => { const m = /(?:sector|sec|ru|rf ?unit|cell)[ =_\-]?(\d)\b/i.exec(String(obj)) || /[-_](\d)$/.exec(String(obj)); return m ? Number(m[1]) : NaN; };
  const day = (t) => TK.fmtTime(t + TK.time.defaultOffset * MIN, { dateOnly: true });   // the local calendar day: traffic and visits are dated in local time

  /* ---------- sample: 320 sites, 30 days, two OSS with an overlap, inventory, traffic, field visits; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(701), P = TK.geo.proj(-1.95, 30.06), r6 = (v) => Math.round(v * 1e6) / 1e6;
    const sites = TK.range(320).map((i) => { const id = "S" + String(i + 1).padStart(3, "0"); const ll = P.ll(((i % 20) - 10) * 1250 + rnd.norm(0, 160), (Math.floor(i / 20) - 8) * 1150 + rnd.norm(0, 160)); return { id, n: i + 1, lat: r6(ll[0]), lon: r6(ll[1]), rot: ((i * 37) % 60) - 30, traffic: Math.exp(rnd.norm(Math.log(38), 0.5)) }; });
    const S = (n) => sites[n - 1];
    const t0 = TK.parseTime("2026-09-11T00:00:00Z"), t1 = t0 + 30 * DAY;
    const ev = [];
    const add = (s, obj, name, sev, sa, a, b) => ev.push({ s, obj, name, sev, sa, a: Math.round(a / 1000) * 1000, b: Number.isFinite(b) ? Math.round(b / 1000) * 1000 : NaN });
    // background: alarms that flap and clear, none takes a cell down
    const noise = [["High temperature", "minor", "Cabinet"], ["Door open", "warning", "Cabinet"], ["Fan failure", "minor", "Cabinet"], ["Clock synchronisation degraded", "minor", "Clock"], ["NE heartbeat lost", "major", "Node"], ["Cell degraded", "minor", "Cell 1"], ["Licence capacity warning", "warning", "Node"]];
    sites.forEach((s) => { const n = Math.round(22 + rnd() * 18); for (let k = 0; k < n; k++) { const x = noise[Math.floor(rnd() * noise.length)]; const a = t0 + rnd() * 30 * DAY; add(s, `${s.id}/${x[2]}`, x[0], x[1], false, a, a + (2 + rnd() * 50) * MIN); } });
    const cellsOut = (s, cells, a, b) => cells.forEach((c) => add(s, `${s.id}/Cell ${c}`, "Cell out of service", "critical", true, a, b));
    const power = (s, at, dur, batt) => { add(s, `${s.id}/Power system`, "Mains power failure", "critical", false, at, at + dur * MIN); add(s, `${s.id}/Battery`, "Battery low voltage", "major", false, at + (batt - 8) * MIN, at + dur * MIN); if (dur > batt) cellsOut(s, [1, 2, 3], at + batt * MIN, at + dur * MIN); };
    // the stories
    [[2.3, 92], [6.6, 101], [11.2, 83], [17.8, 104], [23.4, 88], [27.9, 94]].forEach(([d, dur]) => power(S(214), t0 + d * DAY + 2 * 3600000, dur, 28));
    [[8.4, 141], [21.7, 147]].forEach(([d, dur]) => { const a = t0 + d * DAY; add(S(87), `${S(87).id}/Transmission`, "Transmission link down", "critical", true, a, a + dur * MIN); cellsOut(S(87), [1, 2, 3], a + 1 * MIN, a + dur * MIN); });
    TK.range(12).forEach((k) => { const a = t0 + (1.5 + k * 2.3) * DAY + rnd() * 3600000; add(S(133), `${S(133).id}/Sector 2/RF unit`, "VSWR threshold crossed", "major", false, a, a + (20 + rnd() * 90) * MIN); });
    [[14.2, 83], [24.6, 93]].forEach(([d, dur]) => { const a = t0 + d * DAY; cellsOut(S(133), [2], a, a + dur * MIN); });
    [[5.1, 31], [12.9, 33], [26.3, 31]].forEach(([d, dur]) => { const a = t0 + d * DAY; add(S(302), `${S(302).id}/Baseband board`, "Board reset", "major", false, a, a + 4 * MIN); cellsOut(S(302), [1, 2, 3], a + 1 * MIN, a + dur * MIN); });
    power(S(19), t0 + 19.4 * DAY, 90, 29);
    TK.range(8).forEach((k) => { const a = t0 + (2 + k * 3.4) * DAY; add(S(145), `${S(145).id}/Sector 1/RF unit`, "Passive intermodulation detected", "major", false, a, a + (60 + rnd() * 200) * MIN); });
    TK.range(4).forEach((k) => { const a = t0 + (4 + k * 6.1) * DAY; add(S(260), `${S(260).id}/Sector 3/RF unit`, "VSWR threshold crossed", "major", false, a, a + (30 + rnd() * 60) * MIN); });
    TK.range(26).forEach(() => { const s = sites[Math.floor(rnd() * 320)]; if ([214, 87, 133, 302, 19].includes(s.n)) return; const a = t0 + rnd() * 29 * DAY, dur = 5 + rnd() * 38; cellsOut(s, [1 + Math.floor(rnd() * 3)], a, a + dur * MIN); });
    add(S(55), `${S(55).id}/Cell 3`, "Cell out of service", "critical", true, TK.parseTime("2026-10-09T16:20:00Z"), NaN);   // still open at the end of the export
    ev.sort((a, b) => a.a - b.a);
    // OSS A (S001 to S200): local time with offset, service-affecting flag; OSS B (S150 to S320): UTC, no flag
    const loc = (t) => { const d = new Date(t + 2 * 3600000); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}:${String(d.getUTCSeconds()).padStart(2, "0")}+02:00`; };
    const A = ev.filter((e) => e.s.n <= 200).map((e, i) => [`A${100000 + i}`, loc(e.a), Number.isFinite(e.b) ? loc(e.b) : "", `MeContext=${e.s.id}/${e.obj.split("/").slice(1).join("/")}`, e.sev, e.name, e.sa ? "Y" : "N"]);
    const B = ev.filter((e) => e.s.n >= 150).map((e) => [new Date(e.a).toISOString().replace(".000", ""), Number.isFinite(e.b) ? new Date(e.b).toISOString().replace(".000", "") : "", e.obj, e.sev.toUpperCase(), e.name]);
    const inv = sites.map((s) => [s.id, `Sample site ${s.n}`, s.lat, s.lon, 3, `${(s.rot + 360) % 360};${(120 + s.rot + 360) % 360};${(240 + s.rot + 360) % 360}`]);
    const tr = []; sites.forEach((s) => TK.range(30).forEach((d) => tr.push([day(t0 + d * DAY), s.id, Math.round(s.traffic * (0.85 + 0.3 * rnd()) * 10) / 10])));
    const visits = [["2026-09-15", "S214", "Rectifier reset after power alarms", "Closed"], ["2026-10-01", "S214", "Battery check", "Closed"], ["2026-09-20", "S087", "Microwave link realigned", "Closed"], ["2026-09-25", "S133", "Connector tightened, sector 2", "Closed"], ["2026-09-28", "S302", "Board reseated", "Closed"]];
    return {
      alarms: [{ name: "fm_history_ossA_30d.csv", data: TK.csv.stringify(["alarm_id", "raised_time", "cleared_time", "managed_object", "severity", "alarm_name", "service_affecting"], A) }, { name: "fm_history_ossB_30d.csv", data: TK.csv.stringify(["first_occurrence", "cleared", "source", "perceived_severity", "specific_problem"], B) }],
      inv: [{ name: "site_inventory.csv", data: TK.csv.stringify(["site", "site_name", "lat", "lon", "cells", "azimuths"], inv) }],
      traffic: [{ name: "daily_traffic_per_site.csv", data: TK.csv.stringify(["date", "site", "traffic_gb"], tr) }],
      visits: [{ name: "field_visits.csv", data: TK.csv.stringify(["date", "site", "work", "status"], visits) }],
    };
  }

  /* ---------- readers ---------- */
  async function readInv(ctx, files) {
    const m = new Map();
    for (const f of files || []) { const tb = await f.table(); const ix = { s: tb.idx([/^(site|site[ _]?id|siteid|station)$/i, /site/i]), la: tb.idx([/^(lat|latitude)$/i]), lo: tb.idx([/^(lon|lng|long|longitude)$/i]), c: tb.idx([/^(cells|cell[ _]?count|sectors)$/i]), az: tb.idx([/^(azimuths?|bearings?)$/i]) };
      if (ix.s < 0) { ctx.log(`${f.name}: no site column`, "w"); continue; }
      tb.rows.forEach((r) => { const id = String(r[ix.s]).trim(); if (!id) return; m.set(id.toUpperCase(), { id, lat: TK.num(r[ix.la]), lon: TK.num(r[ix.lo]), cells: ix.c >= 0 && Number.isFinite(TK.num(r[ix.c])) ? TK.num(r[ix.c]) : NaN, az: ix.az >= 0 ? String(r[ix.az]).split(/[;|,/ ]+/).map(TK.num).filter(Number.isFinite) : [] }); }); }
    return m;
  }
  async function readTraffic(ctx, files) {
    const m = new Map(); let name = "";
    for (const f of files || []) { const tb = await f.table(); const ti = tb.idx([/^(date|day|time|period[ _]?start)$/i, /date|time/i]), si = tb.idx([/^(site|site[ _]?id|node)$/i, /site/i]); const vi = tb.headers.findIndex((h, i) => i !== ti && i !== si && tb.rows.slice(0, 30).some((r) => Number.isFinite(TK.num(r[i])))); if (ti < 0 || si < 0 || vi < 0) { ctx.log(`${f.name}: needs date, site and a traffic column`, "w"); continue; } name = tb.headers[vi];
      tb.rows.forEach((r) => { const t = TK.parseTime(r[ti]); if (!Number.isFinite(t)) return; m.set(String(r[si]).trim().toUpperCase() + "|" + day(t), TK.num(r[vi])); }); }
    return { m, name };
  }
  async function readVisits(ctx, files) {
    const out = [];
    for (const f of files || []) { const tb = await f.table(); const ti = tb.idx([/^(date|visit[ _]?date|time|day)$/i, /date/i]), si = tb.idx([/^(site|site[ _]?id)$/i, /site/i]), wi = tb.idx([/work|reason|action|activity|description/i]); if (ti < 0 || si < 0) continue; tb.rows.forEach((r) => { const t = TK.parseTime(r[ti]); if (Number.isFinite(t)) out.push({ t, site: String(r[si]).trim().toUpperCase(), work: wi >= 0 ? String(r[wi]) : "" }); }); }
    return out;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    if (!(F.alarms || []).length) ctx.fail("The alarm history is needed.", [{ what: "Alarm history, raised and cleared", how: "OSS fault management export (ENM, U2020/MAE, NetAct, UME): CSV, 30 days, all severities, with raise and clear times." }]);
    // step 0: integrity
    ctx.step(0, "run");
    const inv = await readInv(ctx, F.inv);
    const L = await TK.alarm.load(ctx, F.alarms, {});
    if (!L.events.length) ctx.fail("No alarm with a readable raise time was found.", [{ what: "Raise time column", how: "The export needs the time each alarm was raised (and cleared), with or without a zone." }]);
    ctx.step(0, L.noTime ? "warn" : "ok", `${TK.fmt(L.rows)} alarm rows from ${(F.alarms || []).length} file${nS((F.alarms || []).length)}${L.noTime ? `; ${L.noTime} without a time, left out` : ""}`);
    // step 1: duplicates merged across OSSs (same site, alarm and object kind within a minute)
    ctx.step(1, "run");
    const norm = (e) => { e.site = String(TK.alarm.siteOf(e.obj, null) || e.site).toUpperCase(); const s = /(S\d{2,4}|SITE[-_ ]?\d{2,5})/i.exec(e.obj); if (s) e.site = s[1].toUpperCase(); e.tail = String(e.obj).split(/[/,]/).slice(1).join("/").replace(/^(mecontext|managedelement)=[^/]*\/?/i, "").toLowerCase(); return e; };
    const evs = L.events.map(norm).sort((a, b) => a.raise - b.raise);
    const kept = [], idx = new Map(); let dup = L.dup;
    evs.forEach((e) => { const k = e.site + "|" + e.name.toLowerCase() + "|" + e.tail; const prev = (idx.get(k) || []).find((p) => Math.abs(p.raise - e.raise) <= 60000); if (prev) { dup++; if (!Number.isFinite(prev.clear) && Number.isFinite(e.clear)) { prev.clear = e.clear; prev.dur = e.clear - prev.raise; } if (prev.sa === null && e.sa !== null) prev.sa = e.sa; prev.srcs = TK.uniq((prev.srcs || [prev.src]).concat([e.src])); return; } if (!idx.has(k)) idx.set(k, []); idx.get(k).push(e); kept.push(e); });
    ctx.step(1, "ok", `${TK.fmt(dup)} duplicate${nS(TK.fmt(dup))} merged across exports; ${TK.fmt(kept.length)} alarms remain`);
    // step 2: time to UTC
    ctx.step(2, "run");
    const st = TK.time.stats; const offs = Object.keys(st.offsets).map((z) => TK.fmtOffset(Number(z)));
    const from = kept[0].raise, end = Math.max(...kept.map((e) => (Number.isFinite(e.clear) ? e.clear : e.raise)));
    ctx.step(2, st.noZone ? "warn" : "ok", `${offs.length ? `stamps with ${offs.join(", ")}` : "no zone in the stamps"}${st.noZone ? `; ${TK.fmt(st.noZone)} without a zone read in the page time zone` : ""}; window ${TK.fmtTime(from)} to ${TK.fmtTime(end)}`);
    // step 3: raise paired with clear
    ctx.step(3, "run");
    const open = kept.filter((e) => !Number.isFinite(e.clear));
    ctx.step(3, open.length ? "warn" : "ok", `${TK.fmt(kept.length - open.length)} alarm${nS(TK.fmt(kept.length - open.length))} closed by their own clear; ${open.length} still open at the end of the export, kept open`);
    // step 4: outage minutes, per cell then per site
    ctx.step(4, "run");
    const words = String(o.outage || "").trim(); const re = words ? new RegExp(words.split(/[;|]/).map((x) => x.trim().replace(/[.*+?^${}()[\]\\]/g, "\\$&")).filter(Boolean).join("|"), "i") : null;
    const isOut = (e) => (e.sa === true ? true : e.sa === false ? false : re ? re.test(e.name) : false);
    const outs = kept.filter(isOut);
    const bySite = new Map(); outs.forEach((e) => { if (!bySite.has(e.site)) bySite.set(e.site, []); bySite.get(e.site).push(e); });
    const merge = (iv) => { const m = []; iv.sort((a, b) => a[0] - b[0]).forEach(([a, b]) => { if (m.length && a <= m[m.length - 1][1]) m[m.length - 1][1] = Math.max(m[m.length - 1][1], b); else m.push([a, b]); }); return m; };
    const tr = await readTraffic(ctx, F.traffic), visits = await readVisits(ctx, F.visits);
    const winMin = (end - from) / MIN;
    const sites = [];
    bySite.forEach((es, site) => {
      const closed = es.filter((e) => Number.isFinite(e.clear));
      const siteIv = merge(closed.map((e) => [e.raise, e.clear]));
      const minutes = TK.sum(siteIv.map(([a, b]) => (b - a) / MIN));
      const byObj = new Map(); closed.forEach((e) => { const k = e.obj; if (!byObj.has(k)) byObj.set(k, []); byObj.get(k).push([e.raise, e.clear]); });
      const nCells = (inv.get(site) && Number.isFinite(inv.get(site).cells) ? inv.get(site).cells : Math.max(1, byObj.size));
      let cellMin = 0, lost = 0;
      byObj.forEach((iv) => merge(iv).forEach(([a, b]) => { cellMin += (b - a) / MIN; const tv = tr.m.get(site + "|" + day(a)); if (Number.isFinite(tv)) lost += (tv / nCells) * ((b - a) / DAY); }));
      // cause: alarms at the site raised up to 90 minutes before each outage interval starts
      const causes = siteIv.map(([a]) => { const c = kept.filter((x) => x.site === site && !isOut(x) && x.raise <= a + 5 * MIN && x.raise >= a - 90 * MIN && causeOf(x.name) !== "other"); const cls = c.length ? causeOf(c[c.length - 1].name) : causeOf(es.find((x) => Math.abs(x.raise - a) < 2 * MIN) ? es.find((x) => Math.abs(x.raise - a) < 2 * MIN).name : ""); return { a, cls, by: c.length ? c[c.length - 1].name : "" }; });
      const cc = {}; causes.forEach((c) => (cc[c.cls] = (cc[c.cls] || 0) + 1)); const main = Object.keys(cc).sort((x, y) => cc[y] - cc[x])[0] || "other";
      const rf = kept.filter((x) => x.site === site && TK.alarm.isRF(x.name));
      if (rf.length && main === "other") cc.rf = (cc.rf || 0) + 1;
      sites.push({ site, minutes, events: siteIv.length, iv: siteIv, cellMin, avail: 1 - cellMin / (nCells * winMin), lost, cells: nCells, main: rf.length && (main === "other" || !cc[main]) ? "rf" : main, causes, openN: es.filter((e) => !Number.isFinite(e.clear)).length });
    });
    const rep = Number.isFinite(TK.num(o.rep)) ? TK.num(o.rep) : 3;
    sites.forEach((s) => { s.repeat = s.events >= rep; s.tag = (s.repeat ? "REPEAT · " : "") + TAG[s.main]; s.visits = visits.filter((v) => v.site === s.site); s.afterVisit = s.visits.filter((v) => s.iv.some(([a]) => a > v.t + DAY)).length; });
    sites.sort((a, b) => b.minutes - a.minutes || b.lost - a.lost);
    ctx.step(4, "ok", `${TK.fmt(outs.length)} cell-affecting alarm${nS(TK.fmt(outs.length))}${re ? ` (service-affecting flag, else names matching your list)` : " (service-affecting flag)"}; ${TK.fmt(TK.sum(sites.map((s) => s.minutes)), 0)} outage minutes on ${sites.length} site${nS(sites.length)}`);
    // step 5: ranked by impact, repeats and RF hotspots
    ctx.step(5, "run");
    const repeats = TK.alarm.repeats(kept.filter((e) => !/^(warning|minor)$/i.test(e.sev || "") && (causeOf(e.name) !== "other" || isOut(e))), (e) => e.site + " · " + e.name + " · " + e.tail, rep).map((r) => Object.assign(r, { cls: causeOf(r.name), visits: visits.filter((v) => v.site === r.site), after: visits.filter((v) => v.site === r.site && kept.some((e) => e.site === r.site && e.name === r.name && e.raise > v.t + DAY)).length }));
    const rfs = new Map(); kept.filter((e) => TK.alarm.isRF(e.name)).forEach((e) => { const sec = sectorOf(e.obj); const k = e.site + "|" + (Number.isFinite(sec) ? sec : "?") + "|" + (/pim|intermod/i.test(e.name) ? "PIM" : "VSWR"); if (!rfs.has(k)) rfs.set(k, { site: e.site, sector: sec, kind: /pim|intermod/i.test(e.name) ? "PIM" : "VSWR", n: 0, first: e.raise, last: e.raise, min: 0 }); const h = rfs.get(k); h.n++; h.last = e.raise; h.min += Number.isFinite(e.dur) ? e.dur / MIN : 0; });
    const hot = Array.from(rfs.values()).sort((a, b) => b.n - a.n);
    hot.forEach((h) => { const s = sites.find((x) => x.site === h.site); h.outMin = s ? s.minutes : 0; });
    ctx.step(5, "ok", `top site ${sites[0] ? `${sites[0].site}: ${TK.fmt(sites[0].minutes, 0)} min (${sites[0].tag})` : "none"}; ${repeats.length} repeat offender${nS(repeats.length)} at ${rep}+ events; ${hot.length} RF hotspot${nS(hot.length)}${tr.m.size ? `; traffic lost weighted with ${tr.name}` : ""}`);
    return { kept, open, sites, repeats, hot, inv, tr, visits, from, end, winMin, rep, dup, outs, re };
  }

  /* ---------- visuals ---------- */
  function rankSvg(res) { return TK.viz.bars(res.sites.slice(0, 8).map((s, i) => ({ label: s.site, sub: `${s.main === "power" ? "power" : s.main === "transmission" ? "transmission" : s.main === "rf" ? "VSWR / PIM" : s.main === "board" ? "board reset" : "other"} · ${s.events} event${s.events === 1 ? "" : "s"}`, value: s.minutes, text: `${TK.fmt(s.minutes, 0)} min`, color: CCOL[s.main], tag: s.tag, tagColor: CCOL[s.main], focus: i === 0 })), { lw: 200, vw: 90, tagw: 170 }); }
  function storySvg(res) {
    const s = res.sites[0]; if (!s) return "";
    const w = 760, h = 230, L = 20, R = 20, Y0 = 120, X = (t) => L + ((w - L - R) * (t - res.from)) / (res.end - res.from);
    let g = `<line x1="${L}" x2="${w - R}" y1="${Y0}" y2="${Y0}" stroke="var(--line)" stroke-width="2"/>`;
    for (let d = Math.ceil((res.from + TK.time.defaultOffset * MIN) / DAY) * DAY - TK.time.defaultOffset * MIN; d <= res.end; d += 5 * DAY) g += `<line x1="${X(d)}" x2="${X(d)}" y1="${Y0 - 4}" y2="${Y0 + 4}" stroke="var(--muted)"/><text x="${X(d)}" y="${Y0 + 20}" text-anchor="middle" class="vs">${day(d).slice(5)}</text>`;
    const ce = res.kept.filter((e) => e.site === s.site && !res.outs.includes(e) && causeOf(e.name) === s.main);
    ce.forEach((e) => (g += `<line x1="${X(e.raise)}" x2="${X(e.raise)}" y1="${Y0 - 58}" y2="${Y0 - 8}" stroke="${CCOL[s.main]}" stroke-width="1.5" opacity="0.6"/>`));
    s.iv.forEach(([a, b]) => { const x = X(a), wd = Math.max(5, X(b) - X(a)); g += `<rect x="${x}" y="${Y0 - 30}" width="${wd}" height="22" rx="4" fill="var(--red)"/><text x="${x + wd / 2}" y="${Y0 - 64}" text-anchor="middle" class="vl" fill="var(--red)">${TK.fmt((b - a) / MIN, 0)}</text>`; });
    s.visits.forEach((v) => { const x = X(v.t); g += `<path d="M${x},${Y0 + 34} l7,12 l-14,0 Z" fill="var(--teal)"/><text x="${x}" y="${Y0 + 62}" text-anchor="middle" class="vs" fill="var(--teal)">visit</text>`; });
    g += `<text x="${L}" y="18" class="vl">${TK.esc(s.site)}: ${TK.fmt(s.minutes, 0)} outage minutes in ${s.events} event${nS(s.events)}</text><text x="${L}" y="${h - 8}" class="vs">Red blocks: cells down, with the minutes above. Thin lines: ${TK.esc(s.main === "rf" ? "VSWR or PIM" : TAG[s.main].toLowerCase())} alarms. Triangles: field visits.</text>`;
    return TK.viz.svg(w, h, g);
  }
  function dailySvg(res) {
    const n = Math.ceil((res.end - res.from) / DAY); const lo = TK.time.defaultOffset * MIN, d0 = Math.floor((res.from + lo) / DAY) * DAY - lo; const by = TK.range(n + 1).map(() => ({ power: 0, transmission: 0, rf: 0, board: 0, other: 0 }));
    res.sites.forEach((s) => s.iv.forEach(([a, b], i) => { const k = Math.floor((a - d0) / DAY); if (by[k]) by[k][s.causes[i] && s.causes[i].cls !== "other" ? s.causes[i].cls : s.main] += (b - a) / MIN; }));
    const w = 760, h = 260, L = 50, B = 36, T = 30, max = Math.max(1, ...by.map((x) => TK.sum(Object.values(x)))); const nk = TK.viz.nice(0, max, 4); const bw = ((w - L - 10) / by.length) * 0.72; const X = (i) => L + ((w - L - 10) * (i + 0.5)) / by.length, Y = (v) => T + (h - T - B) * (1 - v / nk.hi);
    let s = ""; nk.ticks.forEach((t) => (s += `<line x1="${L}" x2="${w - 10}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.viz.tick(t, nk.step)}</text>`));
    by.forEach((x, i) => { let acc = 0; ["power", "transmission", "board", "rf", "other"].forEach((k) => { if (!x[k]) return; s += `<rect x="${X(i) - bw / 2}" y="${Y(acc + x[k])}" width="${bw}" height="${Y(acc) - Y(acc + x[k])}" fill="${CCOL[k]}"/>`; acc += x[k]; }); if (i % 5 === 0) s += `<text x="${X(i)}" y="${h - 14}" text-anchor="middle" class="vs">${day(d0 + i * DAY).slice(5)}</text>`; });
    let lx = L; ["power", "transmission", "board", "rf", "other"].forEach((k) => { s += `<rect x="${lx}" y="6" width="12" height="12" rx="3" fill="${CCOL[k]}"/><text x="${lx + 16}" y="16" class="vs">${TAG[k].toLowerCase()}</text>`; lx += TAG[k].length * 6.6 + 34; });
    return TK.viz.svg(w, h, s);
  }
  const halo = (svg) => svg.replace(/<text (?=[^>]*class="v[ls]")/g, '<text paint-order="stroke" stroke="var(--mapbg)" stroke-width="4" stroke-linejoin="round" ');
  function hotMap(res) {
    const pts = Array.from(res.inv.values()).filter((s) => Number.isFinite(s.lat)); if (!pts.length) return "";
    const hotBy = new Map(); res.hot.forEach((h) => { if (!hotBy.has(h.site)) hotBy.set(h.site, []); hotBy.get(h.site).push(h); });
    const outBy = new Map(res.sites.map((s) => [s.site, s]));
    const sites = pts.map((s) => { const hs = hotBy.get(s.id.toUpperCase()) || []; const o = outBy.get(s.id.toUpperCase()); return { lat: s.lat, lon: s.lon, color: o ? (o.minutes >= 60 ? "var(--red)" : "var(--amber)") : "var(--muted)", r: o ? 3 + Math.min(6, o.minutes / 80) : 2.2, sectors: hs.map((h) => ({ az: Number.isFinite(h.sector) && s.az[h.sector - 1] !== undefined ? s.az[h.sector - 1] : 0, bw: 60, r: 18 + Math.min(16, h.n * 1.4), color: h.kind === "PIM" ? "var(--purple)" : "var(--amber)", op: 0.75 })) }; });
    const labels = res.hot.slice(0, 4).map((h) => { const s = res.inv.get(h.site); return s && Number.isFinite(s.lat) ? { lat: s.lat, lon: s.lon, text: `${h.site}: ${h.kind}, sector ${Number.isFinite(h.sector) ? h.sector : "?"}`, dy: -30, color: h.kind === "PIM" ? "var(--purple)" : "var(--amber)" } : null; }).filter(Boolean);
    res.sites.slice(0, 3).forEach((o) => { const s = res.inv.get(o.site); if (s && Number.isFinite(s.lat) && !labels.some((l) => l.text.startsWith(o.site))) labels.push({ lat: s.lat, lon: s.lon, text: `${o.site}: ${TK.fmt(o.minutes, 0)} min`, dy: 22, color: "var(--red)" }); });
    return halo(TK.viz.map({ sites, labels, legend: [{ label: "VSWR sector", color: "var(--amber)" }, { label: "PIM sector", color: "var(--purple)" }, { label: "outage ≥ 60 min", color: "var(--red)" }], h: 470 }));
  }

  function render(res, el) {
    const tot = TK.sum(res.sites.map((s) => s.minutes));
    el.append(TK.ui.tiles([
      { k: "Alarms analysed", v: TK.fmt(res.kept.length), d: `${TK.fmt(res.dup)} duplicates merged, ${day(res.from)} to ${day(res.end)}`, state: "info" },
      { k: "Outage minutes", v: TK.fmt(tot, 0), d: res.sites[0] ? `on ${res.sites.length} site${nS(res.sites.length)}, most at ${res.sites[0].site}` : "no cell-affecting alarm", state: tot ? "bad" : "good" },
      { k: "Repeat offenders", v: String(res.repeats.length), d: `${res.rep} or more events of one alarm on one object`, state: res.repeats.length ? "warn" : "good" },
      { k: "Still open", v: String(res.open.length), d: res.open.length ? "kept open: never closed by guess" : "every alarm has its clear", state: res.open.length ? "warn" : "good" },
    ]));
    if (res.sites.length) { const rs = rankSvg(res); el.appendChild(TK.ui.card(`Sites by outage minutes · ${day(res.from)} to ${day(res.end)}`, rs, { svg: rs, png: "Sites_By_Outage_Minutes", src: "cell-affecting alarms, raise paired with clear, merged per site", note: res.sites[0] && res.sites[0].afterVisit ? `${res.sites[0].site} went down again after ${res.sites[0].afterVisit === 1 ? "a visit" : `${res.sites[0].afterVisit} visits`}, so the cause is still there.` : "" })); }
    const ss = storySvg(res); if (ss) el.appendChild(TK.ui.card(`${res.sites[0].site}, the month on one line`, ss, { svg: ss, png: `Site_Story_${res.sites[0].site}` }));
    const ds = dailySvg(res); el.appendChild(TK.ui.card("Outage minutes per day, by cause", ds, { svg: ds, png: "Outage_Minutes_Per_Day", src: "cause: the alarm raised at the site in the 90 minutes before, else the site's main pattern" }));
    const hm = hotMap(res); if (hm) el.appendChild(TK.ui.card("VSWR and PIM hotspots", hm, { svg: hm, png: "RF_Hotspot_Map", src: "wedges: sectors with VSWR or PIM alarms, longer with more alarms · dots: sites, red with 60+ outage minutes" }));
    el.appendChild(TK.ui.card("Site ranking", TK.ui.table(["Rank", "Site", "Outage minutes", "Events", "Availability", res.tr.m.size ? `Lost (${res.tr.name})` : "Traffic lost", "Pattern", "Visits"], res.sites.slice(0, 60).map((s, i) => [i + 1, s.site, Math.round(s.minutes), s.events, `${TK.fmt(s.avail * 100, 3)} %`, res.tr.m.size ? Math.round(s.lost * 100) / 100 : "–", TK.ui.pill(s.tag, s.repeat ? "red" : "amber"), s.visits.length ? `${s.visits.length}${s.afterVisit ? `, ${s.afterVisit} followed by outages` : ""}` : ""]), { max: 15 })));
    el.appendChild(TK.ui.card("Repeat offenders", TK.ui.table(["Site", "Alarm", "Object", "Events", "First", "Last", "Visits"], res.repeats.slice(0, 40).map((r) => [r.site, r.name, r.obj, r.n, TK.fmtTime(r.first), TK.fmtTime(r.last), r.visits.length ? `${r.visits.length}${r.after ? ", and it came back" : ""}` : ""]), { max: 12 }), { note: "One alarm on one object, again and again: fix the root once instead of resetting it every week." }));
    if (res.open.length) el.appendChild(TK.ui.card("Alarms still open at the end of the export", TK.ui.table(["Site", "Alarm", "Object", "Raised", "Open for at least"], res.open.slice(0, 30).map((e) => [e.site, e.name, e.obj, TK.fmtTime(e.raise), `${TK.fmt((res.end - e.raise) / MIN, 0)} min`])), { note: "Kept open, never closed by guess; minutes count only up to the export end and are not in the ranking." }));
  }

  /* ---------- deliverables ---------- */
  function rankXlsx(res) {
    return TK.xlsx.write([
      { name: "Ranking", headers: ["Rank", "Site", "Outage minutes", "Outage events", "Cell-minutes down", "Cells", "Availability %", res.tr.m.size ? `Traffic lost (${res.tr.name})` : "Traffic lost", "Pattern", "Repeat", "Visits", "Outages after a visit"], rows: res.sites.map((s, i) => [i + 1, s.site, Math.round(s.minutes * 10) / 10, s.events, Math.round(s.cellMin * 10) / 10, s.cells, Math.round(s.avail * 1e6) / 1e4, res.tr.m.size ? Math.round(s.lost * 100) / 100 : "", s.tag, s.repeat ? "yes" : "", s.visits.length, s.afterVisit]) },
      { name: "Outage intervals", headers: ["Site", "Start (UTC)", "End (UTC)", "Minutes", "Cause class", "Cause alarm"], rows: res.sites.flatMap((s) => s.iv.map(([a, b], i) => [s.site, TK.fmtTime(a), TK.fmtTime(b), Math.round((b - a) / MIN), (s.causes[i] || {}).cls || "", (s.causes[i] || {}).by || ""])) },
      { name: "Still open", headers: ["Site", "Alarm", "Object", "Raised (UTC)", "Open at least (min)"], rows: res.open.map((e) => [e.site, e.name, e.obj, TK.fmtTime(e.raise), Math.round((res.end - e.raise) / MIN)]) },
    ], { title: "Outage minutes by site" });
  }
  function repXlsx(res) {
    return TK.xlsx.write([
      { name: "Repeat offenders", headers: ["Site", "Alarm", "Object", "Events", "First (UTC)", "Last (UTC)", "Total minutes", "Cause class", "Visits", "Repeats after a visit"], rows: res.repeats.map((r) => [r.site, r.name, r.obj, r.n, TK.fmtTime(r.first), TK.fmtTime(r.last), Math.round(r.totalMin || 0), r.cls, r.visits.length, r.after ? "yes" : ""]) },
      { name: "RF hotspots", headers: ["Site", "Sector", "Kind", "Alarms", "First (UTC)", "Last (UTC)", "Alarm minutes", "Site outage minutes"], rows: res.hot.map((h) => [h.site, Number.isFinite(h.sector) ? h.sector : "", h.kind, h.n, TK.fmtTime(h.first), TK.fmtTime(h.last), Math.round(h.min), Math.round(h.outMin)]) },
      { name: "Visits", headers: ["Date", "Site", "Work"], rows: res.visits.map((v) => [day(v.t), v.site, v.work]) },
    ], { title: "Repeat offenders" });
  }
  function kml(res) {
    const pts = [], polys = [];
    res.hot.forEach((h) => { const s = res.inv.get(h.site); if (!s || !Number.isFinite(s.lat)) return; const az = Number.isFinite(h.sector) && s.az[h.sector - 1] !== undefined ? s.az[h.sector - 1] : 0; polys.push({ name: `${h.site} sector ${Number.isFinite(h.sector) ? h.sector : "?"} · ${h.kind}`, desc: `${h.n} alarms, ${TK.fmtTime(h.first)} to ${TK.fmtTime(h.last)}`, style: h.kind === "PIM" ? "pim" : "vswr", coords: TK.geo.sector(s.lat, s.lon, az, 60, 0.6) }); });
    res.sites.slice(0, 40).forEach((o) => { const s = res.inv.get(o.site); if (s && Number.isFinite(s.lat)) pts.push({ name: `${o.site} · ${Math.round(o.minutes)} min`, desc: `${o.events} outage events · ${o.tag}`, style: o.minutes >= 60 ? "out" : "minor", lat: s.lat, lon: s.lon }); });
    return TK.geo.kml("RF hotspots and outage sites", { styles: [{ id: "vswr", color: "#B0890A" }, { id: "pim", color: "#077677" }, { id: "out", color: "#C8322C", scale: 1 }, { id: "minor", color: "#B0890A", scale: 0.7 }], points: pts, polys });
  }

  TK.tool({
    code: "OM-01", name: "Alarm Analyser", cat: "Operations & Maintenance",
    value: "Turns a month of alarm history into a ranking of sites by outage minutes, with the likely cause of each outage and the faults that come back after a visit.",
    who: "For NOC shift leaders and field dispatch.",
    intro: "Load the alarm exports of all your management systems, even if they overlap. The inventory, the traffic and the visit records are optional; each adds a column to the ranking.",
    inputs: [
      { id: "alarms", name: "Alarm history, raised and cleared", get: "fault management export of your management system (ENM, U2020/MAE, NetAct, UME)", fmt: "CSV or Excel, all severities, about 30 days: raise time, clear time, object, severity, alarm name, service affecting if you have it", accept: ".csv,.xlsx,.txt" },
      { id: "inv", name: "Site and cell inventory", get: "inventory or asset system", fmt: "CSV or Excel: site, latitude, longitude, number of cells, azimuths separated by ;", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "traffic", name: "Traffic per site", get: "performance export", fmt: "CSV or Excel: date, site, traffic of the day", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "visits", name: "Field visit records", get: "field service or ticket system", fmt: "CSV or Excel: date, site, work done", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "outage", name: "Alarms that take cells down", get: "your alarm list", fmt: "Names or parts of names, separated by ; They are used only where the export has no service-affecting flag.", field: { type: "text", value: "Cell out of service; Transmission link down; Site down", sample: true } },
      { id: "rep", name: "Repeat offender", get: "your dispatch rule", fmt: "This many events of one alarm on one object make a repeat offender.", field: { type: "number", value: 3, step: 1, min: 2, sample: true } },
    ],
    steps: ["Integrity check", "Duplicates merged", "Time to UTC", "Raise paired with clear", "Outage minutes counted", "Ranked by impact"],
    miss: "An alarm without a clear time stays open and is listed on its own; its minutes are not guessed. Without the inventory there is no map.",
    limits: ["The cause is the last power, transmission, board or RF alarm at the site before the cells went down. It points the crew in a direction; it is not a proven root cause.", "The same alarm in two exports counts once when the raise times are within a minute of each other. If the clocks differ by more, correct them first.", "Lost traffic is the average of that day spread over the minutes, so a busy-hour outage costs more than it shows."],
    sources: [["3GPP TS 32.111-2", "https://www.3gpp.org/dynareport/32111-2.htm", "what an alarm record holds: raise and clear time, object, severity, specific problem"]],
    sample, run, render,
    facts: (r) => ({ alarms: r.kept.length, duplicates: r.dup, still_open: r.open.length, outage_alarms: r.outs.length, outage_minutes: TK.sum(r.sites.map((s) => s.minutes)), sites_down: r.sites.length, worst_sites: r.sites.slice(0, 4).map((s) => `${s.site}:${s.events}`).join(" "), worst_minutes: r.sites[0].minutes, worst_cause: r.sites[0].main, worst_availability: r.sites[0].avail, worst_lost_traffic: r.sites[0].lost, lost_traffic: TK.sum(r.sites.map((s) => s.lost)), repeat_offenders: r.repeats.length, rf_hotspots: r.hot.map((h) => `${h.site}/${h.sector}/${h.kind}/${h.n}`).sort().join(" "), back_after_visit: r.sites.filter((s) => s.afterVisit).map((s) => s.site).sort().join(" ") }),
    verdict: (r) => {
      const s = r.sites[0]; if (!s) return `No cell-affecting alarm among ${TK.fmt(r.kept.length)} alarms.`; const tot = TK.sum(r.sites.map((x) => x.minutes)), W = { power: "power", transmission: "transmission", rf: "the antenna line (VSWR or PIM)", board: "a board that resets" }, b = r.sites.filter((x) => x.afterVisit).length;
      return `<b>${s.site} was down ${TK.fmt(s.minutes, 0)} minutes</b> in ${s.events} outage${nS(s.events)}, ${TK.pct(s.minutes / tot, 0)} of all ${TK.fmt(tot, 0)} outage minutes on ${r.sites.length} site${nS(r.sites.length)}. ${W[s.main] ? `The alarms before it point to <b>${W[s.main]}</b>` : "No earlier alarm explains it"}${s.afterVisit ? `, and ${s.afterVisit === 1 ? "a field visit" : `${s.afterVisit} field visits`} did not stop it` : ""}.${b > (s.afterVisit ? 1 : 0) ? ` In all, ${b} site${nS(b)} went down again after a visit.` : ""}`;
    },
    deliver: [
      { name: "Outage_Minutes_By_Site", fmt: ["xlsx"], desc: "All sites with minutes, events, availability, lost traffic and cause, plus every outage with start and end.", make: async (res) => rankXlsx(res) },
      { name: "Repeat_Offenders", fmt: ["xlsx"], desc: "Alarms that return on one object, the sectors with VSWR or PIM, and the visits made so far.", make: async (res) => repXlsx(res) },
      { name: "RF_Hotspot_Map", fmt: ["png", "kml"], desc: "Sectors with VSWR or PIM alarms on a map, as a picture or for Google Earth.", make: async (res, f) => { if (f === "kml") return kml(res); const s = hotMap(res); if (!s) throw new Error("The map needs site coordinates from the inventory."); return (await TK.svgRaster(s, "png", 2)).bytes; } },
    ],
    money: { terms: [{ id: "a", label: "Outage minutes avoided" }, { id: "b", label: "Revenue per site-minute" }, { id: "c", label: "Wasted visits avoided" }, { id: "d", label: "Cost per visit" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per month", note: "The ranking gives the minutes of each site; take only those a repair would really remove." },
    tech: ["For the monthly list of sites that deserve a proper repair", "To see whether a visit helped or the fault came back", "To merge the alarm history of two vendors into one count", "To send the right crew first: power, transmission or antenna"],
  });
})();
