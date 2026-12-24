
/* VOICE-06 Call-Flow Tracer */
(function () {
  const V = 10415;
  const plural = (n, w) => `${TK.fmt(n)} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : w + "s"}`;
  const failText = (m) => (m.unanswered ? "no answer" : !m.out ? "" : m.out.code !== undefined && m.out.code !== null && String(m.out.code) !== m.out.text ? `${m.out.code} ${m.out.text}` : m.out.text);
  const hms = (t) => TK.fmtTime(t, { sec: true, ms: true, timeOnly: true });
  const sgn = (x, d) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${TK.fmt(Math.abs(x), d === undefined ? 1 : d)}`;
  /* enumerations decoded here, values as written in the specifications */
  const SPEC_ACTION = { ref: "3GPP TS 29.214 §5.3.13", v: { 1: "CHARGING_CORRELATION_EXCHANGE", 2: "INDICATION_OF_LOSS_OF_BEARER", 3: "INDICATION_OF_RECOVERY_OF_BEARER", 4: "INDICATION_OF_RELEASE_OF_BEARER", 6: "IP-CAN_CHANGE", 7: "INDICATION_OF_OUT_OF_CREDIT", 8: "INDICATION_OF_SUCCESSFUL_RESOURCES_ALLOCATION", 9: "INDICATION_OF_FAILED_RESOURCES_ALLOCATION", 10: "INDICATION_OF_LIMITED_PCC_DEPLOYMENT", 11: "USAGE_REPORT", 12: "ACCESS_NETWORK_INFO_REPORT", 13: "INDICATION_OF_RECOVERY_FROM_LIMITED_PCC_DEPLOYMENT", 14: "INDICATION_OF_ACCESS_NETWORK_INFO_REPORTING_FAILURE", 15: "INDICATION_OF_TRANSFER_POLICY_EXPIRED", 16: "PLMN_CHANGE", 17: "EPS_FALLBACK", 18: "INDICATION_OF_REALLOCATION_OF_CREDIT", 19: "SUCCESSFUL_QOS_UPDATE", 20: "FAILED_QOS_UPDATE", 21: "CN_HEALTH_MONITOR" }, bad: [2, 4, 9, 14, 20] };
  const RULE_FAIL = { ref: "3GPP TS 29.212 §5.3.38", v: { 1: "UNKNOWN_RULE_NAME", 2: "RATING_GROUP_ERROR", 3: "SERVICE_IDENTIFIER_ERROR", 4: "GW/PCEF_MALFUNCTION", 5: "RESOURCES_LIMITATION", 6: "MAX_NR_BEARERS_REACHED", 7: "UNKNOWN_BEARER_ID", 8: "MISSING_BEARER_ID", 9: "MISSING_FLOW_INFORMATION", 10: "RESOURCE_ALLOCATION_FAILURE", 11: "UNSUCCESSFUL_QOS_VALIDATION", 12: "INCORRECT_FLOW_INFORMATION", 13: "PS_TO_CS_HANDOVER", 14: "TDF_APPLICATION_IDENTIFIER_ERROR", 15: "NO_BEARER_BOUND", 16: "FILTER_RESTRICTIONS", 17: "AN_GW_FAILED", 18: "MISSING_REDIRECT_SERVER_ADDRESS", 19: "CM_END_USER_SERVICE_DENIED", 20: "CM_CREDIT_CONTROL_NOT_APPLICABLE", 21: "CM_AUTHORIZATION_REJECTED", 22: "CM_USER_UNKNOWN", 23: "CM_RATING_FAILED", 24: "ROUTING_RULE_REJECTION", 25: "UNKNOWN_ROUTING_ACCESS_INFORMATION", 26: "NO_NBIFOM_SUPPORT", 27: "UE_STATE_SUSPEND", 28: "TRAFFIC_STEERING_ERROR", 29: "SAME_TIME_ERROR" } };
  const AP_REF = { S1AP: "3GPP TS 36.413 §9.2.1.3 (Cause)", NGAP: "3GPP TS 38.413 §9.3.1.2 (Cause)" };

  /* ---------- sample: one completed and one failed VoLTE call, caught by an IMS probe, a policy probe, a core probe and the MME's UE trace, each on its own clock; addresses and names illustrative ---------- */
  function sample() {
    const G = TK.gen, rnd = TK.rng(906);
    const IP = { UEA: "100.64.12.34", UEB: "100.64.57.201", PC: "10.30.1.10", SC: "10.30.2.20", PCRF: "10.10.5.50", GW: "10.10.3.30", MME: "10.10.1.10", S04: "10.40.4.4", N02: "10.40.2.2", MED: "10.30.9.40" };
    const OFF = { ims: 0, pcrf: 0.412, gw: -1.137, mme: 0.268 }, AT = { [IP.PC]: "ims", [IP.PCRF]: "pcrf", [IP.GW]: "gw", [IP.MME]: "mme" };
    const hopOf = (a, b) => { const k = [a, b].sort().join("|"); return k === [IP.PC, IP.PCRF].sort().join("|") ? 0.0012 : k === [IP.PCRF, IP.GW].sort().join("|") ? 0.0009 : k === [IP.GW, IP.MME].sort().join("|") ? 0.0016 : k.includes("10.40.") ? 0.0015 : 0.0008; };
    const T0 = Date.UTC(2026, 9, 11, 18, 41, 48, 0) / 1000, caps = { ims: [], pcrf: [], gw: [] }, trace = [];
    const realmE = "epc.mnc001.mcc001.3gppnetwork.org", realmI = "ims.mnc001.mcc001.3gppnetwork.org", HOST = { pc: "pcscf1." + realmI, pcrf: "pcrf1." + realmE, gw: "spgw1." + realmE };
    let tsn = 7000, hbh = 0x2a10;
    // a message on the wire: the probe at each end records it, on its own clock; the MME's trace keeps a decoded row instead of bytes
    const put = (ts, src, dst, frameOf, row) => [src, dst].forEach((n) => { const p = AT[n]; if (!p) return; const t = ts + (n === dst ? hopOf(src, dst) : 0) + OFF[p] + (rnd() - 0.5) * 0.0002; if (p === "mme") { if (row) trace.push(Object.assign({ t }, row, { dir: n === src ? "sent" : "received", peer: n === src ? dst : src })); } else caps[p].push(frameOf(t * 1000)); });
    const dia = (ts, src, dst, cmd, req, app, h, avps) => { const b = G.diameter(cmd, req, app, h, avps), k = tsn++; put(ts, src, dst, (tm) => G.frame(tm, src, dst, G.sctp(3868, 3868, k, 46, b), 132)); };
    const gtp = (ts, src, dst, type, teid, seq, ies, row) => { const b = G.gtp2(type, teid, seq, ies); put(ts, src, dst, (tm) => G.frame(tm, src, dst, G.udp(2123, 2123, b), 17), row); };
    const sip = (ts, src, dst, lines, body) => { const b = G.sip(body ? lines.concat("Content-Type: application/sdp") : lines, body); put(ts, src, dst, (tm) => G.frame(tm, src, dst, G.udp(5060, 5060, b), 17)); };
    const avp = G.avp, grp = (code, kids, vend) => G.avp(code, G.bytes(...kids), vend);
    const tft = (rip, rport, lport) => { const pf = G.bytes(G.u8(0x10), G.ip(rip), G.u8(255, 255, 255, 255), G.u8(0x30, 17), G.u8(0x40), G.u16(lport), G.u8(0x50), G.u16(rport)); return G.bytes(G.u8(0x21, 0x31, 10, pf.length), pf); };
    const bqos = G.bytes(G.u8(0x09, 1), G.u8(0, 0, 0, 0, 49), G.u8(0, 0, 0, 0, 49), G.u8(0, 0, 0, 0, 49), G.u8(0, 0, 0, 0, 49));
    const fteid = (ifType, teid, ip) => G.bytes(G.u8(0x80 | ifType), G.u32(teid), G.ip(ip));
    const dwatch = (ts, a, b, ha, hb) => { const h = hbh++; dia(ts, a, b, 280, true, 0, h, [avp(264, ha), avp(296, a === IP.PC ? realmI : realmE)]); dia(ts + 0.0011, b, a, 280, false, 0, h, [avp(268, 2001), avp(264, hb), avp(296, realmE)]); };

    function call(c) {
      const t = (x) => T0 + c.at + x, sdpO = ["v=0", `o=- 4711 1 IN IP4 ${c.ue}`, "s=-", `c=IN IP4 ${c.ue}`, "t=0 0", `m=audio ${c.lp} RTP/AVP 116 118`, "b=AS:49", "a=rtpmap:116 AMR-WB/16000/1", "a=rtpmap:118 AMR/8000/1", "a=curr:qos local none", "a=curr:qos remote none", "a=des:qos mandatory local sendrecv", "a=des:qos optional remote sendrecv", "a=sendrecv", ""].join("\r\n");
      const sdpA = ["v=0", "o=- 9188 1 IN IP4 10.30.9.40", "s=-", `c=IN IP4 ${IP.MED}`, "t=0 0", `m=audio ${c.rp} RTP/AVP 116`, "b=AS:49", "a=rtpmap:116 AMR-WB/16000/1", "a=curr:qos local none", "a=curr:qos remote none", "a=des:qos mandatory local sendrecv", "a=des:qos mandatory remote sendrecv", "a=conf:qos remote sendrecv", "a=sendrecv", ""].join("\r\n");
      const vUE = (k) => `Via: SIP/2.0/UDP ${c.ue}:5060;branch=z9hG4bK${c.br}${k}`, vPC = (k) => `Via: SIP/2.0/UDP ${IP.PC}:5060;branch=z9hG4bKpc${c.br}${k}`, ft = `From: <tel:${c.from}>;tag=${c.tag}`, to0 = `To: <tel:${c.to}>`, to1 = `To: <tel:${c.to}>;tag=${c.ttag}`, cid = `Call-ID: ${c.cid}`;
      const contact = `Contact: <sip:${c.from}@${c.ue}:5060>`, pcv = `P-Charging-Vector: icid-value="${c.icid}";orig-ioi=${realmI}`, pai = `P-Asserted-Identity: <tel:${c.from}>`;
      const inv = (via) => [`INVITE tel:${c.to} SIP/2.0`].concat(via, ft, to0, cid, "CSeq: 1 INVITE", contact, "Supported: 100rel, precondition, timer", "Max-Forwards: 70");
      const rsp = (code, why, via, cseq, extra) => [`SIP/2.0 ${code} ${why}`].concat(via, ft, code === 100 ? to0 : to1, cid, `CSeq: ${cseq}`, extra || []);
      sip(t(0), c.ue, IP.PC, inv([vUE(1)]), sdpO);
      sip(t(0.004), IP.PC, c.ue, rsp(100, "Trying", [vUE(1)], "1 INVITE"));
      sip(t(0.006), IP.PC, IP.SC, inv([vPC(1), vUE(1)]).concat(pai, pcv, `Route: <sip:scscf1.${realmI};lr>`), sdpO);
      sip(t(0.009), IP.SC, IP.PC, rsp(100, "Trying", [vPC(1), vUE(1)], "1 INVITE"));
      sip(t(c.p183), IP.SC, IP.PC, rsp(183, "Session Progress", [vPC(1), vUE(1)], "1 INVITE", ["Require: 100rel, precondition", "RSeq: 1", `Contact: <sip:mgw1.${realmI}>`]), sdpA);
      const flowsRx = [`permit out 17 from ${IP.MED} ${c.rp} to ${c.ue} ${c.lp}`, `permit in 17 from ${c.ue} ${c.lp} to ${IP.MED} ${c.rp}`], flowsGx = [`permit out 17 from ${IP.MED} ${c.rp} to ${c.ue} ${c.lp}`, `permit out 17 from ${IP.MED} ${c.rp} to ${c.ue} ${c.lp}`];
      const hA = hbh++, hR = hbh++;
      dia(t(c.p183 + 0.003), IP.PC, IP.PCRF, 265, true, 16777236, hA, [avp(263, c.rx), avp(258, 16777236), avp(264, HOST.pc), avp(296, realmI), avp(283, realmE), avp(504, "IMS Services", V),
        grp(517, [avp(518, 1, V), grp(519, [avp(509, 1, V), avp(507, flowsRx[0], V), avp(507, flowsRx[1], V)], V), avp(520, 0, V), avp(516, 49000, V), avp(515, 49000, V), avp(511, 2, V)], V),
        avp(505, c.icid, V), avp(8, G.ip(c.ue)), avp(513, 2, V), avp(513, 8, V), avp(513, 9, V), grp(443, [avp(450, 0), avp(444, c.from.slice(1))])]);
      dia(t(c.p183 + 0.012), IP.PCRF, IP.PC, 265, false, 16777236, hA, [avp(263, c.rx), avp(258, 16777236), avp(264, HOST.pcrf), avp(296, realmE), avp(268, 2001)]);
      dia(t(c.p183 + 0.014), IP.PCRF, IP.GW, 258, true, 16777238, hR, [avp(263, c.gx), avp(258, 16777238), avp(264, HOST.pcrf), avp(296, realmE), avp(283, realmE), avp(293, HOST.gw), avp(285, 0),
        grp(1001, [grp(1003, [avp(1005, c.rule, V), grp(1058, [avp(507, flowsGx[0], V), avp(1080, 1, V)], V), grp(1058, [avp(507, flowsGx[1], V), avp(1080, 2, V)], V),
          grp(1016, [avp(1028, 1, V), avp(516, 49000, V), avp(515, 49000, V), avp(1026, 49000, V), avp(1025, 49000, V), grp(1034, [avp(1046, 2, V), avp(1047, 0, V), avp(1048, 1, V)], V)], V), avp(511, 2, V), avp(1010, 10, V)], V)], V)]);
      sip(t(c.p183 + 0.015), IP.PC, c.ue, rsp(183, "Session Progress", [vUE(1)], "1 INVITE", ["Require: 100rel, precondition", "RSeq: 1"]), sdpA);
      dia(t(c.p183 + 0.021), IP.GW, IP.PCRF, 258, false, 16777238, hR, [avp(263, c.gx), avp(264, HOST.gw), avp(296, realmE), avp(268, 2001)]);
      const b0 = c.p183 + 0.024, seq = c.seq, rowS11 = { ifc: "S11", seq, imsi: c.imsi };
      gtp(t(b0), IP.GW, IP.MME, 95, c.mteid, seq, [G.ie2(73, G.u8(5)), G.ie2(93, G.bytes(G.ie2(73, G.u8(0)), G.ie2(84, tft(IP.MED, c.rp, c.lp)), G.ie2(87, fteid(1, c.uteid, IP.GW)), G.ie2(80, bqos)))],
        Object.assign({ msg: "Create Bearer Request", ebi: "LBI 5", det: `LBI 5 · bearer QCI 1, GBR 49/49 kbps · TFT 1 packet filter` }, rowS11));
      put(t(b0 + 0.004), IP.MME, c.enb, null, { ifc: "S1-MME", msg: "E-RAB Setup Request", ebi: 6, mid: c.mid, eid: c.eid, cell: c.cell, imsi: c.imsi, det: "E-RAB 6 · QCI 1 · GBR 49 kbps up and down; NAS Activate Dedicated EPS Bearer Context Request" });
      const rr = c.fail ? 0.071 : 0.044;
      put(t(b0 + 0.004 + rr), c.enb, IP.MME, null, { ifc: "S1-MME", msg: "E-RAB Setup Response", ebi: 6, mid: c.mid, eid: c.eid, cell: c.cell, imsi: c.imsi, det: c.fail ? "E-RAB Failed to Setup List: E-RAB 6, Cause radioNetwork: radio-resources-not-available" : "E-RAB Setup List: E-RAB 6" });
      const b1 = b0 + 0.004 + rr + 0.0035;
      gtp(t(b1), IP.MME, IP.GW, 96, c.gteid, seq, c.fail ? [G.ie2(2, G.u8(73, 0)), G.ie2(93, G.bytes(G.ie2(73, G.u8(6)), G.ie2(2, G.u8(73, 0))))] : [G.ie2(2, G.u8(16, 0)), G.ie2(93, G.bytes(G.ie2(73, G.u8(6)), G.ie2(2, G.u8(16, 0)), G.ie2(87, fteid(0, 0x7100a0 + c.at * 10, c.enb)), G.ie2(87, fteid(1, c.uteid, IP.GW))))],
        Object.assign({ msg: "Create Bearer Response", ebi: 6, det: c.fail ? "Cause 73 (No resources available) · bearer EBI 6, cause 73" : "Cause 16 (Request accepted) · bearer EBI 6, cause 16" }, rowS11));
      if (c.fail) {
        const hC = hbh++, hX = hbh++, hS = hbh++;
        dia(t(b1 + 0.004), IP.GW, IP.PCRF, 272, true, 16777238, hC, [avp(263, c.gx), avp(258, 16777238), avp(264, HOST.gw), avp(296, realmE), avp(283, realmE), avp(416, 2), avp(415, 3), grp(1018, [avp(1005, c.rule, V), avp(1019, 1, V), avp(1031, 10, V)], V)]);
        dia(t(b1 + 0.011), IP.PCRF, IP.GW, 272, false, 16777238, hC, [avp(263, c.gx), avp(258, 16777238), avp(264, HOST.pcrf), avp(296, realmE), avp(268, 2001), avp(416, 2), avp(415, 3)]);
        dia(t(b1 + 0.013), IP.PCRF, IP.PC, 258, true, 16777236, hX, [avp(263, c.rx), avp(258, 16777236), avp(264, HOST.pcrf), avp(296, realmE), avp(283, realmI), avp(293, HOST.pc), avp(285, 0), avp(513, 9, V), grp(510, [avp(518, 1, V)], V)]);
        sip(t(0.4795), c.ue, IP.PC, ["PRACK tel:" + c.to + " SIP/2.0", vUE(2), ft, to1, cid, "CSeq: 2 PRACK", "RAck: 1 1 INVITE", "Max-Forwards: 70"]);
        sip(t(0.4815), IP.PC, IP.SC, ["PRACK tel:" + c.to + " SIP/2.0", vPC(2), vUE(2), ft, to1, cid, "CSeq: 2 PRACK", "RAck: 1 1 INVITE", "Max-Forwards: 69"]);
        sip(t(0.531), IP.SC, IP.PC, rsp(200, "OK", [vPC(2), vUE(2)], "2 PRACK"));
        sip(t(0.533), IP.PC, c.ue, rsp(200, "OK", [vUE(2)], "2 PRACK"));
        dia(t(b1 + 0.021), IP.PC, IP.PCRF, 258, false, 16777236, hX, [avp(263, c.rx), avp(264, HOST.pc), avp(296, realmI), avp(268, 2001)]);
        // after the operator's wait with no SIP removing the media, the P-CSCF answers the INVITE and cancels it onward
        sip(t(1.340), IP.PC, c.ue, rsp(500, "Server Internal Error", [vUE(1)], "1 INVITE", ["Reason: FAILURE_CAUSE ;cause=1"]));
        sip(t(1.341), IP.PC, IP.SC, [`CANCEL tel:${c.to} SIP/2.0`, vPC(1), ft, to0, cid, "CSeq: 1 CANCEL", 'Reason: SIP ;cause=503 ;text="Service Unavailable"', "Max-Forwards: 70"]);
        dia(t(1.344), IP.PC, IP.PCRF, 275, true, 16777236, hS, [avp(263, c.rx), avp(258, 16777236), avp(264, HOST.pc), avp(296, realmI), avp(283, realmE), avp(295, 1)]);
        sip(t(1.352), c.ue, IP.PC, [`ACK tel:${c.to} SIP/2.0`, vUE(1), ft, to1, cid, "CSeq: 1 ACK", "Max-Forwards: 70"]);
        dia(t(1.353), IP.PCRF, IP.PC, 275, false, 16777236, hS, [avp(263, c.rx), avp(264, HOST.pcrf), avp(296, realmE), avp(268, 2001)]);
        sip(t(1.358), IP.SC, IP.PC, rsp(200, "OK", [vPC(1)], "1 CANCEL"));
        sip(t(1.371), IP.SC, IP.PC, rsp(487, "Request Terminated", [vPC(1), vUE(1)], "1 INVITE"));
        sip(t(1.373), IP.PC, IP.SC, [`ACK tel:${c.to} SIP/2.0`, vPC(1), ft, to1, cid, "CSeq: 1 ACK", "Max-Forwards: 70"]);
      } else {
        [[0.47, c.ue, IP.PC, "PRACK", 2], [0.61, c.ue, IP.PC, "UPDATE", 3]].forEach(([x, a, b, m, n]) => {
          sip(t(x), a, b, [`${m} tel:${c.to} SIP/2.0`, vUE(n), ft, to1, cid, `CSeq: ${n} ${m}`, "Max-Forwards: 70"].concat(m === "PRACK" ? ["RAck: 1 1 INVITE"] : []), m === "UPDATE" ? sdpO.replace("a=curr:qos local none", "a=curr:qos local sendrecv") : undefined);
          sip(t(x + 0.002), IP.PC, IP.SC, [`${m} tel:${c.to} SIP/2.0`, vPC(n), vUE(n), ft, to1, cid, `CSeq: ${n} ${m}`, "Max-Forwards: 69"].concat(m === "PRACK" ? ["RAck: 1 1 INVITE"] : []), m === "UPDATE" ? sdpO.replace("a=curr:qos local none", "a=curr:qos local sendrecv") : undefined);
          sip(t(x + 0.05), IP.SC, IP.PC, rsp(200, "OK", [vPC(n), vUE(n)], `${n} ${m}`));
          sip(t(x + 0.052), IP.PC, c.ue, rsp(200, "OK", [vUE(n)], `${n} ${m}`));
        });
        sip(t(1.30), IP.SC, IP.PC, rsp(180, "Ringing", [vPC(1), vUE(1)], "1 INVITE"));
        sip(t(1.302), IP.PC, c.ue, rsp(180, "Ringing", [vUE(1)], "1 INVITE"));
        sip(t(4.80), IP.SC, IP.PC, rsp(200, "OK", [vPC(1), vUE(1)], "1 INVITE", [`Contact: <sip:mgw1.${realmI}>`]));
        sip(t(4.802), IP.PC, c.ue, rsp(200, "OK", [vUE(1)], "1 INVITE"));
        sip(t(4.86), c.ue, IP.PC, [`ACK tel:${c.to} SIP/2.0`, vUE(4), ft, to1, cid, "CSeq: 1 ACK", "Max-Forwards: 70"]);
        sip(t(4.862), IP.PC, IP.SC, [`ACK tel:${c.to} SIP/2.0`, vPC(4), vUE(4), ft, to1, cid, "CSeq: 1 ACK", "Max-Forwards: 69"]);
      }
    }
    dwatch(T0 - 9.2, IP.PC, IP.PCRF, HOST.pc, HOST.pcrf); dwatch(T0 - 7.5, IP.GW, IP.PCRF, HOST.gw, HOST.pcrf);
    call({ at: 0, ue: IP.UEB, from: "+15550107730", to: "+15550102218", tag: "b71c", ttag: "t9a2", cid: "5c0e1f7a-93b2-4d1e-8a60-2b7d94c1e0aa", br: "b9c1", icid: "pcscf1-0a1e010a-00004022", rx: `${HOST.pc};1760208108;402`, gx: `${HOST.gw};1760171290;9`, rule: "ims_voice_402_1", lp: 40010, rp: 31010, p183: 0.380, seq: 369410, mteid: 0x0000a0f7, gteid: 0x0b7e1d44, uteid: 0x0c001d44, enb: IP.N02, mid: 7731, eid: 22018, cell: "N02-1", imsi: "001010000067890" });
    dwatch(T0 + 20.4, IP.PC, IP.PCRF, HOST.pc, HOST.pcrf); dwatch(T0 + 22.1, IP.GW, IP.PCRF, HOST.gw, HOST.pcrf);
    call({ at: 28.2, ue: IP.UEA, from: "+15550104417", to: "+15550109921", tag: "a3f0", ttag: "t51e", cid: "e8a7c41d-5b2f-4c09-9d61-3a77f2b0c1e5", br: "a77d", icid: "pcscf1-0a1e010a-0000411f", rx: `${HOST.pc};1760208136;411`, gx: `${HOST.gw};1760190021;17`, rule: "ims_voice_411_1", lp: 40000, rp: 31000, p183: 0.412, seq: 369436, mteid: 0x0000a1c3, gteid: 0x0b7e2201, uteid: 0x0c002201, enb: IP.S04, mid: 8812, eid: 40211, cell: "S04-3", imsi: "001010000012345", fail: true });
    dwatch(T0 + 50.6, IP.PC, IP.PCRF, HOST.pc, HOST.pcrf); dwatch(T0 + 52.3, IP.GW, IP.PCRF, HOST.gw, HOST.pcrf);
    const iso = (t) => new Date(Math.round(t * 1000)).toISOString();
    const tr = ["time_utc,node,direction,peer_ip,interface,message,gtp_seq,ebi,mme_ue_s1ap_id,enb_ue_s1ap_id,cell,imsi,details"].concat(trace.sort((a, b) => a.t - b.t).map((r) => [iso(r.t), "MME-1", r.dir, r.peer, r.ifc, r.msg, r.seq || "", r.ebi || "", r.mid || "", r.eid || "", r.cell || "", r.imsi, `"${r.det}"`].join(",")));
    const pcap = (k) => TK.pcap.write(caps[k].sort((a, b) => a.t - b.t), 1);
    const nodes = ["ip,node,interface", `${IP.PC},P-CSCF-1,Gm / Mw / Rx`, `${IP.SC},S-CSCF-1,Mw`, `${IP.PCRF},PCRF-1,Rx / Gx`, `${IP.GW},S/P-GW-1,Gx / S11`, `${IP.MME},MME-1,S11 / S1-MME`, `${IP.S04},ENB-S04,S1-MME`, `${IP.N02},ENB-N02,S1-MME`].join("\r\n");
    const plan = ["file,probe,location,interfaces,clock_source", "ims_pcscf_probe_1841.pcap,IMS probe,P-CSCF-1,Gm Mw Rx,GPS", "pcrf_side_probe_1841.pcap,Policy probe,PCRF-1,Rx Gx,NTP", "spgw_core_probe_1841.pcap,Core probe,S/P-GW-1,Gx S11,NTP", "mme_ue_trace_1841.csv,MME UE trace,MME-1,S11 S1-MME,NTP"].join("\r\n");
    return {
      ims: [{ name: "ims_pcscf_probe_1841.pcap", data: pcap("ims") }],
      ran: [{ name: "mme_ue_trace_1841.csv", data: tr.join("\r\n") }],
      core: [{ name: "spgw_core_probe_1841.pcap", data: pcap("gw") }],
      dia: [{ name: "pcrf_side_probe_1841.pcap", data: pcap("pcrf") }],
      plan: [{ name: "capture_nodes.csv", data: nodes }, { name: "capture_plan.csv", data: plan }],
    };
  }

  /* ---------- decoding helpers ---------- */
  const GROUPED = new Set([443, 456, 510, 517, 519, 1001, 1003, 1016, 1018, 1034, 1058]);
  const u32of = (a) => (a.data.length >= 4 ? new DataView(a.data.buffer, a.data.byteOffset, a.data.byteLength).getUint32(0) : null);
  function diaWalk(avps, out, path) {
    for (const a of avps) {
      if (GROUPED.has(a.code)) { diaWalk(TK.diam.avps(a.data, 0, a.data.length), out, path.concat(a.code)); continue; }
      if (a.code === 8 && a.data.length === 4) out.framed = Array.from(a.data).join(".");
      else if (a.code === 505) out.icid = TK.decodeText(a.data);
      else if (a.code === 507) out.flows.push(TK.decodeText(a.data));
      else if (a.code === 1005) (path.includes(1018) ? out.reported : out.rules).push(TK.decodeText(a.data));
      else if (a.code === 1028) out.qci = u32of(a);
      else if (a.code === 513) out.actions.push(u32of(a));
      else if (a.code === 1019) out.pcc = u32of(a);
      else if (a.code === 1031) out.ruleFail = u32of(a);
      else if (a.code === 295) out.term = u32of(a);
    }
    return out;
  }
  const flowEnds = (fd) => { const m = /permit\s+(in|out)\s+(\S+)\s+from\s+([\d.:a-f]+|any)(?:\s+(\d+)(?:-\d+)?)?\s+to\s+([\d.:a-f]+|any)(?:\s+(\d+)(?:-\d+)?)?/i.exec(fd || ""); return m ? { a: m[3], ap: Number(m[4]) || 0, b: m[5], bp: Number(m[6]) || 0 } : null; };
  const flowKeys = (fd) => { const f = flowEnds(fd); return f ? [`${f.a}:${f.ap}>${f.bp}`, `${f.b}:${f.bp}>${f.ap}`] : []; };   // remote address and port, then the UE port
  const TFT_LEN = { 0x10: 8, 0x11: 8, 0x20: 32, 0x21: 17, 0x23: 17, 0x30: 1, 0x40: 2, 0x41: 4, 0x50: 2, 0x51: 4, 0x60: 4, 0x70: 2, 0x80: 3, 0x81: 6, 0x82: 6, 0x83: 2, 0x84: 2, 0x85: 1, 0x86: 1, 0x87: 2 };
  function tftParse(d) {
    const out = []; if (!d || !d.length) return out; const n = d[0] & 15; let p = 1;
    for (let k = 0; k < n && p + 3 <= d.length; k++) {
      const f = { dir: (d[p] >> 4) & 3, id: d[p] & 15, prec: d[p + 1] }, len = d[p + 2], c = d.subarray(p + 3, p + 3 + len); let q = 0;
      while (q < c.length) { const ty = c[q], L = TFT_LEN[ty]; if (L === undefined) break; if (ty === 0x10) f.rip = Array.from(c.subarray(q + 1, q + 5)).join("."); if (ty === 0x30) f.proto = c[q + 1]; if (ty === 0x40) f.lport = (c[q + 1] << 8) | c[q + 2]; if (ty === 0x50) f.rport = (c[q + 1] << 8) | c[q + 2]; q += 1 + L; }
      out.push(f); p += 3 + len;
    }
    return out;
  }
  function gtpExtra(m) {
    const x = { tfts: [], ebis: [], qci: null, lbi: null, bcause: [] };
    for (const ie of m.ies || []) {
      if (ie.type === 73) x.lbi = ie.data[0] & 15;
      if (ie.type === 93) TK.gtp2.ies(ie.data, 0, ie.data.length).forEach((s) => { if (s.type === 84) x.tfts.push(...tftParse(s.data)); if (s.type === 80 && s.data.length > 1) x.qci = s.data[1]; if (s.type === 73) x.ebis.push(s.data[0] & 15); if (s.type === 2) x.bcause.push(s.data[0]); });
    }
    return x;
  }
  const APP = { 16777236: "Rx", 16777238: "Gx", 16777251: "S6a", 16777216: "Cx", 16777217: "Sh", 4: "Gy/Ro", 0: "" };
  const shortLabel = (m) => {
    if (m.proto === "SIP") return `SIP ${m.req ? m.req : `${m.status} ${m.reason || ""}`.trim()}`;
    if (m.proto === "Diameter") return `${APP[m.app] !== undefined ? APP[m.app] : m.appName} ${m.name}${m.ccType ? "-" + ("IUTE"[m.ccType - 1] || m.ccType) : ""}`.trim();
    if (m.proto === "GTPv2") return `GTPv2 ${m.name}`;
    return `${m.proto} ${m.name || m.label || ""}`.trim();
  };

  /* ---------- trace exports (MME/AMF/SMF UE trace, as decoded text) ---------- */
  const g = (r, i) => (i >= 0 && r[i] !== undefined && r[i] !== null ? String(r[i]).trim() : "");
  const protoOfIfc = (s) => (/s11|s5|s8|gtp/i.test(s) ? "GTPv2" : /s1-?mme|s1ap|^s1$/i.test(s) ? "S1AP" : /n2|ngap/i.test(s) ? "NGAP" : /n4|pfcp/i.test(s) ? "PFCP" : /gx|rx|s6a|diameter|cx/i.test(s) ? "Diameter" : /n7|n5|n11|n8|n10|sbi|http/i.test(s) ? "HTTP/2" : /sip|gm|mw/i.test(s) ? "SIP" : s || "trace");
  const gtpType = (name) => { const n = String(name).toLowerCase().trim(); const e = Object.entries(TK.gtp2.names).find(([, v]) => v.toLowerCase() === n); return e ? Number(e[0]) : null; };
  async function readTrace(f, nodeIp, sid) {
    const tb = await f.table(), I = (re) => tb.idx(re);
    const c = { t: I([/^(time|time[ _]?utc|timestamp|date[ _]?time)$/i, /time/i]), node: I([/^(node|ne|ne[ _]?name|element|traced[ _]?node)$/i]), dir: I([/^(direction|dir)$/i]), peer: I([/^(peer|peer[ _]?ip|peer[ _]?address|remote|peer[ _]?node)$/i, /peer/i]), from: I([/^(from|source|src)$/i]), to: I([/^(to|destination|dst)$/i]), ifc: I([/^(interface|if|protocol|reference[ _]?point)$/i]), msg: I([/^(message|msg|message[ _]?(type|name)|event)$/i]), seq: I([/^(gtp[ _]?seq|sequence|seq[ _]?(no|num)?)$/i]), ebi: I([/^(ebi|e-?rab([ _]?id)?|bearer)$/i]), mid: I([/^(mme|amf)[ _]?ue[ _]?(s1ap|ngap)[ _]?id$/i]), eid: I([/^(enb|ran|gnb)[ _]?ue[ _]?(s1ap|ngap)[ _]?id$/i]), cell: I([/^(cell|ecgi|ncgi|cell[ _]?id)$/i]), det: I([/^(details?|decoded|info|description|ies?)$/i]) };
    const idc = tb.headers.map((h, i) => (TK.mask.idColumn(h) ? i : -1)).filter((i) => i >= 0);
    if (c.t < 0 || c.msg < 0) return { msgs: [], rows: tb.rows.length, bad: true };
    const msgs = [];
    tb.rows.forEach((r, k) => {
      const t = TK.parseTime(g(r, c.t)); if (!Number.isFinite(t)) return;
      const node = g(r, c.node), dir = g(r, c.dir).toLowerCase(), peer = g(r, c.peer), own = nodeIp(node) || node || "trace node";
      let src = g(r, c.from), dst = g(r, c.to); if (!src || !dst) { if (/^r|in/.test(dir)) { src = peer; dst = own; } else { src = own; dst = peer; } }
      const ifc = g(r, c.ifc), proto = protoOfIfc(ifc), name = g(r, c.msg), det = TK.mask.text(g(r, c.det)), sub = idc.length ? TK.mask.value(g(r, idc[0]), TK.mask.typeOf(tb.headers[idc[0]])) : "";
      const m = { sid, i: k, t, src, dst, proto, name, label: name, det, ifc, trace: { ue: sub, mid: g(r, c.mid), eid: g(r, c.eid), cell: g(r, c.cell), ebi: g(r, c.ebi) }, fromTrace: true };
      if (proto === "GTPv2") { m.type = gtpType(name); const s = g(r, c.seq); m.seq = /^0x/i.test(s) ? parseInt(s, 16) : Number(s); const cm = /cause\s*#?\s*(\d{1,3})/i.exec(det); if (cm) m.cause = Number(cm[1]); m.key = Number.isFinite(m.seq) && m.type ? `GTP|${m.type}|${m.seq}` : null; }
      if (proto === "S1AP" || proto === "NGAP") { m.proc = name.replace(/\s*(request|response|failure|command|complete|indication)$/i, "").replace(/\s+/g, ""); m.pdu = /request|command|indication$/i.test(name) ? 0 : /failure$/i.test(name) ? 2 : 1; m.fail = /fail|unsuccessful|reject/i.test(det) || m.pdu === 2; const cm = /cause\s*:?\s*((?:radioNetwork|transport|nas|protocol|misc)\s*:\s*[a-z0-9-]+)/i.exec(det); if (cm) m.apCause = cm[1].replace(/\s*:\s*/, ": "); }
      msgs.push(m);
    });
    return { msgs, rows: tb.rows.length, masked: idc.length };
  }

  /* ---------- identities: subscriber numbers and the UE's own address ---------- */
  function ueStandIn(ip, salt) {   // same digit count per octet, so lengths and offsets in the capture stay intact
    const o = ip.split(".").map(Number), s = TK.hash32(salt + ip);
    const f = (v, k) => { const r = (s >>> k) % 997; return v < 10 ? (v * 3 + 5 + r) % 10 : v < 100 ? 10 + ((v - 10) * 7 + 31 + r) % 90 : 100 + ((v - 100) * 11 + 47 + r) % 156; };
    return [o[0], o[1], f(o[2], 3), f(o[3], 11)].join(".");
  }
  const ipLinkOffset = (pkt) => { const d = pkt.data; if (pkt.link === 1) { let o = 14, et = (d[12] << 8) | d[13]; while ((et === 0x8100 || et === 0x88a8) && o + 4 <= d.length) { et = (d[o + 2] << 8) | d[o + 3]; o += 4; } return o; } return { 113: 16, 276: 20, 101: 0, 12: 0, 14: 0, 228: 0, 229: 0, 0: 4, 108: 4 }[pkt.link]; };
  function maskUeInPacket(pkt, map) {   // pkt: a copy; rewrite the UE address in the IP header, in Framed-IP-Address and in text (SDP, Contact, flow descriptions)
    const d = pkt.data, o = ipLinkOffset(pkt); let n = 0; if (o === undefined || o + 20 > d.length || (d[o] >> 4) !== 4) return n;
    const sw = (pos) => { const ip = Array.from(d.subarray(pos, pos + 4)).join("."); const to = map.get(ip); if (to) { d.set(to.split(".").map(Number), pos); n++; } };
    sw(o + 12); sw(o + 16);
    d[o + 10] = 0; d[o + 11] = 0; const ihl = (d[o] & 15) * 4; const c = TK.gen.sum16(d.subarray(o, o + ihl)); d[o + 10] = c >> 8; d[o + 11] = c & 255;
    const l = TK.pcap.dissect({ data: d, link: pkt.link }); if (!l) return n;
    const bodies = l.l4 === "SCTP" ? (l.chunks || []).map((x) => x.data).filter(Boolean) : l.payload ? [l.payload] : [];
    for (const b of bodies) {
      if (TK.diam.isHeader(b)) { const walk = (u8) => TK.diam.avps(u8, 0, u8.length).forEach((a) => { if (GROUPED.has(a.code)) walk(a.data); else if (a.code === 8 && a.data.length === 4) { const ip = Array.from(a.data).join("."), to = map.get(ip); if (to) { a.data.set(to.split(".").map(Number)); n++; } } else if (a.code === 444 || a.code === 1 || a.code === 701) TK.pcap.maskDigits(a.data, 0, a.data.length, 5); }); walk(b.subarray(20)); }
      const txt = new TextDecoder("latin1").decode(b);
      map.forEach((to, ip) => { let at = txt.indexOf(ip); while (at >= 0) { const before = txt[at - 1], after = txt[at + ip.length]; if (!/[\d.]/.test(before || "") && !/\d/.test(after || "")) { for (let k = 0; k < to.length; k++) b[at + k] = to.charCodeAt(k); n++; } at = txt.indexOf(ip, at + 1); } });
    }
    if (l.l4 === "UDP" && l.payload) { const off = l.payload.byteOffset - d.byteOffset; d[off - 2] = 0; d[off - 1] = 0; }
    return n;
  }

  /* ---------- run ---------- */
  async function run(ctx) {
    const F = ctx.files, files = [].concat(F.ims || [], F.ran || [], F.core || [], F.dia || []);
    if (!files.length) ctx.fail("Captures from the call's interfaces are needed: one is enough to start, every interface gives the whole call.", [{ what: "SIP captures", how: "IMS probe or SBC/P-CSCF trace, PCAP, a few minutes around the call." }, { what: "S1AP or NGAP", how: "RAN-side probe, or the MME/AMF UE trace exported from the OSS." }, { what: "GTP and PFCP", how: "Packet-core probe or node capture." }, { what: "Diameter", how: "DSC/DEA or PCRF-side probe: Gx, Rx, S6a." }]);
    ctx.step(0, "run");
    // node list and capture plan
    const nodeMap = new Map(), byName = new Map(), plan = new Map();
    for (const f of F.plan || []) for (const tb of await f.sheets()) {
      const I = (re) => tb.idx(re), ip = I([/^(ip|ip[ _]?address|address|addr)$/i]), nd = I([/^(node|name|ne|node[ _]?name)$/i]), ifc = I([/^(interface|interfaces|if)$/i]), fi = I([/^(file|file[ _]?name|capture)$/i]), pr = I([/^(probe|source|capture[ _]?point)$/i]), ck = I([/^(clock|clock[ _]?source|time[ _]?source|sync)$/i]), lo = I([/^(location|at|node)$/i]);
      if (ip >= 0 && nd >= 0) tb.rows.forEach((r) => { const a = g(r, ip), n = g(r, nd); if (a && n) { nodeMap.set(a, { name: n, ifc: g(r, ifc) }); byName.set(n.toUpperCase(), a); } });
      if (fi >= 0) tb.rows.forEach((r) => plan.set(g(r, fi).toLowerCase(), { probe: g(r, pr), clock: g(r, ck), at: g(r, lo) }));
    }
    const nodeIp = (name) => byName.get(String(name).toUpperCase());
    // read every source on its own clock
    const S = []; let packets = 0, rows = 0; const notes = [];
    for (const f of files) {
      const p = plan.get(f.name.toLowerCase()) || {}, src = { id: S.length, file: f.name, name: p.probe || f.name.replace(/\.[^.]+$/, ""), clock: p.clock || "", at: p.at || "", msgs: [] };
      if (/\.(pcapng?|cap)$/i.test(f.name) || f.kind === "pcap") {
        let cap; try { cap = f.pcap(); } catch (e) { notes.push(`${f.name}: ${e.message}`); ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
        const ig = TK.pcap.integrity(cap); ig.lines.forEach((l) => { ctx.log(`${f.name}: ${l}`, "w"); notes.push(`${f.name}: ${l}`); });
        const dec = TK.pcap.decode(cap); packets += cap.packets.length;
        dec.msgs.forEach((m) => { m.sid = src.id; m.pkt = cap.packets[m.i]; m.link = cap.link; src.msgs.push(m); });
        Object.assign(src, { kind: "capture", n: cap.packets.length, link: cap.link, from: ig.start, to: ig.end });
      } else {
        const tr = await readTrace(f, nodeIp, src.id); rows += tr.rows;
        if (tr.bad) { notes.push(`${f.name}: no time and message columns`); ctx.log(`${f.name}: a trace export needs a time and a message column`, "w"); continue; }
        src.msgs = tr.msgs; Object.assign(src, { kind: "trace export", n: tr.rows, from: Math.min(...tr.msgs.map((m) => m.t)), to: Math.max(...tr.msgs.map((m) => m.t)) });
      }
      S.push(src);
    }
    if (!S.some((s) => s.msgs.length)) ctx.fail("No SIP, Diameter, GTPv2, PFCP, S1AP or NGAP messages were found.", [{ what: "Signalling captures", how: "Check the capture filter: user-plane only captures carry no call signalling." }]);
    ctx.step(0, notes.length ? "warn" : "ok", `${S.length} sources: ${S.map((s) => `${s.name} (${s.kind}, ${TK.fmt(s.n)} ${s.kind === "capture" ? "packets" : "rows"}${s.clock ? ", " + s.clock : ""})`).join("; ")}${notes.length ? `; ${notes.length} integrity note(s) in the log` : ""}`);

    // identities
    ctx.step(1, "run");
    const all0 = S.flatMap((s) => s.msgs), ue = new Set();
    all0.forEach((m) => {
      if (m.proto === "SIP") { m.from = TK.mask.text(m.from); m.to = TK.mask.text(m.to); m.pai = TK.mask.text(m.pai); const pcv = (m.headers && m.headers["p-charging-vector"]) || []; const im = /icid-value="?([^";\s]+)/i.exec(pcv.join(";")); if (im) m.icid = im[1]; if (m.req && !nodeMap.has(m.src)) ue.add(m.src); if (!m.req && !nodeMap.has(m.dst)) ue.add(m.dst); }
      if (m.proto === "Diameter") { m.x = diaWalk(m.avps || [], { flows: [], rules: [], reported: [], actions: [] }, []); if (m.x.framed) ue.add(m.x.framed); if (m.userName) m.userName = TK.mask.value(m.userName, "imsi"); if (m.subscriptionId) m.subscriptionId = TK.mask.value(m.subscriptionId, "msisdn"); }
      if (m.proto === "GTPv2" && !m.fromTrace) { m.x = gtpExtra(m); if (m.imsi) m.imsi = TK.mask.value(m.imsi, "imsi"); }
      if (m.proto === "PFCP" && m.imsi) m.imsi = TK.mask.value(m.imsi, "imsi");
    });
    const ueList = Array.from(ue).filter((a) => !nodeMap.has(a)), UE = new Map(), usedIn = new Set(ueList);   // a stand-in is never someone else's real address
    ueList.forEach((a) => { let k = 0, v; do { v = ueStandIn(a, `${TK.mask.salt}#${k++}`); } while (usedIn.has(v) && k < 60); usedIn.add(v); UE.set(a, v); });
    const ueText = (s) => { let o = String(s || ""); UE.forEach((to, ip) => (o = o.split(ip).join(to))); return o; };
    all0.forEach((m) => { if (m.det) m.det = ueText(m.det); if (m.x && m.x.flows) m.x.flowsShown = m.x.flows.map(ueText); });
    ctx.step(1, "ok", `${TK.fmt(TK.mask.count)} identity fields masked on arrival (${Object.entries(TK.mask.byType).map(([k, v]) => `${k} ${v}`).join(", ") || "none found"}); ${plural(UE.size, "UE address")} replaced by stand-ins in every output`);

    // clock offsets from messages two sources both saw
    ctx.step(2, "run");
    all0.forEach((m) => {
      if (m.key !== undefined) return;
      if (m.proto === "Diameter") m.key = `DIA|${m.code}|${m.req ? 1 : 0}|${m.hbh}|${m.e2e}`;
      else if (m.proto === "GTPv2") m.key = `GTP|${m.type}|${m.seq}`;
      else if (m.proto === "SIP") m.key = `SIP|${m.callId}|${m.cseq}|${m.method}|${m.status || ""}|${m.src}|${m.dst}`;
      else if (m.proto === "PFCP") m.key = `PFCP|${m.type}|${m.seq}|${m.seid === null ? "" : m.seid}`;
      else m.key = null;
    });
    const byKey = new Map(); all0.forEach((m) => { if (!m.key) return; if (!byKey.has(m.key)) byKey.set(m.key, new Map()); const per = byKey.get(m.key); if (!per.has(m.sid)) per.set(m.sid, m); });
    const P = new Map();
    byKey.forEach((per) => { const ms = Array.from(per.values()); for (let x = 0; x < ms.length; x++) for (let y = x + 1; y < ms.length; y++) { let a = ms[x], b = ms[y]; if (a.sid > b.sid) [a, b] = [b, a]; const d = b.t - a.t; if (Math.abs(d) > 600000) continue; const k = `${a.sid}|${b.sid}`; if (!P.has(k)) P.set(k, { i: a.sid, j: b.sid, dirs: new Map(), n: 0, protos: new Set() }); const e = P.get(k), dk = `${a.src}>${a.dst}`; if (!e.dirs.has(dk)) e.dirs.set(dk, { rev: `${a.dst}>${a.src}`, d: [] }); e.dirs.get(dk).d.push(d); e.n++; e.protos.add(a.proto); } });
    P.forEach((e) => {
      const meds = Array.from(e.dirs.entries()).map(([k, v]) => ({ k, rev: v.rev, m: TK.median(v.d), n: v.d.length, d: v.d }));
      const pair = meds.find((a) => meds.some((b) => b.k === a.rev));
      if (pair) { const back = meds.find((b) => b.k === pair.rev); e.off = (pair.m + back.m) / 2; e.transit = Math.abs(pair.m - back.m) / 2; e.both = true; }
      else { e.off = TK.median(meds.flatMap((a) => a.d)); e.transit = null; e.both = false; }
      const res = meds.flatMap((a) => a.d.map((d) => Math.abs(Math.abs(d - e.off) - (e.transit || 0)))); e.spread = res.length ? Math.max(...res) : 0;
    });
    const gps = S.find((s) => /gps|ptp|pps|gnss|1588/i.test(s.clock)), conn = (s) => Array.from(P.values()).filter((e) => e.i === s.id || e.j === s.id).reduce((a, e) => a + e.n, 0);
    const ref = gps || S.slice().sort((a, b) => conn(b) - conn(a))[0];
    const off = new Map([[ref.id, 0]]), via = new Map(), queue = [ref.id];
    while (queue.length) { const i = queue.shift(); P.forEach((e) => { const other = e.i === i ? e.j : e.j === i ? e.i : null; if (other === null || off.has(other)) return; off.set(other, off.get(i) + (e.i === i ? e.off : -e.off)); via.set(other, e); queue.push(other); }); }
    S.forEach((s) => { s.off = off.has(s.id) ? off.get(s.id) : null; s.via = via.get(s.id) || null; });
    const unaligned = S.filter((s) => s.off === null);
    all0.forEach((m) => { const s = S[m.sid]; m.ta = m.t - (s.off || 0); m.raw = m.t; });
    ctx.step(2, unaligned.length ? "warn" : "ok", `reference: ${ref.name}${ref.clock ? ` (${ref.clock})` : ""}; ${S.filter((s) => s !== ref && s.off !== null).map((s) => `${s.name} ${sgn(s.off)} ms from ${plural(s.via.n, "shared message")}${s.via.both ? `, one-way transit ${TK.fmt(s.via.transit, 1)} ms` : ""}`).join("; ") || "no other source"}${unaligned.length ? `; not measurable, no message shared with another source: ${unaligned.map((s) => s.name).join(", ")}` : ""}`);

    // one copy per message: the one caught nearest its sender, bytes preferred
    ctx.step(3, "run");
    const keep = [], merged = { n: 0 };
    const groups = new Map(); all0.forEach((m) => { if (!m.key) { keep.push(m); return; } if (!groups.has(m.key)) groups.set(m.key, []); groups.get(m.key).push(m); });
    groups.forEach((ms) => { ms.sort((a, b) => (a.pkt ? 0 : 1) - (b.pkt ? 0 : 1) || a.ta - b.ta); const k = ms[0]; k.copies = ms.map((x) => ({ sid: x.sid, t: x.raw, ta: x.ta })); const tr = ms.find((x) => x.trace); if (tr && !k.trace) { k.trace = tr.trace; k.det = k.det || tr.det; } merged.n += ms.length - 1; keep.push(k); });
    keep.forEach((m) => { if (!m.copies) m.copies = [{ sid: m.sid, t: m.raw, ta: m.ta }]; });
    const all = keep.sort((a, b) => a.ta - b.ta);
    TK.flow.pair(all, 3000);
    const lane = (a) => (UE.has(a) ? "UE" : nodeMap.has(a) ? nodeMap.get(a).name : a);
    all.forEach((m) => {
      m.a = lane(m.src); m.b = lane(m.dst); m.short = shortLabel(m);
      if (m.proto === "Diameter" && m.req && m.app === 16777238 && m.x && m.x.ruleFail) m.out = { ok: false, code: m.x.ruleFail, text: RULE_FAIL.v[m.x.ruleFail] || "Rule-Failure-Code " + m.x.ruleFail, ref: RULE_FAIL.ref, table: "Rule-Failure-Code" };
      if (m.proto === "Diameter" && m.req && m.code === 258 && m.app === 16777236 && m.x && m.x.actions.some((v) => SPEC_ACTION.bad.includes(v))) { const v = m.x.actions.find((y) => SPEC_ACTION.bad.includes(y)); m.out = { ok: false, code: v, text: SPEC_ACTION.v[v], ref: SPEC_ACTION.ref, table: "Specific-Action" }; }
      if (m.fromTrace && (m.proto === "S1AP" || m.proto === "NGAP")) m.out = m.pdu === 0 ? null : { ok: !m.fail, code: m.apCause || (m.fail ? "failed" : "ok"), text: m.apCause || (m.fail ? "failure in the trace text" : "success"), ref: AP_REF[m.proto], table: m.proto };
      if (m.fromTrace && m.proto === "GTPv2" && m.cause !== undefined) { const L = TK.std.lookup("GTPv2", m.cause); m.out = { ok: m.cause >= 16 && m.cause <= 63, code: m.cause, text: L.name, ref: L.ref, table: "GTPv2" }; }
      if (m.out && !m.out.ref && m.out.table && TK.std.tables[m.out.table]) m.out.ref = TK.std.lookup(m.out.table, m.out.code).ref;
    });
    const by = {}; all.forEach((m) => (by[m.proto] = (by[m.proto] || 0) + 1));
    ctx.step(3, "ok", `${Object.entries(by).map(([k, v]) => `${k} ${v}`).join(" · ")}; ${plural(merged.n, "copy")} of messages seen by two sources merged into one`);

    // stitched per call
    ctx.step(4, "run");
    const calls = stitch(all);
    const inCall = new Set(calls.flatMap((c) => c.msgs));
    ctx.step(4, calls.length ? "ok" : "warn", calls.length ? `${plural(calls.length, "call")}: ${calls.map((c) => `${hms(c.start)} ${c.fail ? "failed" : "completed"} (${c.msgs.length} messages)`).join(", ")}; linked by ${TK.uniq(calls.flatMap((c) => c.links.map((l) => l.by))).join(", ")}; ${all.length - inCall.size} message(s) outside any call (watchdogs, other sessions)` : "no SIP INVITE in the captures: the window is shown as one flow");
    if (!calls.length) calls.push({ id: 0, name: "All messages", start: all[0].ta, end: all[all.length - 1].ta, msgs: all, links: [], legs: [], fail: TK.flow.firstFail(all), kind: "window" });
    calls.forEach((c) => { c.first = c.msgs.find(TK.flow.isFail) || null; c.echo = c.first ? c.msgs.filter((m) => m !== c.first && m.ta >= c.first.ta && TK.flow.isFail(m)) : []; c.legs = legsOf(c, all); });
    const sel = (calls.find((c) => c.first) || calls[0]).id;
    const fc = calls.find((c) => c.id === sel);
    ctx.step(5, fc.first ? "warn" : "ok", fc.first ? `${fc.name}: ${fc.first.short} from ${fc.first.a} at ${hms(fc.first.ta)} UTC${fc.first.out && fc.first.out.text ? ` · ${fc.first.out.text}` : ""}; ${plural(fc.echo.length, "later failure")} are its echo${fc.legs.some((l) => !l.n) ? `; missing: ${fc.legs.filter((l) => !l.n).map((l) => l.leg).join(", ")}` : ""}` : "every request answered and accepted");
    return { S, ref, P, all, calls, sel, UE, nodeMap, unaligned, merged, packets, rows, ueText };
  }

  function stitch(all) {
    const calls = []; const dialogs = TK.groupBy(all.filter((m) => m.proto === "SIP" && m.callId), (m) => m.callId);
    dialogs.forEach((ms, cid) => {
      const inv = ms.find((m) => m.req === "INVITE"); if (!inv) return;
      const c = { id: calls.length, cid, msgs: new Set(ms), links: [{ by: "Call-ID", what: "SIP dialog", val: cid.length > 18 ? cid.slice(0, 8) + "…" : cid, n: ms.length }], start: ms[0].ta, end: ms[ms.length - 1].ta, ue: ms.find((m) => m.a === "UE" || m.b === "UE") ? "UE" : "" };
      const icid = (ms.find((m) => m.icid) || {}).icid, add = (m) => c.msgs.add(m);
      const W = (m) => m.ta >= c.start - 2000 && m.ta <= c.end + 10000;
      // Rx: the ICID the P-CSCF put in SIP, carried in AF-Charging-Identifier
      let aar = icid ? all.find((m) => m.proto === "Diameter" && m.app === 16777236 && m.code === 265 && m.req && m.x && m.x.icid === icid) : null, how = "ICID";
      if (!aar) { aar = all.find((m) => m.proto === "Diameter" && m.app === 16777236 && m.code === 265 && m.req && W(m) && m.x && m.x.framed && ms.some((s) => s.src === m.x.framed || s.dst === m.x.framed)); how = "UE address and time"; }
      let flows = [];
      if (aar) { const rx = all.filter((m) => m.proto === "Diameter" && m.sessionId === aar.sessionId); rx.forEach(add); flows = aar.x.flows.flatMap(flowKeys); c.links.push({ by: how, what: "Rx session", val: how === "ICID" ? icid : "", n: rx.length }); }
      // Gx: the rule whose flows carry this call's media
      const rars = all.filter((m) => m.proto === "Diameter" && m.app === 16777238 && m.req && m.x && m.x.rules.length && m.x.flows.some((f) => flowKeys(f).some((k) => flows.includes(k))) && W(m));
      const rules = new Set(rars.flatMap((m) => m.x.rules)), gx = new Set();
      all.forEach((m) => { if (m.proto !== "Diameter" || m.app !== 16777238 || !W(m)) return; if (rars.includes(m) || (m.x && m.x.reported.some((r) => rules.has(r)))) { gx.add(m); if (m.tx && m.tx.resp) gx.add(m.tx.resp); } });
      gx.forEach(add); if (gx.size) c.links.push({ by: "media flow", what: "Gx rule", val: Array.from(rules).join(", "), n: gx.size });
      // GTPv2: the dedicated bearer whose TFT carries the same flow
      const gtp = new Set(); let ebi = null, ctxTrace = null;
      all.forEach((m) => { if (m.proto !== "GTPv2" || !TK.gtp2.respOf[m.type] || !W(m)) return; const x = m.x || {}; const hit = (x.tfts || []).some((f) => flows.includes(`${f.rip}:${f.rport}>${f.lport}`)); if (!hit) return; gtp.add(m); if (m.tx && m.tx.resp) { gtp.add(m.tx.resp); const rx2 = m.tx.resp.x || gtpExtra(m.tx.resp); if (rx2.ebis.length) ebi = rx2.ebis[0]; } if (m.trace) ctxTrace = m.trace; if (m.tx && m.tx.resp && m.tx.resp.trace) ctxTrace = ctxTrace || m.tx.resp.trace; });
      gtp.forEach(add); if (gtp.size) c.links.push({ by: "TFT", what: "dedicated bearer", val: ebi !== null ? `EBI ${ebi}` : "", n: gtp.size });
      // radio side: the UE trace context of that bearer, or the E-RAB procedures between the bearer request and its answer
      const g0 = Array.from(gtp).sort((a, b) => a.ta - b.ta), lo = g0.length ? g0[0].ta - 500 : null, hi = g0.length ? g0[g0.length - 1].ta + 500 : null;
      const ap = all.filter((m) => (m.proto === "S1AP" || m.proto === "NGAP") && lo !== null && m.ta >= lo && m.ta <= hi && (ctxTrace && m.trace ? m.trace.ue === ctxTrace.ue && (!m.trace.ebi || String(m.trace.ebi) === String(ebi) || /^\d+$/.test(m.trace.ebi) === false) : /e-?rab|pdusession/i.test(m.name || m.procName || "")));
      const cell = (ap.find((m) => m.trace && m.trace.cell) || { trace: {} }).trace.cell || "";
      ap.forEach(add); if (ap.length) c.links.push({ by: ctxTrace ? "UE trace context" : "timing", what: "radio bearer", val: [ebi !== null ? `E-RAB ${ebi}` : "", cell ? `cell ${cell}` : ""].filter(Boolean).join(" · "), n: ap.length });
      c.msgs = Array.from(c.msgs).sort((a, b) => a.ta - b.ta); c.start = c.msgs[0].ta; c.end = c.msgs[c.msgs.length - 1].ta; c.cell = cell;
      c.fail = c.msgs.some(TK.flow.isFail);
      calls.push(c);
    });
    calls.sort((a, b) => a.start - b.start).forEach((c, i) => { c.id = i; c.name = `Call ${i + 1} · ${hms(c.start).slice(0, 8)} UTC`; });
    return calls;
  }
  function legsOf(c, all) {
    const nr = all.some((m) => m.proto === "NGAP" || m.proto === "PFCP" || m.proto === "HTTP/2");
    const L = nr ? [["SIP · Gm and Mw", (m) => m.proto === "SIP", "SIP at the P-CSCF or SBC"], ["Policy · Rx or N5", (m) => m.proto === "Diameter" && m.app === 16777236 || (m.proto === "HTTP/2" && /n5/i.test(m.ifc || "")), "Rx at the P-CSCF or PCF, or the PCF's N5 trace"], ["Policy · N7", (m) => m.proto === "HTTP/2" && /n7/i.test(m.ifc || ""), "the SMF or PCF trace with N7"], ["User plane control · N4", (m) => m.proto === "PFCP", "PFCP at the SMF or UPF"], ["Radio · N2", (m) => m.proto === "NGAP", "NGAP at the AMF, or the AMF UE trace"]]
      : [["SIP · Gm and Mw", (m) => m.proto === "SIP", "SIP at the P-CSCF or SBC"], ["Policy · Rx", (m) => m.proto === "Diameter" && m.app === 16777236, "Rx at the P-CSCF or PCRF side"], ["Policy · Gx", (m) => m.proto === "Diameter" && m.app === 16777238, "Gx at the PCRF or the gateway"], ["Bearer · S11 or S5", (m) => m.proto === "GTPv2", "GTPv2 at the S-GW or P-GW"], ["Radio · S1-MME", (m) => m.proto === "S1AP", "S1AP at the MME, or the MME UE trace from the OSS"]];
    return L.map(([leg, test, where]) => { const ms = c.msgs.filter(test); return { leg, n: ms.length, seen: TK.uniq(ms.flatMap((m) => m.copies.map((x) => x.sid))), where, from: c.start - 30000, to: c.end + 30000 }; });
  }

  /* ---------- views ---------- */
  const KIND = (n) => (n === "UE" ? 0 : /enb|gnb|ran|cell/i.test(n) ? 1 : /mme|amf/i.test(n) ? 2 : /gw|smf|upf|sgw|pgw/i.test(n) ? 3 : /pcrf|pcf/i.test(n) ? 4 : /p-?cscf|sbc/i.test(n) ? 5 : /cscf|tas|ims|mrf/i.test(n) ? 6 : 7);
  const teamOf = (n) => ["device or radio team", "RAN team", "core team (mobility)", "packet-core team", "policy team", "IMS team", "IMS team", "the owner of " + n][KIND(n)];
  function subOf(m, res) {
    if (m.unanswered) return "no answer";
    if (m.out && !m.out.ok) return `${m.out.table === "GTPv2" ? "cause " + m.out.code + " · " : ""}${m.out.text}`;
    if (m.proto === "SIP") { const hasSdp = /application\/sdp/i.test(((m.headers && m.headers["content-type"]) || []).join(",")) && m.len > 0; return m.req === "CANCEL" || m.req === "BYE" ? String(((m.headers && m.headers.reason) || [""])[0]).replace(/\s+/g, " ") : hasSdp ? (m.req ? "SDP offer" : "SDP answer") : ""; }
    if (m.proto === "Diameter") { if (m.x && m.x.rules.length) return `install ${m.x.rules.join(", ")}${m.x.qci ? ` · QCI ${m.x.qci}` : ""}`; if (m.code === 265 && m.req) return "voice media · ICID"; if (m.code === 275 && m.req) return "session ends"; return m.out && m.out.ok ? `${m.out.code} success` : ""; }
    if (m.proto === "GTPv2") { const x = m.x || {}; if (x.tfts && x.tfts.length) return `QCI ${x.qci || "?"} · TFT ${x.tfts.map((f) => `${f.rip}:${f.rport}`).join(", ")}`; return m.out && m.out.ok ? `cause ${m.out.code} · accepted` : ""; }
    if (m.fromTrace) return res.ueText(m.det || "").replace(/;.*$/, "").slice(0, 60);
    return "";
  }
  function ladderOf(c, res, max) {
    const lanes = TK.uniq(c.msgs.flatMap((m) => [m.a, m.b])).sort((a, b) => KIND(a) - KIND(b) || a.localeCompare(b)).map((id) => ({ id, label: id }));
    const t0 = c.msgs[0].ta; const rows = c.msgs.slice(0, max || 40).map((m) => ({ from: m.a, to: m.b, label: m.short, sub: subOf(m, res), fail: TK.flow.isFail(m), first: m === c.first, dash: !!(c.first && m.ta > c.first.ta && m !== c.first), t: `+${TK.fmt(m.ta - t0, 0)} ms` }));
    return { lanes, rows };
  }
  const ladderSvg = (c, res) => { const L = ladderOf(c, res, 40); return TK.viz.ladder(L.lanes, L.rows, { w: Math.max(900, L.lanes.length * 150) }); };
  function orderSvg(c, res) {
    const items = c.msgs.filter(TK.flow.isFail).map((m) => { const r = m.copies.slice().sort((a, b) => a.t - b.t)[0]; return { m, tr: r.t, srcR: res.S[r.sid].name }; });
    if (items.length < 2) return "";
    const L = items.slice().sort((a, b) => a.tr - b.tr), R = items.slice().sort((a, b) => a.m.ta - b.m.ta), w = 900, rh = 46, T = 40, cw = 330, h = T + items.length * rh + 6, x1 = cw + 6, x2 = w - cw - 6;
    let s = `<text x="0" y="16" class="vl">As captured · each source on its own clock</text><text x="${w - cw}" y="16" class="vl">On one clock · offsets measured</text>`;
    items.forEach((it) => { const i = L.indexOf(it), j = R.indexOf(it), y1 = T + i * rh + rh / 2 - 2, y2 = T + j * rh + rh / 2 - 2, red = it.m === c.first; s += `<path d="M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}" fill="none" stroke="${red ? "var(--red)" : "var(--line)"}" stroke-width="${red ? 3 : 2}"/>`; });
    const box = (it, x, y, first, tag, time, srcName) => `<rect x="${x}" y="${y}" width="${cw}" height="${rh - 8}" rx="8" fill="${first ? "var(--focus)" : "var(--soft)"}" stroke="${first ? tag : "none"}" stroke-width="1.5"/><text x="${x + 10}" y="${y + 16}" class="vl">${TK.viz.e(TK.viz.clip(it.m.short, 40))}</text><text x="${x + 10}" y="${y + 31}" class="vs">${TK.viz.e(`${time} · ${srcName}`)}</text>`;
    L.forEach((it, i) => (s += box(it, 0, T + i * rh, i === 0, "var(--amber)", hms(it.tr), it.srcR)));
    R.forEach((it, j) => (s += box(it, x2, T + j * rh, j === 0, "var(--red)", hms(it.m.ta), it.m.a + " → " + it.m.b)));
    return TK.viz.svg(w, h, s);
  }
  const offsetSvg = (res) => TK.viz.bars(res.S.map((s) => ({ label: s.name, sub: `${s.kind}${s.clock ? " · " + s.clock : ""}${s === res.ref ? " · reference" : ""}`, value: Math.max(Math.abs(s.off || 0), 0.001), text: s.off === null ? "not measured" : s === res.ref ? "0 ms" : `${sgn(s.off)} ms`, color: s === res.ref ? "var(--teal)" : s.off === null ? "var(--muted)" : Math.abs(s.off) > 100 ? "var(--amber)" : "var(--navy)" })), { lw: 300, vw: 120 });
  function timingRows(c) { return c.msgs.filter((m) => m.tx && m.tx.req === m && m.tx.resp).map((m) => ({ label: `${m.short.replace(/ Request$/, "")} to answer`, sub: `${m.a} → ${m.b}`, ms: m.tx.resp.ta - m.ta, fail: TK.flow.isFail(m.tx.resp), req: m })); }
  function timingSvg(c) {
    const inv = c.msgs.find((m) => m.req === "INVITE" && m.a === "UE");
    const r = timingRows(c).filter((x) => !/^SIP (ACK|PRACK)/.test(x.label) && !(inv && x.req === inv)).sort((a, b) => b.ms - a.ms).slice(0, 8); if (!r.length) return "";
    const fin = inv ? c.msgs.find((m) => m.proto === "SIP" && m.b === "UE" && m.status >= 200 && m.method === "INVITE") : null;
    const rows = (fin ? [{ label: `SIP INVITE to ${fin.status} at the UE`, sub: "the whole call setup, seen from the phone", ms: fin.ta - inv.ta, fail: fin.status >= 300 }] : []).concat(r);
    return TK.viz.bars(rows.map((x) => ({ label: x.label, sub: x.sub, value: x.ms, text: x.ms >= 1000 ? `${TK.fmt(x.ms / 1000, 2)} s` : `${TK.fmt(x.ms, 1)} ms`, color: x.fail ? "var(--red)" : "var(--teal)" })), { lw: 330, vw: 90 });
  }
  function render(res, el) {
    const box = TK.h("div");
    const sel = TK.h("select", { id: "callsel", style: { border: "1px solid var(--line)", borderRadius: "8px", padding: "6px 8px", background: "var(--surface)", maxWidth: "100%" }, onchange: (e) => { res.sel = Number(e.target.value); draw(); } },
      res.calls.map((c) => TK.h("option", { value: c.id, selected: res.sel === c.id }, `${c.first ? "✗" : "✓"} ${c.name} · ${c.first ? "first failure: " + c.first.short : "completed"} · ${c.msgs.length} messages`)));
    const draw = () => {
      box.innerHTML = ""; const c = res.calls.find((x) => x.id === res.sel) || res.calls[0];
      box.append(TK.ui.tiles([
        { k: "Sources on one clock", v: `${res.S.length - res.unaligned.length} of ${res.S.length}`, d: res.unaligned.length ? `not measured: ${res.unaligned.map((s) => s.name).join(", ")}` : `reference ${res.ref.name}`, state: res.unaligned.length ? "warn" : "good" },
        { k: "Messages in this call", v: TK.fmt(c.msgs.length), d: `${TK.uniq(c.msgs.map((m) => m.proto)).join(" · ")}`, state: "info" },
        { k: "First failure", v: c.first ? c.first.proto : "none", d: c.first ? `${c.first.a} → ${c.first.b} · ${c.first.out ? c.first.out.text : "no answer"}` : "every step accepted", state: c.first ? "bad" : "good" },
        { k: "Echo after it", v: TK.fmt(c.echo.length), d: c.first ? "failures later in the same call" : "–", state: c.echo.length ? "warn" : "good" },
      ]));
      const svg = ladderSvg(c, res);
      box.appendChild(TK.ui.card(`One call, every interface · ${c.name}`, svg, { svg, png: "Call_Ladder", src: `${c.msgs.length} messages from ${TK.uniq(c.msgs.flatMap((m) => m.copies.map((x) => x.sid))).length} sources on one clock · first failure outlined · dashed: after it` }));
      if (c.first) {
        const f = c.first, cell = c.cell || (f.trace && f.trace.cell);
        box.appendChild(TK.ui.findings([{ t: `First failure: ${f.short} · ${f.out ? f.out.text : "no answer"}`, x: `${f.a} → ${f.b} at ${TK.fmtTime(f.ta, { sec: true, ms: true })}${cell ? `, cell ${cell}` : ""}. ${plural(c.echo.length, "later failure")} (${c.echo.map((m) => m.short).join(", ")}) follow from it. Ticket to the ${teamOf(f.a)}, with the cell, the time and the cause attached.`, ref: f.out && f.out.ref ? f.out.ref : "request not answered within 3 s", tone: "red" }]));
      }
      const os = orderSvg(c, res); if (os) box.appendChild(TK.ui.card("Why one clock matters", os, { svg: os, png: "Clock_Order", src: "the failures of this call, in the order each source's clock puts them, and on one clock · first on the raw clocks outlined amber" }));
      const ts = timingSvg(c); if (ts) box.appendChild(TK.ui.card("Time spent on each step", ts, { svg: ts, png: "Step_Timing", src: "request to answer, on one clock" }));
      box.appendChild(TK.ui.card("How the call was stitched", TK.ui.table(["Linked by", "Leg", "Value", "Messages"], c.links.map((l) => [l.by, l.what, res.ueText(l.val || "–"), l.n]))));
      box.appendChild(TK.ui.card("Legs of the call", TK.ui.table(["Interface", "Messages", "Seen by", "Status"], c.legs.map((l) => [l.leg, l.n, l.seen.map((i) => res.S[i].name).join(", ") || "–", l.n ? TK.ui.pill("present", "green") : TK.ui.pill(`capture ${l.where}, ${hms(l.from).slice(0, 8)} to ${hms(l.to).slice(0, 8)} UTC`, "amber")]))));
    };
    el.append(TK.h("div.actions", { style: { marginTop: "0", marginBottom: "12px" } }, TK.h("label.setting", { for: "callsel" }, "Call"), sel), box);
    draw();
    const osv = offsetSvg(res); el.appendChild(TK.ui.card("Clock offsets, measured", osv, { svg: osv, png: "Clock_Offsets", src: "each source against the reference, from messages both saw in both directions; transit separated from offset" }));
    el.appendChild(TK.ui.card("Offsets in detail", TK.ui.table(["Source", "Clock", "Offset", "Measured against", "Shared messages", "One-way transit", "Largest residual"], res.S.map((s) => [s.name, s.clock || "not stated", s === res.ref ? "reference" : s.off === null ? "not measured" : `${sgn(s.off)} ms`, s.via ? res.S[s.via.i === s.id ? s.via.j : s.via.i].name : "–", s.via ? s.via.n : "–", s.via && s.via.both ? `${TK.fmt(s.via.transit, 2)} ms` : s.via ? "one direction only" : "–", s.via ? `${TK.fmt(s.via.spread, 2)} ms` : "–"]))));
  }

  /* ---------- deliverables ---------- */
  const cur = (res) => res.calls.find((c) => c.id === res.sel) || res.calls[0];
  async function ladderDoc(res, fmt) {
    const c = cur(res), svg = ladderSvg(c, res);
    if (fmt === "png") return (await TK.svgRaster(svg, "png", 2)).bytes;
    const blocks = [];
    if (c.first) blocks.push({ h: "First failure" }, { p: `${c.first.short} · ${c.first.out ? c.first.out.text : "no answer"} · ${c.first.a} → ${c.first.b} at ${TK.fmtTime(c.first.ta, { sec: true, ms: true })}${c.cell ? ` · cell ${c.cell}` : ""}. Reference: ${c.first.out && c.first.out.ref ? c.first.out.ref : "request not answered"}. ${plural(c.echo.length, "later failure")} follow from it: ${c.echo.map((m) => m.short).join(", ")}. Ticket to the ${teamOf(c.first.a)}.` });
    blocks.push({ h: "Clock offsets" }, { table: { headers: ["Source", "Clock", "Offset", "Shared messages", "One-way transit"], rows: res.S.map((s) => [s.name, s.clock || "not stated", s === res.ref ? "reference" : s.off === null ? "not measured" : `${sgn(s.off)} ms`, s.via ? String(s.via.n) : "–", s.via && s.via.both ? `${TK.fmt(s.via.transit, 2)} ms` : "–"]) } });
    blocks.push({ img: await TK.chartImg(svg, `${c.name} · every interface on one clock · first failure outlined, dashed after it`, "pdf") });
    const os = orderSvg(c, res); if (os) blocks.push({ h: "Why one clock matters" }, { img: await TK.chartImg(os, "The failures in raw-clock order and on one clock", "pdf") });
    blocks.push({ h: "Messages" }, { table: { headers: ["Time (UTC)", "From", "To", "Message", "Failure", "Seen by"], rows: c.msgs.map((m) => [hms(m.ta), m.a, m.b, m.short, TK.flow.isFail(m) ? failText(m) : "", m.copies.map((x) => res.S[x.sid].name).join(", ")]), flagCol: 4 } });
    return TK.pdf.write({ title: `Call ladder · ${c.name}`, subtitle: c.first ? `First failure: ${c.first.short} · ${c.first.out ? c.first.out.text : "no answer"}` : "No failing message", meta: TK.reportMeta(TK.S.ctx), blocks });
  }
  function mergedPcap(res) {
    const c = cur(res), pk = []; let n = 0;
    c.msgs.forEach((m) => { if (!m.pkt) return; const masked = TK.pcap.maskPacket({ ...m.pkt, link: m.link }).pkt; masked.link = m.link; n += maskUeInPacket(masked, res.UE); masked.t = m.pkt.t - (res.S[m.sid].off || 0); pk.push(masked); });
    const links = TK.uniq(pk.map((p) => p.link));
    const out = links.length === 1 ? pk : pk.map((p) => { const o = ipLinkOffset(p) || 0; return { t: p.t, data: p.data.subarray(o), orig: p.data.length - o }; });
    return TK.pcap.write(out.sort((a, b) => a.t - b.t), links.length === 1 ? links[0] : 101);
  }
  function timingBook(res) {
    const c = cur(res), t0 = c.msgs[0].ta;
    return TK.xlsx.write([
      { name: "Messages", headers: ["Time on one clock (UTC)", "ms from start", "ms from previous", "From", "To", "Protocol", "Message", "Outcome", "Failure", "Reference", "Kept copy from", "Time on that clock", "Offset applied ms", "Seen by"], rows: c.msgs.map((m, i) => [TK.fmtTime(m.ta, { sec: true, ms: true }), Math.round((m.ta - t0) * 10) / 10, i ? Math.round((m.ta - c.msgs[i - 1].ta) * 10) / 10 : 0, m.a, m.b, m.proto, m.short, m.out ? (m.out.ok ? "ok" : "failed") : m.unanswered ? "no answer" : "", TK.flow.isFail(m) ? failText(m) : "", m.out && m.out.ref ? m.out.ref : "", res.S[m.sid].name, TK.fmtTime(m.raw, { sec: true, ms: true }), Math.round((res.S[m.sid].off || 0) * 100) / 100, m.copies.map((x) => res.S[x.sid].name).join(", ")]), flagCol: 8 },
      { name: "Request to answer", headers: ["Request", "From", "To", "Sent (UTC)", "Answer", "ms"], rows: c.msgs.filter((m) => m.tx && m.tx.req === m).map((m) => [m.short, m.a, m.b, TK.fmtTime(m.ta, { sec: true, ms: true }), m.tx.resp ? m.tx.resp.short : "no answer", m.tx.resp ? Math.round((m.tx.resp.ta - m.ta) * 10) / 10 : ""]) },
      { name: "Clock offsets", headers: ["Source", "File", "Clock", "Offset ms", "Measured against", "Shared messages", "Both directions", "One-way transit ms", "Largest residual ms"], rows: res.S.map((s) => [s.name, s.file, s.clock || "not stated", s === res.ref ? 0 : s.off === null ? "not measured" : Math.round(s.off * 100) / 100, s.via ? res.S[s.via.i === s.id ? s.via.j : s.via.i].name : s === res.ref ? "reference" : "", s.via ? s.via.n : "", s.via ? (s.via.both ? "yes" : "no") : "", s.via && s.via.both ? Math.round(s.via.transit * 100) / 100 : "", s.via ? Math.round(s.via.spread * 100) / 100 : ""]) },
      { name: "Legs", headers: ["Interface", "Messages", "Seen by", "Status"], rows: c.legs.map((l) => [l.leg, l.n, l.seen.map((i) => res.S[i].name).join(", "), l.n ? "present" : `missing: capture ${l.where}, ${TK.fmtTime(l.from, { sec: true })} to ${TK.fmtTime(l.to, { sec: true })}`]) },
    ], { title: `Step timing · ${c.name}` });
  }

  TK.tool({
    code: "VOICE-06", name: "Call-Flow Tracer", cat: "Voice toolkit", kit: "VoLTE · VoNR", value: "Joins captures from several interfaces into one call ladder on one clock, and marks the first message that failed and the node that sent it.",
    intro: "Load a capture around the time of the call from as many interfaces as you have. SIP alone is enough to start. A short list of addresses, node names and clock sources makes the ladder easier to read.",
    /*who*/ who: "For engineers who chase a single failed call across the radio, core and IMS teams.", /*end*/
    /*limits*/ limits: [
      "The first failure in time is where to start, not proof of the cause. A silent fault before it leaves no message to mark.",
      "A clock can be corrected only when another source saw the same messages. If they were seen in one direction only, the travel time stays in the correction.",
      "A reply that no source captured looks the same as a request that nobody answered. Check the capture filter before you blame a node.",
      "Encrypted signalling cannot be read. Capture on the inside of IPsec or TLS.",
      "It is made for a few minutes around one call, not for a day of traffic.",
    ], /*end*/
    /*sources*/ sources: [
      ["RFC 3261", "https://www.rfc-editor.org/rfc/rfc3261", "SIP methods, responses and dialogs"],
      ["3GPP TS 29.214", "https://www.3gpp.org/dynareport/29214.htm", "the Rx interface and its Specific-Action values"],
      ["3GPP TS 29.212", "https://www.3gpp.org/dynareport/29212.htm", "the Gx interface and its rule failure codes"],
      ["3GPP TS 29.274", "https://www.3gpp.org/dynareport/29274.htm", "GTPv2 messages and causes"],
      ["3GPP TS 36.413", "https://www.3gpp.org/dynareport/36413.htm", "S1AP causes"],
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const c = r.calls.find((x) => x.id === r.sel) || r.calls[0], f = c.first, bad = r.calls.filter((x) => x.first).length, w = TK.sortBy(r.S.filter((s) => s.off), (s) => -Math.abs(s.off))[0], cell = c.cell ? ` for cell ${c.cell}` : "";
      const clock = w && Math.abs(w.off) >= 1 ? ` The clock of the ${w.name} was off by ${TK.fmt(Math.abs(w.off), 0)} ms and has been corrected.` : "";
      if (!f) return `${plural(r.calls.length, "call")} found, and every request in ${r.calls.length === 1 ? "it" : "them"} was answered and accepted.${clock}`;
      return `${r.calls.length > 1 ? `<b>${bad} of ${r.calls.length}</b> calls failed. ` : "The call failed. "}The first failure is <b>${f.short}</b> from <b>${f.a}</b>${cell}: ${f.out && f.out.text ? f.out.text : "no answer"}.${c.echo.length ? ` ${plural(c.echo.length, "failure")} on other interfaces came after it.` : ""}${clock}`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const c = r.calls.find((x) => x.id === r.sel) || r.calls[0], f = c.first, fs = c.msgs.filter(TK.flow.isFail), raw = (m) => Math.min(...m.copies.map((x) => x.t));
      const o = { packets: r.packets, trace_rows: r.rows, merged: r.merged.n, calls: r.calls.map((x) => `${x.msgs.length}${x.first ? " failed" : " ok"}`).join(", "), first_failure: f ? `${f.short} from ${f.a}` : "none", cause: f && f.out ? f.out.text : "", first_failure_ms: f ? f.ta - c.start : 0, later: c.echo.length, first_on_raw_clocks: fs.length ? fs.slice().sort((a, b) => raw(a) - raw(b))[0].short : "none" };
      r.S.forEach((s) => { if (s !== r.ref) { o[`offset ${s.name}`] = s.off === null ? "none" : s.off; o[`shared ${s.name}`] = s.via ? s.via.n : 0; } }); return o;
    }, /*end*/
    seeHint: "One call on one ladder, the first red arrow, and why one clock changes who gets the ticket",
    tz: 0,
    inputs: [
      { id: "ims", name: "SIP and RTP captures", get: "IMS probe or SBC/P-CSCF trace", fmt: "PCAP or PCAPNG · a few minutes around the call", accept: ".pcap,.pcapng,.cap" },
      { id: "ran", name: "S1AP or NGAP", get: "RAN-side probe, or the MME/AMF UE trace exported from the OSS", fmt: "PCAP, or CSV trace export: time, direction, peer, message, details", accept: ".pcap,.pcapng,.cap,.csv,.txt,.xlsx", optional: true },
      { id: "core", name: "GTP and PFCP captures", get: "Packet-core probe or node capture", fmt: "PCAP · same window", accept: ".pcap,.pcapng,.cap", optional: true },
      { id: "dia", name: "Diameter captures", get: "DSC/DEA or PCRF-side probe", fmt: "PCAP · Gx, Rx, S6a", accept: ".pcap,.pcapng,.cap", optional: true },
      { id: "plan", name: "Node list and capture plan", get: "Your capture plan", fmt: "CSV · ip, node, interface · file, probe, clock source", accept: ".csv,.xlsx,.txt", optional: true },
    ],
    steps: ["Integrity check", "Identities masked", "Clock offsets measured", "Decoded per protocol", "Stitched per call", "First failure marked"],
    miss: "If an interface has no message for the call, it is named together with the minutes to capture. The rest of the call is still shown.",
    sample, run, render,
    deliver: [
      { name: "Call_Ladder_Failed_Setup", fmt: ["png", "pdf"], desc: "The whole call on one ladder, with the first failure in red.", make: (res, f) => ladderDoc(res, f) },
      { name: "Merged_Masked_Capture", fmt: ["pcap"], desc: "All sources in one capture on one clock, with identities masked, for Wireshark.", make: async (res) => mergedPcap(res) },
      { name: "Step_Timing", fmt: ["xlsx"], desc: "The time between each message and the next.", make: async (res) => timingBook(res) },
    ],
    money: { terms: [{ id: "a", label: "Hours saved" }, { id: "b", label: "Hourly cost" }, { id: "c", label: "Minutes cut" }, { id: "d", label: "Calls lost per minute" }, { id: "e", label: "Revenue per call" }], ops: ["×", "+", "×", "×"], expr: "a*b+c*d*e", result: "Value per incident", note: "All five values are yours. The step times above show how long each part of the call took." },
    tech: [
      "A customer complaint about one call, when every team's own trace shows an error.",
      "Deciding which team gets the ticket, with the cell, the time and the cause attached.",
      "Checking how far the clock of a probe is off before its times are used in a report.",
      "Measuring which step made a call slow to set up.",
    ],
  });
})();
