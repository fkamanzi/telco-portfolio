
/* VOICE-02 Launch Gate */
(function () {
  const HOUR = 3600000, DAY = 86400000;
  const ST = { pass: { l: "PASS", c: "var(--green)", p: "green" }, check: { l: "CHECK", c: "var(--amber)", p: "amber" }, fail: { l: "FAIL", c: "var(--red)", p: "red" }, none: { l: "NO EVIDENCE", c: "var(--red)", p: "red" } };
  const plural = (n, w) => `${TK.fmt(n)} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : w + "s"}`;

  /* ---------- sample: a VoNR launch gate for cluster 4 with its agreed criteria, a test-call log, configuration and PM exports, charging records, an LI test record and the emergency-call trace; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(802), G = TK.gen, t0 = Date.UTC(2026, 9, 6, 8, 0, 0), iso = (t) => new Date(Math.round(t / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const phones = [["Phone A", "00100112"], ["Phone A", "00100112"], ["Phone B", "00100207"], ["Phone B", "00100207"], ["Phone C", "00100305"], ["Phone C", "00100305"], ["Phone D", "00100409"], ["Phone D", "00100409"]].map(([m, tac], i) => ({ m, tac, msisdn: `+1555010${String(201 + i).padStart(4, "0")}`, imei: `${tac}${String(400000 + i * 7919).slice(0, 6)}${i % 10}` }));
    const calls = ["time_utc,phone_model,msisdn,imei,call_type,origin_rat,direction,result,cause,setup_ms,trace_file"]; let t = t0;
    const add = (ph, type, rat, dir, ok, cause, ms, trace) => { t += (380 + rnd() * 520) * 1000; if (new Date(t).getUTCHours() >= 17) t += 15 * HOUR; calls.push(`${iso(t)},${ph.m},${ph.msisdn},${ph.imei},${type},${rat},${dir},${ok ? "success" : "failed"},${cause || ""},${ms ? Math.round(ms) : ""},${trace || ""}`); return t; };
    const cdr = ["record_time_utc,served_msisdn,call_type,duration_s,record_type"];
    phones.forEach((ph) => add(ph, "IMS registration", "NR", "", true, "", 0, ""));
    for (let i = 0; i < 160; i++) { const ph = phones[i % 8], ok = !(i === 37 || i === 121); const tt = add(ph, "VoNR", "NR", i % 2 ? "MT" : "MO", ok, ok ? "" : i === 37 ? "SIP 408" : "SIP 480", ok ? 820 + rnd() * 600 : 0, ""); if (ok) cdr.push(`${iso(tt + 30000)},${ph.msisdn},VoNR,${Math.round(20 + rnd() * 90)},normal`); }
    for (let i = 0; i < 40; i++) { const ph = phones[i % 8], ok = i !== 22; const tt = add(ph, "EPS fallback", "NR", i % 2 ? "MT" : "MO", ok, ok ? "" : "SIP 487", ok ? 2400 + rnd() * 900 : 0, ""); if (ok) cdr.push(`${iso(tt + 30000)},${ph.msisdn},VoLTE,${Math.round(20 + rnd() * 90)},normal`); }
    for (let i = 0; i < 20; i++) { const ph = phones[i % 8]; const tt = add(ph, "Handover during call", "NR", "MO", true, "", 900 + rnd() * 400, ""); cdr.push(`${iso(tt + 60000)},${ph.msisdn},VoNR,${Math.round(60 + rnd() * 90)},normal`); }
    let te = NaN; for (let i = 0; i < 6; i++) { const tt = add(phones[(i * 3) % 8], "Emergency", "NR", "MO", false, "SIP 503", 0, "emergency_from_nr.pcap"); if (!i) te = tt; }
    for (let i = 0; i < 4; i++) { const ph = phones[(i * 5) % 8]; const tt = add(ph, "Emergency", "LTE", "MO", true, "", 1900 + rnd() * 500, ""); cdr.push(`${iso(tt + 45000)},${ph.msisdn},emergency,${Math.round(30 + rnd() * 30)},normal`); }
    // the emergency attempt from NR, as the IMS probe saw it
    const pk = [], UE = "10.45.0.17", PC = "10.80.1.20";
    const inv = G.sip(["INVITE urn:service:sos SIP/2.0", `Via: SIP/2.0/UDP ${UE}:5060;branch=z9hG4bK-e1`, `From: <sip:${phones[0].msisdn}@ims.mnc001.mcc001.3gppnetwork.org>;tag=e1`, "To: <urn:service:sos>", "Call-ID: em-7a21@10.45.0.17", "CSeq: 1 INVITE", "P-Access-Network-Info: 3GPP-NR-FDD; nrcgi=001010000041A01", "Contact: <sip:10.45.0.17:5060>"]);
    pk.push(G.frame(te, UE, PC, G.udp(5060, 5060, inv), 17));
    pk.push(G.frame(te + 18, PC, UE, G.udp(5060, 5060, G.sip(["SIP/2.0 100 Trying", `Via: SIP/2.0/UDP ${UE}:5060;branch=z9hG4bK-e1`, `From: <sip:${phones[0].msisdn}@ims.mnc001.mcc001.3gppnetwork.org>;tag=e1`, "To: <urn:service:sos>", "Call-ID: em-7a21@10.45.0.17", "CSeq: 1 INVITE"])), 17));
    pk.push(G.frame(te + 121, PC, UE, G.udp(5060, 5060, G.sip(["SIP/2.0 503 Service Unavailable", `Via: SIP/2.0/UDP ${UE}:5060;branch=z9hG4bK-e1`, `From: <sip:${phones[0].msisdn}@ims.mnc001.mcc001.3gppnetwork.org>;tag=e1`, "To: <urn:service:sos>;tag=p9", "Call-ID: em-7a21@10.45.0.17", "CSeq: 1 INVITE"])), 17));
    // configuration and PM exports
    const cm = ["node,object,parameter,value"];
    for (let i = 1; i <= 12; i++) { const n = `GNB-41${String(i).padStart(2, "0")}`; cm.push(`${n},voice,vonr_enabled,on`, `${n},qos,voice_dscp,46`); }
    ["AGG-41", "AGG-42"].forEach((n) => cm.push(`${n},class-map voice,voice_class_dscp,46`)); cm.push("SBC-1,media,voice_dscp,46", "SBC-1,media,codecs_offered,AMR-WB;EVS");
    const pm = ["date,node,ims_reg_att,ims_reg_succ,vonr_setup_att,vonr_setup_succ"];
    for (let d = -7; d <= 3; d++) { if (d === -3 || d === -2 || d === -1) continue; const dt = new Date(t0 + d * DAY).toISOString().slice(0, 10); ["IMS-CORE"].forEach((n) => { const ra = Math.round(52000 + rnd() * 4000), va = Math.round(d >= 0 ? 1800 + rnd() * 300 : 1500 + rnd() * 200); pm.push(`${dt},${n},${ra},${Math.round(ra * (0.9968 + rnd() * 0.0012))},${va},${Math.round(va * (0.9905 + rnd() * 0.004))}`); }); }
    const li = "test_id,target_msisdn,test,result,date_utc,performed_by\nLI-T1,+15550100299,provisioning and delivery test,PASS,2026-10-08,authorised LI team";
    const crit = TK.xlsx.write([{ name: "Gate lines", headers: ["segment", "line", "check", "rule", "owner"], rows: [
      ["Phones and SIM profiles", "L1", "Every test phone registers on IMS over 5G SA", "calls: type=IMS registration; rate>=100", "Device team"],
      ["Phones and SIM profiles", "L2", "Every test phone model calls on VoNR", "calls: type=VoNR; each=phone_model; rate>=95", "Device team"],
      ["Radio and mobility", "L3", "VoNR call setup on the cluster", "calls: type=VoNR; rate>=98", "RAN team"],
      ["Radio and mobility", "L4", "EPS fallback calls complete", "calls: type=EPS fallback; rate>=97", "RAN team"],
      ["Radio and mobility", "L5", "Calls kept through handover", "calls: type=Handover during call; rate>=98", "RAN team"],
      ["Radio and mobility", "L6", "VoNR switched on in every cluster 4 gNB", "config: parameter=vonr_enabled; value=on", "RAN team"],
      ["Transport QoS marking", "L7", "Voice marked EF end to end", "config: parameter=voice_dscp|voice_class_dscp; value=46", "Transport team"],
      ["Core and IMS call tests", "L8", "IMS registration success, trial window", "kpi: formula=100*ims_reg_succ/ims_reg_att; min=99.5; drop<=0.3", "Core and IMS team"],
      ["Core and IMS call tests", "L9", "VoNR setup success, trial window", "kpi: formula=100*vonr_setup_succ/vonr_setup_att; min=99; drop<=0.5", "Core and IMS team"],
      ["Charging and lawful intercept", "L10", "A charging record for every completed test call", "cdr: rate>=100", "Charging team"],
      ["Charging and lawful intercept", "L11", "LI provisioning and delivery verified", "li: result=PASS", "Authorised LI team"],
      ["Emergency calls", "L12", "Emergency calls from 5G set up", "calls: type=Emergency; rat=NR; rate>=100", "Core and IMS team"],
      ["Emergency calls", "L13", "Emergency calls from LTE set up", "calls: type=Emergency; rat=LTE; rate>=100", "Core and IMS team"],
    ] }, { name: "Scope", headers: ["item", "value"], rows: [["service", "VoNR"], ["scope", "Cluster 4"], ["trial window", "2026-10-06 to 2026-10-09"], ["baseline window", "2026-09-29 to 2026-10-02"]] }], { title: "Agreed launch criteria, cluster 4 (illustrative)" });
    return {
      crit: [{ name: "launch_criteria_cluster4.xlsx", data: crit }],
      calls: [{ name: "test_calls_cluster4.csv", data: calls.join("\r\n") }],
      cfg: [{ name: "cm_export_cluster4.csv", data: cm.join("\r\n") }],
      kpi: [{ name: "pm_ims_vonr_daily.csv", data: pm.join("\r\n") }],
      special: [{ name: "charging_records_test_calls.csv", data: cdr.join("\r\n") }, { name: "li_test_record.csv", data: li }, { name: "emergency_from_nr.pcap", data: TK.pcap.write(pk, 1) }],
    };
  }

  /* ---------- readers ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  const g = (r, i) => (i >= 0 ? String(r[i] === undefined || r[i] === null ? "" : r[i]).trim() : "");
  const maskTable = (tb) => { const ids = tb.headers.map((h, i) => (TK.mask.idColumn(h) ? i : -1)).filter((i) => i >= 0); tb.rows.forEach((r) => ids.forEach((i) => { const ty = TK.mask.typeOf(tb.headers[i]); if (ty === "imei") r.tac = TK.mask.tacOf(r[i]); r[i] = TK.mask.value(r[i], ty); })); return ids.length; };
  const parseRule = (s) => { const m = /^\s*(calls|config|kpi|cdr|li|trace)\s*:\s*(.*)$/i.exec(s || ""); if (!m) return null; const kv = {}; m[2].split(";").map((x) => x.trim()).filter(Boolean).forEach((x) => { const k = /^([a-z_]+)\s*(>=|<=|=)\s*(.+)$/i.exec(x); if (k) kv[k[1].toLowerCase()] = { op: k[2], v: k[3].trim() }; }); return { kind: m[1].toLowerCase(), kv }; };

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files; ctx.step(0, "run");
    // the agreed criteria
    const lines = [], scope = {};
    for (const f of F.crit || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re), c = { s: I([/^(segment|area|domain)$/i]), id: I([/^(line|id|ref)$/i]), ck: I([/^(check|line[ _]?text|description|criterion)$/i]), r: I([/^(rule|test|evidence[ _]?rule)$/i]), o: I([/^(owner|signs?[ _]?off|team)$/i]) }; if (c.s >= 0 && c.r >= 0) tb.rows.forEach((r) => { if (!g(r, c.r)) return; lines.push({ seg: g(r, c.s), id: g(r, c.id) || `L${lines.length + 1}`, check: g(r, c.ck) || g(r, c.r), ruleText: g(r, c.r), rule: parseRule(g(r, c.r)), owner: g(r, c.o) || "segment owner" }); }); else { const ki = I([/^(item|key|name)$/i]), vi = I([/^(value)$/i]); if (ki >= 0 && vi >= 0) tb.rows.forEach((r) => (scope[g(r, ki).toLowerCase()] = g(r, vi))); } }
    if (!lines.length) ctx.fail("The agreed launch criteria are needed: each line is scored against them, never against a default.", [{ what: "Agreed voice profile and gate lines", how: "Spreadsheet: segment, line, check, rule, owner, as signed off by your engineering team." }]);
    // evidence files, classified by their columns
    const EV = { calls: [], cfg: [], kpi: null, cdr: [], li: [], traces: [] }, files = [];
    for (const f of F.calls || []) { const tb = await f.table(); maskTable(tb); const I = (re) => tb.idx(re), c = { t: I([/^(time|time[ _]?utc|timestamp|start[ _]?time)$/i, /time/i]), ph: I([/^(phone|phone[ _]?model|model|device|handset)$/i, /model|phone/i]), ty: I([/^(call[ _]?type|test[ _]?type|service|type)$/i, /type/i]), rat: I([/^(origin[ _]?rat|rat|access|technology)$/i]), res: I([/^(result|status|outcome)$/i]), ca: I([/^(cause|failure[ _]?cause|reason)$/i]), ms: I([/^(setup[ _]?(ms|time)|setup)$/i]), tr: I([/^(trace|trace[ _]?file|log[ _]?file)$/i]), id: I([/^(msisdn|subscriber|number)$/i]) }; files.push({ f: f.name, kind: "test calls", n: tb.rows.length }); tb.rows.forEach((r) => EV.calls.push({ tac: r.tac || "", t: TK.parseTime(g(r, c.t)), phone: g(r, c.ph), type: g(r, c.ty), rat: g(r, c.rat).toUpperCase(), ok: /succ|pass|ok|complete/i.test(g(r, c.res)), cause: g(r, c.ca), ms: TK.num(r[c.ms]), trace: g(r, c.tr), id: g(r, c.id), src: f.name })); }
    for (const f of F.cfg || []) { const tb = await f.table(), I = (re) => tb.idx(re), c = { n: I([/^(node|ne|element|managed[ _]?element)$/i, /node/i]), o: I([/^(object|mo|class)$/i]), p: I([/^(parameter|attribute|param|name)$/i]), v: I([/^(value|setting|current)$/i]) }; if (c.p < 0 || c.v < 0) continue; files.push({ f: f.name, kind: "configuration", n: tb.rows.length }); tb.rows.forEach((r) => EV.cfg.push({ node: g(r, c.n), obj: g(r, c.o), p: g(r, c.p), v: g(r, c.v), src: f.name })); }
    if ((F.kpi || []).length) { EV.kpi = await TK.kpi.load(ctx, F.kpi); files.push(...F.kpi.map((f) => ({ f: f.name, kind: "PM", n: EV.kpi.rows.length }))); }
    for (const f of F.special || []) {
      if (/\.(pcap|pcapng|cap)$/i.test(f.name)) { try { const cap = f.pcap(), dec = TK.pcap.decode(cap); dec.msgs.sort((x, y) => x.t - y.t); TK.flow.pair(dec.msgs, 3000); EV.traces.push({ f, cap, msgs: dec.msgs }); files.push({ f: f.name, kind: "trace", n: cap.packets.length }); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); } continue; }
      const tb = await f.table(); maskTable(tb); const I = (re) => tb.idx(re);
      if (I([/^(record[ _]?type|duration|duration[ _]?s|charging)/i]) >= 0 || /cdr|charg/i.test(f.name)) { const c = { t: I([/time/i]), id: I([/msisdn|subscriber|served/i]), ty: I([/type/i]) }; files.push({ f: f.name, kind: "charging records", n: tb.rows.length }); tb.rows.forEach((r) => EV.cdr.push({ t: TK.parseTime(g(r, c.t)), id: g(r, c.id), type: g(r, c.ty) })); continue; }
      if (I([/^(target|warrant|li)/i]) >= 0 || /\bli\b|intercept/i.test(f.name)) { const c = { te: I([/^(test)$/i, /test/i]), r: I([/^(result|status)$/i]), d: I([/date|time/i]), by: I([/performed|team|by/i]) }; files.push({ f: f.name, kind: "lawful intercept test", n: tb.rows.length }); tb.rows.forEach((r) => EV.li.push({ test: g(r, c.te), result: g(r, c.r), date: g(r, c.d), by: g(r, c.by) })); continue; }
      ctx.log(`${f.name}: not recognised as charging records, an LI test record or a trace`, "w");
    }
    ctx.step(0, "ok", `${plural(lines.length, "gate line")} in ${TK.uniq(lines.map((l) => l.seg)).length} segments${scope.scope ? ` for ${scope.scope}` : ""}; evidence: ${files.map((x) => `${x.f} (${x.kind})`).join(", ") || "none"}`);
    // step 1: each line mapped to its evidence
    ctx.step(1, "run");
    const need = { calls: () => EV.calls.length, config: () => EV.cfg.length, kpi: () => EV.kpi && EV.kpi.rows.length, cdr: () => EV.cdr.length && EV.calls.length, li: () => EV.li.length, trace: () => EV.traces.length };
    lines.forEach((l) => { l.has = !!(l.rule && need[l.rule.kind] && need[l.rule.kind]()); });
    ctx.step(1, lines.some((l) => !l.has) ? "warn" : "ok", `${lines.filter((l) => l.has).length} of ${lines.length} lines have their evidence${lines.some((l) => !l.has) ? `; no evidence for ${lines.filter((l) => !l.has).map((l) => l.id).join(", ")}: they stay red` : ""}`);
    // step 2: time to UTC
    const tz = EV.calls.length ? (EV.calls.every((c) => Number.isFinite(c.t)) ? "test calls in UTC" : "some test calls without a readable time") : "no test calls";
    const win = EV.calls.filter((c) => Number.isFinite(c.t)), wFrom = win.length ? Math.min(...win.map((c) => c.t)) : NaN, wTo = win.length ? Math.max(...win.map((c) => c.t)) : NaN;
    ctx.step(2, "ok", `${tz}${win.length ? `, ${TK.fmtTime(wFrom)} to ${TK.fmtTime(wTo)}` : ""}; PM ${EV.kpi ? `${TK.fmt((EV.kpi.to - EV.kpi.from) / DAY + 1, 0)} days` : "none"}; traces ${EV.traces.map((x) => `${x.f.name} ${TK.fmtTime(x.cap.packets[0] ? x.cap.packets[0].t : NaN)}`).join(", ") || "none"}`);
    // step 3: masking verified
    ctx.step(3, "ok", `${TK.fmt(TK.mask.count)} identities masked on arrival (${Object.entries(TK.mask.byType).map(([k, v]) => `${k} ${v}`).join(", ") || "none found"}); test calls and charging records matched on the masked tokens`);
    // step 4: checked against the profile
    ctx.step(4, "run");
    const pct = (a, b) => (b ? (100 * a) / b : NaN);
    lines.forEach((l) => {
      if (!l.rule) { l.st = "none"; l.why = `rule "${l.ruleText}" could not be read`; l.ev = []; return; }
      if (!l.has) { l.st = "none"; l.why = `no ${l.rule.kind === "calls" ? "test-call log" : l.rule.kind === "config" ? "configuration export" : l.rule.kind === "kpi" ? "PM export" : l.rule.kind === "cdr" ? "charging records" : l.rule.kind === "li" ? "LI test record" : "trace"} in the files`; l.ev = []; return; }
      const kv = l.rule.kv, num = (k) => (kv[k] ? TK.num(kv[k].v) : NaN);
      if (l.rule.kind === "calls") {
        const sel = EV.calls.filter((c) => (!kv.type || c.type.toLowerCase() === kv.type.v.toLowerCase()) && (!kv.rat || c.rat === kv.rat.v.toUpperCase()));
        const ok = sel.filter((c) => c.ok).length, r = pct(ok, sel.length), need = num("rate");
        l.n = sel.length; l.val = r; l.ev = [sel[0] ? sel[0].src : ""].concat(TK.uniq(sel.filter((c) => !c.ok && c.trace).map((c) => c.trace)));
        if (!sel.length) { l.st = "none"; l.why = `no ${kv.type ? kv.type.v : ""} test call${kv.rat ? ` from ${kv.rat.v}` : ""} in the log`; return; }
        if (kv.each) { const by = TK.groupBy(sel, (c) => c.phone), bad = Array.from(by).filter(([, cs]) => pct(cs.filter((c) => c.ok).length, cs.length) < need); l.st = bad.length ? "fail" : "pass"; l.why = `${by.size} models, ${bad.length ? `below ${need} %: ${bad.map(([m, cs]) => `${m} ${TK.fmt(pct(cs.filter((c) => c.ok).length, cs.length), 1)} %`).join(", ")}` : `each at ${need} % or more (lowest ${TK.fmt(Math.min(...Array.from(by).map(([, cs]) => pct(cs.filter((c) => c.ok).length, cs.length))), 1)} %)`}`; return; }
        const fails = sel.filter((c) => !c.ok), causes = Array.from(TK.groupBy(fails, (c) => c.cause || "no cause")).map(([k, v]) => `${v.length} ${k}`).join(", ");
        l.st = r >= need ? "pass" : "fail"; l.why = `${ok} of ${sel.length} (${TK.fmt(r, 1)} %) against ${need} %${fails.length ? `; failed: ${causes}` : ""}${r < need && fails.some((c) => c.trace) ? "; trace attached" : ""}`;
        l.fails = fails;
      } else if (l.rule.kind === "config") {
        const ps = kv.parameter ? kv.parameter.v.split("|").map((x) => x.toLowerCase()) : [], want = kv.value ? kv.value.v : "", rows = EV.cfg.filter((c) => ps.includes(c.p.toLowerCase())), bad = rows.filter((c) => c.v.toLowerCase() !== want.toLowerCase());
        l.n = rows.length; l.ev = TK.uniq(rows.map((c) => c.src)); l.bad = bad;
        if (!rows.length) { l.st = "none"; l.why = `${ps.join(" or ")} not in the configuration export`; return; }
        l.st = bad.length ? "fail" : "pass"; l.why = bad.length ? `${bad.length} of ${rows.length} settings differ: ${bad.slice(0, 4).map((c) => `${c.node} ${c.p}=${c.v}`).join(", ")}` : `${rows.length} settings on ${TK.uniq(rows.map((c) => c.node)).length} nodes, all ${want}`;
      } else if (l.rule.kind === "kpi") {
        const def = { formula: kv.formula ? kv.formula.v : "" }, miss = def.formula ? TK.kpi.missing(def, EV.kpi.counters) : ["formula"]; if (miss.length) { l.st = "none"; l.why = `${miss.join(", ")} not in the PM export`; l.ev = []; return; }
        const days = TK.uniq(EV.kpi.rows.map((r) => r.t)).sort((a, b) => a - b), sumOver = (ts) => { const c = {}; EV.kpi.rows.filter((r) => ts.includes(r.t)).forEach((r) => (c[r.counter] = (c[r.counter] || 0) + r.value)); return TK.kpi.val(def, { c }); };
        const trial = days.filter((t) => !Number.isFinite(wFrom) || t >= wFrom - DAY), base = days.filter((t) => Number.isFinite(wFrom) && t < wFrom - DAY), vt = sumOver(trial), vb = base.length ? sumOver(base) : NaN, min = num("min"), drop = num("drop");
        l.val = vt; l.base = vb; l.n = trial.length; l.ev = TK.uniq(EV.kpi.meta.files); l.series = days.map((t) => ({ t, v: sumOver([t]), trial: trial.includes(t) }));
        const under = vt < min, worse = Number.isFinite(vb) && Number.isFinite(drop) && vb - vt > drop;
        l.st = under ? "fail" : worse ? "check" : "pass"; l.why = `${TK.fmt(vt, 2)} % over ${trial.length} trial days against ${min} %${Number.isFinite(vb) ? `; baseline ${TK.fmt(vb, 2)} %${worse ? `, ${TK.fmt(vb - vt, 2)} pt lower than allowed` : ""}` : "; no baseline days"}`;
      } else if (l.rule.kind === "cdr") {
        const done = EV.calls.filter((c) => c.ok && !/registration/i.test(c.type)), matched = done.filter((c) => EV.cdr.some((r) => r.id === c.id && Number.isFinite(r.t) && Math.abs(r.t - c.t) < 10 * 60000)), r = pct(matched.length, done.length);
        l.n = done.length; l.val = r; l.ev = TK.uniq(EV.cdr.length ? ["charging records"] : []); l.st = r >= num("rate") ? "pass" : "fail"; l.why = `${matched.length} of ${done.length} completed test calls have their record (${TK.fmt(r, 1)} %)`;
      } else if (l.rule.kind === "li") {
        const want = kv.result ? kv.result.v.toUpperCase() : "PASS", bad = EV.li.filter((x) => x.result.toUpperCase() !== want);
        l.n = EV.li.length; l.ev = ["LI test record"]; l.st = bad.length ? "fail" : "pass"; l.why = bad.length ? `${bad.length} test(s) not ${want}` : `${EV.li.map((x) => `${x.test} ${x.result} on ${x.date} by the ${x.by}`).join("; ")}; no intercept content in the files`;
      }
    });
    ctx.step(4, "ok", `${lines.filter((l) => l.st === "pass").length} pass, ${lines.filter((l) => l.st === "check").length} to check, ${lines.filter((l) => l.st === "fail").length} fail, ${lines.filter((l) => l.st === "none").length} without evidence`);
    // step 5: segments scored, verdict
    const segs = TK.uniq(lines.map((l) => l.seg)).map((s) => { const ls = lines.filter((l) => l.seg === s), st = ls.some((l) => l.st === "fail" || l.st === "none") ? (ls.some((l) => l.st === "fail") ? "fail" : "none") : ls.some((l) => l.st === "check") ? "check" : "pass"; return { seg: s, ls, st, owner: TK.uniq(ls.map((l) => l.owner)).join(", ") }; });
    const red = lines.filter((l) => l.st === "fail" || l.st === "none"), go = !red.length;
    const verdict = go ? (lines.some((l) => l.st === "check") ? "GO, with checks" : "GO") : `NO-GO · ${red.map((l) => l.check).slice(0, 2).join("; ")}`;
    // the trace behind each red line
    red.forEach((l) => { l.traces = EV.traces.filter((x) => (l.ev || []).includes(x.f.name)); l.traces.forEach((x) => { x.first = TK.flow.firstFail(x.msgs); }); });
    ctx.step(5, go ? "ok" : "bad", `${verdict}${red.length ? `; ${red.map((l) => `${l.id} ${l.check}: ${l.why}`).join("; ")}` : ""}`);
    return { lines, segs, verdict, go, red, scope, files, EV, wFrom, wTo };
  }

  /* ---------- visuals ---------- */
  const icon = (st, x, y) => { const c = ST[st].c; return `<circle cx="${x}" cy="${y}" r="13" fill="${c}"/>` + (st === "pass" ? `<path d="M${x - 6},${y} l4,4.5 l8,-9" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>` : st === "check" ? `<path d="M${x},${y - 7} v8" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/><circle cx="${x}" cy="${y + 6}" r="1.7" fill="var(--surface)"/>` : `<path d="M${x - 5},${y - 5} l10,10 M${x + 5},${y - 5} l-10,10" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>`); };
  function gateSvg(res) {
    const S = res.segs, w = 800, rh = 62, h = 50 + S.length * rh + 52; let s = `<text x="0" y="22" class="vt">Launch gate · ${TK.esc(res.scope.service || "voice")} · ${TK.esc(res.scope.scope || "")}</text>`;
    S.forEach((g, i) => { const y = 42 + i * rh, lab = ST[g.st].l, lw = lab.length * 7.4 + 22, bad = g.ls.filter((l) => l.st !== "pass"); const sub = bad.length ? bad.map((l) => `${l.id}: ${l.why}`).join(" · ") : g.ls.map((l) => l.check).join(" · "); s += `<rect x="0" y="${y}" width="${w}" height="${rh - 8}" rx="10" fill="var(--surface)" stroke="${g.st === "pass" ? "var(--line)" : ST[g.st].c}"/>${icon(g.st, 26, y + (rh - 8) / 2)}<text x="52" y="${y + 22}" class="vl">${TK.esc(g.seg)}</text><text x="52" y="${y + 40}" class="vs">${TK.esc(TK.viz.clip(sub, 95))}</text><rect x="${w - lw - 12}" y="${y + 15}" width="${lw}" height="24" rx="12" fill="${ST[g.st].c}"/><text x="${w - 12 - lw / 2}" y="${y + 31}" text-anchor="middle" class="vtag" fill="var(--surface)">${lab}</text>`; });
    s += `<rect x="0" y="${h - 44}" width="${w}" height="38" rx="10" fill="${res.go ? "var(--green)" : "var(--red)"}"/><text x="${w / 2}" y="${h - 19}" text-anchor="middle" class="vt" fill="var(--surface)">${TK.esc(res.verdict.toUpperCase().replace(/^NO-GO · /, "NO-GO · ").slice(0, 80))}</text>`;
    return TK.viz.svg(w, h, s);
  }
  function callsSvg(res) {
    const ls = res.lines.filter((l) => l.rule && l.rule.kind === "calls" && Number.isFinite(l.val) && !l.rule.kv.each); if (!ls.length) return "";
    return TK.viz.bars(ls.map((l) => ({ label: `${l.id} · ${l.check}`, sub: `${plural(l.n, "test call")} · needs ${l.rule.kv.rate ? l.rule.kv.rate.v : "?"} %`, value: l.val, text: `${TK.fmt(l.val, 1)} %`, color: l.st === "pass" ? "var(--green)" : "var(--red)", tag: ST[l.st].l, tagColor: ST[l.st].c })), { lw: 380, vw: 70, tagw: 80, max: 100 });
  }
  function traceSvg(res) {
    const l = res.red.find((x) => x.traces && x.traces.length); if (!l) return ""; const tr = l.traces[0];
    const L = TK.flow.ladder(tr.msgs.slice(0, 12), (ip) => (ip === "10.80.1.20" ? "P-CSCF" : /^10\.45\./.test(ip) ? "Phone" : ip), { max: 12 });
    return TK.viz.ladder(L.lanes, L.rows, { w: 760 });
  }
  function kpiSvg(res) {
    const l = res.lines.find((x) => x.series && x.series.length > 2); if (!l) return "";
    const xl = l.series.map((p) => TK.fmtTime(p.t + TK.time.defaultOffset * 60000, { dateOnly: true }).slice(5)), mn = TK.num(l.rule.kv.min.v);
    return TK.viz.line([{ name: "Baseline days", values: l.series.map((p) => (p.trial ? NaN : p.v)), color: "var(--muted)", dots: true }, { name: "Trial days", values: l.series.map((p) => (p.trial ? p.v : NaN)), color: "var(--teal)", dots: true }], xl, { h: 230, ylabel: "%", limit: { v: mn, label: `gate ${mn} %` }, xstep: 1 });
  }
  function render(res, el) {
    const n = (k) => res.lines.filter((l) => l.st === k).length;
    el.append(TK.ui.tiles([
      { k: "Verdict", v: res.go ? "GO" : "NO-GO", d: res.go ? "every line has its evidence" : `${res.red.length} red line${res.red.length > 1 ? "s" : ""}`, state: res.go ? "good" : "bad" },
      { k: "Lines passed", v: `${n("pass")} of ${res.lines.length}`, d: `${res.segs.length} segments`, state: "good" },
      { k: "Failed", v: String(n("fail")), d: n("fail") ? res.lines.filter((l) => l.st === "fail").map((l) => l.id).join(", ") : "none", state: n("fail") ? "bad" : "good" },
      { k: "Without evidence", v: String(n("none")), d: n("none") ? "red until the file arrives" : "none", state: n("none") ? "bad" : "good" },
      { k: "Test calls", v: TK.fmt(res.EV.calls.length), d: `${TK.uniq(res.EV.calls.map((c) => c.phone)).length} phone models`, state: "info" },
    ]));
    const gs = gateSvg(res); el.appendChild(TK.ui.card("Launch gate", gs, { svg: gs, png: "Launch_Gate", src: "each segment against the agreed criteria, every line with its evidence" }));
    if (res.red.length) el.appendChild(TK.ui.card("What stops the launch", TK.ui.findings(res.red.map((l) => ({ t: `${l.id} · ${l.check}`, x: `${l.why}. Owner: ${l.owner}.${l.traces && l.traces.length ? ` First failure in ${l.traces[0].f.name}: ${l.traces[0].first ? `${l.traces[0].first.proto} ${l.traces[0].first.label}, ${TK.fmtTime(l.traces[0].first.t, { sec: true })}` : "see the trace"}.` : ""}`, tone: "red", ref: l.ruleText })))));
    const tr = traceSvg(res); if (tr) el.appendChild(TK.ui.card("The trace behind the red line", tr, { svg: tr, png: "Blocking_Trace_Ladder", src: "decoded from the capture attached to the failing test calls · identities masked" }));
    const cs = callsSvg(res); if (cs) el.appendChild(TK.ui.card("Test calls against the gate", cs, { svg: cs, png: "Test_Calls", src: "success per call type from the test-call log" }));
    const kp = kpiSvg(res); if (kp) el.appendChild(TK.ui.card("PM over the trial window", kp, { svg: kp, png: "Trial_KPI", src: "daily value from the PM export, baseline days before the trial" }));
    el.appendChild(TK.ui.card("Every line", TK.ui.table(["Line", "Segment", "Check", "Result", "Evidence", "Owner"], res.lines.map((l) => [l.id, l.seg, l.check, TK.ui.pill(ST[l.st].l, ST[l.st].p), l.why, l.owner]))));
  }

  /* ---------- deliverables ---------- */
  const scopeSlug = (res) => (res.scope.scope || "Launch").replace(/[^A-Za-z0-9]+/g, "");
  async function scoreDoc(res) {
    const blocks = [{ callout: { tone: res.go ? "green" : "red", text: `Verdict: ${res.verdict}` } }, { svg: gateSvg(res), caption: "Launch gate per segment" }, { table: { headers: ["Line", "Check", "Result", "Evidence"], rows: res.lines.map((l) => [l.id, l.check, ST[l.st].l, l.why]) } }];
    return TK.makeDoc({ title: `Launch scorecard · ${res.scope.service || "voice"} · ${res.scope.scope || ""}`, subtitle: `Trial ${res.scope["trial window"] || ""} · every line with its evidence`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }
  async function signoffDoc(res) {
    const blocks = [];
    res.segs.forEach((g, i) => { if (i) blocks.push({ pagebreak: true }); blocks.push({ h: g.seg }, { kv: [["Owner", g.owner], ["Segment result", ST[g.st].l], ["Scope", `${res.scope.service || ""} · ${res.scope.scope || ""}`]] }, { table: { headers: ["Line", "Check", "Result", "Evidence"], rows: g.ls.map((l) => [l.id, l.check, ST[l.st].l, l.why]) } }, { p: g.st === "pass" ? "I confirm the lines above are met, with the evidence listed." : "This segment is not ready: the lines above that are not PASS must be closed and retested before sign-off." }, { kv: [["Name", "________________________"], ["Signature", "________________________"], ["Date", "________________________"]] }); });
    return TK.makeDoc({ title: `Segment sign-off · ${res.scope.scope || ""}`, subtitle: res.verdict, meta: TK.reportMeta(TK.S.ctx), blocks }, "docx");
  }
  function evidenceXlsx(res) {
    return TK.xlsx.write([
      { name: "Lines", headers: ["Line", "Segment", "Check", "Rule", "Result", "Basis", "Evidence files", "Owner"], rows: res.lines.map((l) => [l.id, l.seg, l.check, l.ruleText, ST[l.st].l, l.why, (l.ev || []).join("; "), l.owner]), flagCol: 4 },
      { name: "Failed test calls", headers: ["Time (UTC)", "Phone model", "Call type", "From", "Cause", "Trace", "Subscriber (masked)"], rows: res.EV.calls.filter((c) => !c.ok).map((c) => [TK.fmtTime(c.t, { noZone: true }), c.phone, c.type, c.rat, c.cause, c.trace, c.id]) },
      { name: "Evidence files", headers: ["File", "Kind", "Rows or packets"], rows: res.files.map((x) => [x.f, x.kind, x.n]) },
    ], { title: `Evidence index · ${res.scope.scope || ""}` });
  }
  function tracesZip(res) {
    const out = [], readme = ["Traces behind the red lines, identities masked", ""];
    res.red.forEach((l) => (l.traces || []).forEach((x) => { const pk = x.cap.packets.map((p) => TK.pcap.maskPacket(Object.assign({}, p, { link: x.cap.link })).pkt); out.push({ name: `${l.id}_${x.f.name.replace(/\.(pcapng|cap)$/i, ".pcap")}`, data: TK.pcap.write(pk, x.cap.link) }); readme.push(`${l.id} ${l.check}: ${l.why}`, `  file: ${l.id}_${x.f.name}${x.first ? `; first failure ${x.first.proto} ${x.first.label} at ${TK.fmtTime(x.first.t, { sec: true })}` : ""}`, ""); }));
    if (!out.length) readme.push("No red line has a trace attached in the files: attach the capture of a failing test call.");
    out.push({ name: "README.txt", data: readme.join("\r\n") });
    return TK.zip.write(out);
  }

  TK.tool({
    code: "VOICE-02", name: "Launch Gate", cat: "Voice toolkit", kit: "VoLTE · VoNR", value: "Decides go or no-go for a voice launch by checking each agreed line against its own evidence: test calls, configuration, PM, charging records and test reports.",
    intro: "Load the list of launch criteria your teams agreed and the log of test calls. Add the configuration export, PM, charging records and traces that the other lines need. The sample shows how each rule is written.",
    /*who*/ who: "For launch managers and the segment owners who sign off VoLTE or VoNR.", /*end*/
    /*limits*/ limits: [
      "It scores only the lines in your list. If the list forgets a segment, the gate will not notice.",
      "A few test calls prove little about a whole network. The number of calls is shown beside every rate so you can judge it.",
      "For lawful intercept it reads pass or fail from the authorised team's record. It never reads intercept content.",
      "It records evidence for a decision. The decision and the signatures stay with your segment owners.",
    ], /*end*/
    /*sources*/ sources: [
      ["3GPP TS 32.454", "https://www.3gpp.org/DynaReport/32454.htm", "KPI definitions for the IMS, such as registration success"],
      ["RFC 3246", "https://www.rfc-editor.org/rfc/rfc3246", "expedited forwarding, the DSCP 46 marking used in the sample's voice profile"],
      ["RFC 3261", "https://www.rfc-editor.org/rfc/rfc3261", "the meaning of the SIP response codes shown for failed calls"],
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const n = r.lines.length, p = r.lines.filter((l) => l.st === "pass").length, fail = r.red.filter((l) => l.st === "fail"), no = r.red.filter((l) => l.st === "none"), ck = r.lines.filter((l) => l.st === "check"), at = r.scope.scope ? ` for ${r.scope.scope}` : "";
      return `<b>${r.go ? "Go" : "No-go"}</b>${at}: ${p} of ${n} lines pass.${fail.length ? ` <b>${fail[0].check}</b> failed with ${fail[0].why.split(";")[0]}${fail.length > 1 ? `, and ${fail.length - 1} more ${fail.length > 2 ? "lines" : "line"} failed` : ""}.` : ""}${no.length ? ` ${no.length} ${no.length > 1 ? "lines have" : "line has"} no evidence yet.` : ""}${ck.length ? ` ${ck.length} ${ck.length > 1 ? "lines" : "line"} passed but got worse than the baseline allows.` : ""}`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { go: r.go ? "go" : "no-go", calls: r.EV.calls.length, passed: r.lines.filter((l) => l.st === "pass").map((l) => l.id).join(", "), red: r.red.map((l) => l.id).join(", "), red_segments: r.segs.filter((s) => s.st === "fail" || s.st === "none").map((s) => s.seg).join(", ") };
      r.lines.forEach((l) => { if (Number.isFinite(l.val)) f[`${l.id} value`] = l.val; if (Number.isFinite(l.base)) f[`${l.id} baseline`] = l.base; if (Number.isFinite(l.n)) f[`${l.id} count`] = l.n; }); return f;
    }, /*end*/
    seeHint: "Go or no-go per segment, every line with its evidence, and the trace behind each red line",
    inputs: [
      { id: "crit", name: "Agreed voice profile and gate lines", get: "Your engineering and launch teams", fmt: "XLSX · segment, line, check, rule, owner · scope", accept: ".xlsx,.csv,.txt" },
      { id: "calls", name: "Test-call logs", get: "Drive-test tool (TEMS, Nemo, XCAL) · IMS call records", fmt: "CSV · time, phone model, call type, origin, result, cause, trace", accept: ".csv,.xlsx,.txt" },
      { id: "cfg", name: "Configuration exports", get: "OSS bulk CM export · RAN, core, IMS, SBC", fmt: "CSV · node, object, parameter, value", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "kpi", name: "KPI files", get: "OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV · trial window and baseline", accept: ".csv,.xml,.zip,.gz,.xlsx,.txt", optional: true },
      { id: "special", name: "Emergency, charging, intercept tests", get: "IMS and charging records · authorised LI team · traces", fmt: "CSV, test record or PCAP · identities masked", accept: ".csv,.xlsx,.txt,.pcap,.pcapng,.cap", optional: true },
    ],
    steps: ["Integrity check", "Mapped to its line", "Time to UTC", "Masking verified", "Checked against the profile", "Line scored"],
    miss: "If the evidence for a line is not loaded, that line stays red and the gate stays at no-go.",
    sample, run, render,
    deliver: [
      { name: "Launch_Scorecard", fmt: ["pdf"], desc: "Go or no-go with every segment and line on one report.", make: async (res) => ({ filename: TK.fileName(`Launch_Scorecard_${scopeSlug(res)}`, "pdf"), data: await scoreDoc(res) }) },
      { name: "Evidence_Index", fmt: ["xlsx"], desc: "Each line linked to its files, its rule and its result.", make: async (res) => evidenceXlsx(res) },
      { name: "Segment_Signoff", fmt: ["docx"], desc: "One page for each segment owner to read and sign.", make: async (res) => signoffDoc(res) },
      { name: "Blocking_Traces", fmt: ["zip"], desc: "The captures behind the red lines, with identities masked.", make: async (res) => tracesZip(res) },
    ],
    money: { terms: [{ id: "a", label: "Launch incidents avoided", auto: (res) => res.red.length }, { id: "b", label: "Cost per incident" }, { id: "c", label: "Regulatory exposure removed" }], ops: ["×", "+"], expr: "a*b+c", result: "Value of the gate", note: "The number of red lines is filled in as incidents the gate could prevent. The cost of an incident is yours." },
    tech: [
      "The last review before opening voice on a new cluster, region or phone model.",
      "Keeping one record of why a launch was stopped or allowed, with the file behind each line.",
      "Handing the failing trace to the team that owns the fault.",
      "Running the same gate again after a fix, to see which lines have changed.",
    ],
  });
})();
