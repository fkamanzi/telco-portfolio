/* BIL-02 Partial Record Stitcher */
(function () {
  const H = 3600000, EPS = 0.05;
  const stamp = (t) => TK.fmtTime(t + TK.time.defaultOffset * 60000, { noZone: true, sec: true });
  /* sample: one day of partial data records from three gateways and what billing received; made up for this page */
  function sample() {
    const r = TK.rng(4202), T0 = Date.UTC(2026, 9, 12, 0), parts = ["charging_id,gateway,sequence,opened_at,duration_s,volume_mb,session_total_mb,closing_reason"], bill = ["charging_id,gateway,billed_mb,billed_duration_s"], out = [];
    const iso = (t) => TK.fmtTime(t, { noZone: true, sec: true }) + "Z", next = { "GW-1": 510200, "GW-2": 510200, "GW-3": 88000 };
    for (let s = 0; s < 360; s++) {
      const gw = r.pick(["GW-1", "GW-2", "GW-3"]), id = (next[gw] += 1 + r.int(0, 3)); let t = T0 + r() * 23.4 * H, n = 1 + Math.floor(-Math.log(1 - r()) * 2.6), total = 0, billed = 0; n = Math.min(n, 11); const t0 = t;
      for (let k = 1; k <= n; k++) {
        const last = k === n, dur = last ? Math.round(60 + r() * 1500) : r() < 0.55 ? 1800 : Math.round(500 + r() * 1200), vol = Math.round((last ? r() * 70 : dur === 1800 ? 15 + r() * 80 : 100) * 100) / 100;
        const reset = gw === "GW-3" && t > T0 + 14 * H && t < T0 + 14.7 * H && k > 1; total = Math.round(((reset ? 0 : total) + vol) * 100) / 100; if (reset) billed = 0;   // billing kept the figure after the counter went back to zero
        const over = r() < 0.012 && k > 1, open = over ? t - 240000 : t, line = [id, gw, k, iso(open), dur, vol.toFixed(2), total.toFixed(2), last ? (r() < 0.06 ? "abnormal release" : "normal release") : dur === 1800 ? "time limit" : "volume limit"].join(",");
        const lostHour = gw === "GW-2" && t > T0 + 8 * H && t < T0 + 11 * H && n > 1, lost = (lostHour && r() < 0.6) || (n > 1 && r() < 0.006), end = t + dur * 1000 > T0 + 24 * H;
        if (!lost && !end) { out.push([open, line]); billed += vol; if (gw === "GW-1" && r() < 0.012) { out.push([open, line]); billed += vol; } }
        t += dur * 1000;
      }
      if (billed > 0 && r() > 0.008) bill.push([id, gw, billed.toFixed(2), Math.round((Math.min(t, T0 + 24 * H) - t0) / 1000)].join(","));
    }
    out.sort((a, b) => a[0] - b[0]); return { parts: [{ name: "partial_records_one_day.csv", data: parts.concat(out.map((x) => x[1])).join("\n") }], billed: [{ name: "billed_sessions.csv", data: bill.join("\n") }] };
  }
  const need = (ctx, t, f, spec) => { const ix = {}, miss = []; Object.keys(spec).forEach((k) => { ix[k] = t.idx(spec[k][0]); if (ix[k] < 0 && spec[k][1]) miss.push(spec[k][1]); }); if (miss.length) ctx.fail(`${f.name} has no column for ${miss.join(", ")}.`, [{ what: "Columns", how: `Name them ${Object.values(spec).filter((x) => x[1]).map((x) => x[1]).join(", ")}. Found: ${t.headers.join(", ") || "none"}.` }]); return ix; };
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts;
    if (!ctx.files.parts.length) ctx.fail("The partial records are needed.", [{ what: "Partial records", how: "One row per record written by the gateway or switch: charging id, node, sequence number, opening time, duration, volume, reason for closing." }]);
    if (!ctx.files.billed.length) ctx.fail("The billed sessions are needed for the comparison.", [{ what: "Billed sessions", how: "One row per session as billing holds it: charging id, node, volume in MB and duration in seconds." }]);
    const ends = o.ends.split(/[,;|]/).map((x) => x.trim().toLowerCase()).filter(Boolean); if (!ends.length) ctx.fail("Say which closing reasons end a session.", [{ what: "Closing reasons that end a session", how: "For example: normal release, abnormal release." }]);
    if (!(o.first >= 0) || !(o.tol >= 0) || !(o.open >= 0)) ctx.fail("The first sequence number, the overlap allowance and the open session time must be filled in.", [{ what: "Settings", how: "Use 0 where you allow nothing." }]);
    const by = new Map(); let n = 0, bad = 0, end = -Infinity, hasTotal = false;
    for (const f of ctx.files.parts) {
      const t = await f.table(), ix = need(ctx, t, f, { id: [[/charging.?id/i, /call.?ref/i, /session.?id/i], "charging_id"], gw: [[/gateway|^node|switch|recording/i], "gateway"], seq: [[/seq/i], "sequence"], at: [[/open|start|begin/i], "opened_at"], dur: [[/dur/i], "duration_s"], vol: [[/^volume|^part.*(mb|vol)|^mb$/i], "volume_mb"], tot: [[/total|running|counter/i], ""], end: [[/clos|cause|reason/i], "closing_reason"] });
      if (ix.tot >= 0) hasTotal = true;
      t.rows.forEach((x) => { const seq = TK.num(x[ix.seq]), at = TK.parseTime(x[ix.at]), dur = TK.num(x[ix.dur]), vol = TK.num(x[ix.vol]); if (![seq, at, dur, vol].every(Number.isFinite)) { bad++; return; } n++; const gw = String(x[ix.gw]).trim(), id = String(x[ix.id]).trim(), k = gw + "|" + id; if (!by.has(k)) by.set(k, { k, gw, id, ps: [] }); by.get(k).ps.push({ seq, at, to: at + dur * 1000, dur, vol, tot: ix.tot < 0 ? NaN : TK.num(x[ix.tot]), end: String(x[ix.end]).trim() }); if (at + dur * 1000 > end) end = at + dur * 1000; });
    }
    if (!n) ctx.fail("No row holds a sequence number, a time, a duration and a volume.", [{ what: "Partial records", how: "Check the number and date formats of the file." }]);
    ctx.step(0, bad ? "warn" : "ok", `${TK.fmt(n)} parts of ${TK.fmt(by.size)} sessions${bad ? `, ${bad} rows without a number or time left out` : ""}`);
    const billed = new Map();
    for (const f of ctx.files.billed) { const t = await f.table(), ix = need(ctx, t, f, { id: [[/charging.?id/i, /call.?ref/i, /session.?id/i], "charging_id"], gw: [[/gateway|^node|switch|recording/i], "gateway"], vol: [[/mb|vol/i], "billed_mb"], dur: [[/dur|sec/i], ""] }); t.rows.forEach((x) => { const k = String(x[ix.gw]).trim() + "|" + String(x[ix.id]).trim(), b = billed.get(k) || { vol: 0, dur: 0 }; b.vol += TK.num(x[ix.vol]) || 0; b.dur += ix.dur < 0 ? NaN : TK.num(x[ix.dur]) || 0; billed.set(k, b); }); }
    const list = [], T = { missing: 0, twice: 0, overlap: 0, reset: 0, tail: 0, open: 0, noRec: 0 };
    by.forEach((s) => {
      const seen = new Set(), ps = [], holes = []; let twice = 0, over = 0, resets = 0, missing = 0, rec = 0;
      TK.sortBy(s.ps, (p) => p.seq).forEach((p) => { if (seen.has(p.seq)) { twice++; return; } seen.add(p.seq); ps.push(p); });
      ps.forEach((p, i) => {
        const q = ps[i - 1], gap = q ? p.seq - q.seq - 1 : Math.max(0, p.seq - o.first), base = q ? q.tot : 0, back = q && p.tot < q.tot, h = Number.isFinite(p.tot) && Number.isFinite(base) && !back ? p.tot - p.vol - base : NaN;
        p.reset = !!back; if (back) resets++; missing += gap; if (q && p.at < q.to - o.tol * 1000) { over++; p.over = true; }
        const vol = h > EPS ? h : 0; if (gap || vol) { rec += vol; holes.push({ from: q ? q.to : p.at, to: p.at, seqs: gap ? (gap === 1 ? String(p.seq - 1) : `${p.seq - gap} to ${p.seq - 1}`) : "", n: gap, vol: Number.isFinite(h) ? vol : NaN }); }
      });
      const L = ps[ps.length - 1], done = ends.includes(L.end.toLowerCase()), late = !done && L.to > end - o.open * H, tail = !done && !late, vol = TK.sum(ps.map((p) => p.vol)), b = billed.get(s.k), whole = vol + rec, diff = Math.round((whole - (b ? b.vol : 0)) * 1e4) / 1e4;
      T.missing += missing; T.twice += twice; T.overlap += over; T.reset += resets; if (tail) T.tail++; if (late) T.open++; if (!b) T.noRec++;
      list.push({ k: s.k, id: s.id, gw: s.gw, ps, holes, missing, twice, over, resets, tail, late, vol, rec, whole, billed: b ? b.vol : 0, inBill: !!b, billDur: b ? b.dur : NaN, diff, from: ps[0].at, to: Math.max(...ps.map((p) => p.to)), broken: !!(missing || twice || over || resets || tail) });
    });
    const orphan = [...billed.keys()].filter((k) => !by.has(k)).length, broken = list.filter((s) => s.broken);
    ctx.step(1, T.missing || T.tail ? "bad" : "ok", `${T.missing} parts missing inside sessions, ${T.tail} sessions without their last part`); ctx.step(2, T.overlap || T.reset || T.twice ? "warn" : "ok", `${T.overlap} overlaps, ${T.reset} counters back to zero, ${T.twice} parts written twice`);
    const under = TK.sum(list.map((s) => Math.max(0, s.diff))), over = TK.sum(list.map((s) => Math.max(0, -s.diff))), rec = TK.sum(list.map((s) => s.rec));
    ctx.step(3, under > 1 ? "bad" : "ok", `${TK.fmt(under)} MB not billed, ${TK.fmt(over)} MB billed too much`);
    list.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || (a.k < b.k ? -1 : 1));
    const gws = [...TK.groupBy(list, (s) => s.gw)].map(([gw, xs]) => ({ gw, n: xs.length, broken: xs.filter((s) => s.broken).length, missing: TK.sum(xs.map((s) => s.missing)), tail: xs.filter((s) => s.tail).length, resets: TK.sum(xs.map((s) => s.resets)), under: TK.sum(xs.map((s) => Math.max(0, s.diff))), over: TK.sum(xs.map((s) => Math.max(0, -s.diff))) })).sort((a, b) => b.under - a.under || (a.gw < b.gw ? -1 : 1));
    return { list, n, T, orphan, broken: broken.length, under, over, rec, hasTotal, gws, price: o.price, value: under * o.price };
  }
  const faults = (s) => [s.missing && `${s.missing} ${s.missing === 1 ? "part" : "parts"} missing`, s.tail && "last part missing", s.resets && "counter back to zero", s.over && "overlap", s.twice && "part written twice", !s.inBill && "not in billing"].filter(Boolean).join(", ") || (s.late ? "still open" : "whole");
  const pick = (res) => { const b = res.list.filter((s) => s.broken || !s.inBill); return b.length ? b : res.list; };
  /* own picture: every session is a tape, cut where a part is missing */
  function tapes(res) {
    const xs = pick(res).slice(0, 14), w = 940, L = 152, R = 200, W = w - L - R; let s = `<text x="0" y="14" class="vs">Session</text><text x="${L}" y="14" class="vs">start</text><text x="${L + W}" y="14" text-anchor="end" class="vs">end</text><text x="${w}" y="14" text-anchor="end" class="vs">used / billed, MB</text>`, y = 26;
    xs.forEach((q) => {
      const span = Math.max(1, q.to - q.from), X = (t) => L + ((W - 16) * (t - q.from)) / span;
      s += `<text x="0" y="${y + 14}" class="vl">${TK.esc(TK.viz.fit(q.id, 13, true, 120))}</text><text x="0" y="${y + 29}" class="vs">${TK.esc(TK.viz.fit(q.gw, 12, false, 120))}</text>`;
      q.holes.filter((h) => h.n).forEach((h) => { const a = h.from === h.to ? L - 20 : X(h.from), b = h.from === h.to ? L - 2 : Math.max(a + 8, X(h.to)); s += `<rect x="${a.toFixed(1)}" y="${y + 8}" width="${(b - a).toFixed(1)}" height="14" fill="none" stroke="var(--red)" stroke-width="1.6" stroke-dasharray="4 3"/>${b - a > 58 ? `<text x="${((a + b) / 2).toFixed(1)}" y="${y + 19}" text-anchor="middle" class="vs" fill="var(--red)">part ${TK.esc(h.seqs)}</text>` : ""}`; });
      q.ps.forEach((p) => { const a = X(p.at), b = Math.max(a + 3, X(p.to)); s += `<rect x="${(a + 0.8).toFixed(1)}" y="${y + (p.over ? 9 : 3)}" width="${Math.max(2, b - a - 1.6).toFixed(1)}" height="24" rx="3" fill="${p.over ? "var(--navy)" : "var(--teal)"}" ${p.over ? 'opacity=".8"' : ""}><title>${TK.esc(`Part ${p.seq}: ${TK.fmt(p.vol, 2)} MB, closed by ${p.end}`)}</title></rect>`; if (p.reset) s += `<path d="M${a.toFixed(1)},${y - 2} l7,-6 h-14 z M${a.toFixed(1)},${y - 2} v34" fill="var(--amber)" stroke="var(--amber)" stroke-width="2"/>`; });
      if (q.tail) { const a = X(q.ps[q.ps.length - 1].to); s += `<path d="M${a + 2},${y + 3} l5,6 l-5,6 l5,6 l-5,6" fill="none" stroke="var(--red)" stroke-width="2.4"/>`; }
      s += `<text x="${w}" y="${y + 14}" text-anchor="end" class="vv">${TK.fmt(q.whole, 1)} / ${TK.fmt(q.billed, 1)}</text><text x="${w}" y="${y + 29}" text-anchor="end" class="vs" fill="${Math.abs(q.diff) > 1 ? "var(--red)" : "var(--muted)"}">${q.diff >= 0 ? TK.fmt(q.diff, 1) + " not billed" : TK.fmt(-q.diff, 1) + " too much"}</text>`; y += 44;
    });
    let x = 0; [["var(--teal)", "part written"], ["", "part missing", 1], ["", "last part missing", 2], ["var(--navy)", "overlap"], ["var(--amber)", "counter back to zero"]].forEach(([c, t, k]) => { s += k === 1 ? `<rect x="${x + 1}" y="${y + 1}" width="13" height="11" fill="none" stroke="var(--red)" stroke-width="1.6" stroke-dasharray="4 3"/>` : k === 2 ? `<path d="M${x + 5},${y} l5,4 l-5,4 l5,4" fill="none" stroke="var(--red)" stroke-width="2.2"/>` : `<rect x="${x}" y="${y}" width="13" height="12" rx="2" fill="${c}"/>`; s += `<text x="${x + 19}" y="${y + 11}" class="vs">${t}</text>`; x += TK.viz.tw(t, 12) + 44; });
    return TK.viz.svg(w, y + 20, s);
  }
  /* one session: running volume part by part against the billed line */
  function stair(q) {
    const w = 940, h = 300, L = 58, B = 40, T = 26, R = 20, top = Math.max(q.whole, q.billed, 1), nk = TK.viz.nice(0, top, 4), span = Math.max(1, q.to - q.from), X = (t) => L + ((w - L - R) * (t - q.from)) / span, Y = (v) => T + (h - T - B) * (1 - v / nk.hi); let s = "", v = 0, px = X(q.from);
    nk.ticks.forEach((t) => (s += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.viz.tick(t, nk.step)}</text>`)); s += `<text x="${L}" y="14" class="vs">MB used since the session opened</text>`;
    const hole = new Map(q.holes.map((g) => [g.to, g]));
    q.ps.forEach((p) => { const g = hole.get(p.at); if (g && g.vol) { s += `<line x1="${px}" x2="${X(p.at)}" y1="${Y(v)}" y2="${Y(v + g.vol)}" stroke="var(--red)" stroke-width="3" stroke-dasharray="6 5"/><text x="${Math.max(L + 150, (px + X(p.at)) / 2 - 14)}" y="${Math.max(T + 10, Y(v + g.vol / 2) - 8)}" text-anchor="end" class="vs" fill="var(--red)">${TK.fmt(g.vol, 1)} MB in ${g.n ? "part " + TK.esc(g.seqs) : "no part"}</text>`; v += g.vol; } const a = X(p.at), b = Math.max(a + 2, X(p.to)); s += `<path d="M${a},${Y(v)} L${b},${Y(v + p.vol)} V${h - B} H${a} Z" fill="var(--teal)" opacity=".18"/><line x1="${a}" x2="${b}" y1="${Y(v)}" y2="${Y(v + p.vol)}" stroke="var(--teal)" stroke-width="3.5"/>${b - a > 22 ? `<text x="${(a + b) / 2}" y="${h - B + 16}" text-anchor="middle" class="vs">${p.seq}</text>` : ""}`; v += p.vol; px = b; });
    s += `<line x1="${L}" x2="${w - R}" y1="${Y(q.billed)}" y2="${Y(q.billed)}" stroke="var(--navy)" stroke-width="2" stroke-dasharray="3 4"/><text x="${w - R}" y="${Y(q.billed) - 6}" text-anchor="end" class="vl">billed ${TK.fmt(q.billed, 1)} MB</text><text x="${L}" y="${h - 6}" class="vs">Part number, from ${stamp(q.from)} to ${stamp(q.to)}</text>`; return TK.viz.svg(w, h, s);
  }
  const head = ["Charging id", "Node", "Parts", "What is wrong", "Written MB", "Lost MB", "Billed MB", "Not billed MB"], row = (s) => [s.id, s.gw, s.ps.length, faults(s), s.vol, s.rec, s.billed, s.diff];
  TK.tool({
    code: "BIL-02", name: "Partial Record Stitcher", cat: "Charging and billing",
    value: "Joins the partial records of each data session or long call back into one, shows the parts that are missing, and sets the true volume beside what billing received.",
    seo: "Join partial data and voice records into whole sessions, find missing parts and counter resets, and compare the volume with billing. Runs in your browser.",
    who: "For mediation, billing and packet core teams.",
    intro: "Long sessions are written in parts. Load the parts and the billed sessions: they are joined on node, charging id and sequence number.",
    inputs: [
      { id: "parts", name: "Partial records", get: "gateway or switch records, before or after mediation", fmt: "CSV or Excel: charging_id, gateway, sequence, opened_at, duration_s, volume_mb, closing_reason, and session_total_mb if the node writes a running total", accept: ".csv,.xlsx,.txt" },
      { id: "billed", name: "Billed sessions", get: "billing or rating system, same days", fmt: "CSV or Excel: charging_id, gateway, billed_mb, billed_duration_s", accept: ".csv,.xlsx,.txt" },
      { id: "ends", name: "Closing reasons that end a session", get: "your record format", fmt: "Exact words, separated by commas. A session whose last part closed for another reason has lost its end.", field: { value: "normal release, abnormal release", type: "text", sample: true } },
      { id: "first", name: "First sequence number", get: "your record format", fmt: "The number the first part of a session carries.", field: { value: 1, sample: true, min: 0, step: 1 } },
      { id: "tol", name: "Overlap allowed", get: "your rule", fmt: "Parts that start earlier than the end of the one before, by more than this, are reported.", field: { value: 5, sample: true, unit: "s", min: 0, step: "any" } },
      { id: "open", name: "Session may still be open", get: "your rule", fmt: "A session active this close to the end of the file is not called broken.", field: { value: 1, sample: true, unit: "h", min: 0, step: "any" } },
      { id: "price", name: "Value of one MB", get: "finance", fmt: "Only used to turn megabytes into money.", field: { value: 1.5, sample: true, unit: "RWF", min: 0, step: "any" } },
    ],
    steps: ["Read the parts", "Join them by number", "Check order and counters", "Compare with billing"],
    miss: "Without a running total the missing parts are still named, but the volume inside them is unknown and is left out of the sum. That is said on the result.",
    limits: ["Volume in a missing part is taken from the node's running total. Where the counter went back to zero at the same moment, it stays unknown.", "A session that began before the first file shows its early parts as missing. Load the day before as well.", "Duration is measured from the opening of the first part to the end of the last one present."],
    sources: [["3GPP TS 32.298", "https://www.3gpp.org/dynareport/32298.htm", "charging id, record sequence number and cause for record closing. The charging id is unique only together with the gateway"], ["3GPP TS 32.251", "https://www.3gpp.org/dynareport/32251.htm", "partial records in the packet domain"]],
    sample, run,
    facts: (r) => ({ parts: r.n, sessions: r.list.length, broken: r.broken, missing: r.T.missing, twice: r.T.twice, overlaps: r.T.overlap, resets: r.T.reset, no_end: r.T.tail, still_open: r.T.open, not_in_billing: r.T.noRec, recovered_mb: r.rec, under_mb: r.under, over_mb: r.over, value: r.value, worst_node: r.gws[0].gw, largest: r.list[0].k }),
    verdict: (r) => `${r.under > 1 ? `<b>${TK.fmt(r.under)} MB</b> did not reach the bill, worth ${Number.isFinite(r.value) ? "RWF " + TK.fmt(r.value) : "a sum you can see once you set a price"}. Most of it comes from <b>${TK.esc(r.gws[0].gw)}</b>.` : "The bill holds all the volume that the parts show."} ${r.broken ? `${TK.fmt(r.broken)} of ${TK.fmt(r.list.length)} sessions ${r.broken === 1 ? "is" : "are"} broken: ${TK.fmt(r.T.missing)} ${r.T.missing === 1 ? "part is" : "parts are"} missing in the middle and ${TK.fmt(r.T.tail)} ${r.T.tail === 1 ? "session has" : "sessions have"} no last part.` : r.list.length === 1 ? "The one session in the file joins up without a break." : `All ${TK.fmt(r.list.length)} sessions join up without a break.`}`,
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Volume not billed", v: TK.fmt(res.under) + " MB", d: Number.isFinite(res.value) ? `RWF ${TK.fmt(res.value)} at your price` : "no price set", state: res.under > 1 ? "bad" : "good" }, { k: "Broken sessions", v: TK.fmt(res.broken), d: `of ${TK.fmt(res.list.length)} joined`, state: res.broken ? "warn" : "good" }, { k: "Parts missing", v: TK.fmt(res.T.missing), d: res.hasTotal ? `${TK.fmt(res.rec)} MB inside them` : "volume unknown, no running total", state: res.T.missing ? "bad" : "good" }, { k: "No last part", v: TK.fmt(res.T.tail), d: `${TK.fmt(res.T.open)} others may still be open`, state: res.T.tail ? "warn" : "good" }, { k: "Billed too much", v: TK.fmt(res.over) + " MB", d: `${res.T.twice} ${res.T.twice === 1 ? "part" : "parts"} written twice`, state: res.over > 1 ? "warn" : "good" }]));
      const c = tapes(res); el.append(TK.ui.card("The sessions as tapes, largest difference first", c, { svg: c, png: "session_tapes", src: "each tape is one session; used = in the parts, plus what the running total shows was lost" }));
      const xs = pick(res).slice(0, 40), box = TK.h("div.vizbox"), sel = TK.h("select", { "aria-label": "Session", style: { minHeight: "44px", maxWidth: "100%" }, onchange: () => { box.innerHTML = stair(xs[sel.value]); } }, xs.map((s, i) => TK.h("option", { value: i }, `${s.id} on ${s.gw}: ${faults(s)}`))); const i0 = Math.max(0, xs.findIndex((s) => s.holes.some((h) => h.vol && h.from < h.to))); sel.value = String(i0); box.innerHTML = stair(xs[i0]);
      el.append(TK.ui.card("One session, part by part", TK.h("div", sel, box), { note: "The dashed red line is volume the running total counted while no part was written." }));
      el.append(TK.ui.card("By node", TK.ui.table(["Node", "Sessions", "Broken", "Parts missing", "No last part", "Counter resets", "Not billed MB", "Too much MB"], res.gws.map((g) => [g.gw, g.n, g.broken, g.missing, g.tail, g.resets, g.under, g.over]), { dec: 1 })));
      el.append(TK.ui.card("Sessions, largest difference first", TK.ui.table(head, res.list.filter((s) => s.broken || Math.abs(s.diff) > 1).map(row), { max: 30, dec: 1 }), { note: res.orphan ? `${res.orphan} billed ${res.orphan === 1 ? "session has" : "sessions have"} no parts in this file.` : "" }));
    },
    deliver: [
      { name: "Stitched_sessions", fmt: ["xlsx", "csv"], desc: "Every session joined, with its faults, its true volume and the billed volume.", make: (res, fmt) => { const r = res.list.map(row); return fmt === "csv" ? TK.csv.stringify(head, r) : TK.xlsx.write([{ name: "Sessions", headers: head, rows: r }, { name: "By node", headers: ["Node", "Sessions", "Broken", "Parts missing", "No last part", "Not billed MB"], rows: res.gws.map((g) => [g.gw, g.n, g.broken, g.missing, g.tail, g.under]) }]); } },
      { name: "Missing_parts_request", fmt: ["csv"], desc: "Node, charging id, part numbers and time window, to ask the node owner for the records again.", make: (res) => TK.csv.stringify(["node", "charging_id", "missing_parts", "count", "from", "to", "volume_mb"], res.list.flatMap((s) => s.holes.filter((h) => h.n).map((h) => [s.gw, s.id, h.seqs, h.n, stamp(h.from), stamp(h.to), h.vol]).concat(s.tail ? [[s.gw, s.id, `after ${s.ps[s.ps.length - 1].seq}`, "", stamp(s.to), "", ""]] : []))) },
      { name: "Stitching_report", fmt: ["pdf", "docx"], desc: "The finding with the tapes and the node table.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Partial record report", subtitle: `${TK.fmt(res.under)} MB did not reach the bill`, meta: TK.reportMeta(ctx), blocks: [{ h: "Sessions with the largest difference" }, { svg: tapes(res), caption: "Each tape is one session" }, { h: "By node" }, { table: { headers: ["Node", "Sessions", "Broken", "Parts missing", "Not billed MB"], rows: res.gws.map((g) => [g.gw, g.n, g.broken, g.missing, g.under]) } }, { h: "Session list" }, { table: { headers: ["Id", "Node", "What is wrong", "True MB", "Billed MB"], rows: res.list.filter((s) => s.broken).slice(0, 40).map((s) => [s.id, s.gw, faults(s), s.whole, s.billed]) } }] }, fmt) },
    ],
    money: { terms: [{ id: "m", label: "MB not billed", auto: (r) => r.under }, { id: "p", label: "Value of one MB", unit: "RWF", ph: "e.g. 1.5" }, { id: "k", label: "Files like this in a year", ph: "e.g. 365" }], ops: ["×", "×"], expr: "m*p*k", result: "Volume lost to the bill in a year", unit: "RWF" },
    tech: ["A customer disputes a long session and you need its whole length", "A gateway restarted and you must know which sessions lost their count", "Mediation rules for long sessions were changed and need a test on real records"],
  });
})();
