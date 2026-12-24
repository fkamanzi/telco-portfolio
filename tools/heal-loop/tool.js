/* PT-04 Heal Loop */
(function () {
  const MIN = 60000, H = 3600000, D = 24 * H;
  /* sample: two weeks of fixes proposed by a made-up self-healing system, with what an engineer later found */
  function sample() {
    const r = TK.rng(5404), f = (t) => TK.fmtTime(t, { noZone: true }), t0 = Date.UTC(2026, 10, 9), out = [], areas = ["North", "East", "South", "West"];
    const K = [["Cell without traffic", "Restart cell", 900, 0.1], ["Process memory high", "Restart process", 2600, 0.12], ["Neighbour list incomplete", "Add neighbours", 700, 0.2], ["Congested carrier", "Move users to other carrier", 3400, 0.3], ["Core link errors", "Switch to standby link", 24000, 0.25]];
    for (let i = 0; i < 190; i++) {
      const k = K[[0, 0, 0, 1, 1, 2, 2, 3, 3, 4][r.int(0, 9)]], n = r.int(1, 48), core = k[2] > 9000, conf = Math.min(0.995, 0.55 + 0.45 * Math.sqrt(r())), users = Math.round((k[2] * (0.4 + r() * 1.3)) / 10) * 10;
      out.push([t0 + r() * 14 * D, core ? "CG-" + (1 + (n % 3)) : "S" + (400 + n), areas[n % 4], k[0], k[1], conf, users, users > 1500 && r() < 0.55 ? "yes" : "", r() < (1 - conf) * 1.6 + k[3] * 0.12 ? "no" : "yes"]);
    }
    for (let i = 0; i < 9; i++) out.push([t0 + 3.2 * D + i * 2.4 * H, "S417", "East", "Cell without traffic", "Restart cell", 0.93 + r() * 0.03, 860, "", i ? "no" : "yes"]);   // the same fix again and again
    out.sort((a, b) => a[0] - b[0]);
    return {
      fixes: [{ name: "proposed_fixes.csv", data: ["proposal,time,node,area,fault,fix,confidence,users_affected,approved,fix_was_right"].concat(out.map((x, i) => ["P" + (1001 + i), f(x[0]), x[1], x[2], x[3], x[4], x[5].toFixed(3), x[6], x[7], x[8]].join(","))).join("\n") }],
      freeze: [{ name: "change_freezes.csv", data: ["from,to,scope,reason", `${f(t0 + 4 * D + 16 * H)},${f(t0 + 6 * D + 20 * H)},all,Weekend event`, `${f(t0 + 10 * D)},${f(t0 + 11 * D)},South,Local election`].join("\n") }],
    };
  }
  /* gates in the order they are applied; the first three block, the last two hold for a person */
  const GATES = [["freeze", "Change freeze", "blocked"], ["tries", "Attempts", "blocked"], ["blast", "Blast radius", "blocked"], ["conf", "Confidence", "held"], ["appr", "Approval", "held"]];
  function judge(xs, zs, g) {
    const past = new Map(), q = { allowed: 0, held: 0, blocked: 0, at: { freeze: 0, tries: 0, blast: 0, conf: 0, appr: 0 }, wrongIn: 0, rightIn: 0, wrongOut: 0, rightOut: 0 };
    q.list = xs.map((x) => {
      const why = [], k = x.node + "\u0001" + x.fault, prev = (past.get(k) || []).filter((t) => x.t - t < D);
      const z = g.freeze ? zs.find((f) => x.t >= f.a && x.t < f.b && (f.all || f.scope === x.node.toLowerCase() || f.scope === x.area.toLowerCase())) : null;
      if (z) why.push(["freeze", `inside a change freeze${z.why ? ` (${z.why})` : ""}`]);
      if (prev.length >= g.tries) why.push(["tries", `${prev.length} allowed attempts on this node and fault in the last 24 hours; the limit is ${g.tries}`]);
      if (x.users > g.blast) why.push(["blast", `${TK.fmt(x.users)} users affected; the limit is ${TK.fmt(g.blast)}`]);
      if (x.conf < g.conf - 1e-12) why.push(["conf", `confidence ${TK.fmt(x.conf * 100, 1)} % is under ${TK.fmt(g.conf * 100, 1)} %`]);
      if (x.users > g.appr && !x.ok) why.push(["appr", `more than ${TK.fmt(g.appr)} users and no approval on record`]);
      const s = !why.length ? "allowed" : why.some((w) => GATES.find((y) => y[0] === w[0])[2] === "blocked") ? "blocked" : "held";
      if (s === "allowed") { prev.push(x.t); past.set(k, prev); } else q.at[why[0][0]]++;
      q[s]++; if (x.right !== null) q[(x.right ? "right" : "wrong") + (s === "allowed" ? "In" : "Out")]++;
      return { x, s, why };
    });
    return q;
  }
  async function run(ctx) {
    const o = ctx.opts; ctx.step(0, "run");
    if (!ctx.files.fixes.length) ctx.fail("A list of proposed fixes is needed.", [{ what: "Proposed fixes", how: "One row per proposal: time, node, area, fault, fix, confidence, users affected, approved." }]);
    const xs = [], zs = []; let bad = 0;
    for (const f of ctx.files.fixes) {
      const t = await f.table(), i = { id: t.idx([/^(proposal|id|ticket|ref)/i]), t: t.idx([/time|date|created/i]), n: t.idx([/^(node|site|object|ne|cell|element)/i, /node|site/i]), a: t.idx([/area|region|cluster/i]), f: t.idx([/^(fault|alarm|problem|symptom|trigger)/i]), x: t.idx([/^(fix|action|remed|step)(_?name)?$/i]), c: t.idx([/confid|score|probab/i]), u: t.idx([/user|blast|impact|subscriber/i]), ok: t.idx([/^approv/i]), r: t.idx([/right|correct|verdict|worked/i]) };
      const miss = [["time", i.t], ["node", i.n], ["fault", i.f], ["fix", i.x], ["confidence", i.c], ["users_affected", i.u]].filter((x) => x[1] < 0).map((x) => x[0]);
      if (miss.length) ctx.fail(`${f.name} lacks: ${miss.join(", ")}.`, [{ what: "Columns", how: "proposal, time, node, area, fault, fix, confidence, users_affected, approved, and fix_was_right if you know it. Found: " + t.headers.join(", ") }]);
      const yes = (v) => /^(y|true|1|ok|right|correct|approved)/i.test(String(v).trim()), pc = t.rows.some((x) => TK.num(x[i.c]) > 1) ? 100 : 1;
      t.rows.forEach((x, k) => { const e = { id: i.id < 0 ? String(k + 1) : String(x[i.id]), t: TK.parseTime(x[i.t]), node: String(x[i.n]).trim(), area: i.a < 0 ? "" : String(x[i.a]).trim(), fault: String(x[i.f]).trim(), fix: String(x[i.x]).trim(), conf: TK.num(x[i.c]) / pc, users: TK.num(x[i.u]), ok: i.ok >= 0 && yes(x[i.ok]), right: i.r < 0 || String(x[i.r]).trim() === "" ? null : yes(x[i.r]) }; if (Number.isFinite(e.t) && Number.isFinite(e.conf) && Number.isFinite(e.users)) xs.push(e); else bad++; });
    }
    if (!xs.length) ctx.fail("No proposal has a readable time, confidence and number of users.", [{ what: "Values", how: "Confidence from 0 to 1 or 0 to 100; users as a whole number." }]);
    for (const f of ctx.files.freeze) {
      const t = await f.table(), a = t.idx([/from|start|begin/i]), b = t.idx([/^to$|end|until/i]), s = t.idx([/scope|area|node|site/i]), w = t.idx([/reason|why|name|desc/i]);
      if (a < 0 || b < 0) ctx.fail(`${f.name} lacks a from or a to column.`, [{ what: "Columns", how: "from, to, scope (all, an area or a node), reason" }]);
      t.rows.forEach((x) => { const sc = s < 0 ? "" : String(x[s]).trim().toLowerCase(), z = { a: TK.parseTime(x[a]), b: TK.parseTime(x[b]), scope: sc, all: !sc || sc === "all" || sc === "*", why: w < 0 ? "" : String(x[w]).trim() }; if (z.b > z.a) zs.push(z); });
    }
    xs.sort((p, q) => p.t - q.t); ctx.step(0, bad ? "warn" : "ok", `${xs.length} proposals${bad ? `, ${bad} unreadable ones left out` : ""}, ${zs.length} freeze windows`);
    const set = { freeze: true, tries: o.tries, blast: o.blast, conf: o.conf / 100, appr: o.appr }, now = judge(xs, zs, set);
    ctx.step(1, "ok", `${now.allowed} allowed, ${now.held} held, ${now.blocked} blocked`);
    const known = xs.filter((x) => x.right !== null).length, sweep = TK.range(26).map((k) => { const c = 0.5 + k * 0.02, q = judge(xs, zs, Object.assign({}, set, { conf: c })); return { c, allowed: q.allowed, wrong: q.wrongIn, right: q.rightIn }; });
    ctx.step(2, now.wrongIn ? "warn" : "ok", known ? `${now.wrongIn} wrong fixes pass, ${now.rightOut} right ones wait` : "no record of which fixes were right");
    return { xs, zs, set, now, known, sweep, strict: judge(xs, zs, Object.assign({}, set, { conf: 0.95 })).allowed, off: TK.time.defaultOffset * MIN };
  }
  /* own picture: the stream of proposals through five gates; what a gate stops falls out below it */
  function stream(q, total) {
    const w = 960, X0 = 118, gx = 132, k = 118 / Math.max(total, 1), top = 34; let left = total, x = X0, g = `<rect x="14" y="${top}" width="${X0 - 14}" height="${(total * k).toFixed(1)}" fill="var(--teal)" opacity=".85"/><text x="14" y="22" class="vl">${total} proposed</text>`;
    GATES.forEach(([id, name, kind], i) => {
      const n = q.at[id], h1 = (left - n) * k, c = kind === "blocked" ? "var(--red)" : "var(--amber)", nx = x + gx;
      if (n) { const t = Math.max(1.5, n * k), y0 = top + h1, bx = x + 42; g += `<path d="M${x},${y0} C${bx + t},${y0} ${bx + t},${y0 + 10} ${bx + t},206 L${bx},206 C${bx},${y0 + t + 10} ${bx - 6},${y0 + t} ${x},${y0 + t} Z" fill="${c}" opacity=".8"/>`; }
      g += `<rect x="${x}" y="${top}" width="${gx}" height="${Math.max(0, h1).toFixed(1)}" fill="var(--teal)" opacity="${(0.72 - i * 0.05).toFixed(2)}"/><rect x="${x - 3}" y="${top - 6}" width="6" height="${(total * k + 12).toFixed(1)}" rx="3" fill="var(--ink)"/><text x="${x + 8}" y="22" class="vl">${name}</text><text x="${x + 42}" y="224" class="vl" fill="${n ? c : "var(--muted)"}">${n} ${kind}</text>`;
      left -= n; x = nx;
    });
    g += `<rect x="${x}" y="${top}" width="${w - x - 78}" height="${(left * k).toFixed(1)}" fill="var(--green)"/><path d="M${w - 78},${top - 8} L${w - 58},${(top + (left * k) / 2).toFixed(1)} L${w - 78},${(top + left * k + 8).toFixed(1)} Z" fill="var(--green)"/><text x="${w - 50}" y="${top + 16}" class="vt">${left}</text><text x="${w - 50}" y="${top + 34}" class="vs">allowed</text>`;
    return TK.viz.svg(w, 234, g);
  }
  function sweepSvg(res, conf) {
    const w = 960, h = 250, L = 46, R = 150, T = 30, B = 208, s = res.sweep, mx = TK.viz.nice(0, Math.max(...s.map((p) => p.allowed), 1), 4), X = (c) => L + ((w - L - R) * (c - 0.5)) / 0.5, Y = (v) => B - ((B - T) * v) / mx.hi; let g = `<text x="${L}" y="16" class="vs">fixes allowed</text>`;
    mx.ticks.forEach((t) => { g += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 7}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.fmt(t)}</text>`; });
    const a = (k0, k1) => "M" + s.map((p) => `${X(p.c).toFixed(1)},${Y(k1(p)).toFixed(1)}`).join("L") + "L" + s.slice().reverse().map((p) => `${X(p.c).toFixed(1)},${Y(k0(p)).toFixed(1)}`).join("L") + "Z";
    if (res.known) { g += `<path d="${a(() => 0, (p) => p.wrong)}" fill="var(--red)" opacity=".85"/><path d="${a((p) => p.wrong, (p) => p.wrong + p.right)}" fill="var(--green)" opacity=".55"/><rect x="${w - R + 12}" y="${T}" width="12" height="12" rx="2" fill="var(--green)" opacity=".6"/><text x="${w - R + 30}" y="${T + 11}" class="vs">fix was right</text><rect x="${w - R + 12}" y="${T + 22}" width="12" height="12" rx="2" fill="var(--red)"/><text x="${w - R + 30}" y="${T + 33}" class="vs">fix was wrong</text>`; }
    else g += `<path d="${a(() => 0, (p) => p.allowed)}" fill="var(--teal)" opacity=".55"/>`;
    [50, 60, 70, 80, 90, 100].forEach((c) => { g += `<text x="${X(c / 100)}" y="${B + 18}" text-anchor="middle" class="vs">${c} %</text>`; });
    const cx = X(TK.clamp(conf, 0.5, 1)); g += `<line x1="${cx}" x2="${cx}" y1="${T - 8}" y2="${B}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="5 4"/><text x="${cx - 6}" y="${T - 10}" text-anchor="end" class="vl">your bar ${TK.fmt(conf * 100, 0)} %</text><text x="${(L + w - R) / 2}" y="${B + 38}" text-anchor="middle" class="vs">lowest confidence allowed</text>`;
    return TK.viz.svg(w, h, g);
  }
  const TONE = { allowed: "green", held: "amber", blocked: "red" };
  const rows = (res, q) => q.list.map((e) => [e.x.id, TK.fmtTime(e.x.t + res.off, { noZone: true }), e.x.node, e.x.fault, e.x.fix, Math.round(e.x.conf * 1000) / 10, e.x.users, e.s, e.why.map((w) => w[1]).join("; ")]);
  const setRows = (g) => [["Change freezes respected", g.freeze ? "yes" : "no"], ["Allowed attempts per node and fault in 24 hours", String(g.tries)], ["Most users one fix may touch", TK.fmt(g.blast)], ["Lowest confidence", TK.fmt(g.conf * 100, 1) + " %"], ["Approval needed above, users", TK.fmt(g.appr)]];
  TK.tool({
    code: "PT-04", name: "Heal Loop", cat: "Daily patrol",
    value: "Runs a list of proposed automatic fixes through five safety gates and shows which would be allowed, held for a person or blocked, each with its reason.",
    who: "For the team that decides how far a self-healing system may act alone.",
    intro: "Load the fixes your system proposed in the past weeks. Nothing is executed: the gates are replayed in time order, and you can move each setting to see what would have happened.",
    inputs: [
      { id: "fixes", name: "Proposed fixes", get: "self-healing or automation platform", fmt: "CSV or Excel: time, node, area, fault, fix, confidence, users affected, approved; fix_was_right (yes or no) if an engineer checked", accept: ".csv,.xlsx,.txt" },
      { id: "freeze", name: "Change freezes", get: "change calendar", fmt: "from, to, scope (all, an area or a node), reason", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "conf", name: "Lowest confidence", get: "", fmt: "Below it a fix is held for a person.", field: { value: 85, min: 0, max: 100, step: "any", unit: "%", sample: true } },
      { id: "blast", name: "Most users one fix may touch", get: "", fmt: "Above it a fix is blocked, even with approval.", field: { value: 15000, min: 0, step: 1, unit: "users", sample: true } },
      { id: "tries", name: "Attempts in 24 hours", get: "", fmt: "Per node and fault. After that, more of the same is blocked.", field: { value: 2, min: 1, step: 1, sample: true } },
      { id: "appr", name: "Approval needed above", get: "", fmt: "A fix that touches more users waits for a recorded approval.", field: { value: 2500, min: 0, step: 1, unit: "users", sample: true } },
    ],
    steps: ["Read the proposals", "Replay the gates", "Compare with what was right"],
    miss: "Without a freeze file that gate lets everything through. Without the fix_was_right column the tool counts what is allowed but cannot say how much of it was wrong.",
    limits: ["It replays a list; it is not connected to a network and changes nothing.", "Only fixes the gates allow count as attempts, so a stricter gate also changes what comes after it.", "It trusts the confidence your system reports. The chart of right and wrong fixes shows whether that trust is earned."],
    seo: "Replay proposed automatic fixes through gates for confidence, blast radius, freeze, attempts and approval, and see what is allowed, held or blocked.",
    sample, run,
    facts: (r) => ({ proposals: r.xs.length, allowed: r.now.allowed, held: r.now.held, blocked: r.now.blocked, first_reason: GATES.map((g) => g[0] + " " + r.now.at[g[0]]).join(", "), wrong_allowed: r.now.wrongIn, right_stopped: r.now.rightOut, allowed_at_95: r.strict, allowed_ids: r.now.list.filter((e) => e.s === "allowed").map((e) => e.x.id).slice(0, 12).join(" ") }),
    verdict: (r) => `Of ${r.xs.length} proposed fix${r.xs.length === 1 ? "" : "es"} your gates allow <b>${r.now.allowed}</b>, hold ${r.now.held} and block ${r.now.blocked}. ${r.known ? (r.now.wrongIn ? `<b>${r.now.wrongIn} wrong ${r.now.wrongIn === 1 ? "fix passes" : "fixes pass"}</b> all five gates, and ${r.now.rightOut} right ${r.now.rightOut === 1 ? "one does" : "ones do"} not.` : `No wrong fix passes${r.now.rightOut ? `, but ${r.now.rightOut} right ${r.now.rightOut === 1 ? "one is" : "ones are"} stopped as well` : ""}.`) : "Add a fix_was_right column to see how many of them were wrong."}`,
    render(res, el) {
      let tl = TK.h("div"); const g = Object.assign({}, res.set), pic = TK.h("div.vizbox"), sw = TK.h("div.vizbox"), list = TK.h("div"), kSel = TK.h("select", { "aria-label": "Show", onchange: () => draw() }, [["", "Every proposal"], ["allowed", "Allowed"], ["held", "Held"], ["blocked", "Blocked"]].map(([v, t]) => TK.h("option", { value: v }, t)));
      const uMax = Math.max(...res.xs.map((x) => x.users), res.set.blast, 1), ctl = [["conf", "Lowest confidence", 50, 100, 1, (v) => v / 100, (v) => v * 100, " %"], ["blast", "Most users one fix may touch", 0, uMax, 100, (v) => v, (v) => v, ""], ["tries", "Attempts in 24 hours", 1, 10, 1, (v) => v, (v) => v, ""], ["appr", "Approval needed above, users", 0, uMax, 100, (v) => v, (v) => v, ""]];
      const box = TK.h("div.pt4", ctl.map(([id, name, lo, hi, st, to, fr, u]) => { const out = TK.h("b", TK.fmt(fr(g[id])) + u), inp = TK.h("input", { type: "range", min: lo, max: hi, step: st, value: fr(g[id]), "aria-label": name, oninput: (e) => { g[id] = to(Number(e.target.value)); out.textContent = TK.fmt(fr(g[id])) + u; draw(); } }); return TK.h("label", TK.h("span", name, " ", out), inp); }), TK.h("label.ck", TK.h("input", { type: "checkbox", checked: true, onchange: (e) => { g.freeze = e.target.checked; draw(); } }), TK.h("span", "Respect change freezes")));
      const draw = () => {
        const q = judge(res.xs, res.zs, g); pic.innerHTML = stream(q, res.xs.length); sw.innerHTML = sweepSvg(res, g.conf);
        const nt = TK.ui.tiles([{ k: "Allowed", v: String(q.allowed), d: `${TK.pct(q.allowed / res.xs.length, 0)} of all proposals`, state: "good" }, { k: "Held for a person", v: String(q.held), d: "low confidence or no approval", state: "warn" }, { k: "Blocked", v: String(q.blocked), d: "freeze, attempts or blast radius", state: "bad" }, res.known ? { k: "Wrong fixes that pass", v: String(q.wrongIn), d: `of ${q.wrongIn + q.wrongOut} wrong ones proposed`, state: q.wrongIn ? "bad" : "good" } : { k: "Wrong fixes that pass", v: "unknown", d: "no fix_was_right column", state: "info" }]); tl.replaceWith(nt); tl = nt;
        list.innerHTML = ""; const rs = rows(res, q).filter((x) => !kSel.value || x[7] === kSel.value); list.append(TK.ui.table(["Proposal", "Time", "Node", "Fault", "Fix", "Confidence %", "Users", "Decision", "Why"], rs.map((x) => x.map((v, i) => (i === 7 ? TK.ui.pill(v, TONE[v]) : i === 8 ? v || "passes every gate" : v))), { max: 14, dec: 1 }));
      };
      el.append(tl); draw(); el.append(TK.ui.card("Through the gates", TK.h("div", pic, box), { svg: stream(res.now, res.xs.length), png: "gates", note: "Move a setting: the picture, the figures above and the list below are worked out again. A fix that fails several gates is counted at the first one. The downloads use the settings in the boxes, not the sliders." }));
      el.append(TK.ui.card(res.known ? "What the confidence bar buys" : "Fixes allowed at each confidence bar", sw, { svg: sweepSvg(res, res.set.conf), png: "confidence_bar", src: "the other gates as set" }), TK.ui.card("Decision by decision", TK.h("div", kSel, list)));
    },
    css: `.pt4{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:12px 22px;margin-top:14px;align-items:end}.pt4 label{display:block;font-size:14px;min-width:0}.pt4 span{display:block}.pt4 input[type=range]{width:100%;height:44px;accent-color:var(--accent);margin:0}.pt4 .ck{display:flex;gap:10px;align-items:center;min-height:44px}.pt4 .ck input{width:24px;height:44px;accent-color:var(--accent);margin:0}`,
    deliver: [
      { name: "Gate_decisions", fmt: ["xlsx", "csv"], desc: "Every proposal with its decision and every reason, plus the settings used.", make: (res, fmt) => { const h = ["proposal", "time", "node", "fault", "fix", "confidence_pct", "users", "decision", "reasons"]; return fmt === "csv" ? TK.csv.stringify(h, rows(res, res.now)) : TK.xlsx.write([{ name: "Decisions", headers: h, rows: rows(res, res.now) }, { name: "Settings", headers: ["gate", "setting"], rows: setRows(res.set) }, { name: "Confidence sweep", headers: ["lowest_confidence_pct", "allowed", "right", "wrong"], rows: res.sweep.map((p) => [Math.round(p.c * 100), p.allowed, res.known ? p.right : "", res.known ? p.wrong : ""]) }]); } },
      { name: "Automation_guardrails", fmt: ["pdf", "docx"], desc: "The gate settings, what they would have done in your period and the blocked fixes, for the change board.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Automation guardrails", subtitle: `${res.now.allowed} allowed, ${res.now.held} held, ${res.now.blocked} blocked`, meta: TK.reportMeta(ctx), blocks: [{ h: "Settings" }, { kv: setRows(res.set) }, { h: "Through the gates" }, { svg: stream(res.now, res.xs.length), caption: "Each proposal is counted at the first gate that stops it" }, { h: "The confidence bar" }, { svg: sweepSvg(res, res.set.conf), caption: "Fixes allowed at each bar" }, { h: "Held and blocked" }, { table: { headers: ["Proposal", "Time", "Node", "Fix", "Decision", "Why"], rows: rows(res, res.now).filter((x) => x[7] !== "allowed").slice(0, 60).map((x) => [x[0], x[1], x[2], x[4], x[7], x[8]]) } }] }, fmt) },
    ],
    money: { terms: [{ id: "a", label: "Fixes allowed without a person", auto: (r) => r.now.allowed }, { id: "b", label: "Minutes a person needs per fix", ph: "e.g. 15" }, { id: "c", label: "Cost of one minute", unit: "your currency", ph: "your figure" }], ops: ["×", "×"], expr: "a*b*c", result: "Handling cost avoided in this period" },
    tech: ["Choosing the first settings before automation goes live", "Showing a change board what a looser gate would have let through", "Finding a node where the same fix is tried over and over"],
  });
})();
