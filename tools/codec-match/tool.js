/* DEC-05 Codec Match */
(function () {
  const NB = [4.75, 5.15, 5.9, 6.7, 7.4, 7.95, 10.2, 12.2], WB = [6.6, 8.85, 12.65, 14.25, 15.85, 18.25, 19.85, 23.05, 23.85], EV = [5.9, 7.2, 8, 9.6, 13.2, 16.4, 24.4, 32, 48, 64, 96, 128], BW = ["nb", "wb", "swb", "fb"], BN = ["narrowband", "wideband", "super-wideband", "fullband"], FIX = { 0: "PCMU/8000", 8: "PCMA/8000", 9: "G722/8000", 18: "G729/8000" };
  /* sample: calls over two or three legs, as a session border controller would log them; made up for this page */
  function sample() {
    const r = TK.rng(6505), body = (pts, port) => ["v=0", "o=- 1 1 IN IP4 192.0.2.10", "s=-", "c=IN IP4 192.0.2.10", "t=0 0", `m=audio ${port === undefined ? 49152 : port} RTP/AVP ${pts.map((p) => p[0]).join(" ")}`, ...pts.flatMap((p) => [`a=rtpmap:${p[0]} ${p[1]}`, ...(p[2] ? [`a=fmtp:${p[0]} ${p[2]}`] : [])]), "a=ptime:20"].join("\\n");
    const ev = [110, "EVS/16000/1", "br=5.9-24.4;bw=nb-swb"], ev1 = [110, "EVS/16000/1", "br=9.6-13.2;bw=swb"], io = [110, "EVS/16000/1", "evs-mode-switch=1;mode-set=0,1,2"], w = [104, "AMR-WB/16000/1", "octet-align=0"], w3 = [104, "AMR-WB/16000/1", "mode-set=0,1,2"], wo = [105, "AMR-WB/16000/1", "octet-align=1;mode-set=0,1,2"], n = [102, "AMR/8000/1", "mode-set=0,2,4,7"], n7 = [102, "AMR/8000/1", "mode-set=7"], a = [8, "PCMA/8000"], u = [0, "PCMU/8000"], te = [101, "telephone-event/8000"], tw = [100, "telephone-event/16000"];
    const P = [["EVS end to end", 13, [["phone A", [ev, w, n, tw], [ev1, tw]], ["phone B", [ev1, w, tw], [ev1, tw]]]], ["EVS to AMR-WB", 11, [["phone A", [ev, w, tw], [ev1, tw]], ["partner", [w3, n, tw], [w3, tw]]]], ["WB both", 8, [["phone A", [w, n, tw], [w, tw]], ["phone B", [w3, n, tw], [w3, tw]]]], ["to 3G", 9, [["phone A", [ev, w, n, te], [w, te]], ["3G side", [n, te], [n, te]]]], ["to fixed", 7, [["phone A", [w, n, te], [w, te]], ["3G side", [n, te], [n, te]], ["interconnect", [a, u, te], [a, te]]]], ["io", 5, [["phone A", [ev, w, tw], [io, tw]], ["partner", [wo, tw], [wo, tw]]]],
      ["set changed", 4, [["phone A", [w3, n, tw], [w, tw]], ["phone B", [w3, tw], [w3, tw]]]], ["no shared mode", 2, [["phone A", [n7, te], [n7, te]], ["old switch", [[102, "AMR/8000/1", "mode-set=0,2,4"], te], [[102, "AMR/8000/1", "mode-set=0,2,4"], te]]]], ["not offered", 2, [["phone A", [w, tw], [w, tw]], ["gateway", [n, a, te], [u, te]]]], ["refused", 2, [["phone A", [ev, w, tw], [w, tw]], ["gateway", [w, tw], [w]]]]];
    const L = []; P.forEach(([k, c, legs]) => { for (let i = 0; i < c; i++) L.push([r(), k, legs]); }); L.sort((x, y) => x[0] - y[0]); const rows = ["call,leg,leg_name,side,sdp"];
    L.forEach(([, k, legs], i) => legs.forEach(([nm, o, an], j) => { rows.push(`C${1001 + i},${j + 1},${nm},offer,"${body(o)}"`); rows.push(`C${1001 + i},${j + 1},${nm},answer,"${body(an, k === "refused" && j === 1 ? 0 : undefined)}"`); }));
    return { sdp: [{ name: "offers_and_answers.csv", data: rows.join("\n") }] };
  }
  const par = (s) => Object.fromEntries(String(s || "").split(";").map((x) => x.trim()).filter(Boolean).map((x) => { const i = x.indexOf("="); return i < 0 ? [x.toLowerCase(), "1"] : [x.slice(0, i).trim().toLowerCase(), x.slice(i + 1).trim()]; }));
  /* first audio line of a body: formats in the order written */
  function parse(t) {
    const L = String(t).replace(/\\r/g, "").replace(/\\n/g, "\n").split(/\r?\n/).map((x) => x.trim()), i = L.findIndex((l) => /^m=audio\s/i.test(l)); if (i < 0) return null;
    const m = L[i].split(/\s+/), f = m.slice(3), map = {}, fm = {}; let e = L.findIndex((l, k) => k > i && /^m=/.test(l)); if (e < 0) e = L.length;
    L.slice(i + 1, e).forEach((l) => { let q = /^a=rtpmap:(\d+)\s+(\S+)/i.exec(l); if (q) map[q[1]] = q[2]; q = /^a=fmtp:(\d+)\s+(.*)$/i.exec(l); if (q) fm[q[1]] = par(q[2]); });
    return { port: parseInt(m[1], 10), f: f.filter((p) => map[p] || FIX[p]).map((p) => { const [n, c] = (map[p] || FIX[p]).split("/"); return { pt: p, n: n.toUpperCase(), clk: Number(c) || 8000, p: fm[p] || {} }; }) };
  }
  const voice = (f) => !/^(TELEPHONE-EVENT|CN|RED)$/.test(f.n), rng = (s) => { const a = String(s).split("-").map(Number); return [a[0], a[a.length - 1]]; }, bwr = (s) => { const a = String(s).toLowerCase().split("-").map((x) => BW.indexOf(x)); return a.includes(-1) ? null : [a[0], a[a.length - 1]]; };
  const modes = (f) => { const all = f.n === "AMR" ? NB : WB; return f.p["mode-set"] ? TK.uniq(f.p["mode-set"].split(",").map(Number)).filter((x) => x >= 0 && x < all.length).sort((a, b) => a - b) : all.map((x, i) => i); };
  /* what one accepted format means */
  function mean(f) {
    const io = f.n === "EVS" && f.p["evs-mode-switch"] === "1", fam = io ? "AMR-WB" : f.n, x = { name: io ? "EVS in AMR-WB mode" : f.n, fam, io, oct: f.p["octet-align"] === "1" || f.p.crc === "1" };
    if (fam === "AMR" || fam === "AMR-WB") { x.modes = modes(io ? { n: "AMR-WB", p: f.p } : f); x.top = (fam === "AMR" ? NB : WB)[x.modes[x.modes.length - 1]]; x.band = fam === "AMR" ? 0 : 1; }
    else if (fam === "EVS") { const b = f.p.br || f.p["br-recv"], w = bwr(f.p.bw || f.p["bw-recv"] || "none"); x.br = b ? rng(b) : [5.9, w && w[1] === 0 ? 24.4 : 128]; x.top = x.br[1]; const lim = x.top < 9.6 ? 1 : x.top < 16.4 ? 2 : 3; x.band = Math.min(lim, w ? w[1] : 3); }
    else { x.band = fam === "G722" ? 1 : f.clk >= 48000 ? 3 : f.clk >= 32000 ? 2 : f.clk >= 16000 ? 1 : 0; x.top = { PCMU: 64, PCMA: 64, G722: 64, G729: 8 }[fam] || NaN; }
    return x;
  }
  function judge(o, a) {
    const out = { bad: [], warn: [] }; if (!a.port) { out.refused = true; return out; }
    const f = a.f.find(voice); if (!f) { out.refused = true; return out; } Object.assign(out, mean(f)); const same = o.f.filter((x) => x.n === f.n && x.clk === f.clk);
    if (!same.length) out.bad.push(["not offered", `${f.n} is in the answer but was not in the offer`]);
    else {
      const t = same.find((x) => (x.p["octet-align"] === "1") === (f.p["octet-align"] === "1") && (x.p["mode-set"] || "") === (f.p["mode-set"] || "")) || same.find((x) => x.pt === f.pt) || same[0], ms = (x) => (x.p["mode-set"] ? modes(x.n === "EVS" ? { n: "AMR-WB", p: x.p } : x).join(",") : "");
      if (/^AMR/.test(f.n)) { if ((t.p["octet-align"] === "1") !== (f.p["octet-align"] === "1")) out.bad.push(["packing changed", "octet-align differs between offer and answer"]); if (t.p["mode-set"] && ms(t) !== ms(f)) out.bad.push(["mode set changed", `offered ${ms(t)}, answered ${ms(f) || "none"}`]); }
      if (f.n === "EVS" && !out.io) { if (t.p.br) { const x = rng(t.p.br), y = f.p.br ? rng(f.p.br) : null; if (!y || y[0] < x[0] || y[1] > x[1]) out.bad.push(["rates outside the offer", `offered ${t.p.br}, answered ${f.p.br || "none"}`]); } if (t.p.bw) { const x = bwr(t.p.bw), y = f.p.bw ? bwr(f.p.bw) : null; if (x && (!y || y[0] < x[0] || y[1] > x[1])) out.bad.push(["bandwidth outside the offer", `offered ${t.p.bw}, answered ${f.p.bw || "none"}`]); } }
    }
    if (o.f.some((x) => x.n === "TELEPHONE-EVENT") && !a.f.some((x) => x.n === "TELEPHONE-EVENT")) out.warn.push(["no key tones", "telephone-event was offered and not answered"]);
    return out;
  }
  /* between two legs: straight through, repacked or transcoded */
  function joint(a, b) {
    if (a.fam !== b.fam) return { k: "transcode", x: `${a.name} to ${b.name}` };
    if (a.modes) { const s = a.modes.filter((m) => b.modes.includes(m)); if (!s.length) return { k: "transcode", x: "no mode in common" }; const top = (a.fam === "AMR" ? NB : WB)[s[s.length - 1]]; return a.oct !== b.oct || a.io !== b.io ? { k: "repack", x: a.io !== b.io ? "other frame format" : "other packing", top } : { k: "pass", x: "same frames", top }; }
    if (a.br) { const lo = Math.max(a.br[0], b.br[0]), hi = Math.min(a.br[1], b.br[1]); return lo > hi ? { k: "transcode", x: "no rate in common" } : { k: "pass", x: "same frames", top: hi }; }
    return { k: "pass", x: "same frames" };
  }
  async function run(ctx) {
    ctx.step(0, "run"); if (!ctx.files.sdp.length) ctx.fail("Offers and answers are needed.", [{ what: "SDP bodies", how: "A text file with the bodies in order (offer, answer, offer, answer along the path), or a CSV with call, leg, side and sdp." }]);
    const calls = new Map(), leg = (c, k, nm) => { if (!calls.has(c)) calls.set(c, new Map()); const m = calls.get(c); if (!m.has(k)) m.set(k, { k, nm: nm || `leg ${k}` }); return m.get(k); }; let bodies = 0, bad = 0;
    for (const f of ctx.files.sdp) {
      const txt = f.kind === "xlsx" || f.kind === "json" ? "" : f.text();
      if (/^v=0/m.test(txt) && !/^[^\n]*,[^\n]*sdp/i.test(txt)) { txt.split(/^(?=v=0)/m).filter((x) => /^v=0/.test(x)).forEach((b, i) => { const p = parse(b); bodies++; if (!p) { bad++; return; } leg(f.name.replace(/\.\w+$/, ""), Math.floor(i / 2) + 1)[i % 2 ? "a" : "o"] = p; }); continue; }
      const t = await f.table(), ic = t.idx([/^call/i, /session|dialog|id/i]), il = t.idx([/^leg$|leg.?(no|num|id)?$/i, /hop/i]), iN = t.idx([/leg.?name|name/i]), is = t.idx([/^side|offer|type|direction/i]), ib = t.idx([/sdp|body/i]);
      if (ic < 0 || il < 0 || is < 0 || ib < 0) ctx.fail(`${f.name} needs the columns call, leg, side and sdp.`, [{ what: "Columns", how: "side holds offer or answer; sdp holds the body with \\n for its line ends." }]);
      t.rows.forEach((x) => { const p = parse(x[ib]); bodies++; if (!p) { bad++; return; } leg(String(x[ic]).trim(), String(x[il]).trim(), iN >= 0 ? String(x[iN]).trim() : "")[/^a/i.test(String(x[is]).trim()) ? "a" : "o"] = p; });
    }
    ctx.step(0, bad ? "warn" : "ok", `${bodies} bodies read${bad ? `, ${bad} without an audio line` : ""}`);
    let half = 0; const list = [];
    calls.forEach((m, c) => { const all = [...m.values()].sort((a, b) => (Number(a.k) || 0) - (Number(b.k) || 0)); if (all.some((l) => !l.o || !l.a)) { half++; return; }
      const legs = all.map((l) => Object.assign({ nm: l.nm }, judge(l.o, l.a))), ref = legs.some((l) => l.refused), js = ref ? [] : legs.slice(1).map((l, i) => joint(legs[i], l)), bads = legs.flatMap((l) => l.bad.map((b) => [l.nm, ...b])), tops = legs.map((l) => l.top).concat(js.map((j) => j.top)).filter(Number.isFinite);
      list.push({ c, legs, js, ref, bads, warns: legs.flatMap((l) => l.warn.map((b) => [l.nm, ...b])), tr: js.filter((j) => j.k === "transcode").length, rp: js.filter((j) => j.k === "repack").length, band: ref ? -1 : Math.min(...legs.map((l) => l.band)), top: Math.min(...tops), key: ref ? "refused" : legs.map((l) => l.name).join(" > ") + "|" + js.map((j) => j.k[0]).join("") }); });
    if (!list.length) ctx.fail("No call has both an offer and an answer on every leg.", [{ what: "Pairs", how: "Each leg needs its offer and its answer. In a text file they must stand in that order." }]);
    ctx.step(1, "ok", `${list.length} calls, ${TK.sum(list.map((c) => c.legs.length))} legs settled${half ? `; ${half} calls with half a pair left out` : ""}`);
    const clash = list.filter((c) => c.bads.length), tr = list.filter((c) => c.tr), ref = list.filter((c) => c.ref); ctx.step(2, clash.length ? "bad" : "ok", `${clash.length} calls with an answer that breaks the offer`); ctx.step(3, tr.length ? "warn" : "ok", `${tr.length} calls are transcoded`);
    const paths = [...TK.groupBy(list, (c) => c.key)].map(([k, cs]) => ({ k, n: cs.length, c: cs[0], cs })).sort((a, b) => b.n - a.n || (a.k < b.k ? -1 : 1)), ok = list.length - ref.length;
    return { list, paths, half, clash, tr, ref, ok, points: TK.sum(list.map((c) => c.tr)), wide: list.filter((c) => c.band >= 1).length, legs: TK.sum(list.map((c) => c.legs.length)) };
  }
  const BC = ["var(--amber)", "var(--teal)", "var(--blue)", "var(--purple)"], JC = { pass: "var(--green)", repack: "var(--amber)", transcode: "var(--red)" }, JT = { pass: "straight", repack: "repack", transcode: "transcode" }, rate = (v) => (Number.isFinite(v) ? `${v} kbit/s` : "rate not set");
  /* own picture: the road each kind of call takes, with the points where the voice is decoded and coded again */
  function road(res) {
    const ps = res.paths.filter((p) => !p.c.ref).slice(0, 10), w = 920, k = Math.max(1, ...ps.map((p) => p.c.legs.length)), L = 84, gap = 104, bw = Math.min(230, (w - L - 110 - (k - 1) * gap) / k), rh = 74; let s = "";
    ps.forEach((p, i) => { const y = 6 + i * rh; s += `<text x="0" y="${y + 28}" class="vt">${p.n}</text><text x="0" y="${y + 45}" class="vs">${p.n === 1 ? "call" : "calls"}</text>`;
      p.c.legs.forEach((l, j) => { const x = L + j * (bw + gap); s += `<rect x="${x}" y="${y + 6}" width="${bw}" height="50" rx="9" fill="${BC[l.band]}"/><text x="${x + 12}" y="${y + 27}" class="vb">${TK.esc(TK.viz.fit(l.name, 12, true, bw - 20))}</text><text x="${x + 12}" y="${y + 45}" class="vb" style="font-weight:500">${TK.esc(TK.viz.fit(`${l.nm}, ${rate(l.top)}`, 12, false, bw - 18))}</text>`; const q = p.c.js[j]; if (q) { const cx = x + bw + gap / 2; s += `<line x1="${x + bw}" x2="${x + bw + gap}" y1="${y + 31}" y2="${y + 31}" stroke="${JC[q.k]}" stroke-width="4"${q.k === "pass" ? "" : ' stroke-dasharray="6 4"'}/><text x="${cx}" y="${y + 21}" text-anchor="middle" class="vs" fill="${JC[q.k]}">${JT[q.k]}</text>${q.k === "transcode" ? `<path d="M${cx} ${y + 22}l9 9l-9 9l-9 -9z" fill="var(--red)"/>` : q.k === "repack" ? `<rect x="${cx - 6}" y="${y + 25}" width="12" height="12" fill="var(--amber)"/>` : ""}`; } });
      const x = L + p.c.legs.length * (bw + gap) - gap + 14; if (x < w - 80) s += `<text x="${x}" y="${y + 27}" class="vs">heard as</text><text x="${x}" y="${y + 44}" class="vl">${BN[p.c.band]}</text>`; });
    const y = 14 + ps.length * rh; BN.forEach((t, i) => { s += `<rect x="${L + i * 150}" y="${y}" width="12" height="12" rx="2" fill="${BC[i]}"/><text x="${L + 18 + i * 150}" y="${y + 11}" class="vs">${t}</text>`; });
    return TK.viz.svg(w, y + 18, s);
  }
  const wide = (n) => { n.querySelectorAll(".vizbox svg").forEach((v) => { v.style.minWidth = "780px"; }); return n; };
  const CH = ["Call", "Codecs along the path", "Transcoded", "Repacked", "Heard as", "Highest rate", "Trouble"], cr = (c) => [c.c, c.ref ? c.legs.map((l) => (l.refused ? "refused" : l.name)).join(", ") : c.legs.map((l) => l.name).join(", "), c.tr, c.rp, c.ref ? "no speech" : BN[c.band], c.ref ? "" : rate(c.top), c.ref ? "a leg was refused" : c.bads.concat(c.warns).map((b) => `${b[0]}: ${b[1]}`).join("; ") || "none"];
  TK.tool({
    code: "DEC-05", name: "Codec Match", cat: "Quick checks",
    value: "Reads the offers and answers of a call, says which codec, bandwidth and modes were agreed on each leg, and finds the points where the voice is transcoded.",
    who: "For voice core, interconnect and border controller engineers.",
    intro: "Load SDP bodies as text, in the order offer, answer, offer, answer along the path, or a CSV of many calls. Each leg is settled first, then the legs are compared with each other.",
    inputs: [{ id: "sdp", name: "Offers and answers", get: "a SIP trace, or the call log of the border controller", fmt: "Text with one or more SDP bodies, or CSV: call, leg, leg_name, side (offer or answer), sdp", accept: ".txt,.sdp,.csv,.xlsx" }],
    steps: ["Read the bodies", "Settle each leg", "Hold the answer against the offer", "Compare the legs"],
    miss: "A call with an offer or an answer missing on any leg is left out and counted, because its path is not known.",
    limits: ["It reads what was agreed, not the packets: a phone may send a lower mode than the highest one agreed.", "The first voice codec in the answer is taken as the one in use.", "Only the first audio line of each body is read. Later changes in the call need their own pair."],
    sources: [["IETF RFC 3264", "https://www.rfc-editor.org/rfc/rfc3264.html", "offer and answer"], ["IETF RFC 4867", "https://www.rfc-editor.org/rfc/rfc4867.html", "AMR and AMR-WB: a mode set in the offer is returned unchanged or the format is refused"], ["3GPP TS 26.445", "https://www.3gpp.org/dynareport/26445.htm", "EVS: rates and bandwidths in the answer stay inside those offered"]],
    useTz: false, sample, run,
    facts: (r) => ({ calls: r.list.length, legs: r.legs, transcoded_calls: r.tr.length, transcoding_points: r.points, repacked_calls: r.list.filter((c) => c.rp).length, clash_calls: r.clash.length, clash_list: r.clash.map((c) => c.c).sort().join(" "), wideband_or_better: r.wide, refused: r.ref.length, common_path: r.paths.find((p) => !p.c.ref) ? r.paths.find((p) => !p.c.ref).k.split("|")[0] : "" }),
    verdict: (r) => (r.tr.length ? `<b>${r.tr.length}</b> of ${r.ok} connected calls ${r.tr.length === 1 ? "is" : "are"} transcoded on the way. ` : `None of the ${r.ok} connected calls is transcoded. `) + `${r.wide} ${r.wide === 1 ? "keeps" : "keep"} wideband or better from end to end.` + (r.clash.length ? ` In <b>${r.clash.length}</b> ${r.clash.length === 1 ? "call" : "calls"} the answer does not respect the offer, mostly ${[...TK.groupBy(r.clash.flatMap((c) => c.bads), (b) => b[1])].sort((a, b) => b[1].length - a[1].length)[0][0]}.` : " Every answer respects its offer.") + (r.ref.length ? ` ${r.ref.length} ${r.ref.length === 1 ? "call was" : "calls were"} refused.` : ""),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Calls transcoded", v: String(res.tr.length), d: `of ${res.ok} connected`, state: res.tr.length ? "warn" : "good" }, { k: "Wideband end to end", v: res.ok ? TK.pct(res.wide / res.ok, 0) : "none", d: `${res.wide} calls`, state: "info" }, { k: "Answer breaks the offer", v: String(res.clash.length), d: res.clash.length ? "calls to look at" : "none", state: res.clash.length ? "bad" : "good" }, { k: "Refused", v: String(res.ref.length), d: "no voice format agreed", state: res.ref.length ? "warn" : "good" }]));
      if (res.ok) { const v = road(res); el.append(wide(TK.ui.card("The road the voice takes", v, { svg: v, png: "codec_paths", src: "one row per kind of path; each box shows the highest rate agreed" }))); }
      const f = [...TK.groupBy(res.clash.flatMap((c) => c.bads.map((b) => ({ c: c.c, l: b[0], k: b[1], x: b[2] }))), (b) => b.k + b.l)].map(([, b]) => ({ t: `${b[0].l}: ${b[0].k} in ${b.length} ${b.length === 1 ? "call" : "calls"}`, x: `${b[0].x}. Calls ${b.slice(0, 6).map((q) => q.c).join(", ")}${b.length > 6 ? " and more" : ""}.`, tone: "red" })); if (f.length) el.append(TK.ui.findings(f));
      el.append(TK.ui.card("Call by call", TK.ui.table(CH, TK.sortBy(res.list, (c) => c.bads.length * 10 + c.tr * 3 + (c.ref ? 5 : 0), true).map(cr), { max: 20 })));
    },
    deliver: [
      { name: "Codec_path_report", fmt: ["pdf", "docx"], desc: "The paths, the transcoding points and the answers that break their offer.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Codec path report", subtitle: `${res.tr.length} of ${res.ok} connected calls transcoded`, meta: TK.reportMeta(ctx), blocks: [...(res.ok ? [{ svg: road(res), caption: "The road the voice takes" }] : []), { h: "Calls with trouble" }, { table: { headers: CH, rows: res.list.filter((c) => c.ref || c.bads.length || c.warns.length).slice(0, 40).map(cr) } }] }, fmt) },
      { name: "Calls_and_codecs", fmt: ["csv", "xlsx"], desc: "Every call with its codecs, joints, bandwidth, highest rate and trouble.", make: (res, fmt) => { const h = ["call", "codecs", "transcoding_points", "repacking_points", "bandwidth", "highest_rate", "trouble"], r = res.list.map(cr); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Calls", headers: h, rows: r }]); } },
    ],
    tech: ["Calls between two networks sound dull although both phones support wideband", "Transcoding licences on the border controller run out", "One way audio or a failed call after a codec change in one network"],
  });
})();
