
/* OM-02 Node Fault Timeline */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  const MIN = 60000, DAY = 86400000;
  const ENV = /fan|temperature|thermal|cooling|overheat|air ?con|hvac/i, PWR = /mains|power|battery|rectifier|voltage/i, FAULT = /board|unit|card|module|baseband|radio|fault|failure/i, RESET = /restart|reset|reboot/i;
  const SRC = { alarm: ["Alarm", "var(--red)"], log: ["Node log", "var(--navy)"], reset: ["Reset", "var(--amber)"], hw: ["Hardware", "var(--blue)"] };
  const slotOf = (s) => { const m = /slot[ =_\-]?(\d+)/i.exec(String(s)); return m ? Number(m[1]) : NaN; };
  const clsOf = (t) => (ENV.test(t) ? "environment" : PWR.test(t) ? "power" : RESET.test(t) ? "reset" : FAULT.test(t) ? "fault" : "other");
  const hm = (t) => TK.fmtTime(t, { timeOnly: true });
  const dd = (t) => { const d = new Date(t); return `${String(d.getUTCDate()).padStart(2, "0")} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}`; };

  /* ---------- sample: 40 nodes, 30 days, alarms in UTC, a node log with no zone, resets, board swaps with serials; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(802), t0 = TK.parseTime("2026-09-11T00:00:00Z");
    const nodes = TK.range(40).map((i) => `BBU-04${String(i + 1).padStart(2, "0")}`);
    const al = [], rs = [], hw = [], lg = [];
    const A = (t, node, obj, name, sev, dur) => al.push([new Date(t).toISOString().slice(0, 19) + "Z", Number.isFinite(dur) ? new Date(t + dur * MIN).toISOString().slice(0, 19) + "Z" : "", `${node}/${obj}`, sev, name]);
    const R = (t, node, ev, why) => rs.push([new Date(t).toISOString().slice(0, 19) + "Z", node, ev, why]);
    const loc = (t) => { const d = new Date(t + 2 * 3600000); return d.toISOString().slice(0, 19).replace("T", " "); };   // the node log writes local time with no zone
    nodes.forEach((n) => { const k = 12 + Math.floor(rnd() * 14); for (let i = 0; i < k; i++) { const t = t0 + rnd() * 30 * DAY; const x = [["Cabinet", "Door open", "warning"], ["Cabinet", "High temperature", "minor"], ["Clock", "Clock synchronisation degraded", "minor"], ["Transport", "Transport link degraded", "minor"], ["Slot 6/Radio unit", "Radio unit fault", "major"]][Math.floor(rnd() * 5)]; if (x[1] === "High temperature" && ["BBU-0412", "BBU-0425", "BBU-0433", "BBU-0437"].includes(n)) continue; A(t, n, x[0], x[1], x[2], 3 + rnd() * 40); } });
    const T = (s) => TK.parseTime(s);
    // BBU-0412: heat, board fault and reset, swap, fan alarm, the same fault on the new board
    A(T("2026-10-01T11:20:00Z"), "BBU-0412", "Cabinet", "High temperature", "minor", 70);
    A(T("2026-10-03T11:55:00Z"), "BBU-0412", "Cabinet", "High temperature", "minor", 95);
    A(T("2026-10-03T14:02:00Z"), "BBU-0412", "Slot 3/Baseband board", "Baseband board fault", "major", 9);
    R(T("2026-10-03T14:03:00Z"), "BBU-0412", "Board restart", "watchdog");
    [1, 2, 3].forEach((c) => A(T("2026-10-03T14:03:00Z"), "BBU-0412", `Cell ${c}`, "Cell out of service", "critical", 6));
    lg.push(`${loc(T("2026-10-03T14:02:41Z"))} BBU-0412 slot 3 baseband: watchdog timeout, board restart requested`, `${loc(T("2026-10-03T14:09:05Z"))} BBU-0412 slot 3 baseband: board in service`);
    hw.push(["2026-10-07 02:40", "BBU-0412", 3, "Baseband board", "SN-B7Q-30114", "SN-B7Q-30871", "B7Q-2025W14", "Swapped after fault on 03 Oct"]);
    A(T("2026-10-09T11:12:00Z"), "BBU-0412", "Cabinet/Fan 2", "Fan failure", "major", 8);
    A(T("2026-10-09T11:15:00Z"), "BBU-0412", "Slot 3/Baseband board", "Baseband board fault", "major", 7);
    R(T("2026-10-09T11:16:00Z"), "BBU-0412", "Board restart", "watchdog");
    [1, 2, 3].forEach((c) => A(T("2026-10-09T11:16:00Z"), "BBU-0412", `Cell ${c}`, "Cell out of service", "critical", 5));
    lg.push(`${loc(T("2026-10-09T11:12:30Z"))} BBU-0412 cabinet: fan 2 speed below limit`, `${loc(T("2026-10-09T11:15:22Z"))} BBU-0412 slot 3 baseband: watchdog timeout, board restart requested`, `${loc(T("2026-10-09T11:21:40Z"))} BBU-0412 slot 3 baseband: board in service`);
    // a board that failed on one node, was repaired, and failed again on another
    A(T("2026-09-16T08:40:00Z"), "BBU-0425", "Slot 2/Baseband board", "Baseband board fault", "major", 20); R(T("2026-09-16T08:41:00Z"), "BBU-0425", "Board restart", "watchdog");
    hw.push(["2026-09-17 10:05", "BBU-0425", 2, "Baseband board", "SN-B7Q-29950", "SN-B7Q-30402", "B7Q-2025W14", "Swapped"]);
    hw.push(["2026-09-29 09:30", "BBU-0433", 2, "Baseband board", "SN-B7Q-28813", "SN-B7Q-29950", "B7Q-2025W14", "Fitted from repaired stock"]);
    A(T("2026-10-05T19:22:00Z"), "BBU-0433", "Slot 2/Baseband board", "Baseband board fault", "major", 14); R(T("2026-10-05T19:23:00Z"), "BBU-0433", "Board restart", "watchdog");
    // a node that keeps restarting
    ["2026-09-19T03:10:00Z", "2026-09-27T03:12:00Z", "2026-10-04T03:09:00Z", "2026-10-08T03:11:00Z"].forEach((s) => R(T(s), "BBU-0437", "Node restart", "software watchdog"));
    hw.push(["2026-09-22 14:00", "BBU-0408", 1, "Radio unit", "SN-R2X-11820", "SN-R2X-12007", "R2X-2024W40", "Swapped"]);
    return {
      alarms: [{ name: "fm_history_bbu_30d.csv", data: TK.csv.stringify(["raised_time", "cleared_time", "managed_object", "severity", "alarm_name"], al) }],
      logs: [{ name: "node_log_BBU-0412.txt", data: lg.join("\n") + "\n" }],
      resets: [{ name: "reset_events_30d.csv", data: TK.csv.stringify(["event_time", "node", "event", "reason"], rs) }],
      hw: [{ name: "hardware_replacements.csv", data: "# times in this file are local time: +02:00\r\n" + TK.csv.stringify(["date_time", "node", "slot", "unit", "serial_removed", "serial_fitted", "batch", "note"], hw) }],
    };
  }

  /* ---------- readers: each source on its own clock first ---------- */
  const offsetFor = (name, map) => { const k = map.find((m) => m.key === name.toLowerCase() || name.toLowerCase().startsWith(m.key.replace(/\.[^.]+$/, ""))); return k ? k.off : null; };
  const parseOffsets = (t) => String(t || "").split(/[;\n]+/).map((s) => s.trim()).filter(Boolean).map((s) => { const i = s.indexOf("="); if (i < 0) return null; const z = s.slice(i + 1).trim(); const m = /^(?:UTC)?\s*([+-])(\d{1,2})(?::?(\d{2}))?$/i.exec(z) || (/^(utc|z|gmt)$/i.test(z) ? [0, "+", "0", "0"] : null); return m ? { key: s.slice(0, i).trim().toLowerCase(), off: (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) } : null; }).filter(Boolean);
  async function withClock(f, offs, fn) {
    const conf = offsetFor(f.name, offs); const keep = TK.time.defaultOffset; TK.time.reset(); if (conf !== null) TK.time.defaultOffset = conf;
    // a header line such as "# times are local time: +02:00" counts as the file stating its offset
    const head = f.kind === "text" ? f.text().slice(0, 400) : ""; const hz = /(?:local time|offset|time ?zone|utc)\s*[:=]?\s*(?:utc)?\s*([+-]\d{1,2}:?\d{2})/i.exec(head); let stated = null;
    if (conf === null && hz) { const m = /([+-])(\d{1,2}):?(\d{2})/.exec(hz[1]); stated = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])); TK.time.defaultOffset = stated; }
    try { const r = await fn(); const st = TK.time.stats; return { r, withZone: st.withZone, noZone: st.noZone, zones: Object.keys(st.offsets).map(Number), confirmed: conf, stated }; } finally { TK.time.defaultOffset = keep; }
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const all = ["alarms", "logs", "resets", "hw"].flatMap((k) => (F[k] || []).map((f) => ({ k, f })));
    if (!all.length) ctx.fail("At least one source is needed.", [{ what: "Alarm history", how: "OSS fault management export (ENM, U2020/MAE, NetAct, UME): CSV, 30 to 90 days." }]);
    ctx.step(0, "run");
    const offs = parseOffsets(o.offsets); const ev = []; const clocks = []; const nodesSeen = new Set();
    // alarms first: they name the nodes
    for (const { f } of all.filter((x) => x.k === "alarms")) { const c = await withClock(f, offs, () => TK.alarm.load(ctx, [f], {})); clocks.push(Object.assign({ file: f.name, kind: "alarm" }, c)); c.r.events.forEach((e) => { const node = String(e.obj).split(/[/,]/)[0].replace(/^.*=/, "").trim(); nodesSeen.add(node.toUpperCase()); ev.push({ t: e.raise, end: e.clear, node, src: "alarm", title: e.name, detail: `${String(e.obj).split(/[/,]/).slice(1).join("/") || "node"}${Number.isFinite(e.dur) ? ` · cleared after ${TK.fmt(e.dur / MIN, 0)} min` : " · still open"}`, slot: slotOf(e.obj), sev: e.sev, cls: clsOf(e.name), file: f.name }); }); }
    for (const { f } of all.filter((x) => x.k === "resets")) { const c = await withClock(f, offs, async () => { const tb = await f.table(); const ti = tb.idx([/^(event[ _]?time|time|timestamp|date[ _]?time)$/i, /time|date/i]), ni = tb.idx([/^(node|ne|site|element|managed[ _]?element)$/i, /node|ne/i]), ei = tb.idx([/^(event|type|action)$/i]), wi = tb.idx([/reason|cause|description/i]); const out = []; tb.rows.forEach((r) => { const t = TK.parseTime(r[ti]); if (Number.isFinite(t)) out.push({ t, node: String(r[ni]).trim(), title: ei >= 0 ? String(r[ei]) : "Restart", detail: wi >= 0 ? `reason: ${r[wi]}` : "" }); }); return out; }); clocks.push(Object.assign({ file: f.name, kind: "reset" }, c)); c.r.forEach((x) => { nodesSeen.add(x.node.toUpperCase()); ev.push(Object.assign({ src: "reset", cls: "reset", slot: slotOf(x.title + " " + x.detail), file: f.name }, x)); }); }
    const hwRows = [];
    for (const { f } of all.filter((x) => x.k === "hw")) { const c = await withClock(f, offs, async () => { const tb = await f.table(); const I = (re) => tb.idx(re); const ix = { t: I([/^(date[ _]?time|date|time|replaced[ _]?(on|at)?)$/i, /date|time/i]), n: I([/^(node|ne|site)$/i, /node/i]), s: I([/^(slot|position|board[ _]?slot)$/i]), u: I([/^(unit|unit[ _]?type|board|module|part)$/i]), rm: I([/removed|old[ _]?serial|serial[ _]?out/i]), ft: I([/fitted|new[ _]?serial|serial[ _]?in|installed/i]), b: I([/^(batch|lot|production[ _]?batch)$/i]), nt: I([/note|comment|reason/i]) }; const out = []; tb.rows.forEach((r) => { const t = TK.parseTime(r[ix.t]); if (!Number.isFinite(t)) return; const g = (i) => (i >= 0 ? String(r[i]).trim() : ""); out.push({ t, node: g(ix.n), slot: TK.num(g(ix.s)), unit: g(ix.u), out: g(ix.rm), in: g(ix.ft), batch: g(ix.b), note: g(ix.nt) }); }); return out; }); clocks.push(Object.assign({ file: f.name, kind: "hw" }, c)); c.r.forEach((x) => { nodesSeen.add(x.node.toUpperCase()); hwRows.push(x); ev.push({ t: x.t, node: x.node, src: "hw", cls: "hw", title: `${x.unit || "Unit"} replaced${Number.isFinite(x.slot) ? `, slot ${x.slot}` : ""}`, detail: `${x.out || "?"} out, ${x.in || "?"} in${x.note ? " · " + x.note : ""}`, slot: x.slot, serial: x.in, file: f.name }); }); }
    for (const { f } of all.filter((x) => x.k === "logs")) { const c = await withClock(f, offs, async () => { const out = []; const names = Array.from(nodesSeen).sort((a, b) => b.length - a.length), fileNode = names.find((n) => f.name.toUpperCase().includes(n));   /* longest name first: NODE-12 before NODE-1 */  f.text().split(/\r?\n/).forEach((line) => { const m = /(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)/.exec(line); if (!m) return; const t = TK.parseTime(m[1]); if (!Number.isFinite(t)) return; const up = line.toUpperCase(); const node = names.find((n) => up.includes(n)) || fileNode || "unknown"; const msg = line.slice(m.index + m[1].length).replace(node, "").replace(/^[\s:\]\[-]+/, "").trim(); out.push({ t, node, title: msg.slice(0, 90), slot: slotOf(line) }); }); return out; }); clocks.push(Object.assign({ file: f.name, kind: "log" }, c)); c.r.forEach((x) => ev.push(Object.assign({ src: "log", cls: clsOf(x.title), detail: "", file: f.name }, x))); }
    if (!ev.length) ctx.fail("No timestamped event was found in the files.", [{ what: "Timestamps", how: "Each source needs a time per event, with or without a zone." }]);
    ctx.step(0, "ok", `${all.length} file${nS(all.length)}, ${TK.fmt(ev.length)} events on ${nodesSeen.size} node${nS(nodesSeen.size)}`);
    // step 1 and 2: every source on UTC, offsets recorded; sources with no zone flagged until confirmed
    ctx.step(1, "run");
    clocks.forEach((c) => { c.state = c.withZone && !c.noZone ? "zone in every stamp" : c.confirmed !== null ? `offset confirmed by you: ${TK.fmtOffset(c.confirmed)}` : c.stated !== null ? `offset stated in the file: ${TK.fmtOffset(c.stated)}` : c.noZone ? "no zone: unconfirmed" : "–"; c.unconfirmed = c.noZone > 0 && c.confirmed === null && c.stated === null; });
    const unc = clocks.filter((c) => c.unconfirmed); ev.forEach((e) => { e.unconfirmed = unc.some((c) => c.file === e.file); });
    ctx.step(1, unc.length ? "warn" : "ok", `${clocks.filter((c) => !c.unconfirmed).length} source${nS(clocks.filter((c) => !c.unconfirmed).length)} on a known clock${unc.length ? `; ${unc.map((c) => c.file).join(", ")}: no zone, read in the page time zone and flagged until its offset is confirmed` : ""}`);
    ctx.step(2, "ok", clocks.map((c) => `${c.file}: ${c.state}`).join("; "));
    // step 3: merged per node
    ctx.step(3, "run");
    const byNode = new Map(); ev.forEach((e) => { const k = String(e.node).toUpperCase(); if (!byNode.has(k)) byNode.set(k, []); byNode.get(k).push(e); }); byNode.forEach((es) => es.sort((a, b) => a.t - b.t));
    ctx.step(3, "ok", `${byNode.size} node timeline${nS(byNode.size)}; busiest ${Array.from(byNode.entries()).sort((a, b) => b[1].length - a[1].length).slice(0, 3).map(([k, es]) => `${k} (${es.length})`).join(", ")}`);
    // step 4: serials linked across nodes
    ctx.step(4, "run");
    const serials = new Map(); hwRows.forEach((h) => { [["out", h.out], ["in", h.in]].forEach(([dir, sn]) => { if (!sn) return; if (!serials.has(sn)) serials.set(sn, []); serials.get(sn).push(Object.assign({ dir }, h)); }); });
    const travelled = Array.from(serials.entries()).filter(([, hs]) => TK.uniq(hs.map((h) => h.node.toUpperCase())).length > 1);
    ctx.step(4, "ok", `${serials.size} serial${nS(serials.size)} in ${hwRows.length} replacement${nS(hwRows.length)}; ${travelled.length} unit${nS(travelled.length)} seen on more than one node`);
    // step 5: recurrence flagged, with what came before each fault
    ctx.step(5, "run");
    const rec = [];
    hwRows.forEach((h) => { const es = byNode.get(h.node.toUpperCase()) || []; const after = es.filter((e) => e.src === "alarm" && e.cls === "fault" && e.t > h.t && (Number.isFinite(h.slot) ? e.slot === h.slot : true)); const before = es.filter((e) => e.src === "alarm" && e.cls === "fault" && e.t < h.t && e.t > h.t - 30 * DAY && (Number.isFinite(h.slot) ? e.slot === h.slot : true)); if (after.length) rec.push({ kind: "fault returned after the swap", node: h.node, slot: h.slot, unit: h.unit, serial: h.in, batch: h.batch, swap: h, before, after }); });
    travelled.forEach(([sn, hs]) => { const fit = hs.filter((h) => h.dir === "in").sort((a, b) => a.t - b.t); const rem = hs.filter((h) => h.dir === "out"); if (!fit.length || !rem.length) return; const later = fit.find((h) => rem.some((r) => r.t < h.t && r.node !== h.node)); if (!later) return; const es = (byNode.get(later.node.toUpperCase()) || []).filter((e) => e.src === "alarm" && e.cls === "fault" && e.t > later.t && (Number.isFinite(later.slot) ? e.slot === later.slot : true)); if (es.length) rec.push({ kind: "same unit failed on two nodes", node: later.node, slot: later.slot, unit: later.unit, serial: sn, batch: later.batch, swap: later, from: rem[0], before: [], after: es }); });
    for (let i = rec.length - 1; i >= 0; i--) { const x = rec[i]; if (x.kind === "fault returned after the swap" && rec.some((y) => y !== x && y.kind === "same unit failed on two nodes" && y.node === x.node && y.slot === x.slot && y.serial === x.serial)) rec.splice(i, 1); }
    byNode.forEach((es, k) => { const r = es.filter((e) => e.src === "reset" && /node/i.test(e.title)); if (r.length >= 3) rec.push({ kind: "node keeps restarting", node: es[0].node, slot: NaN, unit: "Node", serial: "", batch: "", before: [], after: r }); });
    const batches = new Map(); rec.filter((r) => r.batch).forEach((r) => { if (!batches.has(r.batch)) batches.set(r.batch, new Set()); batches.get(r.batch).add(r.node.toUpperCase()); });
    // what came first: alarms of another class at the node in the 30 minutes before each fault, or the same day before
    rec.forEach((r) => { const es = byNode.get(r.node.toUpperCase()) || []; const faults = r.before.concat(r.after); r.prec = {}; faults.forEach((x) => { es.filter((e) => e.src === "alarm" && e.t < x.t && e.t >= x.t - 3 * 3600000 && (e.cls === "environment" || e.cls === "power")).forEach((e) => { (r.prec[e.cls] = r.prec[e.cls] || new Set()).add(x); r.precEv = (r.precEv || []).concat([e]); }); }); const best = Object.entries(r.prec).sort((a, b) => b[1].size - a[1].size)[0]; r.cause = best && best[1].size >= Math.min(2, faults.length) ? { cls: best[0], n: best[1].size, of: faults.length } : null; });
    const focusName = String(o.node || "").trim().toUpperCase() || (rec[0] ? rec[0].node.toUpperCase() : Array.from(byNode.keys())[0]);
    if (!byNode.has(focusName)) ctx.fail(`Node ${focusName} has no event in these files.`, [{ what: "Node to open", how: `Use a name as written in the files, for example ${Array.from(byNode.keys()).slice(0, 3).join(", ")}, or leave the box empty.` }]);
    ctx.step(5, rec.length ? "warn" : "ok", `${rec.length} recurrence${nS(rec.length)}: ${rec.map((r) => `${r.node} ${r.kind}`).join("; ") || "none"}${Array.from(batches.entries()).filter(([, s]) => s.size > 1).length ? `; batch ${Array.from(batches.entries()).filter(([, s]) => s.size > 1).map(([b, s]) => `${b} on ${s.size} nodes`).join(", ")}` : ""}`);
    return { ev, byNode, clocks, unc, hwRows, serials, travelled, rec, batches, focus: focusName };
  }

  /* ---------- visuals ---------- */
  function focusEvents(res) { const es = res.byNode.get(res.focus) || []; const r = res.rec.find((x) => x.node.toUpperCase() === res.focus); const key = (e) => e.src === "hw" || e.src === "reset" || (e.src === "alarm" && (e.cls === "fault" || e.cls === "environment" || e.cls === "power")) || (e.src === "log" && (e.cls !== "other")); const pick = es.filter(key); const win = r ? [Math.min(...r.before.concat(r.after).map((x) => x.t), r.swap ? r.swap.t : Infinity) - 3 * DAY, Math.max(...r.after.map((x) => x.t)) + DAY] : [-Infinity, Infinity]; return { r, list: pick.filter((e) => e.t >= win[0] && e.t <= win[1]) }; }
  function timelineSvg(res) {
    const { r, list } = focusEvents(res); if (!list.length) return "";
    const items = list.filter((e) => !(e.src === "alarm" && /cell out of service/i.test(e.title))).slice(0, 14).map((e) => ({ time: dd(e.t), sub: `${hm(e.t)} UTC${e.unconfirmed ? " ?" : ""}`, title: e.title, detail: `${SRC[e.src][0]}${e.detail ? " · " + e.detail : ""}${e.unconfirmed ? " · offset unconfirmed" : ""}`, color: e.src === "alarm" && e.cls === "environment" ? "var(--purple)" : SRC[e.src][1], first: r && r.cause && r.precEv && r.precEv.includes(e) && e === r.precEv[r.precEv.length - 1], tag: r && r.cause && r.precEv && r.precEv.includes(e) ? `LIKELY CAUSE: ${r.cause.cls === "environment" ? "COOLING" : "POWER"}` : e.src === "hw" ? "SWAP" : "" }));
    return TK.viz.timeline(items, {});
  }
  function laneSvg(res) {
    const es = res.byNode.get(res.focus) || []; if (!es.length) return "";
    const t0 = Math.min(...es.map((e) => e.t)), t1 = Math.max(...es.map((e) => e.t)); const w = 760, L = 96, R = 14, rh = 34, lanes = ["alarm", "log", "reset", "hw"], h = 28 + lanes.length * rh + 28; const X = (t) => L + ((w - L - R) * (t - t0)) / Math.max(1, t1 - t0);
    let s = ""; lanes.forEach((k, i) => { const y = 28 + i * rh; s += `<text x="0" y="${y + 20}" class="vl">${SRC[k][0]}</text><line x1="${L}" x2="${w - R}" y1="${y + 16}" y2="${y + 16}" stroke="var(--line)"/>`; es.filter((e) => e.src === k).forEach((e) => { const c = e.cls === "environment" ? "var(--purple)" : e.cls === "fault" ? "var(--red)" : SRC[k][1]; s += `<circle cx="${X(e.t).toFixed(1)}" cy="${y + 16}" r="${e.cls === "fault" || k === "hw" ? 6 : 3.5}" fill="${e.unconfirmed ? "none" : c}" stroke="${c}" stroke-width="2" opacity="0.85"/>`; }); });
    for (let d = Math.ceil(t0 / DAY) * DAY; d <= t1; d += 5 * DAY) s += `<text x="${X(d)}" y="${h - 6}" text-anchor="middle" class="vs">${dd(d)}</text>`;
    s += `<text x="${L}" y="14" class="vs">red: faults · purple: cooling and temperature · hollow: offset unconfirmed</text>`;
    return TK.viz.svg(w, h, s);
  }

  function render(res, el) {
    const r = res.rec.find((x) => x.node.toUpperCase() === res.focus);
    el.append(TK.ui.tiles([
      { k: "Events on one clock", v: TK.fmt(res.ev.length), d: `${res.byNode.size} node${nS(res.byNode.size)}, ${res.clocks.length} source${nS(res.clocks.length)}`, state: "info" },
      { k: "Faults that came back", v: String(res.rec.length), d: res.rec.map((x) => x.node).slice(0, 3).join(", ") || "none", state: res.rec.length ? "bad" : "good" },
      { k: "Clocks not confirmed", v: String(res.unc.length), d: res.unc.length ? res.unc.map((c) => c.file).join(", ") : "every clock known", state: res.unc.length ? "warn" : "good" },
      { k: "Units seen on two nodes", v: String(res.travelled.length), d: res.travelled.length ? res.travelled.map(([sn]) => sn).slice(0, 2).join(", ") : "none", state: res.travelled.length ? "warn" : "info" },
    ]));
    const ts = timelineSvg(res); if (ts) el.appendChild(TK.ui.card(`Node ${res.focus} · UTC`, ts, { svg: ts, png: `Timeline_${res.focus}`, src: "alarms, node log, resets and hardware records on one clock", note: r && r.cause ? `${r.cause.cls === "environment" ? "Cooling or temperature" : "Power"} alarms came within three hours before ${r.cause.n} of ${r.cause.of} faults on this node. Check the ${r.cause.cls === "environment" ? "cooling" : "power"} before the unit is replaced again: the events support this, they do not prove it.` : "" }));
    const ls = laneSvg(res); if (ls) el.appendChild(TK.ui.card(`${res.focus}, every source on one axis`, ls, { svg: ls, png: `Lanes_${res.focus}` }));
    if (res.rec.length) el.appendChild(TK.ui.card("Faults that came back", TK.ui.findings(res.rec.map((x) => ({ t: `${x.node}${Number.isFinite(x.slot) ? ` slot ${x.slot}` : ""}: ${x.kind}`, x: x.kind === "node keeps restarting" ? `${x.after.length} node restarts: ${x.after.map((e) => `${dd(e.t)} ${hm(e.t)}`).join(", ")} UTC.` : `${x.unit}${x.serial ? ` ${x.serial}` : ""}${x.from ? ` came from ${x.from.node} (removed ${dd(x.from.t)})` : ""}; fitted ${dd(x.swap.t)}, fault again ${x.after.map((e) => `${dd(e.t)} ${hm(e.t)}`).join(", ")} UTC.${x.cause ? ` ${x.cause.cls === "environment" ? "Cooling or temperature" : "Power"} alarms before ${x.cause.n} of ${x.cause.of} faults.` : ""}${x.batch && res.batches.get(x.batch) && res.batches.get(x.batch).size > 1 ? ` Batch ${x.batch} also on ${Array.from(res.batches.get(x.batch)).filter((n) => n !== x.node.toUpperCase()).join(", ")}.` : ""}`, ref: x.kind === "node keeps restarting" ? "Action: collect the node's crash logs before the next restart" : x.cause ? `Action: fix the ${x.cause.cls === "environment" ? "cooling" : "power"} before another swap` : "Action: send the unit for failure analysis, not back to stock", tone: x.cause || x.kind === "same unit failed on two nodes" ? "red" : "amber" })))));
    el.appendChild(TK.ui.card("Clocks of every source", TK.ui.table(["File", "Source", "Stamps with a zone", "Stamps without", "Offset", "Status"], res.clocks.map((c) => [c.file, SRC[c.kind][0], c.withZone, c.noZone, c.zones.length ? c.zones.map((z) => TK.fmtOffset(z)).join(", ") : c.confirmed !== null ? TK.fmtOffset(c.confirmed) : c.stated !== null ? TK.fmtOffset(c.stated) : "–", c.unconfirmed ? TK.ui.pill("unconfirmed", "amber") : TK.ui.pill(c.state, "green")])), { note: res.unc.length ? `Write the offset under "Offsets, files without a zone", for example ${res.unc[0].file} = +02:00, and the flag clears.` : "" }));
  }

  /* ---------- deliverables ---------- */
  function tlXlsx(res) { const es = res.byNode.get(res.focus) || []; return TK.xlsx.write([{ name: `Timeline ${res.focus}`.slice(0, 31), headers: ["Time (UTC)", "Source", "Event", "Detail", "Slot", "Class", "File", "Offset"], rows: es.map((e) => [TK.fmtTime(e.t, { sec: true }), SRC[e.src][0], e.title, e.detail, Number.isFinite(e.slot) ? e.slot : "", e.cls, e.file, e.unconfirmed ? "unconfirmed" : "known"]) }, { name: "All nodes", headers: ["Node", "Time (UTC)", "Source", "Event", "Detail", "Slot", "Offset"], rows: res.ev.slice().sort((a, b) => (a.node < b.node ? -1 : a.node > b.node ? 1 : a.t - b.t)).map((e) => [e.node, TK.fmtTime(e.t, { sec: true }), SRC[e.src][0], e.title, e.detail, Number.isFinite(e.slot) ? e.slot : "", e.unconfirmed ? "unconfirmed" : "known"]) }], { title: `Timeline ${res.focus}` }); }
  function recXlsx(res) { return TK.xlsx.write([{ name: "Recurring units", headers: ["Node", "Slot", "Unit", "Serial", "Batch", "Kind", "Fitted (UTC)", "Faults after (UTC)", "Came from", "Precursor"], rows: res.rec.map((x) => [x.node, Number.isFinite(x.slot) ? x.slot : "", x.unit, x.serial, x.batch, x.kind, x.swap ? TK.fmtTime(x.swap.t) : "", x.after.map((e) => TK.fmtTime(e.t)).join("; "), x.from ? x.from.node : "", x.cause ? `${x.cause.cls} alarms before ${x.cause.n} of ${x.cause.of} faults` : ""]) }, { name: "Serial history", headers: ["Serial", "Node", "Slot", "Unit", "Direction", "Time (UTC)", "Batch", "Note"], rows: Array.from(res.serials.entries()).flatMap(([sn, hs]) => hs.map((h) => [sn, h.node, Number.isFinite(h.slot) ? h.slot : "", h.unit, h.dir === "in" ? "fitted" : "removed", TK.fmtTime(h.t), h.batch, h.note])) }], { title: "Recurring units" }); }
  async function ticketPdf(res) {
    const { r, list } = focusEvents(res); const es = res.byNode.get(res.focus) || [];
    const blocks = [{ p: `Node ${res.focus}: ${es.length} events in the files, from ${TK.fmtTime(es[0].t)} to ${TK.fmtTime(es[es.length - 1].t)}. All times UTC. Sources: ${res.clocks.map((c) => `${c.file} (${c.state})`).join("; ")}.` }];
    if (r) blocks.push({ kv: [["Unit", `${r.unit}${Number.isFinite(r.slot) ? `, slot ${r.slot}` : ""}${r.serial ? `, serial ${r.serial}` : ""}`], ["What the events show", r.swap ? `${r.kind}: fitted ${TK.fmtTime(r.swap.t)}, fault again ${r.after.map((e) => TK.fmtTime(e.t)).join(", ")}` : `${r.kind}: ${r.after.map((e) => TK.fmtTime(e.t)).join(", ")}`], ["Before each fault", r.precEv ? TK.uniq(r.precEv.map((e) => `${e.title} ${TK.fmtTime(e.t)}`)).join("; ") : "no other alarm within three hours"], ["Request", r.cause ? `Check the ${r.cause.cls === "environment" ? "cabinet cooling" : "power system"} together with the unit. The same alarms came before the fault on the old unit and on the new one.`.replace(r.swap && r.before.length ? "" : " The same alarms came before the fault on the old unit and on the new one.", "") : r.swap ? "Failure analysis of the removed unit." : "Analysis of the crash logs written at each restart."]] });
    const ts = timelineSvg(res); if (ts) blocks.push({ svg: ts, caption: `Node ${res.focus}, UTC` });
    blocks.push({ h: "Events" }, { table: { headers: ["Time (UTC)", "Source", "Event", "Detail"], rows: list.slice(0, 30).map((e) => [TK.fmtTime(e.t, { sec: true }), SRC[e.src][0], e.title, e.detail + (e.unconfirmed ? " (offset unconfirmed)" : "")]) } });
    return TK.makeDoc({ title: `Vendor ticket summary · ${res.focus}`, subtitle: "Only what the events show", meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }

  TK.tool({
    code: "OM-02", name: "Node Fault Timeline", cat: "Operations & Maintenance",
    value: "Puts alarms, node logs, restarts and hardware swaps of a node on one clock, follows serial numbers from node to node, and shows which faults came back after a swap.",
    who: "For second-line engineers and spares managers.",
    intro: "Load the alarm history, and whatever else you have of logs, restarts and swap records. A file without a time zone is used but marked until you confirm its offset, because one hour of error reverses cause and effect.",
    seeHint: "A node's story on one clock, the units that keep failing, and what came before each fault",
    tz: 120,
    inputs: [
      { id: "alarms", name: "Alarm history", get: "fault management export of your management system (ENM, U2020/MAE, NetAct, UME)", fmt: "CSV or Excel, 30 to 90 days: raise time, clear time, object, severity, alarm name", accept: ".csv,.xlsx,.txt" },
      { id: "logs", name: "Node logs", get: "element manager or log export of the node", fmt: "Text, one event per line with date and time, for the same period", accept: ".txt,.log,.csv", optional: true },
      { id: "resets", name: "Reset events", get: "event history of the management system", fmt: "CSV or Excel: time, node, event, reason", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "hw", name: "Hardware replacements", get: "field team or spares system", fmt: "CSV or Excel: date and time, node, slot, unit, serial removed, serial fitted, batch, note", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "offsets", name: "Offsets, files without a zone", get: "the system that wrote the file", fmt: "File name = +02:00. Separate several with ;", field: { type: "text", value: "", placeholder: "node_log_BBU-0412.txt = +02:00" } },
      { id: "node", name: "Node to open", get: "your files", fmt: "Leave it empty to open the first node whose fault came back.", field: { type: "text", value: "", placeholder: "BBU-0412" } },
    ],
    steps: ["Integrity check", "Time to UTC", "Offsets recorded", "Merged per node", "Serials linked", "Recurrence flagged"],
    miss: "With the alarm history alone you get the timeline but no serial numbers. An event without a readable time is left out.",
    limits: ["What came first is not always the cause. The tool shows the alarms in the three hours before a fault and leaves the verdict to you.", "A fault counts as returned when an alarm names the same slot after the swap. If your alarms do not name the slot, every later unit fault on that node counts.", "Serial numbers are followed only through the swap records you load, so a unit moved without a record looks new."],
    sources: [["3GPP TS 32.111-2", "https://www.3gpp.org/dynareport/32111-2.htm", "the fields of an alarm record"]],
    sample, run, render,
    facts: (r) => { const f = r.byNode.get(r.focus) || [], x = r.rec.find((y) => y.node.toUpperCase() === r.focus); return { events: r.ev.length, nodes: r.byNode.size, busiest: Math.max(...Array.from(r.byNode.values()).map((e) => e.length)), clocks_open: r.unc.map((c) => c.file).sort().join(" "), came_back: r.rec.map((y) => `${y.node}${Number.isFinite(y.slot) ? "/" + y.slot : ""}/${y.serial || "restarts"}/${y.after.length}`).sort().join(" "), units_on_two_nodes: r.travelled.map(([s]) => s).sort().join(" "), node_opened: r.focus, events_on_it: f.length, warned_by: x && x.cause ? `${x.cause.cls} ${x.cause.n} of ${x.cause.of}` : "", shared_batches: Array.from(r.batches.entries()).filter(([, s]) => s.size > 1).map(([b, s]) => `${b}/${s.size}`).sort().join(" ") }; },
    verdict: (r) => {
      const n = r.rec.length, tail = r.unc.length ? ` The clock of ${r.unc.length === 1 ? r.unc[0].file : `${r.unc.length} files`} is not confirmed yet.` : "";
      if (!n) return `No fault came back after a swap among ${TK.fmt(r.ev.length)} events on ${r.byNode.size} node${nS(r.byNode.size)}.${tail}`;
      const x = r.rec.find((y) => y.node.toUpperCase() === r.focus) || r.rec[0], h = x.swap ? Math.round((x.after[0].t - x.swap.t) / 3600000) : 0, c = x.cause ? (x.cause.cls === "environment" ? "cooling or temperature" : "power") : "";
      const s = !x.swap ? `<b>${x.node} restarted ${x.after.length} times</b> in the period` : x.from ? `<b>${x.serial} failed on ${x.node}</b> ${TK.fmt(h)} hours after it was fitted; it had already been taken out of ${x.from.node}` : `<b>${x.node}, slot ${Number.isFinite(x.slot) ? x.slot : "not given"}: the fault came back ${TK.fmt(h)} hours after the swap</b>`;
      return `${s}${c ? `. Alarms for <b>${c}</b> came before ${x.cause.n} of ${x.cause.of} faults, so look there before ${x.swap ? "another swap" : "the software"}` : ""}.${n > 1 ? ` ${n - 1} more node${nS(n - 1)} ${n === 2 ? "has" : "have"} a recurring fault.` : ""}${tail}`;
    },
    deliver: [
      { name: "Timeline", fmt: ["png", "xlsx"], desc: "The opened node as a picture, or the events of all nodes in one workbook.", make: async (res, f) => { if (f === "xlsx") return { filename: TK.fileName(`Timeline_${res.focus}`, "xlsx"), data: tlXlsx(res) }; const s = timelineSvg(res); if (!s) throw new Error("No event for this node."); return { filename: TK.fileName(`Timeline_${res.focus}`, "png"), data: (await TK.svgRaster(s, "png", 2)).bytes }; } },
      { name: "Recurring_Units", fmt: ["xlsx"], desc: "Each fault that came back with serial, batch, dates and what came before it, plus the history of every serial.", make: async (res) => recXlsx(res) },
      { name: "Vendor_Ticket_Summary", fmt: ["pdf"], desc: "The case of the opened node for the vendor: unit, dates, earlier alarms and the request.", make: async (res) => ({ filename: TK.fileName(`Vendor_Ticket_Summary_${res.focus}`, "pdf"), data: await ticketPdf(res) }) },
    ],
    money: { terms: [{ id: "a", label: "Repeat swaps avoided" }, { id: "b", label: "Spare plus visit" }, { id: "c", label: "Outage minutes saved" }, { id: "d", label: "Revenue per minute" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per year", note: "Count swaps that were followed by the same fault; the price of a unit and of a visit is yours." },
    tech: ["When the same board has been replaced twice and still fails", "Before a unit goes back to stock, to see whether it failed elsewhere", "To put a node log in local time next to alarms in UTC", "To show a vendor that one production batch keeps failing"],
  });
})();
