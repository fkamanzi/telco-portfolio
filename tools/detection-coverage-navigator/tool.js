/* CYB-03 Detection Coverage Navigator */
(function () {
  const DAY = 864e5, ID = /T\d{4}(?:\.\d{3})?/g;
  const day = (v) => { const s = String(v ?? "").trim(), m = /^(\d{4})-(\d\d?)-(\d\d?)/.exec(s); if (m) return Date.UTC(+m[1], m[2] - 1, +m[3]); const n = Number(s); if (n > 20000 && n < 80000) return Math.floor(n - 25569) * DAY; const t = TK.parseTime(s, { offset: 0 }); return Number.isFinite(t) ? Math.floor(t / DAY) * DAY : NaN; };
  const COL = { covered: "var(--green)", untested: "var(--amber)", blind: "var(--red)" };
  /* sample: names and IDs as published in MITRE ATT&CK Enterprise v20.2; rules, weights and dates are made up */
  const T = `T1190,Exploit Public-Facing Application,Initial Access,9
T1133,External Remote Services,Initial Access,8
T1199,Trusted Relationship,Initial Access,7
T1566,Phishing,Initial Access,6
T1195,Supply Chain Compromise,Initial Access,5
T1059,Command and Scripting Interpreter,Execution,7
T1053,Scheduled Task/Job,Execution,4
T1078,Valid Accounts,Persistence,10
T1098,Account Manipulation,Persistence,8
T1136,Create Account,Persistence,5
T1068,Exploitation for Privilege Escalation,Privilege Escalation,6
T1548,Abuse Elevation Control Mechanism,Privilege Escalation,4
T1070,Indicator Removal,Stealth,6
T1685,Disable or Modify Tools,Defense Impairment,7
T1110,Brute Force,Credential Access,7
T1003,OS Credential Dumping,Credential Access,8
T1040,Network Sniffing,Credential Access,6
T1557,Adversary-in-the-Middle,Credential Access,6
T1046,Network Service Discovery,Discovery,4
T1021,Remote Services,Lateral Movement,9
T1210,Exploitation of Remote Services,Lateral Movement,6
T1213,Data from Information Repositories,Collection,7
T1005,Data from Local System,Collection,4
T1071,Application Layer Protocol,Command and Control,6
T1572,Protocol Tunneling,Command and Control,6
T1048,Exfiltration Over Alternative Protocol,Exfiltration,7
T1567,Exfiltration Over Web Service,Exfiltration,4
T1486,Data Encrypted for Impact,Impact,8
T1490,Inhibit System Recovery,Impact,6
T1498,Network Denial of Service,Impact,8
T1489,Service Stop,Impact,7`.split("\n").map((l) => l.split(","));
  function sample() {
    const r = TK.rng(9303), base = Date.UTC(2026, 10, 30), out = ["rule_id,rule,techniques,status,last_tested,result"]; let k = 0;
    const add = (n, t, st, age, res) => out.push([`R-${String(++k).padStart(3, "0")}`, n, t, st, age === null ? "" : TK.fmtTime(base - age * DAY, { dateOnly: true }), res].join(","));
    const plan = { T1190: 3, T1133: 2, T1566: 2, T1059: 3, T1078: 4, T1136: 2, T1110: 3, T1046: 2, T1021: 2, T1071: 2, T1486: 2, T1498: 3, T1053: 1, T1548: 1, T1070: 1, T1003: 1, T1098: 2, T1489: 1, T1048: 1 }, stale = ["T1021", "T1053", "T1070", "T1489"], fail = ["T1098"], off = ["T1003"];
    T.forEach(([t, n]) => TK.range(plan[t] || 0).forEach((i) => add(`${n} ${["on core nodes", "at the edge", "on management hosts", "in the cloud"][(i + k) % 4]}`, t === "T1110" && i === 0 ? "T1110.003" : t === "T1059" && i === 1 ? "T1059;T1053" : t, off.includes(t) ? "disabled" : r() < 0.1 && i > 0 ? "disabled" : "enabled", stale.includes(t) ? r.int(220, 500) : t === "T1048" ? null : r.int(5, 170), t === "T1048" ? "" : fail.includes(t) ? "fail" : i > 0 && r() < 0.15 ? "fail" : "pass")));
    add("Security agent stopped", "T1562", "enabled", 40, "pass"); add("Log source silent", "T1562;T1070", "enabled", 260, "pass"); add("Rare process on office laptops", "T1105", "enabled", 60, "pass"); add("Old signalling probe rule", "legacy-17", "enabled", 90, "pass");
    const tl = ["id,name,state,replaced_by"].concat(T.map((x) => `${x[0]},${x[1]},current,`), ["T1110.003,Password Spraying,current,", "T1105,Ingress Tool Transfer,current,", "T1562,Impair Defenses,revoked,T1685"]);
    return { rules: [{ name: "detection_rules.csv", data: out.join("\n") }], threats: [{ name: "threat_list.csv", data: ["technique,name,tactic,weight"].concat(T.map((x) => x.join(","))).join("\n") }], known: [{ name: "technique_list_v20_2.csv", data: tl.join("\n") }] };
  }
  async function run(ctx) {
    ctx.step(0, "run"); const F = ctx.files, at = day(ctx.opts.at), max = ctx.opts.age;
    if (!F.rules.length || !F.threats.length) ctx.fail("Both the rule list and the threat list are needed.", [{ what: "Detection rules", how: "rule_id, rule, techniques, status, last_tested, result." }, { what: "Threat list", how: "technique, name, tactic, weight: the techniques that matter to you, with your own weight." }]);
    if (!Number.isFinite(at) || !(max > 0)) ctx.fail("The date of the check and the age of a test are needed.", [{ what: "Settings", how: "A date such as 2026-11-30 and a number of days such as 180." }]);
    const rules = [], threats = new Map(), known = new Map(), bad = [];
    for (const f of F.threats) { const t = await f.table(), a = t.idx([/techn.*id|^techn|^id$/i]), n = t.idx([/name|descr/i]), c = t.idx([/tactic|stage/i]), w = t.idx([/weight|prior|score/i]); if (a < 0 || w < 0) ctx.fail(`${f.name} has no technique or weight column.`, [{ what: "Threat list columns", how: "technique (for example T1078), name, tactic, weight." }]); t.rows.forEach((x) => { const m = String(x[a]).match(ID), v = TK.num(x[w]); if (m && v > 0) threats.set(m[0], { t: m[0], n: n < 0 ? "" : String(x[n]), c: (c < 0 ? "" : String(x[c]).trim()) || "No tactic", w: v, rules: [] }); else bad.push([String(x[a]), "threat list row without a technique ID or a weight"]); }); }
    for (const f of F.rules) {
      const t = await f.table(), ix = { i: t.idx([/rule.?id|^id$/i]), n: t.idx([/^rule$|name|title/i]), t: t.idx([/techn|attack|mitre/i]), s: t.idx([/status|enabled|state/i]), d: t.idx([/test.*date|last.*test|tested/i]), r: t.idx([/result|outcome/i]) };
      if (ix.t < 0) ctx.fail(`${f.name} has no technique column.`, [{ what: "Rule list columns", how: "techniques, with one or more IDs such as T1078;T1110.003." }]);
      t.rows.forEach((x, k) => { const g = (q) => (ix[q] < 0 ? "" : String(x[ix[q]] ?? "").trim()), ids = TK.uniq(g("t").match(ID) || []), o = { id: g("i") || `row ${k + 2}`, n: g("n"), ids, on: !/^(disabled|off|no|false|retired|0)/i.test(g("s")), d: day(g("d")), pass: /^(pass|ok|yes|success|fired|1|true)/i.test(g("r")) }; o.fresh = Number.isFinite(o.d) && at - o.d <= max * DAY && at >= o.d; if (!ids.length) bad.push([o.id, `no valid technique ID in "${g("t")}"`]); rules.push(o); });
    }
    if (!threats.size) ctx.fail("The threat list holds no usable row.", [{ what: "Threat list", how: "Technique IDs such as T1078 with a weight above zero." }]);
    for (const f of F.known || []) { const t = await f.table(), a = t.idx([/^id$|techn/i]), s = t.idx([/state|status|revok/i]), r = t.idx([/replac|new/i]); if (a >= 0) t.rows.forEach((x) => known.set(String(x[a]).trim(), { gone: s >= 0 && /revok|deprec|retired|true/i.test(String(x[s])), to: r < 0 ? "" : String(x[r]).trim() })); }
    ctx.step(0, "ok", `${rules.length} rules and ${threats.size} techniques that matter to you`);
    const retired = [], stray = [];
    rules.forEach((o) => o.ids.forEach((i) => {
      const p = i.slice(0, 5), k = known.get(i); if (known.size && (!k || k.gone)) retired.push([o.id, i, k ? `retired${k.to ? `, replaced by ${k.to}` : ""}` : "not in your technique list"]);
      const hit = threats.get(i) || (i !== p && threats.get(p)); if (hit) { if (!hit.rules.includes(o)) hit.rules.push(o); } else if (!(k && k.gone)) stray.push([o.id, o.n, i]);   // a sub-technique rule counts for its parent, never the other way round
    }));
    ctx.step(1, retired.length || bad.length ? "warn" : "ok", `${bad.length} rows without a valid ID, ${known.size ? `${retired.length} IDs retired or unknown` : "no technique list to check IDs against"}`);
    const list = [...threats.values()]; list.forEach((x) => { const on = x.rules.filter((o) => o.on), ok = on.filter((o) => o.pass && o.fresh); x.on = on.length; x.off = x.rules.length - on.length; x.ok = ok.length; x.state = ok.length ? "covered" : on.length ? "untested" : "blind"; const failed = on.some((o) => !o.pass && o.fresh); x.why = x.state === "covered" ? `${ok.length} ${ok.length === 1 ? "rule" : "rules"} proved` : x.state === "untested" ? (failed ? "the last test failed" : on.every((o) => !Number.isFinite(o.d)) ? "never tested" : `last test older than ${TK.fmt(max)} days`) : x.off ? `${x.off} ${x.off === 1 ? "rule exists but is" : "rules exist but are"} switched off` : "no rule at all"; });
    list.sort((a, b) => b.w - a.w || (a.t < b.t ? -1 : 1)); const W = TK.sum(list.map((x) => x.w)), of = (s) => list.filter((x) => x.state === s), sw = (s) => TK.sum(of(s).map((x) => x.w)) / W;
    ctx.step(2, of("blind").length ? "bad" : "ok", `${of("covered").length} covered, ${of("untested").length} untested, ${of("blind").length} blind`); ctx.step(3, "ok", `${TK.pct(sw("covered"), 0)} of your threat weight is covered by a proved rule`);
    return { rules, list, W, cov: of("covered"), unt: of("untested"), bl: of("blind"), pc: sw("covered"), pu: sw("untested"), pb: sw("blind"), retired, stray, bad, known: known.size, max, at, tactics: TK.uniq([...threats.values()].map((x) => x.c)) };
  }
  /* own picture: one column per tactic, one tile per technique; the taller the tile, the more it matters to you */
  function board(res) {
    const cols = res.tactics.length, per = Math.min(cols, 7), w = 910, gap = 8, cw = (w - gap * (per - 1)) / per, mw = Math.max(...res.list.map((x) => x.w)); let y0 = 0, s = "";
    for (let b = 0; b < cols; b += per) {
      const ts = res.tactics.slice(b, b + per); let low = 0;
      ts.forEach((c, i) => {
        const x = i * (cw + gap), xs = res.list.filter((q) => q.c === c); let y = y0 + 34; TK.viz.lines(c, 12, true, cw - 4, 2).forEach((l, k, a) => { s += `<text x="${x}" y="${y0 + 13 + (2 - a.length) * 7 + k * 14}" class="vl" style="font-size:12px">${TK.esc(l)}</text>`; });
        xs.forEach((q) => { const h = 46 + (30 * q.w) / mw; s += `<g><title>${TK.esc(`${q.t} ${q.n}: ${q.state}, ${q.why}. Weight ${q.w}`)}</title><rect x="${x}" y="${y}" width="${cw}" height="${h.toFixed(1)}" rx="5" fill="${COL[q.state]}"/><text x="${x + 8}" y="${y + 16}" class="vh">${q.t}</text><text x="${x + cw - 8}" y="${y + 16}" text-anchor="end" class="vh">${q.w}</text>${TK.viz.lines(q.n, 12, true, cw - 14, h > 60 ? 3 : 2).map((l, k) => `<text x="${x + 8}" y="${y + 32 + k * 14}" class="vb" style="font-weight:500">${TK.esc(l)}</text>`).join("")}</g>`; y += h + 6; });
        low = Math.max(low, y);
      }); y0 = low + 12;
    }
    [["covered", "a rule fired in a recent test"], ["untested", "a rule is on, nothing proves it"], ["blind", "no rule is on"]].forEach(([k, t], i) => { s += `<rect x="${i * 260}" y="${y0}" width="13" height="13" rx="3" fill="${COL[k]}"/><text x="${i * 260 + 19}" y="${y0 + 11}" class="vs">${k}: ${t}</text>`; });
    return TK.viz.svg(w, y0 + 20, s);
  }
  const TONE = { covered: "green", untested: "amber", blind: "red" }, HD = ["Technique", "Name", "Tactic", "Weight", "State", "Why", "Rules on", "Rules off"], row = (x) => [x.t, x.n, x.c, x.w, x.state, x.why, x.on, x.off], S = (n, a, b) => (n === 1 ? a : b);
  const layer = (res) => JSON.stringify({ name: "Detection coverage", description: `Weighted coverage ${TK.pct(res.pc, 0)}. Score 2: covered, 1: untested, 0: blind.`, domain: "enterprise-attack", versions: { navigator: "4.9.0", layer: "4.5" }, techniques: res.list.map((x) => ({ techniqueID: x.t, score: { covered: 2, untested: 1, blind: 0 }[x.state], color: { covered: "#7bc49a", untested: "#f2c14e", blind: "#e5796d" }[x.state], comment: `${x.state}: ${x.why}. Weight ${x.w}`, enabled: true })), legendItems: [["covered", "#7bc49a"], ["untested", "#f2c14e"], ["blind", "#e5796d"]].map(([label, color]) => ({ label, color })) }, null, 1);
  TK.tool({
    code: "CYB-03", name: "Detection Coverage Navigator", cat: "Network security", useTz: false,
    value: "Compares your detection rules with the attack techniques that matter to you and marks each technique as covered, untested or blind.",
    who: "For the people who write and maintain detections in a security operations centre.",
    intro: "Load the rule list with its MITRE ATT&CK technique IDs and your own threat list with weights. A rule only counts as cover when a recent test proved that it fires.",
    inputs: [
      { id: "rules", name: "Detection rules", get: "log platform or rule repository", fmt: "CSV or Excel: rule_id, rule, techniques (T1078;T1110.003), status, last_tested, result", accept: ".csv,.xlsx,.txt" },
      { id: "threats", name: "Threat list", get: "your threat assessment", fmt: "CSV or Excel: technique, name, tactic, weight (higher matters more)", accept: ".csv,.xlsx,.txt" },
      { id: "known", name: "Technique list", get: "the current ATT&CK release you work with", fmt: "Optional: id, name, state, replaced_by. Finds rules mapped to a retired ID.", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "at", name: "Date of the check", get: "you", fmt: "Test age is counted up to this day.", field: { type: "text", value: "2026-11-30", sample: true } },
      { id: "age", name: "A test counts for", get: "your test policy", fmt: "An older pass no longer proves the rule.", field: { value: 180, sample: true, unit: "days", min: 1, step: 1 } },
    ],
    steps: ["Read rules and threats", "Check the technique IDs", "Judge each technique", "Weigh the result"],
    miss: "Without test dates every technique with a rule is shown as untested. A row without a valid technique ID is listed and does not count.",
    limits: ["Covered means that one enabled rule passed a recent test. It does not mean every variant of the technique is seen.", "A rule for a sub-technique counts for its parent. A rule for the parent does not count for a sub-technique on your list.", "The weights are yours: another threat list gives another percentage."],
    sources: [["MITRE ATT&CK Enterprise", "https://attack.mitre.org/techniques/enterprise/", "technique names, tactics and IDs; the sample follows version 20.2 of October 2026"], ["ATT&CK Navigator layer format 4.5", "https://github.com/mitre-attack/attack-navigator/tree/master/layers", "the layer file you can download"], "MITRE ATT&CK is a registered trademark of The MITRE Corporation, which does not endorse this page."],
    sampleNote: "Rules, dates and weights are made up. Technique names and IDs are the public ones from MITRE ATT&CK.",
    sample, run, facts: (r) => ({ rules: r.rules.length, techniques: r.list.length, covered: r.cov.length, untested: r.unt.map((x) => x.t).sort().join(" "), blind: r.bl.map((x) => x.t).join(" "), weighted_pct: r.pc * 100, blind_pct: r.pb * 100, retired: TK.uniq(r.retired.map((x) => x[0])).sort().join(" "), no_id: r.bad.length }),
    verdict: (r) => `Proved rules cover <b>${TK.pct(r.pc, 0)}</b> of your threat weight: ${r.cov.length} of ${r.list.length} techniques. <b>${r.unt.length}</b> ${S(r.unt.length, "has", "have")} a rule that nothing proves and <b>${r.bl.length}</b> ${S(r.bl.length, "has", "have")} no working rule${r.bl.length ? `, the heaviest being <b>${r.bl[0].t} ${r.bl[0].n}</b>` : ""}.${r.retired.length ? ` ${r.retired.length} rule ${S(r.retired.length, "mapping uses", "mappings use")} an ID that is retired or unknown.` : ""}`,
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Threat weight covered", v: TK.pct(res.pc, 0), d: `${res.cov.length} of ${res.list.length} techniques`, state: res.pc > 0.75 ? "good" : "warn" }, { k: "Untested", v: String(res.unt.length), d: `${TK.pct(res.pu, 0)} of the weight`, state: res.unt.length ? "warn" : "good" }, { k: "Blind", v: String(res.bl.length), d: `${TK.pct(res.pb, 0)} of the weight`, state: res.bl.length ? "bad" : "good" }, { k: "Mappings to repair", v: String(res.retired.length + res.bad.length), d: res.known ? "retired, unknown or no ID" : "no technique list loaded", state: res.retired.length + res.bad.length ? "warn" : "good" }]));
      const c = board(res); el.append(TK.ui.card("Your threat list, by tactic", c, { svg: c, png: "detection_coverage", src: "taller tile = more weight; the figure is the weight" }));
      const gain = [...res.bl, ...res.unt].sort((a, b) => b.w - a.w || (a.t < b.t ? -1 : 1)); let run2 = res.pc;
      el.append(TK.ui.card("What to do next, by weight", gain.length ? TK.ui.table(["Technique", "Name", "State", "Why", "Next step", "Coverage after it"], gain.map((x) => { run2 += x.w / res.W; return [x.t, x.n, TK.ui.pill(x.state, TONE[x.state]), x.why, x.state === "untested" ? "test the rule and record the date" : x.off ? "switch the rule on, then test it" : "write a rule, then test it", TK.pct(run2, 0)]; }), { max: 25 }) : TK.h("p.note", "Every technique on the list has a proved rule.")));
      if (res.retired.length || res.bad.length) el.append(TK.ui.card("Mappings to repair", TK.ui.table(["Rule", "ID", "Finding"], res.retired.concat(res.bad.map((b) => [b[0], "", b[1]])), { max: 25 })));
      if (res.stray.length) el.append(TK.ui.card("Rules for techniques that are not on your threat list", TK.ui.table(["Rule", "Name", "Technique"], res.stray, { max: 15 })));
    },
    deliver: [
      { name: "Coverage_report", fmt: ["pdf", "docx"], desc: "The tile board, the weighted percentage and the work list in order of weight.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Detection coverage report", subtitle: `${TK.pct(res.pc, 0)} of the threat weight is covered by a proved rule`, meta: TK.reportMeta(ctx, [["A test counts for", `${res.max} days`]]), blocks: [{ svg: board(res), caption: "One tile per technique, by tactic" }, { h: "Untested and blind, heaviest first" }, { table: { headers: ["Technique", "Name", "Weight", "State", "Why"], rows: res.list.filter((x) => x.state !== "covered").map((x) => [x.t, x.n, x.w, x.state, x.why]) } }, { h: "Mappings to repair" }, { table: { headers: ["Rule", "ID", "Finding"], rows: res.retired.concat(res.bad.map((b) => [b[0], "", b[1]])).slice(0, 40) } }] }, fmt) },
      { name: "Navigator_layer", fmt: ["json"], desc: "A layer file that opens in MITRE's ATT&CK Navigator, coloured by state.", make: (res) => layer(res) },
      { name: "Coverage_table", fmt: ["xlsx", "csv"], desc: "Every technique with weight, state, reason and rule counts.", make: (res, fmt) => (fmt === "csv" ? TK.csv.stringify(HD, res.list.map(row)) : TK.xlsx.write([{ name: "Techniques", headers: HD, rows: res.list.map(row) }, { name: "Mappings to repair", headers: ["Rule", "ID", "Finding"], rows: res.retired.concat(res.bad.map((b) => [b[0], "", b[1]])) }])) },
    ],
    tech: ["Choosing the next detection to write by threat weight, not by habit", "Finding rules that were never tested after a platform change", "Repairing mappings after a new ATT&CK release"],
    seo: "Map detection rules to MITRE ATT&CK technique IDs and see what is covered, untested or blind, weighted by your own threat list. Navigator layer included.",
  });
})();
