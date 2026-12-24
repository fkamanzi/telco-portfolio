/* AU-03 Change Matcher */
(function () {
  const MIN = 60000, H = 3600000, DAY = 86400000, ft = (t) => TK.fmtTime(t, { noZone: true });
  /* sample: ten days of node command logs against the ticket list; made up for this page, with plain command words */
  function sample() {
    const r = TK.rng(9303), T0 = Date.UTC(2026, 9, 12), iso = (t) => TK.fmtTime(t, { noZone: true, sec: true }) + "Z", nodes = ["CG-1", "CG-2", "GW-1", "GW-2", "HS-1", "MM-1", "MM-2", "RT-01", "RT-02", "RT-03"], users = ["eng-02", "eng-04", "eng-07", "eng-11", "vendor-1"];
    const FAM = [["set route", ["set route 10.4.0.0/16 via 10.0.0.1", "set route 10.8.0.0/16 via 10.0.0.9"]], ["modify profile", ["modify profile data-basic limit 2048", "modify profile data-plus limit 8192"]], ["add peer", ["add peer pgw-a.example", "add peer pcf-b.example"]], ["set timer", ["set timer keepalive 30", "set timer retry 5"]], ["load software", ["load software build 12", "load software activate"]], ["set cell", ["set cell S114-2 power 43", "set cell S120-1 tilt 4"]]];
    const tk = [], log = []; const put = (t, n, u, c) => log.push([t, n, u, c]);
    for (let i = 0; i < 34; i++) {
      const node = nodes[(i * 7 + 3) % 10], f = FAM[(i * 5) % 6], u = users[(i * 3 + 1) % 5], s = T0 + Math.floor(i / 34 * 10) * DAY + (21 + (i % 3)) * H, e = s + (2 + (i % 2)) * H, id = "CH-" + (5120 + i), st = i === 21 ? "rejected" : "approved";
      tk.push([id, node, u, f[0], iso(s), iso(e), st]); if ([6, 17, 29].includes(i)) continue;                      // three tickets were never carried out
      const k = 3 + r.int(0, 7), over = i === 12 ? 95 * MIN : 0, who = i === 25 ? "eng-02" : u;
      put(s + 2 * MIN, node, who, "show status all");
      for (let j = 0; j < k; j++) put(s + over * (j > k / 2 ? 1 : 0) + ((j + 0.5) / k) * (e - s) + (over && j > k / 2 ? 60 * MIN : 0), node, who, i === 8 && j === k - 1 ? "delete peer pcf-old.example" : r.pick(f[1]));
      put(e - 3 * MIN, node, who, "show alarm active");
    }
    [[3, 14, "HS-1", "eng-07", 6], [5, 10.4, "GW-2", "eng-07", 4], [8, 15.2, "CG-1", "vendor-1", 9]].forEach(([d, h, n, u, k]) => { for (let j = 0; j < k; j++) put(T0 + d * DAY + h * H + j * 3 * MIN, n, u, r.pick(r.pick(FAM)[1])); });   // daytime work with no ticket
    for (let i = 0; i < 420; i++) put(T0 + r() * 10 * DAY, r.pick(nodes), r.pick(users), r.pick(["show status all", "show alarm active", "list peers", "display route", "get counters 15min", "ping 10.0.0.1"]));
    log.sort((a, b) => a[0] - b[0]);
    return { logs: [{ name: "node_command_log.csv", data: "time,node,user,command\n" + log.map((x) => [iso(x[0]), x[1], x[2], x[3]].join(",")).join("\n") }], tickets: [{ name: "change_tickets.csv", data: "ticket,node,user,commands,start,end,status\n" + tk.map((x) => x.join(",")).join("\n") }] };
  }
  const nb = (s) => String(s).replace(/-/g, "\u2011");   // short codes stay on one line
  const words = (s) => String(s).split(/[;|\n]+/).map((x) => x.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean), starts = (c, w) => c === w || c.startsWith(w + " ");
  async function run(ctx) {
    ctx.step(0, "run"); const grace = Math.max(0, ctx.opts.grace || 0) * MIN, near = Math.max(0, ctx.opts.near || 0) * H, readW = words(String(ctx.opts.reads).replace(/,/g, ";"));
    if (!ctx.files.logs.length || !ctx.files.tickets.length) ctx.fail("Both the command log and the ticket list are needed.", [{ what: "Command log", how: "One row per command: time, node, user, command." }, { what: "Change tickets", how: "One row per ticket: ticket, node, user, commands, start, end, status." }]);
    const cmds = []; let badT = 0, reads = 0, a0 = Infinity, a1 = -Infinity;
    for (const f of ctx.files.logs) {
      const t = await f.table(), ix = { t: t.idx([/time|date/i]), n: t.idx([/node|element|host|device/i]), u: t.idx([/user|operator|login|who/i]), c: t.idx([/command|action|cmd/i]) }, miss = Object.keys(ix).filter((k) => ix[k] < 0).map((k) => ({ t: "time", n: "node", u: "user", c: "command" })[k]);
      if (miss.length) ctx.fail(`${f.name} lacks: ${miss.join(", ")}.`, [{ what: "Command log columns", how: "time, node, user, command" }]);
      t.rows.forEach((x) => { const at = TK.parseTime(x[ix.t]); if (!Number.isFinite(at)) { badT++; return; } a0 = Math.min(a0, at); a1 = Math.max(a1, at); const c = String(x[ix.c]).trim(), l = c.toLowerCase().replace(/\s+/g, " "); if (readW.some((w) => starts(l, w))) { reads++; return; } cmds.push({ t: at, node: String(x[ix.n]).trim(), user: String(x[ix.u]).trim(), c, l }); });
    }
    if (!cmds.length && !reads) ctx.fail("The command log holds no row with a readable time.", [{ what: "Command log", how: "Times like 2026-10-12 21:04:00, one row per command." }]);
    ctx.step(0, badT ? "warn" : "ok", `${TK.fmt(cmds.length)} changing commands, ${TK.fmt(reads)} that only read${badT ? `, ${badT} rows without a readable time left out` : ""}`);
    const tks = [], refused = [], byNode = new Map(); let badK = 0;
    for (const f of ctx.files.tickets) {
      const t = await f.table(), ix = { id: t.idx([/^(ticket|change|id|ref)/i]), n: t.idx([/node|element|host|device/i]), u: t.idx([/user|engineer|implement|who/i]), c: t.idx([/command|family|action|scope/i]), a: t.idx([/start|from/i]), b: t.idx([/end|until|^to$/i]), s: t.idx([/status|state|approv/i]) }, need = { id: "ticket", n: "node", u: "user", c: "commands", a: "start", b: "end", s: "status" }, miss = Object.keys(ix).filter((k) => ix[k] < 0).map((k) => need[k]);
      if (miss.length) ctx.fail(`${f.name} lacks: ${miss.join(", ")}.`, [{ what: "Ticket columns", how: "ticket, node (several split by ;), user (several split by ;, * for anyone), commands (first words of the allowed commands, split by ;, * for any), start, end, status" }]);
      t.rows.forEach((x) => { const k = { id: String(x[ix.id]).trim(), nodes: words(x[ix.n]), users: words(x[ix.u]), fam: words(x[ix.c]), a: TK.parseTime(x[ix.a]), b: TK.parseTime(x[ix.b]), status: String(x[ix.s]).trim(), hits: 0, other: 0 }; if (!Number.isFinite(k.a) || !Number.isFinite(k.b) || k.b < k.a) { badK++; return; } k.ok = /^(approved|authori[sz]ed|implemented|closed|done|completed?|yes)$/i.test(k.status); tks.push(k); if (!k.ok) refused.push(k); if (k.ok) k.nodes.forEach((n) => { if (!byNode.has(n)) byNode.set(n, []); byNode.get(n).push(k); }); });
    }
    const appr = tks.filter((k) => k.ok); ctx.step(1, badK ? "warn" : "ok", `${appr.length} approved tickets, ${tks.length - appr.length} not approved${badK ? `, ${badK} without a usable window` : ""}`);
    /* for each command the best ticket on its node: right in all four, then window, then person, then command words */
    cmds.forEach((c) => {
      let best = null, rank = 9, dist = Infinity; const list = byNode.get(c.node.toLowerCase()) || [], u = c.user.toLowerCase();
      for (const k of list) {
        const off = c.t < k.a - grace ? k.a - grace - c.t : c.t > k.b + grace ? c.t - k.b - grace : 0; if (off > near) continue;
        const who = k.users.includes("*") || k.users.includes(u), fam = k.fam.includes("*") || k.fam.some((w) => starts(c.l, w)), q = !off && who && fam ? 0 : off && who && fam ? 1 : !off && fam ? 2 : !off && who ? 3 : 9;
        if (q < rank || (q === rank && q < 9 && off < dist)) { rank = q; best = k; dist = off; }
      }
      c.kind = ["matched", "outside the window", "other person", "other command", , , , , , "no ticket"][rank]; c.off = rank === 1 ? dist : 0; c.k = rank < 9 ? best : null; if (rank === 9) c.no = refused.find((k) => k.nodes.includes(c.node.toLowerCase()) && c.t >= k.a - grace && c.t <= k.b + grace); if (rank === 0) best.hits++; else if (rank < 9) best.other++;
    });
    const n = (s) => cmds.reduce((m, c) => m + (c.kind === s), 0), idle = appr.filter((k) => !k.hits && k.b >= a0 && k.a <= a1), unseen = appr.filter((k) => k.b < a0 || k.a > a1).length;
    const cnt = { matched: n("matched"), outside: n("outside the window"), person: n("other person"), command: n("other command"), none: n("no ticket") }, open = cmds.length - cnt.matched;
    ctx.step(2, open ? "bad" : "ok", `${cnt.matched} covered in full, ${open} not`);
    /* one piece of work = same node, user and finding with less than 30 minutes between commands */
    const ses = [], cur = new Map(); TK.sortBy(cmds, (c) => c.t).forEach((c) => { if (c.kind === "matched") return; const key = [c.node, c.user, c.kind].join("|"), s = cur.get(key); if (s && c.t - s.b <= 30 * MIN) { s.b = c.t; s.n++; s.cs.push(c); s.off = Math.max(s.off, c.off); } else { const z = { node: c.node, user: c.user, kind: c.kind, a: c.t, b: c.t, n: 1, off: c.off, k: c.k, cs: [c] }; cur.set(key, z); ses.push(z); } });
    const SEV = { "no ticket": 0, "outside the window": 1, "other person": 2, "other command": 3 }; ses.sort((x, y) => SEV[x.kind] - SEV[y.kind] || y.n - x.n || x.a - y.a);
    ctx.step(3, idle.length ? "warn" : "ok", `${idle.length} approved tickets with nothing done${unseen ? `, ${unseen} outside the days of the log` : ""}`);
    const byUser = Array.from(TK.groupBy(cmds, (c) => c.user), ([u, cs]) => ({ u, n: cs.length, none: cs.filter((c) => c.kind === "no ticket").length, open: cs.filter((c) => c.kind !== "matched").length })).sort((a, b) => b.none - a.none || b.open - a.open || (a.u < b.u ? -1 : 1));
    return { cmds, reads, tks, appr, idle, cnt, open, ses, byUser, a0, a1, grace };
  }
  const COL = { matched: "var(--teal)", "outside the window": "var(--amber)", "other person": "var(--purple)", "other command": "var(--blue)", "no ticket": "var(--red)" }, TONE = { "outside the window": "amber", "other person": "purple", "other command": "navy", "no ticket": "red" };
  /* own picture: one staff line per node; the ticket window is a box, each command is a peg, pegs outside every box stand out */
  function staff(res) {
    const names = TK.uniq(res.cmds.map((c) => c.node).concat(res.appr.filter((k) => k.b >= res.a0 && k.a <= res.a1).flatMap((k) => k.nodes.map((n) => { const c = res.cmds.find((x) => x.node.toLowerCase() === n); return c ? c.node : n.toUpperCase(); }))));
    const open = TK.groupBy(res.cmds.filter((c) => c.kind !== "matched"), (c) => c.node), rows = names.map((n) => ({ n, o: (open.get(n) || []).length })).sort((a, b) => b.o - a.o || (a.n < b.n ? -1 : 1)).slice(0, 16);
    const w = 960, L = 96, R = 14, rh = 42, a = res.a0, b = Math.max(res.a1, a + H), X = (t) => L + ((TK.clamp(t, a, b) - a) / (b - a)) * (w - L - R), H0 = 28 + rows.length * rh; let s = "";
    const dd = Math.max(1, Math.ceil((b - a) / DAY / 11)); for (let t = Math.ceil(a / DAY) * DAY; t <= b; t += dd * DAY) s += `<line x1="${X(t)}" x2="${X(t)}" y1="20" y2="${H0}" stroke="var(--line)"/><text x="${TK.clamp(X(t), L + 16, w - 18)}" y="13" text-anchor="middle" class="vs">${TK.fmtTime(t, { dateOnly: true }).slice(5)}</text>`;
    rows.forEach((r, i) => {
      const y = 28 + i * rh, m = y + rh / 2, low = r.n.toLowerCase();
      s += `<text x="0" y="${m - 1}" class="vl">${TK.esc(TK.viz.fit(r.n, 13, true, L - 10))}</text><text x="0" y="${m + 14}" class="vs"${r.o ? ' fill="var(--red)"' : ""}>${r.o ? r.o + " open" : "all covered"}</text><line x1="${L}" x2="${w - R}" y1="${m}" y2="${m}" stroke="var(--line)" stroke-width="1.5"/>`;
      res.appr.filter((k) => k.nodes.includes(low) && k.b >= a && k.a <= b).forEach((k) => { const x = X(k.a), ww = Math.max(5, X(k.b) - x), idle = !k.hits; s += `<rect x="${x.toFixed(1)}" y="${m - 13}" width="${ww.toFixed(1)}" height="26" rx="3" fill="${idle ? "none" : "var(--teal)"}" ${idle ? 'stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="3 3"' : 'opacity=".28"'}><title>${TK.esc(`${k.id}: ${ft(k.a)} to ${ft(k.b)}, ${k.hits} commands in order`)}</title></rect>`; });
      const seen = new Set(); res.cmds.forEach((c) => { if (c.node !== r.n) return; const x = X(c.t), q = Math.round(x) + c.kind; if (seen.has(q)) return; seen.add(q); const bad = c.kind !== "matched"; s += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${m - (bad ? 16 : 8)}" y2="${m + (bad ? 4 : 8)}" stroke="${COL[c.kind]}" stroke-width="${bad ? 2 : 1.4}"/>` + (bad ? `<circle cx="${x.toFixed(1)}" cy="${m - 16}" r="3.4" fill="${COL[c.kind]}"><title>${TK.esc(`${ft(c.t)} ${c.user}: ${c.c} (${c.kind})`)}</title></circle>` : ""); });
    });
    let x = L; [["ticket window", "box"], ["window, nothing done", "idle"]].concat(Object.keys(COL).map((k) => [k, COL[k]])).forEach(([t, c]) => { s += c === "box" ? `<rect x="${x}" y="${H0 + 12}" width="14" height="12" rx="2" fill="var(--teal)" opacity=".28"/>` : c === "idle" ? `<rect x="${x}" y="${H0 + 12}" width="14" height="12" rx="2" fill="none" stroke="var(--muted)" stroke-dasharray="3 3"/>` : `<circle cx="${x + 7}" cy="${H0 + 18}" r="4.5" fill="${c}"/>`; s += `<text x="${x + 19}" y="${H0 + 22}" class="vs">${t}</text>`; x += TK.viz.tw(t, 12) + 33; });
    return TK.viz.svg(w, H0 + 32, s);
  }
  const pl = (n, a, b) => `${TK.fmt(n)} ${n === 1 ? a : b}`;
  const say = (s) => (s.kind === "no ticket" ? s.cs[0].no ? `${s.cs[0].no.id} covers this time but its status is ${s.cs[0].no.status}` : "no approved ticket for this node near this time" : s.kind === "outside the window" ? `${s.k.id} allows it, but the work ran up to ${TK.fmtDur(s.off)} off its window` : s.kind === "other person" ? `${s.k.id} names ${s.k.users.join(", ")}` : `${s.k.id} allows only: ${s.k.fam.join(", ")}`);
  const SH = ["from_utc", "to_utc", "node", "user", "finding", "commands", "ticket", "why", "first_command"], SR = (s) => [ft(s.a), ft(s.b), s.node, s.user, s.kind, s.n, s.k ? s.k.id : "", say(s), s.cs[0].c];
  TK.tool({
    code: "AU-03", name: "Change Matcher", cat: "Network audit",
    value: "Lays every changing command from the node logs over the approved change tickets and shows what was covered, what ran outside its window, what had no ticket and which tickets were never carried out.",
    who: "For change managers and auditors of network operations.",
    intro: "Load the command log and the ticket list. A command is covered only when node, person, time and the first words of the command all agree with one approved ticket.",
    seo: "Match node command logs with approved change tickets: work with no ticket, outside its window, by another person, and tickets nobody carried out.",
    inputs: [
      { id: "logs", name: "Command log", get: "element manager or access gateway, audit log export", fmt: "CSV or Excel: time, node, user, command", accept: ".csv,.xlsx,.txt" },
      { id: "tickets", name: "Change tickets", get: "service desk export", fmt: "CSV or Excel: ticket, node, user, commands (first words allowed, split by ;), start, end, status. Use * for any user or any command", accept: ".csv,.xlsx,.txt" },
      { id: "grace", name: "Grace around the window", get: "change policy", fmt: "Work this close to the window still counts as inside.", field: { value: 10, unit: "min", min: 0, step: 1, sample: true } },
      { id: "near", name: "Look for a ticket within", get: "you", fmt: "Further from a window than this, the work counts as having no ticket.", field: { value: 12, unit: "h", min: 0, step: "any", sample: true } },
      { id: "reads", name: "Words that only read", get: "you", fmt: "Commands that begin with these change nothing and are skipped.", field: { type: "text", value: "show, display, list, get, ping", sample: true } },
    ],
    steps: ["Read the commands", "Read the tickets", "Match each command", "Look for idle tickets"],
    miss: "Rows without a readable time are left out and counted. If a column is missing the run stops and names it.",
    limits: ["It sees only what the log holds: a command typed on a console that is not logged stays unseen.", "The first words of a command decide its family. It does not judge whether the value that was set is the one the ticket asked for.", "A shared account hides who did the work; the match is then with the account."],
    sources: [["ISO/IEC 27001", "https://www.iso.org/standard/27001", "the control on change management in Annex A"], ["NIST SP 800-53 Rev. 5", "https://csrc.nist.gov/pubs/sp/800/53/r5/final", "CM-3, configuration change control"]],
    sample, run,
    facts: (r) => ({ changing: r.cmds.length, reads: r.reads, matched: r.cnt.matched, outside: r.cnt.outside, person: r.cnt.person, command: r.cnt.command, no_ticket: r.cnt.none, idle_tickets: r.idle.map((k) => k.id).sort().join(" "), top_user: r.byUser.length ? r.byUser[0].u : "", worst_overrun_min: r.cmds.reduce((m, c) => Math.max(m, c.off), 0) / MIN }),
    verdict: (r) => (!r.cmds.length ? `The log holds ${pl(r.reads, "command", "commands")}, and nothing in it changes a node. ` : `<b>${TK.pct(r.cmds.length ? r.cnt.matched / r.cmds.length : NaN, 1)}</b> of ${TK.fmt(r.cmds.length)} changing commands are covered by an approved ticket. `) + (r.cnt.none ? `<b>${pl(r.cnt.none, "command", "commands")}</b> had no ticket at all, the largest share (${r.byUser[0].none}) by ${r.byUser[0].u}. ` : r.cmds.length ? "None ran without a ticket. " : "") + (r.cnt.outside ? `${r.cnt.outside} ran outside the approved window. ` : "") + (r.idle.length ? `${pl(r.idle.length, "approved ticket shows", "approved tickets show")} no work.` : r.appr.length ? "Every approved ticket in these days was carried out." : "The ticket list holds no approved ticket."),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Covered by a ticket", v: TK.pct(res.cmds.length ? res.cnt.matched / res.cmds.length : NaN, 1), d: `${TK.fmt(res.cnt.matched)} of ${TK.fmt(res.cmds.length)} commands`, state: res.open ? "warn" : "good" }, { k: "No ticket", v: TK.fmt(res.cnt.none), d: `${pl(res.ses.filter((s) => s.kind === "no ticket").length, "piece", "pieces")} of work`, state: res.cnt.none ? "bad" : "good" }, { k: "Outside the window", v: TK.fmt(res.cnt.outside), d: `more than ${res.grace / MIN} min off`, state: res.cnt.outside ? "warn" : "good" }, { k: "Other person or command", v: TK.fmt(res.cnt.person + res.cnt.command), d: "inside the window", state: res.cnt.person + res.cnt.command ? "warn" : "good" }, { k: "Tickets with nothing done", v: String(res.idle.length), d: `of ${res.appr.length} approved`, state: res.idle.length ? "warn" : "good" }]));
      const c = staff(res); el.append(TK.ui.card("Windows and commands, node by node", c, { svg: c, png: "change_windows", src: "times in UTC · nodes with open work first" }));
      const box = TK.h("div"), show = (s) => { box.innerHTML = ""; if (s) box.append(TK.ui.card(`${s.node}, ${s.user}, ${ft(s.a)}`, TK.ui.table(["Time (UTC)", "Command", "Finding"], s.cs.map((q) => [TK.fmtTime(q.t, { noZone: true, sec: true }), q.c, TK.ui.pill(q.kind, TONE[q.kind])]), { max: 25 }))); };
      const sel = TK.h("select", { id: "au03s", onchange: (e) => show(res.ses[Number(e.target.value)]) }, res.ses.slice(0, 200).map((s, i) => TK.h("option", { value: i }, `${s.kind} · ${s.node} · ${s.user} · ${ft(s.a)} · ${s.n}`)));
      el.append(TK.ui.card("Work that is not covered, by piece of work", res.ses.length ? TK.ui.table(["From (UTC)", "Node", "User", "Finding", "Commands", "Why"], res.ses.map((s) => [ft(s.a), nb(s.node), nb(s.user), TK.ui.pill(s.kind, TONE[s.kind]), s.n, say(s)]), { max: 25 }) : TK.h("p", "Every command is covered."), { note: "Commands by one user on one node, less than 30 minutes apart, count as one piece of work." }));
      if (res.ses.length) { el.append(TK.h("div.set", TK.h("label", { for: "au03s" }, "Read the commands of one piece of work"), sel), box); show(res.ses[0]); }
      if (res.idle.length) el.append(TK.ui.card("Approved tickets with nothing done", TK.ui.table(["Ticket", "Node", "User", "Allowed commands", "Window (UTC)", "Seen instead"], res.idle.map((k) => [k.id, nb(k.nodes.join(", ").toUpperCase()), nb(k.users.join(", ")), k.fam.join(", "), `${ft(k.a)} to ${ft(k.b).slice(11)}`, k.other ? `${k.other} commands that do not fit the ticket` : "no work at all"]), { max: 25 }), { note: "Ask whether the change was cancelled, or done on a node whose log is not here." }));
      el.append(TK.ui.card("By user", TK.ui.table(["User", "Changing commands", "Not covered", "No ticket"], res.byUser.map((u) => [u.u, u.n, u.open, u.none]), { max: 15 })));
    },
    deliver: [
      { name: "Change_match_report", fmt: ["pdf", "docx"], desc: "The finding, the picture of windows and commands, open work and idle tickets.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Change match report", subtitle: `${res.open} of ${res.cmds.length} changing commands are not covered by a ticket`, meta: TK.reportMeta(ctx), blocks: [{ svg: staff(res), caption: "Windows and commands, node by node" }, { h: "Work that is not covered" }, { table: { headers: ["From (UTC)", "Node", "User", "Finding", "Commands", "Why"], rows: res.ses.slice(0, 40).map((s) => [ft(s.a), s.node, s.user, s.kind, s.n, say(s)]) } }, { h: "Approved tickets with nothing done" }, res.idle.length ? { table: { headers: ["Ticket", "Node", "Window (UTC)"], rows: res.idle.map((k) => [k.id, k.nodes.join(", ").toUpperCase(), `${ft(k.a)} to ${ft(k.b)}`]) } } : { p: "None." }] }, fmt) },
      { name: "Commands_and_tickets", fmt: ["xlsx"], desc: "Each changing command with its ticket and finding, the open work, and the ticket list with counts.", make: (res) => TK.xlsx.write([{ name: "Open work", headers: SH, rows: res.ses.map(SR) }, { name: "Commands", headers: ["time_utc", "node", "user", "command", "finding", "ticket", "minutes_off_window"], rows: res.cmds.map((c) => [TK.fmtTime(c.t, { noZone: true, sec: true }), c.node, c.user, c.c, c.kind, c.k ? c.k.id : "", c.off / MIN]) }, { name: "Tickets", headers: ["ticket", "node", "user", "commands", "status", "commands_covered", "commands_that_do_not_fit"], rows: res.tks.map((k) => [k.id, k.nodes.join("; "), k.users.join("; "), k.fam.join("; "), k.status, k.hits, k.other]) }]) },
      { name: "Questions_for_owners", fmt: ["csv"], desc: "One line per piece of open work, to send to the person who did it.", make: (res) => TK.csv.stringify(SH, res.ses.map(SR)) },
    ],
    tech: ["Weekly check that no change went in without approval", "First hour of an incident: which commands ran on this node, and under which ticket", "Clean up the ticket list before a certification audit"],
  });
})();
