
/* CO-02 Call Flow Ladder */
(function () {
  const IP = { MME: "10.10.1.10", HSS: "10.10.2.20", SGW: "10.10.3.30", PGW: "10.10.4.40", PCRF: "10.10.5.50", SMF: "10.20.1.10", UPF: "10.20.2.20" };
  function sample() {
    const G = TK.gen; const pk = []; const t0 = Date.UTC(2026, 9, 11, 1, 2, 3, 120); let tsn = 100;
    const dia = (t, a, b, cmd, req, app, hbh, avps) => pk.push(G.frame(t0 + t, a, b, G.sctp(3868, 3868, tsn++, 46, G.diameter(cmd, req, app, hbh, avps)), 132));
    const gtp = (t, a, b, type, teid, seq, ies) => pk.push(G.frame(t0 + t, a, b, G.udp(2123, 2123, G.gtp2(type, teid, seq, ies)), 17));
    const pf = (t, a, b, type, seid, seq, ies) => pk.push(G.frame(t0 + t, a, b, G.udp(8805, 8805, G.pfcp(type, seid, seq, ies)), 17));
    const mmeH = "mme1.epc.mnc001.mcc001.3gppnetwork.org", realm = "epc.mnc001.mcc001.3gppnetwork.org";
    dia(0, IP.MME, IP.HSS, 316, true, 16777251, 9001, [G.avp(263, "mme1;27712;9001"), G.avp(264, mmeH), G.avp(296, realm), G.avp(283, realm), G.avp(1, "001010123456790")]);
    dia(18, IP.HSS, IP.MME, 316, false, 16777251, 9001, [G.avp(263, "mme1;27712;9001"), G.avp(264, "hss1." + realm), G.avp(296, realm), G.avp(268, 2001)]);
    const imsi = G.ie2(1, G.tbcd("001010123456790")), apn = G.ie2(71, G.apn("internet")), rat = G.ie2(82, G.u8(6));
    gtp(40, IP.MME, IP.SGW, 32, 0, 0x101, [imsi, apn, rat]);
    gtp(46, IP.SGW, IP.PGW, 32, 0, 0x202, [imsi, apn, rat]);
    dia(52, IP.PGW, IP.PCRF, 272, true, 16777238, 9002, [G.avp(263, "pgw1;5521;9002"), G.avp(264, "pgw1." + realm), G.avp(296, realm), G.avp(258, 16777238), G.avp(416, 1), G.avp(415, 0)]);
    dia(61, IP.PCRF, IP.PGW, 272, false, 16777238, 9002, [G.avp(263, "pgw1;5521;9002"), G.avp(264, "pcrf2." + realm), G.avp(296, realm), G.avp(416, 1), G.avp(297, G.bytes(G.avp(266, 10415), G.avp(298, 5140)))]);
    gtp(66, IP.PGW, IP.SGW, 33, 0x5000aa01, 0x202, [G.ie2(2, G.u8(94, 0))]);
    gtp(70, IP.SGW, IP.MME, 33, 0x4000bb02, 0x101, [G.ie2(2, G.u8(94, 0))]);
    const nid = G.iep(60, G.u8(0, 10, 20, 1, 10)), rts = G.iep(96, G.u32(3964000000));
    pf(1000, IP.SMF, IP.UPF, 1, null, 11, [rts]);
    pf(4000, IP.SMF, IP.UPF, 1, null, 12, [rts]);
    pf(7000, IP.SMF, IP.UPF, 1, null, 13, [rts]);
    pf(7200, IP.SMF, IP.UPF, 50, 0, 14, [nid, G.iep(57, G.bytes(G.u8(2), G.u32(0), G.u32(0x5001), G.u8(10, 20, 1, 10)))]);
    pf(7212, IP.UPF, IP.SMF, 51, 0x5001, 14, [G.iep(60, G.u8(0, 10, 20, 2, 20)), G.iep(19, G.u8(72))]);
    pf(9000, IP.SMF, IP.UPF, 1, null, 15, [rts]);
    pf(12500, IP.SMF, IP.UPF, 1, null, 16, [rts]);
    const nodes = ["ip,node,interface", `${IP.MME},MME-1,S6a / S11`, `${IP.HSS},HSS-1,S6a`, `${IP.SGW},SGW-1,S11 / S5`, `${IP.PGW},PGW-1,S5 / Gx`, `${IP.PCRF},PCRF-2,Gx`, `${IP.SMF},SMF-2,N4`, `${IP.UPF},UPF-2,N4`].join("\n");
    return { pcap: [{ name: "core_capture_night.pcap", data: TK.pcap.write(pk, 1) }], nodes: [{ name: "capture_nodes.csv", data: nodes }] };
  }

  /* PFCP carries the receiver's session number in its header, so one session shows two numbers: they are joined through
     each request and its answer and through the F-SEID each side announces. Everything else keeps its own session key. */
  const seidOf = (x) => { const d = x.data; let v = 0n; for (let i = 1; i < 9 && i < d.length; i++) v = v * 256n + BigInt(d[i]); return v.toString(16); };
  function procedures(all) {
    const up = new Map(), find = (k) => { while (up.has(k) && up.get(k) !== k) k = up.get(k); return k; }, join = (a, b) => { a = find(a); b = find(b); if (a !== b) up.set(b, a); };
    const first = new Map(), session = (m) => m.proto === "PFCP" && m.type >= 50;
    all.filter(session).forEach((m) => {
      const own = "tx " + (m.tx ? m.tx.key : m.src + m.dst + m.seq); m._k = own; if (!first.has(own)) first.set(own, m);
      if (m.seid) join(`${m.dst} ${m.seid.toString(16)}`, own);
      m.ies.filter((x) => x.type === 57 && x.data.length >= 9).forEach((x) => join(`${m.src} ${seidOf(x)}`, own));
    });
    const names = new Map(); all.filter(session).forEach((m) => { const k = find(m._k); if (!names.has(k)) names.set(k, `PFCP session ${m.seid ? m.seid.toString(16) : (m.ies.filter((x) => x.type === 57 && x.data.length >= 9).map(seidOf)[0] || "seq " + m.seq)} ${[m.src, m.dst].sort().join("-")}`); });
    const groups = TK.groupBy(all, (m) => (session(m) ? names.get(find(m._k)) : TK.flow.procKey(m)));
    return Array.from(groups.entries()).map(([key, ms]) => ({ key, msgs: ms, start: ms[0].t, end: ms[ms.length - 1].t, fail: TK.flow.firstFail(ms), n: ms.length })).sort((a, b) => a.start - b.start);
  }

  async function run(ctx) {
    const F = ctx.files; const caps = F.pcap || [];
    if (!caps.length) ctx.fail("A capture is needed to draw a ladder.", [{ what: "PCAP or PCAPNG of the failing procedure", how: "From your probe or the node's trace function, on N1, N2, N4, N11, S1, S11, S5, Gx or S6a; keep the window around the failure." }]);
    ctx.step(0, "run");
    let packets = 0, trunc = 0; const all = []; const raw = [];
    for (const f of caps) {
      let cap; try { cap = f.pcap(); } catch (e) { ctx.fail(`${f.name}: ${e.message}`, [{ what: "A readable capture", how: "Save from Wireshark or tcpdump as PCAP or PCAPNG." }]); }
      packets += cap.packets.length; const ig = TK.pcap.integrity(cap); if (ig.truncatedTail || ig.snapCut) trunc++; ig.lines.forEach((l) => ctx.log(`${f.name}: ${l}`, "w"));
      if (ig.gaps[0] && ig.gaps[0].ms >= 1000) ctx.log(`${f.name}: longest silence ${TK.fmtDur(ig.gaps[0].ms)}, after packet ${TK.fmt(ig.gaps[0].after)} (${TK.fmtTime(ig.gaps[0].from, { sec: true, timeOnly: true })} to ${TK.fmtTime(ig.gaps[0].to, { sec: true, timeOnly: true })} UTC)`);
      const dec = TK.pcap.decode(cap); dec.msgs.forEach((m) => { m.file = f.name; m.pkt = cap.packets[m.i]; m.link = cap.link; }); all.push(...dec.msgs); raw.push({ f, cap, stats: dec.stats });
      ctx.log(`${f.name}: ${cap.format}, link type ${cap.link}, ${TK.fmt(cap.packets.length)} packets, ${TK.fmt(dec.msgs.length)} signalling messages`);
    }
    ctx.step(0, trunc ? "warn" : "ok", `${TK.fmt(packets)} packets in ${caps.length} file(s)${trunc ? ", " + trunc + " with missing data, listed in the log" : ""}`);
    const masking = ctx.opts.masking || "mask";
    all.forEach((m) => { if (m.from) m.from = TK.mask.text(m.from); if (m.to) m.to = TK.mask.text(m.to); if (m.userName) m.userName = TK.mask.value(m.userName, "imsi"); if (m.imsi) m.imsi = TK.mask.value(m.imsi, "imsi"); if (m.subscriptionId) m.subscriptionId = TK.mask.value(m.subscriptionId, "msisdn"); });
    ctx.step(1, "ok", masking === "mask" ? `${TK.fmt(TK.mask.count)} identities masked on arrival` : "Marked as masked at source; identities still screened");
    all.sort((a, b) => a.t - b.t || a.i - b.i);
    const by = {}; all.forEach((m) => (by[m.proto] = (by[m.proto] || 0) + 1));
    ctx.step(2, all.length ? "ok" : "bad", Object.entries(by).map(([k, v]) => `${k} ${v}`).join(" · ") || "no signalling decoded");
    if (!all.length) ctx.fail("No SIP, Diameter, GTPv2, PFCP, NGAP, S1AP or DNS messages were found in the capture.", [{ what: "A capture on a signalling interface", how: "Check the capture filter: user-plane only (GTP-U) captures carry no procedure messages." }]);
    const fr = raw.reduce((s, r) => s + (r.stats.reassembled || 0) + (r.stats.sctpReassembled || 0), 0), frl = raw.reduce((s, r) => s + (r.stats.fragments || 0), 0);
    ctx.step(3, "ok", fr || frl ? `${fr} message(s) reassembled from ${frl} IP fragments and SCTP chunks` : "No fragmented messages");
    const namer = await TK.flow.namer(F.nodes);
    const tx = TK.flow.pair(all, 3000);
    const procs = procedures(all);
    ctx.step(4, "ok", `${procs.length} procedures, ${tx.length} request/answer pairs`);
    const failed = procs.filter((p) => p.fail);
    const unanswered = tx.filter((t) => t.unanswered).length;
    const ff = TK.flow.firstFail(all);
    ctx.step(5, ff ? "warn" : "ok", ff ? `${failed.length} failing procedure(s); first failure at ${TK.fmtTime(ff.t, { sec: true, ms: true })}` : "No failing message found");
    if (unanswered) ctx.log(`${unanswered} request(s) without an answer within 3 s`, "w");
    return { all, procs, failed, tx, namer, ff, raw, sel: ff ? "window" : procs[0] ? procs[0].key : "window", link: raw[0] ? raw[0].cap.link : 1 };
  }

  function view(res) {
    if (res.sel === "window") { const t = res.ff ? res.ff.t : res.all[0].t; return { title: res.ff ? "all interfaces, 2 s before to 8 s after the first failure" : "all interfaces, first 8 s", msgs: TK.flow.window(res.all, t, 2000, 8000) }; }
    const p = res.procs.find((x) => x.key === res.sel) || res.procs[0]; return { title: p.key, msgs: p.msgs };
  }
  function render(res, el) {
    const ff = res.ff;
    el.append(TK.ui.tiles([
      { k: "Signalling messages", v: TK.fmt(res.all.length), d: TK.uniq(res.all.map((m) => m.proto)).join(" · "), state: "info" },
      { k: "Procedures", v: TK.fmt(res.procs.length), d: `${res.failed.length} with a failure`, state: res.failed.length ? "bad" : "good" },
      { k: "First failing message", v: ff ? ff.proto : "none", d: ff ? (ff.unanswered ? `${ff.label} · no answer` : `${ff.label} · ${ff.out.code} ${ff.out.text}`) : "every request answered", state: ff ? "bad" : "good" },
      { k: "Unanswered requests", v: TK.fmt(res.tx.filter((t) => t.unanswered).length), d: "after 3 s", state: res.tx.some((t) => t.unanswered) ? "warn" : "good" },
    ]));
    const box = TK.h("div");
    const sel = TK.h("select", { id: "procsel", style: { border: "1px solid var(--line)", borderRadius: "8px", padding: "6px 8px", background: "var(--surface)", maxWidth: "100%" }, onchange: (e) => { res.sel = e.target.value; draw(); } },
      TK.h("option", { value: "window" }, "All interfaces around the first failure"),
      res.procs.slice().sort((a, b) => (b.fail ? 1 : 0) - (a.fail ? 1 : 0) || a.start - b.start).slice(0, 200).map((p) => TK.h("option", { value: p.key, selected: res.sel === p.key }, `${p.fail ? "✗ " : "✓ "}${p.key} · ${p.n} msgs`)));
    const draw = () => {
      box.innerHTML = "";
      const v = view(res); const L = TK.flow.ladder(v.msgs, res.namer, { max: 40 });
      const svg = TK.viz.ladder(L.lanes, L.rows, { w: Math.max(760, L.lanes.length * 160) });
      res._svg = svg; res._view = v;
      box.appendChild(TK.ui.card("Ladder: " + v.title, svg, { svg, png: "Procedure_Ladder", src: `${v.msgs.length} messages${v.msgs.length > 40 ? ", the first 40 drawn" : ""}${L.first ? " · first failure outlined in red" : ""}` }));
      if (L.first) box.appendChild(TK.ui.findings([{ t: `First failure: ${L.first.proto} ${L.first.label}${L.first.unanswered ? " · no answer" : ` · ${L.first.out.code} ${L.first.out.text}`}`, x: `Sent by ${res.namer(L.first.src)} to ${res.namer(L.first.dst)} at ${TK.fmtTime(L.first.t, { sec: true, ms: true })}. Read the later failures of the same subscriber as its result until something else shows.`, ref: L.first.out ? TK.std.lookup(L.first.out.table, L.first.out.code).ref : "Request not answered within 3 s", tone: "red" }]));
      const txs = TK.groupBy(res.tx, (t) => `${t.req.proto} ${t.req.label}`);
      const rt = Array.from(txs.entries()).map(([k, ts]) => { const ans = ts.filter((t) => t.resp).map((t) => t.rtt); const un = ts.filter((t) => t.unanswered).length; return { label: k, value: ans.length ? TK.median(ans) : 0, text: ans.length ? TK.fmt(TK.median(ans), TK.median(ans) < 10 ? 1 : 0) + " ms" : "no answer", tag: un ? `${un} of ${ts.length} unanswered` : `${ts.length} sent`, tagColor: un ? "var(--red)" : "var(--muted)", color: un && !ans.length ? "var(--red)" : undefined }; }).sort((a, b) => b.value - a.value);
      if (rt.length) { const s2 = TK.viz.bars(rt.slice(0, 10), { lw: 300, color: "var(--teal)" }); box.appendChild(TK.ui.card("Answer time per request type, median", s2, { svg: s2, png: "Answer_Times", src: "every request in the capture" })); }
      const rows = v.msgs.map((m, i) => [TK.fmtTime(m.t, { sec: true, ms: true, timeOnly: true }), i ? Math.round(m.t - v.msgs[i - 1].t) : 0, res.namer(m.src), res.namer(m.dst), m.proto, m.label, m.unanswered ? TK.ui.pill("no answer", "red") : m.out ? TK.ui.pill(m.out.ok ? "ok" : `${m.out.code} ${m.out.text}`, m.out.ok ? "green" : "red") : ""]);
      box.appendChild(TK.ui.card("Timing per message", TK.ui.table(["Time (UTC)", "Δ ms", "From", "To", "Protocol", "Message", "Outcome"], rows, { rowClass: (r) => (r[6] && r[6].tone === "red" ? "flag" : "") })));
    };
    el.append(TK.h("div.actions", { style: { marginTop: "0", marginBottom: "12px" } }, TK.h("label.setting", { for: "procsel" }, "Show"), sel), box);
    draw();
  }

  async function ladderReport(res, fmt) {
    const v = res._view || view(res); const L = TK.flow.ladder(v.msgs, res.namer, { max: 40 }); const svg = TK.viz.ladder(L.lanes, L.rows, { w: Math.max(760, L.lanes.length * 160) });
    if (fmt === "png") return (await TK.svgRaster(svg, "png")).bytes;
    const img = await TK.chartImg(svg, "Ladder: " + v.title, "pdf");
    return TK.pdf.write({ title: "Procedure ladder · " + v.title, subtitle: L.first ? `First failure: ${L.first.proto} ${L.first.label}` : "No failing message", meta: TK.reportMeta(TK.S.ctx), blocks: [{ img }, { h: "Messages" }, { table: { headers: ["Time (UTC)", "From", "To", "Message", "Outcome"], rows: v.msgs.map((m) => [TK.fmtTime(m.t, { sec: true, ms: true, timeOnly: true }), res.namer(m.src), res.namer(m.dst), `${m.proto} ${m.label}`, m.unanswered ? "no answer" : m.out ? `${m.out.code} ${m.out.text}` : ""]), flagCol: 4 } }] });
  }

  TK.tool({
    code: "CO-02", name: "Call Flow Ladder", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Finds the first message that was refused or never answered in a packet capture, and draws the exchange around it node by node.",
    intro: "Load the capture as it came off the probe or the node. Messages are decoded per protocol, put back together where they were fragmented, paired request with answer and timed. The first one that failed is outlined on the ladder.",
    /* page text */
    who: "For core and signalling engineers who open captures after a failed attach, session or call.",
    seo: "Load a PCAP from your core network and see the first refused or unanswered message on a ladder, with answer times per request. Runs in your browser.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["NGAP and S1AP are read down to the procedure and its outcome. NAS messages inside them are not opened.", "Encrypted signalling (TLS or IPsec with a cipher) cannot be read. Capture it before it is encrypted, or load a decrypted export.", "It shows the first failure in time. Two unrelated faults in one capture are listed as separate procedures, and you choose which one to follow.", "A request counts as unanswered after 3 seconds."],
    sources: [["3GPP TS 29.274", "https://www.3gpp.org/dynareport/29274.htm", "GTPv2-C messages and cause values"], ["3GPP TS 29.244", "https://www.3gpp.org/dynareport/29244.htm", "PFCP messages, causes and session numbers"], ["RFC 6733", "https://www.rfc-editor.org/rfc/rfc6733", "Diameter header and result codes"], ["3GPP TS 29.212", "https://www.3gpp.org/dynareport/29212.htm", "Gx result codes"]],
    verdict: (r) => { const f = r.ff, un = r.tx.filter((t) => t.unanswered).length, n = r.procs.length; if (!f) return `No refused message and no request left without an answer in <b>${TK.fmt(r.all.length)}</b> messages across ${n} procedure${n === 1 ? "" : "s"}.`; return `The first failure is <b>${f.proto} ${f.label}</b> from ${r.namer(f.src)} to ${r.namer(f.dst)} at ${TK.fmtTime(f.t, { sec: true, ms: true, timeOnly: true })} UTC: ${f.unanswered ? "no answer came within 3 s" : `<b>${f.out.code} ${f.out.text}</b>`}. ${r.failed.length} of ${n} procedure${n === 1 ? "" : "s"} contain${r.failed.length === 1 ? "s" : ""} a failure${un ? `, and ${un} request${un === 1 ? "" : "s"} got no answer` : ""}.`; },
    facts: (r) => { const f = r.ff, g = (p) => { const a = r.tx.filter((t) => t.req.proto === p && t.resp).map((t) => t.rtt); return a.length ? TK.sum(a) / a.length : -1; }; return { messages: r.all.length, procedures: r.procs.length, failing: r.failed.length, unanswered: r.tx.filter((t) => t.unanswered).length, first_from: f ? r.namer(f.src) : "", first_to: f ? r.namer(f.dst) : "", first_ms: f ? Math.round(f.t) : -1, first_code: f && f.out ? f.out.code : -1, gtp_mean_ms: g("GTPv2"), diameter_mean_ms: g("Diameter"), pfcp_mean_ms: g("PFCP") }; },
    /* end page text */
    inputs: [
      { id: "pcap", name: "Interface captures", get: "Probes or node trace function", fmt: "PCAP or PCAPNG · as captured", accept: ".pcap,.pcapng,.cap" },
      { id: "nodes", name: "Interface and node list", get: "Your capture plan", fmt: "CSV · ip, node, interface", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "masking", name: "Masking choice", get: "Your data protection rules", fmt: "Masked at source or on arrival", choice: [["mask", "Mask identities on arrival"], ["source", "Already masked at source"]] },
    ],
    steps: ["Integrity check", "Identities masked", "Decoded per protocol", "Fragments reassembled", "Grouped per procedure", "Timed and checked"],
    miss: "If the capture is cut short, the log says which packets are incomplete and where the longest silence is. A request sent in the last 3 seconds of the capture is not called unanswered.",
    sample, run, render,
    deliver: [
      { name: "Procedure_Ladder", fmt: ["png", "pdf"], desc: "The ladder on screen with the first failure outlined, plus its message list in the PDF.", make: (res, f) => ladderReport(res, f) },
      { name: "Filtered_Capture", fmt: ["pcap"], desc: "Only the packets of the ladder on screen, with subscriber identities masked. It opens in Wireshark.",
        make: async (res) => { const v = res._view || view(res); const pk = TK.uniq(v.msgs.map((m) => m.pkt)).filter(Boolean).map((p) => TK.pcap.maskPacket(p).pkt); return TK.pcap.write(pk, res.link); } },
      { name: "Timing_Sheet", fmt: ["xlsx"], desc: "The delay before every message, and the answer time of every request in the capture.",
        make: async (res) => { const v = res._view || view(res); return TK.xlsx.write([
          { name: "Messages", headers: ["Time (UTC)", "Delta ms", "From", "To", "Protocol", "Message", "Outcome code", "Outcome"], rows: v.msgs.map((m, i) => [TK.fmtTime(m.t, { sec: true, ms: true }), i ? Math.round((m.t - v.msgs[i - 1].t) * 1000) / 1000 : 0, res.namer(m.src), res.namer(m.dst), m.proto, m.label, m.out ? String(m.out.code) : m.unanswered ? "none" : "", m.unanswered ? "no answer" : m.out ? m.out.text : ""]) },
          { name: "Request-answer pairs", headers: ["Request", "From", "To", "Sent (UTC)", "Answer", "Response time ms"], rows: res.tx.map((t) => [`${t.req.proto} ${t.req.label}`, res.namer(t.req.src), res.namer(t.req.dst), TK.fmtTime(t.req.t, { sec: true, ms: true }), t.resp ? t.resp.label : "no answer", t.resp ? Math.round(t.rtt * 1000) / 1000 : ""]) }], { title: "Timing sheet" }); } },
    ],
    money: { terms: [{ id: "a", label: "Captures analysed per month" }, { id: "b", label: "Hours saved on each" }, { id: "c", label: "Expert hourly cost" }, { id: "d", label: "Outage cost cut on those incidents" }], ops: ["×", "×", "+"], expr: "a*b*c+d", result: "Value per month", note: "All four figures are yours. The tool does not estimate them." },
    tech: ["Start a trace review at the message that failed instead of reading the capture from the top.", "Catch a peer that stays silent: an unanswered request is treated as a failure like a refusal.", "Attach the ladder and the filtered capture to the ticket, so the radio, core and vendor teams look at the same packets."],
  });
})();
