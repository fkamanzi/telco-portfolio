/* CMP-01 Default Drift Scanner */
(function () {
  const DAY = 86400000, S = (v) => String(v === null || v === undefined ? "" : v).trim();
  const day = (v) => { const t = typeof v === "number" ? Math.round((v - 25569) * DAY) : TK.parseTime(v, { offset: 0 }); return Number.isFinite(t) ? Math.floor(t / DAY) * DAY : NaN; };
  const D = (t) => (Number.isFinite(t) ? TK.fmtTime(t, { dateOnly: true }) : "not stated");
  const ST = { default: ["Left at default", "var(--red)", "red"], drift: ["Drifted", "var(--amber)", "amber"], expired: ["Deviation expired", "var(--purple)", "purple"], silent: ["Not in the export", "var(--muted)", "gray"], approved: ["Approved deviation", "var(--blue)", "navy"], ok: ["Meets the baseline", "color-mix(in srgb, var(--green) 45%, var(--surface))", "green"] };
  const OPEN = ["default", "drift", "expired"], BANDS = [["under 1 year", 0, 1], ["1 to 3 years", 1, 3], ["3 to 5 years", 3, 5], ["5 years or more", 5, 1e9]];

  /* sample: 44 nodes in six roles, 14 settings, three real clusters of trouble; every name and value is invented */
  function sample() {
    const r = TK.rng(5101);
    const B = [ // role, setting, required, default, weight
      ["*", "plain_text_login", "off", "on", 9], ["*", "built_in_admin_account", "disabled", "enabled", 9], ["*", "password_min_length", ">=12", "8", 6], ["*", "failed_login_limit", "3..6", "0", 6], ["*", "session_idle_minutes", "<=15", "60", 4], ["*", "central_log_forwarding", "on", "off", 7], ["*", "time_source_check", "on", "off", 4], ["*", "management_access_list", "on", "off", 9], ["*", "monitoring_protocol_version", "3", "2", 7], ["*", "unused_ports", "closed", "open", 5],
      ["Signalling node", "unknown_peer_action", "reject", "accept", 9], ["Packet gateway", "user_to_user_traffic", "blocked", "allowed", 7], ["Subscriber database", "bulk_export_role_check", "on", "off", 9], ["Voice core", "tls_min_version", "1.2|1.3", "1.0", 7]];
    const roles = [["Signalling node", "SIG", 6], ["Packet gateway", "PGW", 6], ["Subscriber database", "SDB", 4], ["Voice core", "VOC", 6], ["Radio controller", "RAC", 8], ["Transport router", "TRR", 14]], bad = { off: "on", on: "off" };
    const nodes = ["node,role,in_service"], conf = ["node,setting,value,last_changed"], dev = ["node,setting,approved_value,approved_by,expires,reason"];
    const ok = { ">=12": "14", "3..6": "5", "<=15": "10", "1.2|1.3": "1.2" };
    roles.forEach(([role, p, n]) => { for (let i = 1; i <= n; i++) {
      const id = `${p}-${String(i).padStart(2, "0")}`, age = Math.round(200 + r() * 2500), inS = Date.UTC(2026, 11, 1) - age * DAY; nodes.push([id, role, D(inS)].join(","));
      B.forEach(([sc, s, req, def]) => { if (sc !== "*" && sc !== role) return;
        let v = ok[req] || req; const x = r(), old = age / 2700;
        if (role === "Transport router" && i >= 11 && ["monitoring_protocol_version", "central_log_forwarding", "management_access_list", "unused_ports"].includes(s)) v = def;      // four routers added without the hardening step
        else if (role === "Radio controller" && s === "session_idle_minutes" && i <= 5) v = "30"; else if (s === "tls_min_version" && i <= 2) v = "1.1";
        else if (x < 0.02 + 0.09 * old) v = def; else if (x < 0.05 + 0.1 * old) v = { ">=12": "10", "3..6": "10", "<=15": "45" }[req] || (bad[req] ? bad[req] : v);
        if (id === "RAC-07" && s === "time_source_check") return;                                                                                                             // the export of this node is short
        if (id === "SIG-03" && s === "unknown_peer_action") v = "accept"; if (id === "PGW-02" && s === "plain_text_login") v = "on"; if (id === "SDB-01" && s === "session_idle_minutes") v = "60"; if (id === "VOC-01" && s === "tls_min_version") v = "1.1";
        conf.push([id, s, v, D(inS + Math.floor(r() * age) * DAY)].join(",")); });
    } });
    dev.push("SIG-03,unknown_peer_action,accept,Security board,2026-08-31,partner migration", "PGW-02,plain_text_login,on,Security board,2026-10-15,old probe needs it", "SDB-01,session_idle_minutes,60,Head of core,2027-03-31,night batch operator", "VOC-01,tls_min_version,1.1,Head of core,2027-01-31,old handset gateway", "Radio controller,session_idle_minutes,30,Head of radio,2027-06-30,field teams on slow links", "TRR-02,password_min_length,10,Head of transport,2027-02-28,waiting for a release", "SIG-01,central_log_forwarding,off,Security board,2027-01-15,collector move");
    return { conf: [{ name: "node_settings_export.csv", data: conf.join("\n") }], base: [{ name: "secure_baseline.csv", data: ["role,setting,required,default_value,weight"].concat(B.map((b) => b.join(","))).join("\n") }], nodes: [{ name: "node_list.csv", data: nodes.join("\n") }], dev: [{ name: "approved_deviations.csv", data: dev.join("\n") }] };
  }
  async function read(ctx, id, cols, need) {
    const out = [];
    for (const f of ctx.files[id]) {
      const t = await f.table(), ix = {}; for (const k in cols) ix[k] = t.idx(cols[k][1]);
      const miss = need.filter((k) => ix[k] < 0); if (miss.length) ctx.fail(`${f.name} has no column for ${miss.map((k) => cols[k][0]).join(", ")}.`, miss.map((k) => ({ what: `Column ${cols[k][0]}`, how: cols[k][2] })));
      t.rows.forEach((r) => { const o = {}; for (const k in ix) o[k] = ix[k] < 0 ? "" : r[ix[k]]; if (need.every((k) => S(o[k]) !== "")) out.push(o); });
    }
    return out;
  }
  /* required value: exact text or number, a|b, >=n, <=n, n..m */
  function meets(v, req) {
    v = S(v); req = S(req); const n = TK.num(v); let m;
    if (req.includes("|")) return req.split("|").some((x) => meets(v, x));
    if ((m = /^(>=|<=|>|<)\s*(-?[\d.]+)$/.exec(req))) { const q = Number(m[2]); return Number.isFinite(n) && (m[1] === ">=" ? n >= q : m[1] === "<=" ? n <= q : m[1] === ">" ? n > q : n < q); }
    if ((m = /^(-?[\d.]+)\s*\.\.\s*(-?[\d.]+)$/.exec(req))) return Number.isFinite(n) && n >= Number(m[1]) && n <= Number(m[2]);
    const q = TK.num(req); return Number.isFinite(n) && Number.isFinite(q) ? n === q : v.toLowerCase() === req.toLowerCase();
  }
  async function run(ctx) {
    ctx.step(0, "run"); const F = ctx.files, asof = day(ctx.opts.asof), low = (x) => S(x).toLowerCase();
    const need = []; if (!F.conf.length) need.push({ what: "Settings export", how: "One row per node and setting: node, setting, value." }); if (!F.base.length) need.push({ what: "Secure baseline", how: "Your own list: role (or *), setting, required value, value the node is delivered with." }); if (!F.nodes.length) need.push({ what: "Node list", how: "Node, role and in-service date." });
    if (need.length) ctx.fail("Three files are needed to compare settings with your baseline.", need);
    if (!Number.isFinite(asof)) ctx.fail("The date of the check is not a date.", [{ what: "Date of the check", how: "Write it as 2026-12-01." }]);
    const nodes = await read(ctx, "nodes", { node: ["node", [/^node|^name|element/i], "the node name as in the export"], role: ["role", [/role|type|function|class/i], "what the node does; the baseline is applied by role"], at: ["in_service", [/service|install|commission|date/i], "in-service date"] }, ["node", "role"]);
    const conf = await read(ctx, "conf", { node: ["node", [/^node|element|^name/i], "node name"], set: ["setting", [/setting|parameter|item|key/i], "setting name, spelled as in the baseline"], val: ["value", [/^value|current|actual/i], "value now on the node"], at: ["last_changed", [/chang|date|time/i], ""] }, ["node", "set"]);
    const base = await read(ctx, "base", { role: ["role", [/role|scope|type/i], "a role name, or * for every role"], set: ["setting", [/setting|parameter|item|key/i], "setting name"], req: ["required", [/requir|expect|secure|target/i], "exact value, a|b, >=n, <=n or n..m"], def: ["default_value", [/default|factory|deliver/i], "value the node is delivered with"], w: ["weight", [/weight|sever|risk/i], ""] }, ["set", "req", "def"]);
    const dev = await read(ctx, "dev", { node: ["node", [/^node|role|scope/i], "a node or a role"], set: ["setting", [/setting|parameter|item/i], "setting name"], val: ["approved_value", [/approved.*val|^value/i], "the value that was allowed"], by: ["approved_by", [/by|approver/i], ""], exp: ["expires", [/expir|until|valid/i], "last day of the approval"], why: ["reason", [/reason|note|why/i], ""] }, ["node", "set", "val", "exp"]);
    if (!nodes.length || !conf.length || !base.length) ctx.fail("One of the files holds no usable rows.", [{ what: "Rows", how: `Read: ${nodes.length} nodes, ${conf.length} settings, ${base.length} baseline rows.` }]);
    ctx.step(0, "ok", `${TK.fmt(conf.length)} settings of ${nodes.length} nodes, ${base.length} baseline rows, ${dev.length} deviations`);
    ctx.step(1, "run"); const have = new Map(conf.map((c) => [low(c.node) + "|" + low(c.set), c])), dmap = new Map(); dev.forEach((d) => { d.end = day(d.exp); d.used = 0; const k = low(d.node) + "|" + low(d.set); if (!dmap.has(k)) dmap.set(k, []); dmap.get(k).push(d); });
    const seen = new Set(), known = new Set(nodes.map((n) => low(n.node))), noList = TK.uniq(conf.map((c) => S(c.node)).filter((n) => !known.has(low(n)))), rows = [], N = [];
    nodes.forEach((n) => {
      const id = S(n.node); if (seen.has(low(id))) return; seen.add(low(id)); const at = day(n.at), age = Number.isFinite(at) ? (asof - at) / DAY / 365.25 : NaN, o = { node: id, role: S(n.role), age, cells: [], open: 0, w: 0 }; N.push(o);
      base.forEach((b) => {
        if (S(b.role) && S(b.role) !== "*" && low(b.role) !== low(n.role)) return;
        const c = have.get(low(id) + "|" + low(b.set)), v = c ? S(c.val) : "", w = Number.isFinite(TK.num(b.w)) ? TK.num(b.w) : 1, x = { node: id, role: o.role, age, set: S(b.set), val: v, req: S(b.req), def: S(b.def), w, at: c ? day(c.at) : NaN, st: "ok", d: null };
        const ds = (dmap.get(low(id) + "|" + low(b.set)) || []).concat(dmap.get(low(n.role) + "|" + low(b.set)) || []).filter((d) => c && meets(v, d.val));
        if (!c || v === "") x.st = "silent"; else if (meets(v, b.req)) x.st = "ok";
        else if (ds.length) { x.d = ds.find((d) => d.end >= asof) || ds.slice().sort((p, q) => q.end - p.end)[0]; x.st = x.d.end >= asof ? "approved" : "expired"; x.d.used++; } else x.st = meets(v, b.def) ? "default" : "drift";
        if (OPEN.includes(x.st)) { o.open++; o.w += w; } o.cells.push(x); rows.push(x);
      });
    });
    const cnt = (xs) => { const c = {}; for (const k in ST) c[k] = 0; xs.forEach((x) => c[x.st]++); c.open = OPEN.reduce((s, k) => s + c[k], 0); c.n = xs.length; c.w = TK.sum(xs.filter((x) => OPEN.includes(x.st)).map((x) => x.w)); c.share = xs.length ? c.open / xs.length : NaN; return c; };
    const all = cnt(rows); ctx.step(1, all.open ? "warn" : "ok", `${all.n} checks: ${all.default} at default, ${all.drift} drifted, ${all.expired} on an expired approval`);
    const group = (f) => [...TK.groupBy(rows, f)].map(([k, xs]) => Object.assign({ k }, cnt(xs))), roles = TK.sortBy(group((x) => x.role), (g) => g.k).sort((a, b) => b.share - a.share), sets = TK.sortBy(group((x) => x.set), (g) => g.k).sort((a, b) => b.w - a.w || b.open - a.open);
    const ages = BANDS.map(([t, a, b]) => Object.assign({ k: t }, cnt(rows.filter((x) => x.age >= a && x.age < b)))), idle = dev.filter((d) => !d.used);
    const soon = dev.filter((d) => d.used && d.end >= asof && d.end < asof + 60 * DAY); ctx.step(2, "ok", `${roles.length} roles and ${ages.filter((a) => a.n).length} age bands compared`);
    const fix = rows.filter((x) => OPEN.includes(x.st)).sort((a, b) => b.w - a.w || (a.node < b.node ? -1 : a.node > b.node ? 1 : 0) || (a.set < b.set ? -1 : 1));
    const worst = N.slice().sort((a, b) => b.w - a.w || (a.node < b.node ? -1 : 1))[0];
    return { asof, rows, N, all, roles, sets, ages, idle, soon, fix, worst, noList, dev };
  }
  /* own picture: a wall, one column per node (oldest on the left in each role), one row per setting */
  function wall(res, focus) {
    const sets = res.sets.map((s) => s.k), roles = res.roles.map((r) => r.k), cap = 72, list = []; roles.forEach((r) => list.push(...res.N.filter((n) => n.role === r).sort((a, b) => (b.age || 0) - (a.age || 0) || b.w - a.w)));
    const show = list.length <= cap ? list : roles.flatMap((r) => list.filter((n) => n.role === r).sort((a, b) => b.w - a.w).slice(0, Math.max(1, Math.floor((cap * list.filter((n) => n.role === r).length) / list.length))));
    const w = 960, L = 208, R = 66, gap = 10, cw = (w - L - R - gap * (roles.length - 1)) / show.length, rh = 24, T = 48; let s = "", x = L; const at = new Map();
    roles.forEach((r) => { const ns = show.filter((n) => n.role === r); if (!ns.length) return; const W = ns.length * cw; TK.viz.lines(r, 12, true, Math.max(W + (r === roles[roles.length - 1] ? 46 : gap - 4), 40), 2).forEach((l, i) => { s += `<text x="${x.toFixed(1)}" y="${14 + i * 15}" class="vs" style="fill:var(--ink);font-weight:650">${TK.esc(l)}</text>`; }); s += `<rect x="${x.toFixed(1)}" y="${T - 10}" width="${(W - 1).toFixed(1)}" height="3" fill="var(--navy)"/>`; ns.forEach((n, i) => at.set(n.node, x + i * cw)); x += W + gap; });
    s += `<text x="${w}" y="14" text-anchor="end" class="vs">open</text>`;
    const si = new Map(sets.map((k, i) => [k, i]));
    sets.forEach((k, i) => { const y = T + i * rh; s += `<text x="0" y="${y + 16}" class="vl">${TK.esc(TK.viz.fit(k.replace(/_/g, " "), 13, true, L - 10))}</text><text x="${w}" y="${y + 16}" text-anchor="end" class="vv">${res.sets[i].open}</text>`; });
    show.forEach((n) => { const X = at.get(n.node); n.cells.forEach((c) => { const y = T + si.get(c.set) * rh; s += `<rect data-n="${TK.esc(n.node)}" x="${(X + 0.7).toFixed(1)}" y="${y + 1.5}" width="${Math.max(1, cw - 1.4).toFixed(1)}" height="${rh - 3}" rx="2" fill="${ST[c.st][1]}" style="cursor:pointer"><title>${TK.esc(`${n.node}, ${c.set}: ${ST[c.st][0].toLowerCase()} (${c.val || "no value"}, required ${c.req})`)}</title></rect>`; }); if (n.node === focus) s += `<rect x="${X.toFixed(1)}" y="${T - 2}" width="${cw.toFixed(1)}" height="${sets.length * rh + 4}" rx="3" fill="none" stroke="var(--ink)" stroke-width="2.2"/>`; });
    let y = T + sets.length * rh + 16, lx = 0; Object.values(ST).forEach(([t, c]) => { s += `<rect x="${lx}" y="${y}" width="13" height="13" rx="2.5" fill="${c}"/><text x="${lx + 18}" y="${y + 11}" class="vs">${t}</text>`; lx += TK.viz.tw(t, 12) + 40; });
    return TK.viz.svg(w, y + 20, s);
  }
  function ageBars(res) {
    const w = 960, L = 130, bw = w - L - 150, max = Math.max(0.01, ...res.ages.map((a) => a.share || 0)); let s = "";
    res.ages.forEach((a, i) => { const y = i * 40 + 6; let x = L; s += `<text x="0" y="${y + 18}" class="vl">${a.k}</text>`; if (!a.n) { s += `<text x="${L}" y="${y + 18}" class="vs">no node of this age in the list</text>`; return; }
      OPEN.forEach((k) => { const W = (bw * a[k]) / a.n / max; if (W > 0) s += `<rect x="${x.toFixed(1)}" y="${y}" width="${Math.max(1, W - 1).toFixed(1)}" height="26" fill="${ST[k][1]}"><title>${ST[k][0]}: ${a[k]} of ${a.n}</title></rect>`; if (W > 26) s += `<text x="${(x + W / 2).toFixed(1)}" y="${y + 18}" text-anchor="middle" class="vb">${a[k]}</text>`; x += W; });
      s += `<text x="${(x + 8).toFixed(1)}" y="${y + 18}" class="vs">${TK.pct(a.share)} of ${a.n} checks</text>`; });
    return TK.viz.svg(w, res.ages.length * 40 + 4, s);
  }
  const s1 = (n, a, b) => `${TK.fmt(n)} ${n === 1 ? a : b || a + "s"}`;
  const H = ["node", "role", "setting", "state", "value_now", "required", "delivered_as", "weight", "last_changed", "approval_ended"], line = (x) => [x.node, x.role, x.set, ST[x.st][0], x.val, x.req, x.def, x.w, Number.isFinite(x.at) ? D(x.at) : "", x.st === "expired" ? D(x.d.end) : ""];
  TK.tool({
    code: "CMP-01", name: "Default Drift Scanner", cat: "Compliance and regulation", useTz: false, css: "@media(max-width:700px){.vizbox svg{min-width:880px}}",
    value: "Compares the settings on your nodes with your own secure baseline, and separates what was never changed from the factory value, what moved later, and what runs on an approval that has ended.",
    who: "For security governance, core and transport engineering, and internal audit.",
    intro: "Bring the settings export, your baseline and the node list. Approved deviations are optional: with them, an agreed exception is not reported as a fault until its end date passes.",
    inputs: [
      { id: "conf", name: "Settings export", get: "your configuration store or node export, one row per node and setting", fmt: "CSV or Excel: node, setting, value, last_changed (optional)", accept: ".csv,.xlsx,.txt" },
      { id: "base", name: "Secure baseline", get: "your own hardening standard", fmt: "role (or *), setting, required, default_value, weight. Required may be a value, a|b, >=12, <=15 or 3..6", accept: ".csv,.xlsx" },
      { id: "nodes", name: "Node list", get: "inventory", fmt: "node, role, in_service date", accept: ".csv,.xlsx" },
      { id: "dev", name: "Approved deviations", get: "the exception register", fmt: "node or role, setting, approved_value, approved_by, expires, reason", accept: ".csv,.xlsx", optional: true },
      { id: "asof", name: "Date of the check", get: "you", fmt: "Ages and expiry dates are counted to this day.", field: { value: "2026-12-01", type: "text", sample: true, placeholder: "2026-12-01" } },
    ],
    steps: ["Read the four lists", "Judge every setting", "Compare roles and ages"],
    miss: "A setting the baseline asks for and the export does not show is marked as not in the export. It is never counted as good. Without in-service dates the age picture stays empty.",
    limits: ["It judges against the baseline you load. It holds no vendor list of settings and no opinion on what the right value is.", "A value equal to the factory value is called left at default even when somebody typed it in again: the export cannot show the difference.", "It reads exports only and never connects to a node."],
    sources: [["NIST SP 800-128", "https://csrc.nist.gov/publications/detail/sp/800-128/final", "the idea of a secure baseline, monitored deviations and recorded approvals"]],
    sample, run,
    facts: (r) => ({ checks: r.all.n, at_default: r.all.default, drifted: r.all.drift, expired: r.all.expired, approved: r.all.approved, not_in_export: r.all.silent, worst_role: r.roles[0].k, worst_node: r.worst.node, heaviest_setting: r.sets[0].k, old_share_pct: r.ages[3].share * 100, unused_deviations: r.idle.length, first_fix: r.fix.length ? r.fix[0].node + "/" + r.fix[0].set : "none" }),
    verdict: (r) => (r.all.open ? `<b>${s1(r.all.open, "setting")}</b> of ${TK.fmt(r.all.n)} checked ${r.all.open === 1 ? "does" : "do"} not meet the baseline: ${r.all.default} left at the factory value, ${r.all.drift} drifted and ${r.all.expired} running on an approval that has ended. <b>${r.roles[0].k}</b> is the weakest role with ${TK.pct(r.roles[0].share)} of its checks open; start with <b>${r.worst.node}</b>.` : `${r.all.n === 1 ? "The one check made meets" : `All ${TK.fmt(r.all.n)} checks meet`} the baseline or a valid approval${r.all.silent ? `, but ${s1(r.all.silent, "setting")} could not be judged because the export does not show ${r.all.silent === 1 ? "it" : "them"}` : ""}.`),
    render(res, el) {
      const a = res.all; el.append(TK.ui.tiles([{ k: "Left at default", v: TK.fmt(a.default), d: `${TK.pct(a.default / a.n)} of ${TK.fmt(a.n)} checks`, state: a.default ? "bad" : "good" }, { k: "Drifted later", v: TK.fmt(a.drift), d: "neither factory nor baseline value", state: a.drift ? "warn" : "good" }, { k: "Approval ended", v: TK.fmt(a.expired), d: res.soon.length ? `${res.soon.length} more end within 60 days` : "none ends within 60 days", state: a.expired ? "bad" : "good" }, { k: "Covered by an approval", v: TK.fmt(a.approved), d: `${res.idle.length} approvals are not used`, state: "info" }, { k: "Not in the export", v: TK.fmt(a.silent), d: a.silent ? "ask for a full export" : "every setting was seen", state: a.silent ? "warn" : "good" }]));
      const det = TK.h("div"), box = TK.h("div"), show = (id) => { const n = res.N.find((x) => x.node === id); box.innerHTML = ""; const v = wall(res, id), c = TK.ui.card("The wall: every setting on every node", v, { svg: v, png: "baseline_wall", src: "one column per node, oldest first in each role", note: "Click a column to read that node below." }); c.addEventListener("click", (e) => { const k = e.target && e.target.getAttribute && e.target.getAttribute("data-n"); if (k) show(k); }); box.append(c);
        det.innerHTML = ""; det.append(TK.ui.card(`${n.node}: ${n.role}, ${Number.isFinite(n.age) ? TK.fmt(n.age, 1) + " years in service" : "age not stated"}`, TK.ui.table(["Setting", "State", "Value now", "Required", "Delivered as"], n.cells.slice().sort((p, q) => Object.keys(ST).indexOf(p.st) - Object.keys(ST).indexOf(q.st)).map((c2) => [c2.set, TK.ui.pill(ST[c2.st][0], ST[c2.st][2]), c2.val, c2.req, c2.def])))); };
      show(res.worst.node); el.append(box, det);
      const g = ageBars(res); el.append(TK.ui.card("Open settings by age of the node", g, { svg: g, png: "open_settings_by_age", src: "red left at default, amber drifted, purple approval ended" }));
      el.append(TK.ui.card("By role", TK.ui.table(["Role", "Checks", "At default", "Drifted", "Approval ended", "Approved", "Open share"], res.roles.map((r) => [r.k, r.n, r.default, r.drift, r.expired, r.approved, TK.pct(r.share)]), { num: [6] })));
      el.append(TK.ui.card("What to set first", TK.ui.table(["Node", "Setting", "State", "Now", "Required", "Weight"], res.fix.map((x) => [x.node, x.set, TK.ui.pill(ST[x.st][0], ST[x.st][2]), x.val, x.req, x.w]), { max: 25 })));
      const f = []; res.fix.filter((x) => x.st === "expired").forEach((x) => f.push({ t: `${x.node}: the approval for ${x.set} ended on ${D(x.d.end)}`, x: `Approved by ${S(x.d.by) || "an unnamed person"}${S(x.d.why) ? " for: " + S(x.d.why) : ""}. Renew it in writing or set the baseline value.`, tone: "purple" })); res.idle.forEach((d) => f.push({ t: `The approval for ${S(d.set)} on ${S(d.node)} is not in use`, x: "No node runs the approved value today. Close it, so that nobody can drift back under its cover.", tone: "navy" })); if (res.noList.length) f.push({ t: `${s1(res.noList.length, "node")} in the export ${res.noList.length === 1 ? "is" : "are"} not in the node list`, x: res.noList.slice(0, 12).join(", "), tone: "amber" }); if (f.length) el.append(TK.ui.card("The exception register", TK.ui.findings(f)));
    },
    deliver: [
      { name: "Baseline_fix_list", fmt: ["xlsx", "csv"], desc: "Every open setting with node, value now, required value and weight; the workbook adds the approvals to renew or close.", make: (res, fmt) => { const rows = res.fix.map(line); return fmt === "csv" ? TK.csv.stringify(H, rows) : TK.xlsx.write([{ name: "To set", headers: H, rows }, { name: "All checks", headers: H, rows: res.rows.map(line) }, { name: "Approvals", headers: ["node_or_role", "setting", "approved_value", "approved_by", "expires", "reason", "settings_using_it"], rows: res.dev.map((d) => [S(d.node), S(d.set), S(d.val), S(d.by), D(d.end), S(d.why), d.used]) }]); } },
      { name: "Baseline_report", fmt: ["pdf", "docx"], desc: "The wall, the comparison by role and age and the first 40 settings to change.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Secure baseline check", subtitle: `${res.all.open} of ${res.all.n} settings open on ${D(res.asof)}`, meta: TK.reportMeta(ctx), blocks: [{ h: "Every setting on every node" }, { svg: wall(res), caption: "One column per node, oldest first in each role" }, { h: "By role" }, { table: { headers: ["Role", "Checks", "At default", "Drifted", "Approval ended", "Open share"], rows: res.roles.map((r) => [r.k, r.n, r.default, r.drift, r.expired, TK.pct(r.share)]) } }, { h: "By age" }, { svg: ageBars(res), caption: "Share of checks that are open, by years in service" }, { h: "What to set first" }, { table: { headers: ["Node", "Setting", "State", "Now", "Required"], rows: res.fix.slice(0, 40).map((x) => [x.node, x.set, ST[x.st][0], x.val, x.req]) } }] }, fmt) },
    ],
    tech: ["Before an audit, to see which nodes never went through the hardening step", "After a node swap or a release change, to catch settings that went back to the factory value", "Every quarter, to renew or close the exceptions whose date has passed"],
    seo: "Compare node settings with your secure baseline: values left at factory default, later drift and expired exceptions, by node role and age.",
  });
})();
