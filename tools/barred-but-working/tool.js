/* LC-05 Barred But Working */
(function () {
  const MIN = 60000, H = 3600000, pl = (n, a, b) => `${TK.fmt(n)} ${n === 1 ? a : b || a + "s"}`;
  const loc = (t) => TK.fmtTime(t + TK.time.defaultOffset * MIN, { noZone: true }), dayOf = (t) => Math.floor((t + TK.time.defaultOffset * MIN) / 86400000);
  const SV = [["data", "Data", /data|internet|gprs|packet|browse/i, "MB"], ["sms", "SMS", /sms|message/i, "SMS"], ["voice", "Voice", /voice|call|moc|mtc/i, "min"]];
  /* sample: 520 lines with a status in CRM and nine days of network usage */
  function sample() {
    const r = TK.rng(7505), T0 = Date.UTC(2026, 10, 2), ft = (t) => TK.fmtTime(t, { noZone: true, sec: true }), B = ["line,crm_status,bar_type,barred_since"], U = [];
    for (let i = 0; i < 520; i++) {
      const ln = "25078800" + String(2000 + i * 3), st = r.pick(["active", "active", "active", "barred: unpaid", "barred: unpaid", "barred: unpaid", "barred: fraud", "barred: lost SIM", "suspended: no ID"]), bar = st !== "active", type = bar && st === "barred: unpaid" && r() < 0.45 ? "outgoing" : bar ? "all" : "", since = bar ? T0 + r.int(-20 * 24, 6 * 24) * H : 0;
      B.push([ln, st, type, bar ? ft(since) : ""].join(","));
      const add = (t, s, d, n, q) => { if (t >= T0 && t < T0 + 9 * 24 * H) U.push([t, ln, s, d, n, q]); }, gw = r.pick(["GW-1", "GW-2", "GW-3"]), ms = r.pick(["MSC-1", "MSC-2"]), any = () => T0 + r.int(0, 9 * 24 * 60 - 1) * MIN;
      const use = (from, k, sv) => { for (let j = 0; j < k; j++) { const t = from + Math.floor(r() * (T0 + 9 * 24 * H - from) / MIN) * MIN, s = r.pick(sv); if (s === "data") add(t, s, "out", gw, Math.round(5 + 180 * r() * r())); else if (s === "voice") add(t, s, r() < 0.6 ? "out" : "in", ms, r.int(1, 9)); else add(t, s, r() < 0.7 ? "out" : "in", "SMSC-1", 1); } };
      if (!bar) { if (r() < 0.8) use(T0, r.int(2, 14), ["data", "data", "voice", "sms"]); continue; }
      for (let j = 0; j < 4; j++) { const t = any(); if (t < since) add(t, "voice", "out", ms, r.int(1, 6)); }
      const from = Math.max(T0, since + 5 * H); if (from >= T0 + 9 * 24 * H) continue;
      if (type === "outgoing") for (let j = r.int(0, 3); j > 0; j--) { const t = from + Math.floor(r() * 3 * 24 * 60) * MIN; add(t, "voice", "in", ms, r.int(1, 5)); }
      if (gw === "GW-2" && r() < 0.62) use(from, r.int(4, 22), ["data"]); else if (st === "barred: lost SIM" && r() < 0.3) use(from, r.int(4, 16), ["data", "voice", "voice", "sms"]);
      if (st === "suspended: no ID" && r() < 0.35) use(from, r.int(2, 9), ["sms"]); if (r() < 0.12) add(since + r.int(1, 200) * MIN, "voice", "out", ms, 3); if (r() < 0.05) add(any(), "emergency call", "out", ms, 2);
    }
    U.sort((a, b) => a[0] - b[0]);
    return { bars: [{ name: "crm_line_status.csv", data: B.join("\n") }], usage: [{ name: "network_usage_nine_days.csv", data: ["time,line,service,direction,node,quantity"].concat(U.map((x) => [ft(x[0])].concat(x.slice(1)).join(","))).join("\n") }] };
  }
  async function load(ctx, id, cols, need, how) {
    const out = [];
    for (const f of ctx.files[id] || []) {
      const t = await f.table(), ix = {}; for (const k in cols) ix[k] = t.idx(cols[k]);
      const lab = { t: "time", line: "line", e: "event", id: "IMSI", node: "node", st: "status", since: "barred_since", s: "service" }, miss = need.filter((k) => ix[k] < 0); if (miss.length) ctx.fail(`${f.name} has no column for ${miss.map((k) => lab[k]).join(" and ")}.`, [{ what: "Columns", how }]);
      t.rows.forEach((x, i) => { const o = { row: i + 2 }; for (const k in cols) { const v = ix[k] < 0 ? "" : x[ix[k]]; o[k] = typeof v === "string" ? v.trim() : v; } out.push(o); });
    }
    return out;
  }
  async function run(ctx) {
    const o = ctx.opts; ctx.step(0, "run");
    if (!ctx.files.bars.length || !ctx.files.usage.length) ctx.fail("The line status and the network usage are both needed.", [{ what: "Line status", how: "Line, status, kind of bar and the time it was set, from CRM or billing." }, { what: "Network usage", how: "Time, line, service, direction, node and quantity, from the nodes and not from billing: billing may already have dropped the records you are looking for." }]);
    const bars = await load(ctx, "bars", { line: [/^line|msisdn|number|imsi/i], st: [/status|state/i], type: [/bar.*type|type|kind/i], since: [/since|barred.*(at|on)|from|start|date|time/i], until: [/until|unbar|end|to$/i] }, ["line", "st", "since"], "Name them line, crm_status and barred_since; bar_type (all or outgoing) and barred_until are used when present.");
    const use = await load(ctx, "usage", { t: [/time|date|start/i], line: [/^line|msisdn|number|imsi/i], s: [/service|type/i], dir: [/direction|\bdir\b/i], node: [/node|element|gateway|msc/i], q: [/quantity|volume|usage|units|duration/i], v: [/value|charge|amount|price/i] }, ["t", "line", "s", "node"], "Name them time, line, service and node; direction, quantity and value are used when present.");
    const words = String(o.words).toLowerCase().split(/[,;]/).map((x) => x.trim()).filter(Boolean); if (!words.length) ctx.fail("No word says which status means barred.", [{ what: "Words that mean barred", how: "For example: barred, suspended." }]); if (!Number.isFinite(o.grace)) ctx.fail("The time allowed is empty.", [{ what: "Time allowed for the bar", how: "Hours between the status change and the network." }]);
    const by = new Map(); let undated = 0; bars.forEach((b) => { if (!words.some((w) => String(b.st).toLowerCase().includes(w))) return; const t = TK.parseTime(b.since); if (!Number.isFinite(t)) { undated++; return; } by.set(String(b.line), { row: b.row, line: String(b.line), st: String(b.st), out: /outgoing|\bout\b|\bmo\b/i.test(b.type), t, end: b.until === "" ? Infinity : TK.parseTime(b.until) || Infinity }); });
    if (!by.size) ctx.fail(`No line has a status with ${words.join(" or ")}.`, [{ what: "Words that mean barred", how: `The statuses in the file are: ${TK.uniq(bars.map((b) => String(b.st))).slice(0, 12).join(", ")}.` }]);
    ctx.step(0, undated ? "warn" : "ok", `${pl(by.size, "barred line")} out of ${TK.fmt(bars.length)}${undated ? `, ${undated} without a readable bar time left out` : ""}`);
    const price = { data: o.p_data, sms: o.p_sms, voice: o.p_voice }, hasV = use.some((x) => Number.isFinite(TK.num(x.v))), rec = []; let allowed = 0, early = 0, emg = 0, unknown = 0, t0 = Infinity, t1 = -Infinity;
    use.forEach((x) => { const t = TK.parseTime(x.t); if (!Number.isFinite(t)) return; t0 = Math.min(t0, t); t1 = Math.max(t1, t); const b = by.get(String(x.line)); if (!b || t < b.t || t >= b.end) return; if (/emerg|\b112\b|\b911\b/i.test(x.s)) { emg++; return; } const sv = SV.find((s) => s[2].test(x.s)); if (!sv) { unknown++; return; } if (b.out && /^(in|mt|term|incoming|received)/i.test(x.dir)) { allowed++; return; } if (t <= b.t + o.grace * H) { early++; return; } const q = TK.num(x.q); rec.push({ b, t, s: sv[0], node: String(x.node), q: Number.isFinite(q) ? q : 1, v: hasV ? TK.num(x.v) || 0 : (Number.isFinite(q) ? q : 1) * price[sv[0]] }); });
    ctx.step(1, "ok", `${TK.fmt(early)} records within ${o.grace} h and ${TK.fmt(allowed)} incoming on outgoing-only bars passed as allowed${emg ? `, ${emg} emergency ${emg === 1 ? "call" : "calls"} too` : ""}${unknown ? `; ${unknown} with an unknown service left out` : ""}`);
    const lines = Array.from(TK.groupBy(rec, (x) => x.b)).map(([b, l]) => ({ b, id: TK.mask.value(b.line, "msisdn"), l, days: TK.uniq(l.map((x) => dayOf(x.t))), sv: TK.uniq(l.map((x) => x.s)), nodes: TK.uniq(l.map((x) => x.node)), v: TK.sum(l.map((x) => x.v)), last: l.reduce((m, x) => Math.max(m, x.t), 0) })).sort((a, b) => b.v - a.v || a.b.row - b.b.row);
    ctx.step(2, lines.length ? "bad" : "ok", `${pl(lines.length, "barred line")} with traffic`);
    const grp = (f) => Array.from(TK.groupBy(rec, f)).map(([k, l]) => ({ k, n: l.length, lines: new Set(l.map((x) => x.b)).size, v: TK.sum(l.map((x) => x.v)), q: TK.sum(l.map((x) => x.q)) })).sort((a, b) => b.v - a.v || (a.k < b.k ? -1 : 1));
    const cell = grp((x) => x.s + "\u0001" + x.node), nodes = grp((x) => x.node), svc = grp((x) => x.s), st = Array.from(TK.groupBy(Array.from(by.values()), (b) => b.st)).map(([k, l]) => ({ k, n: l.length, open: lines.filter((x) => x.b.st === k).length, v: TK.sum(lines.filter((x) => x.b.st === k).map((x) => x.v)) })).sort((a, b) => b.v - a.v);
    ctx.step(3, "ok", hasV ? "Value taken from the usage file" : "Value worked out with your prices"); const v = TK.sum(rec.map((x) => x.v)), span = (t1 - t0) / 86400000;
    return { by, rec, lines, cell, nodes, svc, st, allowed, early, emg, v, span, d0: dayOf(t0), d1: dayOf(t1), whole: lines.filter((x) => x.sv.length > 1).length, one: lines.filter((x) => x.sv.length === 1).length, days: TK.sum(lines.map((x) => x.days.length)), opts: Object.assign({}, o) };
  }
  const SN = Object.fromEntries(SV.map((s) => [s[0], s[1]])), SC = { data: "var(--teal)", voice: "var(--blue)", sms: "var(--purple)" };
  /* own picture: value running from the CRM status through the service to the node that still served it */
  function flow(res) {
    const w = 940, h = Math.max(280, 60 * Math.max(res.nodes.length, res.st.filter((s) => s.v).length)), T = 40, bw = 16, xs = [190, 470, 750 - bw], tot = res.v || 1, link = {}; const cols = [res.st.filter((s) => s.v > 0).map((s) => [s.k, s.v, `${pl(s.open, "line")} of ${s.n}`]), res.svc.filter((s) => s.v > 0).map((s) => [s.k, s.v, `${TK.fmt(s.q)} ${SV.find((q) => q[0] === s.k)[3]}`]), res.nodes.filter((n) => n.v > 0).map((n) => [n.k, n.v, pl(n.lines, "line")])];
    res.rec.forEach((x) => { for (const k of [`0|${x.b.st}|${x.s}`, `1|${x.s}|${x.node}`]) link[k] = (link[k] || 0) + x.v; }); let s = ""; const pos = cols.map((c) => { const gap = 18, sc = (h - gap * (c.length - 1)) / tot; let y = T; const m = {}; c.forEach(([k, v]) => { m[k] = { y, h: v * sc, sc, i: 0, o: 0 }; y += v * sc + gap; }); return m; });
    ["CRM status", "Service", "Node that served it"].forEach((t, i) => { s += `<text x="${i === 0 ? xs[0] + bw : i === 1 ? xs[1] + bw / 2 : xs[2]}" y="18" text-anchor="${["end", "middle", "start"][i]}" class="vs">${t}</text>`; });
    [0, 1].forEach((g) => cols[g].forEach(([a]) => cols[g + 1].forEach(([b]) => { const v = link[`${g}|${a}|${b}`]; if (!v) return; const p = pos[g][a], q = pos[g + 1][b], h1 = v * p.sc, h2 = v * q.sc, x1 = xs[g] + bw, x2 = xs[g + 1], y1 = p.y + p.o, y2 = q.y + q.i, m = (x1 + x2) / 2; p.o += h1; q.i += h2; s += `<path d="M${x1},${y1.toFixed(1)}C${m},${y1.toFixed(1)} ${m},${y2.toFixed(1)} ${x2},${y2.toFixed(1)}V${(y2 + h2).toFixed(1)}C${m},${(y2 + h2).toFixed(1)} ${m},${(y1 + h1).toFixed(1)} ${x1},${(y1 + h1).toFixed(1)}Z" fill="${SC[g ? a : b]}" opacity=".32"><title>${TK.esc(`${g ? SN[a] : a} to ${g ? b : SN[b]}: RWF ${TK.fmt(v)}`)}</title></path>`; })));
    cols.forEach((c, i) => c.forEach(([k, v, d]) => { const p = pos[i][k], y = p.y + p.h / 2, big = p.h >= 30, tx = i === 0 ? xs[0] - 10 : i === 1 ? xs[1] + bw + 8 : xs[2] + bw + 10; s += `<rect x="${xs[i]}" y="${p.y.toFixed(1)}" width="${bw}" height="${Math.max(2, p.h).toFixed(1)}" fill="${i === 1 ? SC[k] : "var(--ink)"}"/><text x="${tx}" y="${y + (big ? -2 : 4)}" text-anchor="${i ? "start" : "end"}" class="vl" stroke="var(--surface)" stroke-width="4" paint-order="stroke">${TK.esc(TK.viz.fit(i === 1 ? SN[k] : k, 13, true, 178))}</text>`; if (big) s += `<text x="${tx}" y="${y + 15}" text-anchor="${i ? "start" : "end"}" class="vs"${i === 1 ? ' fill="var(--ink)"' : ""} stroke="var(--surface)" stroke-width="3" paint-order="stroke">${TK.fmt(v)} · ${TK.esc(d)}</text>`; }));
    return TK.viz.svg(w, T + h + 10, s);
  }
  /* small calendar: on which days each barred line was served */
  function days(res) {
    const n = Math.min(40, res.d1 - res.d0 + 1), l = res.lines.slice(0, 12), w = 940, L = 330, R = 90, dx = (w - L - R) / n, rh = 28, T = 30; let s = "";
    for (let i = 0; i < n; i++) if (n < 16 || i % 5 === 0) s += `<text x="${L + (i + 0.5) * dx}" y="18" text-anchor="middle" class="vs">${TK.dayKey((res.d0 + i) * 86400000).slice(5)}</text>`; s += `<text x="${w}" y="18" text-anchor="end" class="vs">Value</text>`;
    l.forEach((x, k) => { const y = T + k * rh, b = dayOf(x.b.t) - res.d0; s += `<text x="0" y="${y + 18}" class="vl">${TK.esc(x.id)}</text><text x="100" y="${y + 18}" class="vs">${TK.esc(TK.viz.fit(x.b.st, 12, false, 215))}</text>`; for (let i = 0; i < n; i++) { const on = x.l.filter((q) => dayOf(q.t) - res.d0 === i), sv = TK.uniq(on.map((q) => q.s)); s += `<rect x="${L + i * dx + 1}" y="${y + 4}" width="${dx - 2}" height="${rh - 8}" fill="${i >= b ? "var(--soft)" : "transparent"}" stroke="var(--line)"/>`; sv.forEach((q, j) => { s += `<rect x="${L + i * dx + 3 + (j * (dx - 6)) / sv.length}" y="${y + 6}" width="${(dx - 6) / sv.length - 1}" height="${rh - 12}" fill="${SC[q]}"/>`; }); } s += `<text x="${w}" y="${y + 18}" text-anchor="end" class="vv">${TK.fmt(x.v)}</text>`; });
    let lx = L; SV.forEach(([k, t]) => { s += `<rect x="${lx}" y="${T + l.length * rh + 10}" width="12" height="12" fill="${SC[k]}"/><text x="${lx + 18}" y="${T + l.length * rh + 20}" class="vs">${t}</text>`; lx += 80; }); s += `<rect x="${lx}" y="${T + l.length * rh + 10}" width="12" height="12" fill="var(--soft)" stroke="var(--line)"/><text x="${lx + 18}" y="${T + l.length * rh + 20}" class="vs">barred that day, no traffic</text>`;
    return TK.viz.svg(w, T + l.length * rh + 30, s);
  }
  TK.tool({
    code: "LC-05", name: "Barred But Working", cat: "Lifecycle and subscriber data",
    value: "Finds lines that CRM or billing shows as barred while the network still serves them, with the service, the node, the days it went on and what the traffic was worth.",
    who: "For revenue assurance, credit control and provisioning teams.",
    intro: "Load the status of your lines and the usage the network itself recorded. Traffic after the bar counts only once your allowed time has passed, and incoming traffic is accepted on lines barred for outgoing only.",
    inputs: [
      { id: "bars", name: "Line status", get: "CRM or billing", fmt: "CSV or Excel: line, crm_status, bar_type (all or outgoing), barred_since", accept: ".csv,.xlsx,.txt" },
      { id: "usage", name: "Network usage", get: "records of the switches, SMS centre and data gateways, before billing filters them", fmt: "CSV or Excel: time, line, service, direction, node, quantity (minutes, SMS, MB), value if you have it", accept: ".csv,.xlsx,.txt" },
      { id: "words", name: "Words that mean barred", fmt: "A status that contains one of these counts as barred.", field: { value: "barred, suspended", type: "text", sample: true } },
      { id: "grace", name: "Time allowed for the bar", fmt: "From the status change until the network must obey.", field: { value: 4, sample: true, unit: "h", min: 0 } },
      { id: "p_voice", name: "Price of a voice minute", fmt: "Used only when the usage file has no value column.", field: { value: 30, sample: true, unit: "RWF", min: 0 } },
      { id: "p_sms", name: "Price of an SMS", fmt: "Same rule as for voice.", field: { value: 10, sample: true, unit: "RWF", min: 0 } },
      { id: "p_data", name: "Price of a megabyte", fmt: "Same rule as for voice.", field: { value: 2, sample: true, unit: "RWF", min: 0 } },
    ],
    steps: ["Pick the barred lines", "Set aside what is allowed", "Find the traffic", "Put a value on it"],
    miss: "Without a direction column, incoming traffic on lines barred for outgoing only cannot be told apart and is counted. Lines with no bar time are left out and reported.",
    limits: ["It compares two lists: if CRM is wrong and the customer has paid, the network may be the one that is right. Check the first few lines by hand.", "Only the latest bar per line is used. Earlier bars that were lifted are not judged.", "Emergency calls are never counted."],
    sources: [["3GPP TS 22.041", "https://www.3gpp.org/dynareport/22041.htm", "operator determined barring: which kinds of traffic an operator can bar"]],
    seo: "Match barred lines in CRM or billing with real network usage: which line still works, for which service, at which node, for how many days and what value.",
    sample, run,
    facts: (r) => Object.assign({ barred: r.by.size, leaking: r.lines.length, records: r.rec.length, value: r.v, line_days: r.days, allowed_incoming: r.allowed, in_grace: r.early, emergency: r.emg, whole: r.whole, one_service: r.one, node_order: r.nodes.map((n) => `${n.k}:${n.lines}`).join("|"), top_status: r.st[0].k }, Object.fromEntries(SV.map(([k]) => ["value_" + k, (r.svc.find((s) => s.k === k) || { v: 0 }).v]))),
    verdict: (r) => (r.lines.length ? `<b>${pl(r.lines.length, "barred line")}</b> of ${TK.fmt(r.by.size)} still ${r.lines.length === 1 ? "works" : "work"} in the network, with traffic worth <b>RWF ${TK.fmt(r.v)}</b> in ${TK.fmt(r.span, 0)} days. Most of it is ${SN[r.svc[0].k] === "SMS" ? "SMS" : SN[r.svc[0].k].toLowerCase()}, and <b>${r.nodes[0].k}</b> carries ${TK.pct(r.nodes[0].v / (r.v || 1), 0)} of the value.` : `None of the ${TK.fmt(r.by.size)} barred lines had traffic that should have been stopped.`),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Barred lines still served", v: TK.fmt(res.lines.length), d: `of ${TK.fmt(res.by.size)} barred, ${TK.pct(res.lines.length / res.by.size, 0)}`, state: res.lines.length ? "bad" : "good" }, { k: "Value of the traffic", v: "RWF " + TK.fmt(res.v), d: `in ${TK.fmt(res.span, 0)} days`, state: res.v ? "bad" : "good" }, { k: "Days of free service", v: TK.fmt(res.days), d: res.lines.length ? `${TK.fmt(res.days / res.lines.length, 1)} days per line` : "none", state: "warn" }, { k: "One service open", v: TK.fmt(res.one), d: `${TK.fmt(res.whole)} with more than one open`, state: "info" }]));
      if (!res.lines.length) return;
      const c = flow(res); el.append(TK.ui.card("Where the bar does not hold", c, { svg: c, png: "barred_but_working_flow", src: "width is value in RWF" }));
      const f = []; const n0 = res.cell[0], [s0, k0] = n0.k.split("\u0001"); f.push({ t: `${k0} serves ${SN[s0] === "SMS" ? "SMS" : SN[s0].toLowerCase()} to ${pl(n0.lines, "barred line")}`, x: `That is ${TK.pct(n0.v / (res.v || 1), 0)} of the value. When one node stands out like this, the bar is probably set in the database but not sent to that node, or a session that was open before the bar was never ended.`, tone: "red" });
      if (res.one) f.push({ t: `${pl(res.one, "line")} with a single service open`, x: "The bar works for the rest, so look at the flag for that one service in the order that CRM sends.", tone: "amber" }); if (res.whole) f.push({ t: `${pl(res.whole, "line")} with several services open`, x: "The order probably never reached the network for these. Send it again and see which ones fail a second time.", tone: "red" });
      el.append(TK.ui.card("Where to look first", TK.ui.findings(f))); const d = days(res); el.append(TK.ui.card("Day by day, most valuable lines", d, { svg: d, png: "barred_lines_by_day" }));
      el.append(TK.ui.card("By status in CRM", TK.ui.table(["Status", "Barred lines", "Still served", "Share", "Value, RWF"], res.st.map((s) => [s.k, s.n, s.open, TK.pct(s.open / s.n, 0), Math.round(s.v)]))));
      el.append(TK.ui.card("Lines to close", TK.ui.table(["Line", "Row", "Status", "Barred since (local)", "Days served", "Services", "Nodes", "Last seen (local)", "Value, RWF"], res.lines.map((x) => [x.id, x.b.row, x.b.st, loc(x.b.t), x.days.length, x.sv.map((s) => SN[s]).join(", "), x.nodes.join(", "), loc(x.last), Math.round(x.v)]), { max: 15 }), { note: "Row is the line in your status file." }));
    },
    deliver: [
      { name: "Lines_to_bar_again", fmt: ["csv", "xlsx"], desc: "Each barred line still served: row in your status file, status, services and nodes to close, days and value.", make: (res, fmt) => { const h = ["row_in_status_file", "masked_line", "status", "barred_since_local", "services", "nodes", "days_served", "last_seen_local", "value"], r = res.lines.map((x) => [x.b.row, x.id, x.b.st, loc(x.b.t), x.sv.map((s) => SN[s]).join(" "), x.nodes.join(" "), x.days.length, loc(x.last), x.v]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Lines", headers: h, rows: r }, { name: "Service by node", headers: ["service", "node", "lines", "records", "value"], rows: res.cell.map((c) => c.k.split("\u0001").concat(c.lines, c.n, c.v)) }]); } },
      { name: "Bar_control_report", fmt: ["pdf", "docx"], desc: "The flow picture, the split by status and node, and the first lines to close.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Barred lines that still work", subtitle: `${pl(res.lines.length, "line")}, RWF ${TK.fmt(res.v)}`, meta: TK.reportMeta(ctx), blocks: [{ h: "Where the bar does not hold" }].concat(res.lines.length ? [{ svg: flow(res), caption: "Value by status, service and node" }] : [{ p: "No barred line had traffic." }], [{ h: "By node" }, { table: { headers: ["Node", "Lines", "Records", "Value"], rows: res.nodes.map((n) => [n.k, n.lines, n.n, Math.round(n.v)]) } }, { h: "By status" }, { table: { headers: ["Status", "Barred", "Still served"], rows: res.st.map((s) => [s.k, s.n, s.open]) } }]) }, fmt) },
    ],
    money: { terms: [{ id: "v", label: "Value in this file", unit: "RWF", auto: (r) => r.v }, { id: "d", label: "Days in this file", auto: (r) => r.span }], ops: ["÷"], expr: "v/d*365", result: "Value in a year at this rate", unit: "RWF" },
    tech: ["A weekly match of CRM and network, before unpaid use becomes bad debt", "A test of the bar order after a CRM or gateway upgrade", "Evidence of which node ignores the order"],
  });
})();
