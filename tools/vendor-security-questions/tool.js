/* CYB-12 Vendor Security Questions */
(function () {
  const DAY = 864e5;
  /* starter questions, written for this page. applies_when lists setting:values; one match is enough */
  const BANK = `id,area,question,applies_when,weight,red_flag,evidence
G1,Governance,Is one named person answerable for security and heard by your top management?,always,2,no,Name and role
G2,Governance,Do you hold a current outside certificate or audit report that covers this service?,always,2,no,Certificate with its scope and date
G3,Governance,Did your management review the security of this service in the last twelve months?,critical:core+important,1,no,Date and minutes
A1,Access,Does every person use an account of their own to reach our systems?,access:admin+remote,3,yes,Account list without shared names
A2,Access,Is a second factor needed for every remote connection?,access:admin+remote,3,yes,Configuration extract or test in our presence
A3,Access,Do your people reach our nodes only when we open the connection?,access:admin+remote,3,no,Procedure and last three requests
A4,Access,Are administrator sessions on our nodes recorded and can we see the recordings?,access:admin,3,yes,Sample recording
A5,Access,Is an account closed within one working day when somebody leaves your company?,access:admin+remote+onsite,2,no,Leavers of the last quarter with closing dates
A6,Access,Is every connection between our systems signed in on both sides and encrypted?,access:api,3,yes,Interface description
A7,Access,Can a key for the interface be changed within a day?,access:api,2,no,Date of the last change
D1,Data,Can you list which of our data you hold and where each copy is?,data:subscriber+payment+company,3,no,Data list with countries
D2,Data,Is our data encrypted where it is stored and while it travels?,data:subscriber+payment+company,3,yes,Design description
D3,Data,Is subscriber data masked before it is used for tests or support?,data:subscriber,3,yes,Masked sample
D4,Data,Is every look at call and location records tied to a named person and recorded?,data:subscriber,3,no,Access list and log extract
D5,Data,Are payment functions separated so that one person cannot complete a transfer alone?,data:payment,3,yes,Role matrix
D6,Data,Is our data deleted on agreed dates and is that recorded?,data:subscriber+payment+company,2,no,Deletion record
U1,Updates,Do you install security updates on this service within an agreed number of days?,always,2,no,Last three updates with dates
U2,Updates,Do you give us a component list for each software release?,critical:core+important,2,no,List for the present release
U3,Updates,Is each release signed so that we can check where it comes from?,critical:core,3,no,Signature check of one release
U4,Updates,Has the network product been evaluated against 3GPP security assurance requirements or an equal scheme?,critical:core,2,no,Evaluation report
U5,Updates,Is there a public way to report a weakness to you with a promised answer time?,always,1,no,Public contact page
I1,Incidents,Will you tell us about an incident that touches us within a fixed number of hours?,always,3,yes,Contract clause
I2,Incidents,Do you keep logs of this service long enough for an inquiry?,always,2,no,Retention setting
I3,Incidents,Did you rehearse an incident together with a customer in the last two years?,critical:core+important,1,no,Report of the exercise
C1,Continuity,Have you stated how long this service can be down in your worst planned case?,critical:core+important,3,no,Recovery plan with times
C2,Continuity,Have you restored this service from a backup in the last twelve months?,critical:core+important,3,yes,Restore record
C3,Continuity,Can we run without you for a week?,critical:core,2,no,Agreed fallback
H1,Hosting,Have you named the country and the provider where the service runs?,hosting:cloud,2,no,Hosting contract extract
H2,Hosting,Is our part separated from that of your other customers?,hosting:cloud,3,yes,Design description
H3,Hosting,Can you show who changed the settings of the cloud account?,hosting:cloud,2,no,Change log extract
S1,Subcontractors,Have you listed every other company that can touch our data or systems?,subs:yes+unknown,3,yes,Full list
S2,Subcontractors,Do they have the same duties in writing as you?,subs:yes+unknown,2,no,Contract clause
P1,People,Are people checked before they work on our service?,access:admin+onsite;data:subscriber+payment,2,no,Policy and statement
P2,People,Do they get security training every year?,always,1,no,Attendance figures
E1,Leaving,Do we get our data back in an agreed format when the contract ends?,data:subscriber+payment+company;critical:core,2,no,Exit clause
E2,Leaving,Is all access closed within an agreed number of days when the contract ends?,access:admin+remote+api,2,no,Exit checklist`;
  function sample() {
    const a = `id,answer,evidence
G1,yes,Head of security named
G2,partly,Certificate covers another site
G3,yes,Minutes of September
A1,yes,Account list received
A2,no,
A3,yes,Three requests shown
A4,yes,
A5,partly,Two leavers closed late
D1,yes,List with countries
D2,yes,Design description
D3,no,
D4,partly,Access list only
D6,yes,
U1,partly,Two of three on time
U2,yes,List for release 7.2
U3,yes,Signature checked
U4,,
U5,yes,Public page
I1,yes,Clause 14
I2,yes,Twelve months
I3,no,
C1,yes,Plan with times
C2,yes,
C3,no,
S1,partly,Two names missing
S2,yes,Clause 21
P1,yes,Policy
P2,yes,Attendance 96 %
E1,yes,Exit clause
E2,,`;
    return { answers: [{ name: "supplier_answers.csv", data: a }], bank: [{ name: "question_set.csv", data: BANK }] };
  }
  const PT = { access: { admin: 3, remote: 2, api: 2, onsite: 1, none: 0 }, data: { subscriber: 3, payment: 3, company: 1, none: 0 }, critical: { core: 3, important: 2, minor: 0 }, hosting: { cloud: 1, own: 0 }, subs: { yes: 1, unknown: 1, no: 0 } };
  const VAL = { yes: 1, claim: 0.5, partly: 0.5, no: 0 }, SAY = { yes: ["yes, with evidence", "var(--green)", "green"], claim: ["yes, nothing shown", "var(--blue)", "navy"], partly: ["partly", "var(--amber)", "amber"], no: ["no", "var(--red)", "red"], na: ["does not apply", "var(--muted)", "gray"], open: ["no answer", "var(--soft)", "gray"] };
  const day = (s) => { const m = /^(\d{4})-(\d\d?)-(\d\d?)/.exec(String(s).trim()); return m ? Date.UTC(+m[1], m[2] - 1, +m[3]) : NaN; }, plus = (t, k) => { const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth() + k, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return Date.UTC(y, m, Math.min(d.getUTCDate(), last)); }, iso = (t) => TK.fmtTime(t, { dateOnly: true });
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, F = ctx.files, tabs = [], at = day(o.at), mo = [o.m0, o.m1, o.m2, o.m3].map(Math.round); if (!Number.isFinite(at) || mo.some((m) => !(m >= 1))) ctx.fail("The review date or one of the intervals is missing.", [{ what: "Settings", how: "A date such as 2026-11-30 and four intervals of one month or more." }]);
    for (const f of F.bank) tabs.push(await f.table()); const own = tabs.length > 0; if (!own) tabs.push(TK.tableFromText("starter", BANK)); const Q = [], odd = []; let all = 0;
    tabs.forEach((t) => { const ix = { i: t.idx([/^id|number/i]), a: t.idx([/area|domain|topic/i]), q: t.idx([/question|text/i]), w: t.idx([/applies|when|condition/i]), k: t.idx([/weight/i]), r: t.idx([/red|flag|critical/i]), e: t.idx([/evidence|proof/i]) }; if (ix.i < 0 || ix.q < 0) ctx.fail(`${t.name} has no id or question column.`, [{ what: "Question set columns", how: "id, area, question, applies_when (always, or access:admin+remote;data:subscriber), weight, red_flag, evidence." }]); t.rows.forEach((x) => { const g = (k) => (ix[k] < 0 ? "" : String(x[ix[k]] ?? "").trim()); if (!g("i") || !g("q")) return; all++; const when = g("w") || "always", hit = /^always$/i.test(when) ? "every supplier" : when.split(";").map((p) => { const [k, v] = p.split(":").map((z) => z.trim().toLowerCase()); if (!PT[k] || !v) { odd.push(g("i")); return ""; } return v.split("+").includes(o[k]) ? k : ""; }).filter(Boolean).join(" and "); if (hit) Q.push({ id: g("i"), a: g("a") || "General", q: g("q"), w: TK.num(g("k")) > 0 ? TK.num(g("k")) : 1, r: /^y/i.test(g("r")), e: g("e"), hit, st: "open" }); }); });
    if (!Q.length) ctx.fail("No question in the set applies to this supplier.", [{ what: "Question set", how: "Give some questions applies_when = always." }]); ctx.step(0, odd.length ? "warn" : "ok", `${Q.length} of ${all} questions apply${odd.length ? `; condition not understood in ${TK.uniq(odd).join(", ")}` : ""}`);
    const M = new Map(Q.map((q) => [q.id, q])); let extra = 0; const given = F.answers.length > 0; for (const f of F.answers) { const t = await f.table(), a = t.idx([/^id|number/i]), b = t.idx([/answer|reply|response/i]), c = t.idx([/evidence|proof|comment/i]); if (a < 0 || b < 0) ctx.fail(`${f.name} has no id or answer column.`, [{ what: "Answer columns", how: "id, answer (yes, partly, no, not applicable), evidence." }]); t.rows.forEach((x) => { const q = M.get(String(x[a]).trim()), v = String(x[b] ?? "").trim(); if (!q) { extra++; return; } q.ev = c < 0 ? "" : String(x[c] ?? "").trim(); q.st = !v ? "open" : /^(n\/?a|not app)/i.test(v) ? "na" : /^(y|ja|oui)/i.test(v) ? (q.ev ? "yes" : "claim") : /^part/i.test(v) ? "partly" : /^n/i.test(v) ? "no" : "open"; }); }
    const pts = TK.sum(Object.keys(PT).map((k) => PT[k][o[k]] || 0)), tier = pts >= 7 ? 0 : pts >= 4 ? 1 : 2, sc = Q.filter((q) => q.st in VAL), W = TK.sum(sc.map((q) => q.w)), score = W ? TK.sum(sc.map((q) => q.w * VAL[q.st])) / W : NaN, flags = Q.filter((q) => q.r && q.st === "no"), open = Q.filter((q) => q.st === "open"), due = Q.filter((q) => q.st !== "yes" && q.st !== "na").sort((a, b) => (b.r && b.st === "no") - (a.r && a.st === "no") || b.w * (1 - (VAL[b.st] || 0)) - a.w * (1 - (VAL[a.st] || 0)) || (a.id < b.id ? -1 : 1));
    ctx.step(1, "ok", `${pts} of 11 risk points: ${["high", "medium", "low"][tier]} risk`); ctx.step(2, !given ? "warn" : flags.length ? "bad" : open.length ? "warn" : "ok", given ? `${sc.length} answers scored, ${open.length} still open${extra ? `, ${extra} for questions that do not apply` : ""}` : "no answers yet, so this is the question set to send"); const months = flags.length ? Math.min(mo[3], mo[tier]) : mo[tier], next = plus(at, months); ctx.step(3, "ok", `next review on ${iso(next)}`);
    const areas = [...TK.groupBy(Q, (q) => q.a)].map(([a, l]) => { const s = l.filter((q) => q.st in VAL), w = TK.sum(s.map((q) => q.w)); return { a, l, s: w ? TK.sum(s.map((q) => q.w * VAL[q.st])) / w : NaN }; }); return { Q, all, areas, pts, tier, score, flags, open, due, sc, given, at, next, months, name: o.name || "the supplier", what: o.what, o, own, parts: Object.keys(PT).map((k) => [k, PT[k][o[k]] || 0, Math.max(...Object.values(PT[k]))]) };
  }
  const RISK = ["high", "medium", "low"], RC = ["var(--red)", "var(--amber)", "var(--green)"], PN = { access: "Access", data: "Data", critical: "Importance", hosting: "Hosting", subs: "Subcontractors" };
  /* own picture: every question as a tile, by area; a wider tile weighs more, a corner mark shows a red flag */
  function wall(res) {
    const w = 920, L = 128, R = 84, u = 27, g = 5; let y = 74, s = "", x = 0; const pw = (w - 4 * 8) / 11; s += `<text x="0" y="14" class="vl">Risk of this supplier: ${res.pts} of 11 points, ${RISK[res.tier]}</text>`;
    res.parts.forEach(([k, v, m]) => { for (let i = 0; i < m; i++) s += `<rect x="${x + i * pw}" y="22" width="${pw - 2}" height="16" fill="${i < v ? RC[res.tier] : "var(--soft)"}"/>`; s += `<text x="${x}" y="53" class="vs">${m > 1 ? `${PN[k]} ${v}` : k === "subs" ? `Others ${v}` : `${PN[k]} ${v}`}</text>`; x += m * pw + 8; });
    res.areas.forEach((a) => { let cx = L; const y0 = y; a.l.forEach((q) => { const bw = q.w * u + 22; if (cx + bw > w - R) { cx = L; y += 38; } const c = SAY[q.st], lit = q.st !== "open"; s += `<g><title>${TK.esc(`${q.id} ${q.q} Answer: ${c[0]}`)}</title><rect x="${cx}" y="${y}" width="${bw}" height="32" rx="4" fill="${c[1]}"${lit ? "" : ' stroke="var(--muted)" stroke-dasharray="4 3"'}/><text x="${cx + bw / 2}" y="${y + 21}" text-anchor="middle" class="${lit ? "vb" : "vs"}">${TK.esc(TK.viz.fit(q.id, 12, true, bw - 6))}</text>${q.r && q.st === "no" ? `<path d="M${cx + bw - 13},${y}h13v13z" fill="var(--ink)"/>` : ""}</g>`; cx += bw + g; }); s += `<text x="0" y="${y0 + 21}" class="vl">${TK.esc(TK.viz.fit(a.a, 13, true, L - 8))}</text>${Number.isFinite(a.s) ? `<text x="${w}" y="${y0 + 21}" text-anchor="end" class="vv">${TK.pct(a.s, 0)}</text>` : ""}`; y += 44; });
    let lx = 0; Object.entries(SAY).forEach(([k, [t, c]]) => { if (k === "na" && !res.Q.some((q) => q.st === "na")) return; s += `<rect x="${lx}" y="${y + 4}" width="13" height="13" rx="3" fill="${c}"${k === "open" ? ' stroke="var(--muted)" stroke-dasharray="3 2"' : ""}/><text x="${lx + 19}" y="${y + 15}" class="vs">${t}</text>`; lx += TK.viz.tw(t, 12) + 44; }); s += `<path d="M${lx},${y + 4}h13v13z" fill="var(--ink)"/><text x="${lx + 19}" y="${y + 15}" class="vs">red flag</text>`; return TK.viz.svg(w, y + 24, s);
  }
  const S = (n, a, b) => (n === 1 ? a : b), HQ = ["No.", "Area", "Question", "Evidence to ask for", "Weight", "Asked because of"], rowQ = (q) => [q.id, q.a, q.q, q.e, q.w, q.hit];
  const todo = (q) => (q.st === "no" ? (q.r ? "settle before you sign" : "agree a date for the change") : q.st === "claim" ? "ask to see it" : q.st === "partly" ? "ask what is missing and until when" : "ask again"), HD = ["No.", "Question", "Answer", "Evidence to ask for", "Next step"], rowD = (q) => [q.id, q.q, SAY[q.st][0], q.e, todo(q)];
  const next = (r) => `${r.name} is a ${RISK[r.tier]}-risk supplier with ${r.pts} of 11 points.`;
  TK.tool({
    code: "CYB-12", name: "Vendor Security Questions", cat: "Network security", useTz: false,
    value: "Picks the security questions that fit one supplier, scores the answers against the evidence shown, and says what to settle before you sign and when to look again.",
    who: "For purchasing, legal and security people who assess suppliers together.",
    intro: "Describe the service, the access and the data. The matching questions appear at once and can be sent as they are. When the answers come back, load them for the score and the red flags.",
    inputs: [
      { id: "answers", name: "Answers", get: "the supplier, on the question list you sent", fmt: "Optional: id, answer (yes, partly, no, not applicable), evidence", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "bank", name: "Question set", get: "your own standard, if you have one", fmt: "Optional: id, area, question, applies_when, weight, red_flag, evidence. A starter set is built in.", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "name", name: "Supplier", get: "you", fmt: "Written on the documents.", field: { type: "text", value: "Supplier A", sample: true } },
      { id: "what", name: "Service", get: "you", fmt: "What they do for you.", field: { type: "text", value: "Remote support of the charging system", sample: true } },
      { id: "access", name: "Access they get", get: "you", fmt: "The strongest kind.", choice: [["admin", "Administrator on our nodes"], ["remote", "Remote support on request"], ["api", "Link between systems"], ["onsite", "Staff on our sites"], ["none", "No access"]] },
      { id: "data", name: "Data they see", get: "you", fmt: "The most sensitive kind.", choice: [["subscriber", "Subscriber or traffic data"], ["payment", "Payments and mobile money"], ["company", "Internal company data"], ["none", "None of our data"]] },
      { id: "critical", name: "If they fail", get: "you", fmt: "How much depends on them.", choice: [["core", "A main service stops"], ["important", "Work is slowed"], ["minor", "Hardly noticed"]] },
      { id: "hosting", name: "Where it runs", get: "you", fmt: "Place of the service.", choice: [["own", "Our own data centre"], ["cloud", "Their site or a cloud"]] },
      { id: "subs", name: "Subcontractors", get: "you", fmt: "Whether others take part.", choice: [["yes", "Yes"], ["unknown", "Not known"], ["no", "No"]] },
      { id: "at", name: "Date of this review", get: "you", fmt: "Written as 2026-11-30.", field: { type: "text", value: "2026-11-30", sample: true } },
      { id: "m0", name: "Next review, high risk", get: "your policy", fmt: "Time until you look again.", field: { value: 12, sample: true, unit: "months", min: 1, step: 1 } },
      { id: "m1", name: "Next review, medium risk", get: "your policy", fmt: "Time until you look again.", field: { value: 24, sample: true, unit: "months", min: 1, step: 1 } },
      { id: "m2", name: "Next review, low risk", get: "your policy", fmt: "Time until you look again.", field: { value: 36, sample: true, unit: "months", min: 1, step: 1 } },
      { id: "m3", name: "Next review with a red flag", get: "your policy", fmt: "Replaces the others when it is sooner.", field: { value: 3, sample: true, unit: "months", min: 1, step: 1 } },
    ],
    steps: ["Choose the questions", "Rate the risk", "Score the answers", "Set the next date"],
    miss: "Without answers you get the question set to send and no score. An unanswered question is counted as open and stays out of the score.",
    limits: ["The score measures answers, not the supplier. Only the evidence column separates a promise from a fact.", "Risk points and tier limits (7 and more is high, 4 to 6 medium) are a rule of this tool, shown in the picture so that you can disagree.", "It is no legal advice and no certificate."],
    sources: [["NIST SP 800-161 Rev. 1", "https://csrc.nist.gov/pubs/sp/800/161/r1/upd1/final", "assessing suppliers as part of risk management"], ["GSMA FS.13, NESAS overview", "https://www.gsma.com/security/wp-content/uploads/2022/02/FS.13-v2.1.pdf", "the scheme behind the question on evaluated network products"], "The questions are written for this page and are not quoted from a standard."],
    sampleNote: "Supplier A and its answers are invented. The question set is the starter set of this tool.",
    sample, run, facts: (r) => ({ questions: r.Q.length, asked: r.Q.map((q) => q.id).sort().join(" "), points: r.pts, tier: RISK[r.tier], score_pct: r.score * 100, red_flags: r.flags.map((q) => q.id).sort().join(" "), open: r.open.map((q) => q.id).sort().join(" "), promises: r.Q.filter((q) => q.st === "claim").length, next_review: iso(r.next), weakest: r.areas.filter((a) => Number.isFinite(a.s)).sort((a, b) => a.s - b.s || (a.a < b.a ? -1 : 1)).map((a) => a.a)[0] || "none" }),
    verdict: (r) => (r.sc.length ? `${next(r)} Its answers reach <b>${TK.pct(r.score, 0)}</b> of the weight. ${r.flags.length ? `<b>${r.flags.length} red ${S(r.flags.length, "flag", "flags")}</b> (${r.flags.map((q) => q.id).join(", ")}) ${S(r.flags.length, "has", "have")} to be settled before you sign` : "There is no red flag"}${r.open.length ? `, and ${r.open.length} ${S(r.open.length, "question is", "questions are")} still open` : ""}. Look again on <b>${iso(r.next)}</b>.` : `${next(r)} <b>${r.Q.length}</b> of ${r.all} questions apply. Send them, then load the answers for the score.`),
    render(res, el) {
      const cl = res.Q.filter((q) => q.st === "claim").length; el.append(TK.ui.tiles([{ k: "Risk", v: RISK[res.tier], d: `${res.pts} of 11 points`, state: ["bad", "warn", "good"][res.tier] }, { k: "Score", v: res.sc.length ? TK.pct(res.score, 0) : "no answers", d: res.sc.length ? `${res.sc.length} of ${res.Q.length} questions scored` : `${res.Q.length} questions to send`, state: res.sc.length ? (res.score >= 0.8 ? "good" : "warn") : "info" }, { k: "Red flags", v: String(res.flags.length), d: res.flags.length ? res.flags.map((q) => q.id).join(", ") : "none", state: res.flags.length ? "bad" : "good" }, { k: "Promises without proof", v: String(cl), d: "yes, but nothing shown", state: cl ? "warn" : "good" }, { k: "Look again", v: iso(res.next), d: `in ${res.months} ${S(res.months, "month", "months")}`, state: "info" }]));
      const c = wall(res); el.append(TK.ui.card("The answers on one wall", c, { svg: c, png: "supplier_answers", src: "wider tile = more weight" })); if (res.given && res.due.length) el.append(TK.ui.card("What to take up with the supplier", TK.ui.table(HD, res.due.map((q) => { const r = rowD(q); r[2] = TK.ui.pill(r[2], SAY[q.st][2]); return r; }), { max: 25, rowClass: (r) => (r[4] === "settle before you sign" ? "flag" : "") })));
      const box = TK.h("div"), sel = TK.h("select", { "aria-label": "Area", onchange: () => draw() }, [["", `All ${res.Q.length} questions`], ...res.areas.map((a) => [a.a, `${a.a} (${a.l.length})`])].map(([v, t]) => TK.h("option", { value: v }, t))), draw = () => { box.innerHTML = ""; box.append(TK.ui.table(HQ, res.Q.filter((q) => !sel.value || q.a === sel.value).map(rowQ), { max: 60 })); }; el.append(TK.ui.card("Questions for this supplier", TK.h("div", TK.h("div", { style: { margin: "0 0 10px" } }, sel), box), { src: res.own ? "from the question set you see in the files" : "from the built-in starter set" })); draw();
    },
    deliver: [
      { name: "Questions_to_send", fmt: ["xlsx", "docx"], desc: "The chosen questions with empty columns for answer and evidence. The filled workbook can be loaded here again.", make: (res, fmt, ctx) => { const h = ["id", "area", "question", "answer", "evidence", "what_we_would_like_to_see"], r = res.Q.map((q) => [q.id, q.a, q.q, "", "", q.e]); return fmt === "xlsx" ? TK.xlsx.write([{ name: "Questions", headers: h, rows: r }]) : TK.makeDoc({ title: "Security questions", subtitle: `${res.name}: ${res.what}`, meta: TK.reportMeta(ctx, [["Date", iso(res.at)]]), blocks: [{ p: "Please answer yes, partly, no or not applicable, and name the evidence you can show." }].concat(res.areas.flatMap((a) => [{ h: a.a }, { table: { headers: ["No.", "Question", "Evidence we would like to see", "Answer"], rows: a.l.map((q) => [q.id, q.q, q.e, ""]) } }])) }, fmt); } },
      { name: "Supplier_review", fmt: ["pdf", "docx"], desc: "Risk points, score, red flags, open points and the date of the next review, for the contract file.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Supplier security review", subtitle: `${res.name}: ${res.what}`, meta: TK.reportMeta(ctx, [["Date", iso(res.at)], ["Next review", iso(res.next)]]), blocks: [{ kv: [["Risk", `${RISK[res.tier]}, ${res.pts} of 11 points`], ["Score", res.sc.length ? TK.pct(res.score, 0) : "no answers yet"], ["Red flags", res.flags.map((q) => `${q.id} ${q.q}`).join("; ") || "none"]] }, { svg: wall(res), caption: "Every question by area and answer" }, { h: "To take up with the supplier" }, { table: { headers: HD, rows: res.due.map(rowD) } }] }, fmt) },
    ],
    tech: ["Before a support contract that opens a tunnel into the core", "Checking an old supplier whose access has grown over the years", "Giving purchasing one list instead of three departments' forms"],
    seo: "Choose security questions by a supplier's access, data and importance, score the answers with evidence, and get red flags and the date of the next review.",
  });
})();
