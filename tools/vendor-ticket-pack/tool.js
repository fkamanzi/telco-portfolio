
/* OM-03 Vendor Ticket Pack */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  const MIN = 60000, H = 3600000;
  const KIND = { alarm: "Alarm export", log: "Node log", pcap: "Signalling trace", dump: "Crash dump", kpi: "KPI series", config: "Configuration export", other: "Other file", note: "Symptom note" };
  const sha256 = async (bytes) => { try { const h = await crypto.subtle.digest("SHA-256", bytes); return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join(""); } catch (e) { return ""; } };
  const stampIn = (s) => { const m = /(20\d\d)[-_]?([01]\d)[-_]?([0-3]\d)[T_ -]?([0-2]\d)[:_-]?([0-5]\d)(?:[:_-]?([0-5]\d))?(Z|[+-]\d{2}:?\d{2})?/i.exec(String(s)); return m ? TK.parseTime(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || "00"}${m[7] || "Z"}`) : NaN; };

  /* ---------- sample: incident INC5120, a core node restarting; alarms, a node log with identities, two of three crash dumps, a trace, KPIs, the guide's list; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(903), T = (s) => TK.parseTime(s);
    const restarts = [T("2026-10-08T06:41:10Z"), T("2026-10-08T14:22:35Z"), T("2026-10-09T03:05:50Z")];
    const al = [];
    const A = (t, obj, name, sev, dur) => al.push([new Date(t).toISOString().slice(0, 19) + "Z", Number.isFinite(dur) ? new Date(t + dur * 1000).toISOString().slice(0, 19) + "Z" : "", obj, sev, name]);
    for (let t = T("2026-10-08T00:00:00Z"); t < T("2026-10-09T12:00:00Z"); t += (20 + rnd() * 70) * MIN) A(t, "CORE-AMF-02/Process", ["Disk usage high", "Licence usage warning", "NTP offset warning"][Math.floor(rnd() * 3)], "warning", 300 + rnd() * 900);
    restarts.forEach((t) => { A(t - 40 * 1000, "CORE-AMF-02/SCTP/gNB-pool-3", "SCTP association down", "major", 95); A(t, "CORE-AMF-02/Service", "Network function restart", "critical", 210); A(t + 30 * 1000, "CORE-AMF-02/NRF", "NF deregistered from NRF", "major", 170); });
    const lg = ["# CORE-AMF-02 system log · times are UTC (Z)"];
    restarts.forEach((t, i) => { const iso = (x) => new Date(x).toISOString().replace(/\.\d+Z$/, "Z"); lg.push(`${iso(t - 95 * 1000)} WARN  memory pool session-ctx at 97 % for SUPI imsi-00101${String(1000000000 + i * 7919).slice(-10)}`, `${iso(t - 12 * 1000)} ERROR worker 7 heartbeat missed`, `${iso(t)} FATAL service restart requested by supervisor, reason: heartbeat timeout`, `${iso(t + 205 * 1000)} INFO  service in operation, registered with NRF`); });
    // a small trace around the first restart: Ethernet, IPv4, UDP; payload bytes only
    const pk = []; const t0 = restarts[0] - 120 * 1000;
    for (let i = 0; i < 40; i++) { const pay = new Uint8Array(48 + Math.floor(rnd() * 60)); for (let j = 0; j < pay.length; j++) pay[j] = Math.floor(rnd() * 256); const ip = new Uint8Array(20 + 8 + pay.length); ip[0] = 0x45; ip[2] = (ip.length >> 8) & 255; ip[3] = ip.length & 255; ip[8] = 64; ip[9] = 17; ip.set([10, 20, 0, 2], 12); ip.set([10, 20, 0, 9], 16); const u = 20; ip[u] = 0x22; ip[u + 1] = 0xa5; ip[u + 2] = 0x22; ip[u + 3] = 0xa5; ip[u + 4] = ((8 + pay.length) >> 8) & 255; ip[u + 5] = (8 + pay.length) & 255; ip.set(pay, 28); const eth = new Uint8Array(14 + ip.length); eth.set([2, 0, 0, 0, 0, 2, 2, 0, 0, 0, 0, 1, 8, 0], 0); eth.set(ip, 14); pk.push({ t: t0 + i * 6000, d: eth }); }
    const head = new Uint8Array(24); const dv = new DataView(head.buffer); dv.setUint32(0, 0xa1b2c3d4, true); dv.setUint16(4, 2, true); dv.setUint16(6, 4, true); dv.setUint32(16, 65535, true); dv.setUint32(20, 1, true);
    const parts = [head]; pk.forEach((p) => { const h = new Uint8Array(16); const d2 = new DataView(h.buffer); d2.setUint32(0, Math.floor(p.t / 1000), true); d2.setUint32(4, (p.t % 1000) * 1000, true); d2.setUint32(8, p.d.length, true); d2.setUint32(12, p.d.length, true); parts.push(h, p.d); });
    const pcap = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let off = 0; parts.forEach((x) => { pcap.set(x, off); off += x.length; });
    const dump = (n) => { const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = Math.floor(rnd() * 256); b.set([0x7f, 0x45, 0x4c, 0x46], 0); return b; };
    const kpi = []; for (let t = T("2026-10-01T00:00:00Z"); t < T("2026-10-09T12:00:00Z"); t += H) { const hit = restarts.some((r) => r >= t && r < t + H); const base = 99.55 + 0.25 * rnd(); kpi.push([new Date(t).toISOString().slice(0, 16).replace("T", " ") + "Z", "CORE-AMF-02", hit ? Math.round((base - 6 - rnd() * 3) * 100) / 100 : Math.round(base * 100) / 100, Math.round(182000 + 20000 * Math.sin(((t / H) % 24) / 24 * 2 * Math.PI) + rnd() * 3000)]); }
    const guide = [["AMF", "C-24.1", "restart", "Alarm export covering the incident window", "alarm", "window", "", "Sample vendor C troubleshooting guide, AMF, release C-24.1, section 4.2 (illustrative)"], ["AMF", "C-24.1", "restart", "System log of the node, full window", "log", "window", "", "section 4.3 (illustrative)"], ["AMF", "C-24.1", "restart", "Crash dump of every restart", "dump", "per restart", "", "section 4.5 (illustrative)"], ["AMF", "C-24.1", "restart", "Signalling trace around a restart", "pcap", "one", "", "section 4.6 (illustrative)"], ["AMF", "C-24.1", "restart", "KPI series with a baseline", "kpi", "window", "", "section 4.1 (illustrative)"]];
    const note = "Incident INC5120 · CORE-AMF-02 (AMF), release C-24.1\nSymptom: intermittent restarts of the network function; registrations fail for about four minutes each time.\nFirst seen: 2026-10-08 06:41 UTC. Three restarts so far.\n";
    return {
      files: [{ name: "fm_export_CORE-AMF-02_8-9Oct.csv", data: TK.csv.stringify(["raised_time", "cleared_time", "managed_object", "severity", "alarm_name"], al) }, { name: "amf02_system.log", data: lg.join("\n") + "\n" }, { name: "core_CORE-AMF-02_20261008T0641.dmp", data: dump(4096) }, { name: "core_CORE-AMF-02_20261009T0306.dmp", data: dump(4096) }, { name: "trace_n2_20261008T0639.pcap", data: pcap }, { name: "kpi_registration_hourly.csv", data: TK.csv.stringify(["time", "node", "registration_success_pct", "registered_ues"], kpi) }],
      note: [{ name: "symptom_note.txt", data: note }],
      guide: [{ name: "troubleshooting_requirements_AMF_C-24.1.csv", data: TK.csv.stringify(["node_type", "release", "symptom", "item", "kind", "rule", "file_pattern", "source"], guide) }],
    };
  }

  /* ---------- analysis ---------- */
  async function classify(f) {
    const n = f.name.toLowerCase();
    if (f.kind === "pcap" || f.kind === "pcapng") return "pcap";
    if (/\.(dmp|core|dump|crash|bin)$|^core[_.-]|crash|coredump/.test(n) || (f.kind === "binary" && /core|dump|crash/.test(n))) return "dump";
    if (f.kind === "binary") return "other";
    if (/symptom|note/.test(n)) return "note";
    const head = f.text().slice(0, 3000);
    if (/alarm|severity|perceived|specific[ _]?problem/i.test(head.split(/\r?\n/)[0] || "")) return "alarm";
    if (/kpi|success|rate|pct|counter/i.test(head.split(/\r?\n/)[0] || "") && f.ext === "csv") return "kpi";
    if (/<bulkCmConfigDataFile|<raml|managedObject/i.test(head)) return "config";
    if (/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(head)) return "log";
    return "other";
  }
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const inc = String(o.inc || "").trim() || "INC", node = String(o.node || "").trim(), rel = String(o.rel || "").trim(), sym = String(o.sym || "").trim().toLowerCase();
    if (!(F.files || []).length) ctx.fail("Upload what has been collected so far.", [{ what: "Alarm and log exports", how: "OSS fault export and element manager logs for the incident window (CSV or text)." }, { what: "Traces and crash dumps", how: "PCAP, dump or core files as the node or probe produced them." }]);
    // step 0: integrity
    ctx.step(0, "run");
    const items = [];
    for (const f of (F.files || []).concat(F.note || [])) { const it = { f, name: f.name, size: f.size, kind: await classify(f), sha: await sha256(f.bytes), issues: [] }; if (it.kind === "pcap") { try { const p = f.pcap(); it.packets = p.packets.length; it.from = p.packets.length ? p.packets[0].t : NaN; it.to = p.packets.length ? p.packets[p.packets.length - 1].t : NaN; if (p.truncated) it.issues.push("capture truncated"); } catch (e) { it.issues.push(e.message); } } items.push(it); }
    const noteTxt = (F.note || []).map((f) => f.text()).join("\n");
    ctx.step(0, items.some((i) => i.issues.length) ? "warn" : "ok", `${items.length} file${nS(items.length)}, ${TK.fmt(TK.sum(items.map((i) => i.size)) / 1024, 0)} KB: ${Object.entries(items.reduce((m, i) => ((m[KIND[i.kind]] = (m[KIND[i.kind]] || 0) + 1), m), {})).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(", ")}`);
    // step 1 and 2: indexed, every window on UTC
    ctx.step(1, "run");
    const events = [];
    for (const it of items) {
      if (it.kind === "alarm") { TK.time.reset(); const L = await TK.alarm.load(ctx, [it.f], {}); it.rows = L.events.length; it.from = L.from; it.to = L.end; it.zone = TK.time.stats.noZone ? "no zone" : "zone in stamps"; L.events.forEach((e) => events.push({ t: e.raise, src: it.name, title: e.name, detail: `${e.obj} · ${e.sev}`, restart: /restart|reboot|reload/i.test(e.name) })); it.what = `${L.events.length} alarms`; }
      else if (it.kind === "log" || it.kind === "note") { TK.time.reset(); const lines = it.f.text().split(/\r?\n/); let a = Infinity, b = -Infinity, n = 0; lines.forEach((ln) => { const m = /(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2}| ?UTC)?)/.exec(ln); if (!m) return; const t = TK.parseTime(m[1]); if (!Number.isFinite(t)) return; n++; a = Math.min(a, t); b = Math.max(b, t); if (it.kind === "log" && /fatal|error|restart|crash|panic|abort/i.test(ln)) events.push({ t, src: it.name, title: ln.slice(m.index + m[1].length).trim().slice(0, 100), detail: "node log", restart: /restart|reboot|reload/i.test(ln) }); }); it.lines = lines.length; it.from = n ? a : NaN; it.to = n ? b : NaN; it.zone = TK.time.stats.noZone ? "no zone: page time zone" : n ? "zone in stamps" : "–"; it.what = it.kind === "log" ? `${lines.length} lines, ${n} timestamped` : "symptom in the engineer's words"; }
      else if (it.kind === "kpi") { const tb = await it.f.table(); const ti = tb.idx([/^(time|timestamp|date|period[ _]?start)$/i, /time|date/i]); const ts = tb.rows.map((r) => TK.parseTime(r[ti])).filter(Number.isFinite); it.from = Math.min(...ts); it.to = Math.max(...ts); it.tb = tb; it.what = `${tb.rows.length} rows: ${tb.headers.filter((h, i) => i !== ti && tb.rows.slice(0, 20).some((r) => Number.isFinite(TK.num(r[i])))).join(", ")}`; }
      else if (it.kind === "dump") { it.t = stampIn(it.name); it.from = it.to = it.t; it.what = `${TK.fmt(it.size / 1024, 1)} KB binary${Number.isFinite(it.t) ? `, written ${TK.fmtTime(it.t)} (time from the file name, read as UTC)` : ", time not in the name"}`; }
      else if (it.kind === "pcap") it.what = `${it.packets || 0} packets`;
      else it.what = `${TK.fmt(it.size / 1024, 1)} KB`;
      it.node = node && (it.name.toUpperCase().includes(node.toUpperCase()) || (["alarm", "log", "kpi", "note", "config"].includes(it.kind) && it.f.text().toUpperCase().includes(node.toUpperCase()))) ? node : "";   // only where the file itself names the node
    }
    events.sort((a, b) => a.t - b.t);
    // restarts: one per cluster of restart events within ten minutes
    const rs = []; events.filter((e) => e.restart).forEach((e) => { if (!rs.length || e.t - rs[rs.length - 1].t > 10 * MIN) rs.push({ t: e.t, ev: [e] }); else rs[rs.length - 1].ev.push(e); });
    const winA = Math.min(...items.filter((i) => ["alarm", "log"].includes(i.kind) && Number.isFinite(i.from)).map((i) => i.from)), winB = Math.max(...items.filter((i) => ["alarm", "log"].includes(i.kind) && Number.isFinite(i.to)).map((i) => i.to));
    const firstSeen = stampIn(noteTxt.replace(/(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})( ?UTC)?/, "$1T$2Z")) || (rs[0] ? rs[0].t : NaN);
    items.forEach((it, i) => { it.id = `E${String(i + 1).padStart(2, "0")}`; const ext = it.name.includes(".") ? it.name.split(".").pop() : "bin"; it.newName = `${inc}_${it.id}_${it.kind}${it.node ? "_" + it.node : ""}${Number.isFinite(it.from) ? "_" + TK.fmtTime(it.from, { dateOnly: true }) : ""}.${ext}`.replace(/[^\w.\-]/g, "_"); });
    ctx.step(1, "ok", `${items.length} file${nS(items.length)} indexed E01 to E${String(items.length).padStart(2, "0")}; ${events.length} events, ${rs.length} restart${nS(rs.length)}`);
    ctx.step(2, "ok", `windows on UTC: ${items.filter((i) => Number.isFinite(i.from)).map((i) => `${i.id} ${TK.fmtTime(i.from)}${i.to !== i.from ? " to " + TK.fmtTime(i.to) : ""}`).slice(0, 3).join("; ")}${items.some((i) => i.zone && /no zone/.test(i.zone)) ? "; some stamps without a zone read in the page time zone" : ""}`);
    // step 3: masking verified
    ctx.step(3, "run");
    TK.mask.reset();
    items.forEach((it) => { if (["alarm", "log", "kpi", "note", "config"].includes(it.kind)) { const before = TK.mask.count; it.masked = TK.mask.text(it.f.text()); it.nMasked = TK.mask.count - before; } else if (it.kind === "pcap" || it.kind === "dump" || it.kind === "other") { const txt = TK.decodeText(it.f.bytes.subarray(0, Math.min(it.f.bytes.length, 2000000))); const ids = (txt.match(/(?:imsi-|supi-)?(?:00[1-9]|[2-7]\d{2})\d{12}/g) || []).length; it.binIds = ids; } });
    for (const it of items) it.shaP = it.masked !== undefined ? await sha256(TK.utf8(it.masked)) : it.sha;   // masking changes the bytes: the index carries the checksum of the file as packed
    const nm = TK.sum(items.map((i) => i.nMasked || 0)), binF = items.filter((i) => i.binIds);
    ctx.step(3, binF.length ? "warn" : "ok", `${nm} identit${nm === 1 ? "y" : "ies"} masked in text files before packing${binF.length ? `; ${binF.map((i) => i.id).join(", ")}: identities in clear inside a binary file, share under your data agreement` : "; binary files carry no identity in clear text"}`);
    // step 4: compared with the vendor's list for the node type, release and symptom
    ctx.step(4, "run");
    const req = [];
    for (const f of F.guide || []) { const tb = await f.table(); const I = (re) => tb.idx(re); const ix = { nt: I([/^(node[ _]?type|nf|product|type)$/i]), r: I([/^(release|version)$/i]), s: I([/^(symptom|problem|case)$/i]), it: I([/^(item|requirement|what|log)$/i]), k: I([/^(kind|type|category)$/i]), ru: I([/^(rule|count|per)$/i]), p: I([/^(file[ _]?pattern|pattern|name)$/i]), src: I([/^(source|reference|section|page)$/i]) }; tb.rows.forEach((r) => { const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); if (g(ix.it)) req.push({ nt: g(ix.nt), rel: g(ix.r), sym: g(ix.s), item: g(ix.it), kind: g(ix.k).toLowerCase(), rule: g(ix.ru).toLowerCase(), pat: g(ix.p), src: g(ix.src), file: f.name }); }); }
    const relOk = req.filter((r) => (!rel || !r.rel || r.rel.toLowerCase() === rel.toLowerCase()) && (!sym || !r.sym || sym.includes(r.sym.toLowerCase()) || r.sym.toLowerCase().includes(sym)));
    const otherRel = req.length && !relOk.length;
    const checks = [];
    relOk.forEach((r) => {
      const have = items.filter((i) => i.kind === r.kind && (!r.pat || new RegExp(r.pat, "i").test(i.name)));
      if (r.rule.includes("per restart")) { rs.forEach((x, k) => { const m = have.find((i) => Number.isFinite(i.t) && Math.abs(i.t - x.t) <= 10 * MIN); checks.push({ r, label: `${r.item}: restart ${k + 1} (${TK.fmtTime(x.t)})`, ok: !!m, file: m, need: m ? "" : `the ${KIND[r.kind].toLowerCase()} written by ${node || "the node"} at ${TK.fmtTime(x.t)} (restart ${k + 1})` }); }); if (!rs.length) checks.push({ r, label: r.item, ok: false, need: "no restart found in the alarms or logs to match dumps to" }); }
      else if (r.rule.includes("window")) { const cov = have.filter((i) => Number.isFinite(i.from) && i.from <= (Number.isFinite(firstSeen) ? firstSeen : winA) + 5 * MIN && i.to >= (rs.length ? rs[rs.length - 1].t : winB) - 5 * MIN); checks.push({ r, label: r.item, ok: cov.length > 0, file: cov[0] || have[0], need: cov.length ? "" : have.length ? `${have.map((i) => i.id).join(", ")} does not cover ${TK.fmtTime(firstSeen)} to ${TK.fmtTime(rs.length ? rs[rs.length - 1].t : winB)}` : `${KIND[r.kind] || r.kind} from ${node || "the node"}, ${TK.fmtTime(firstSeen)} to ${TK.fmtTime(rs.length ? rs[rs.length - 1].t : winB)}` }); }
      else checks.push({ r, label: r.item, ok: have.length > 0, file: have[0], need: have.length ? "" : `${KIND[r.kind] || r.kind} from ${node || "the node"} around ${rs.length ? TK.fmtTime(rs[0].t) : "the incident"}` });
    });
    const missing = checks.filter((c) => !c.ok);
    ctx.step(4, otherRel ? "bad" : missing.length ? "warn" : req.length ? "ok" : "warn", otherRel ? `the list you loaded is for ${TK.uniq(req.map((r) => r.rel)).join(", ")}, not for ${rel}${sym ? ` and "${sym}"` : ""}: load the list of this release` : req.length ? `${checks.length - missing.length} of ${checks.length} required item${nS(checks.length)} collected` : "no troubleshooting list loaded, so what the vendor asks for is not known; add the list for this release");
    // step 5: gaps listed, impact written
    ctx.step(5, "run");
    const kp = items.find((i) => i.kind === "kpi"); let impact = null;
    if (kp) { const tb = kp.tb; const ti = tb.idx([/^(time|timestamp|date|period[ _]?start)$/i, /time|date/i]); const ki = tb.headers.findIndex((h, i) => i !== ti && /success|rate|pct|ratio/i.test(h)); if (ki >= 0) { const rows = tb.rows.map((r) => ({ t: TK.parseTime(r[ti]), v: TK.num(r[ki]) })).filter((x) => Number.isFinite(x.t) && Number.isFinite(x.v)); const during = rows.filter((x) => rs.some((q) => q.t >= x.t && q.t < x.t + H)); const base = rows.filter((x) => during.some((d) => Math.abs(d.t - 7 * 86400000 - x.t) < 1000)); if (during.length && base.length) impact = { kpi: tb.headers[ki], during: TK.sum(during.map((x) => x.v)) / during.length, base: TK.sum(base.map((x) => x.v)) / base.length, hours: during.length, rows, duringRows: during }; } }
    const verdict = otherRel || !req.length ? "Get the vendor's list for this release first" : missing.length ? `Collect ${missing.length} file${missing.length === 1 ? "" : "s"}, then submit` : "Complete: ready to submit";
    ctx.step(5, missing.length || otherRel ? "warn" : "ok", `${verdict}${impact ? `; impact: ${impact.kpi} ${TK.fmt(impact.during, 2)} during the restart hours against ${TK.fmt(impact.base, 2)} the same hours a week earlier` : ""}`);
    return { inc, node, rel, sym, items, events, rs, req, checks, missing, otherRel, impact, verdict, firstSeen, noteTxt, binF, nm };
  }

  /* ---------- visuals ---------- */
  function checkSvg(res) {
    const rows = [{ t: "Timeline in UTC", s2: `${res.events.length} events, ${res.rs.length} restart${res.rs.length === 1 ? "" : "s"}, offsets recorded`, ok: res.events.length > 0 }].concat(res.checks.map((c) => ({ t: c.label, s2: c.ok ? `${c.file ? c.file.id + " · " : ""}${c.r.src || "required by the guide"}` : `required by the vendor's guide · not collected`, ok: c.ok })), [{ t: "Masking", s2: res.binF.length ? `${res.nm} masked in text; identities in clear in ${res.binF.map((i) => i.id).join(", ")}` : `${res.nm} identit${res.nm === 1 ? "y" : "ies"} masked in text files`, ok: !res.binF.length }, { t: "Evidence index", s2: `every file referenced, renamed ${res.inc}_E01 to E${String(res.items.length).padStart(2, "0")}`, ok: true }]);
    const w = 760, rh = 50, h = rows.length * rh + 50; let s = "";
    rows.forEach((it, i) => { const y = i * rh; s += `<rect x="0" y="${y}" width="${w}" height="${rh - 8}" rx="10" fill="var(--soft)"/><circle cx="22" cy="${y + 21}" r="12" fill="${it.ok ? "var(--green)" : "var(--red)"}"/><text x="22" y="${y + 26}" text-anchor="middle" class="vb">${it.ok ? "✓" : "!"}</text><text x="46" y="${y + 18}" class="vl">${TK.esc(TK.viz.clip(it.t, 70))}</text><text x="46" y="${y + 35}" class="vs">${TK.esc(TK.viz.clip(it.s2, 100))}</text>${it.ok ? "" : `<rect x="${w - 92}" y="${y + 10}" width="80" height="22" rx="11" fill="var(--red)"/><text x="${w - 52}" y="${y + 25}" text-anchor="middle" class="vb">MISSING</text>`}`; });
    s += `<text x="0" y="${h - 14}" class="vt" fill="${res.missing.length || res.otherRel || !res.req.length ? "var(--amber)" : "var(--green)"}">${TK.esc(res.verdict)}</text>`;
    return TK.viz.svg(w, h, s);
  }
  function impactSvg(res) {
    if (!res.impact) return ""; const I = res.impact; const a = Math.min(...res.rs.map((r) => r.t)) - 18 * H, b = Math.max(...res.rs.map((r) => r.t)) + 10 * H;
    const rows = I.rows.filter((x) => x.t >= a && x.t <= b); const wk = new Map(I.rows.map((x) => [x.t, x.v]));
    const xl = rows.map((x) => (new Date(x.t).getUTCHours() === 0 ? TK.fmtTime(x.t, { dateOnly: true }).slice(5) : ""));
    const marks = res.rs.map((r, k) => { const i = rows.findIndex((x) => r.t >= x.t && r.t < x.t + H); return i >= 0 ? { i, v: rows[i].v, label: `restart ${k + 1}`, color: "var(--red)", below: true } : null; }).filter(Boolean);
    return TK.viz.line([{ name: `${res.node || "node"}\u00a0\u00a0\u00a0\u00a0`, values: rows.map((x) => x.v), color: "var(--red)" }, { name: "same hour, a week earlier", values: rows.map((x) => wk.get(x.t - 7 * 86400000)), color: "var(--muted)", dash: true, width: 1.5 }], xl, { h: 280, marks, ylabel: I.kpi, xstep: 1, legend: true });
  }
  function timelineSvg(res) { const ev = res.events.filter((e) => /critical|major|fatal|error|restart/i.test(e.title + " " + e.detail)).slice(0, 12); return TK.viz.timeline(ev.map((e) => ({ time: TK.fmtTime(e.t, { dateOnly: true }).slice(5), sub: TK.fmtTime(e.t, { timeOnly: true, sec: true }) + " UTC", title: e.title, detail: `${res.items.find((i) => i.name === e.src).id} · ${e.detail}`, color: e.restart ? "var(--red)" : /sctp|nrf/i.test(e.title) ? "var(--amber)" : "var(--navy)", first: e === res.events.find((x) => x.restart) })), {}); }

  function render(res, el) {
    el.append(TK.ui.tiles([
      { k: "Files indexed", v: String(res.items.length), d: `for ${res.inc}, ${res.node || "node not named"}${res.rel ? ", release " + res.rel : ""}`, state: "info" },
      { k: "Required items", v: res.req.length ? `${res.checks.length - res.missing.length} of ${res.checks.length}` : "–", d: res.req.length ? (res.otherRel ? "the list is for another release" : "collected, by the vendor's list") : "no vendor list loaded", state: res.missing.length || res.otherRel ? "bad" : res.req.length ? "good" : "warn" },
      { k: "Restarts found", v: String(res.rs.length), d: res.rs.map((r) => TK.fmtTime(r.t, { timeOnly: true })).join(", ") + (res.rs.length ? " UTC" : ""), state: "info" },
      { k: "Identities masked", v: TK.fmt(res.nm), d: res.binF.length ? "identities in clear in a binary file" : "before anything is packed", state: res.binF.length ? "warn" : "good" },
    ]));
    const cs = checkSvg(res); el.appendChild(TK.ui.card(`Ticket pack ${res.inc} · ${res.node || "node"}${res.sym ? " · " + res.sym : ""}`, cs, { svg: cs, png: `Ticket_Pack_${res.inc}`, src: res.req.length ? `vendor list: ${TK.uniq(res.req.map((r) => r.file)).join(", ")}` : "no vendor list" }));
    if (res.missing.length) el.appendChild(TK.ui.card("Collect before submitting", TK.ui.findings(res.missing.map((c) => ({ t: c.label, x: `Collect ${c.need}.`, ref: c.r.src ? `Required by: ${c.r.src}` : "", tone: "red" })))));
    const ts = timelineSvg(res); el.appendChild(TK.ui.card("Timeline, UTC", ts, { svg: ts, png: `Timeline_${res.inc}`, src: "alarms and node log merged; red ring: first restart" }));
    const is = impactSvg(res); if (is) el.appendChild(TK.ui.card(`Impact · ${res.impact.kpi}`, is, { svg: is, png: `Impact_${res.inc}`, src: "dashed: the same hours a week earlier, the baseline", note: `During the ${res.impact.hours} restart hour${nS(res.impact.hours)}, ${res.impact.kpi} averaged ${TK.fmt(res.impact.during, 2)} against ${TK.fmt(res.impact.base, 2)} the same hours a week earlier.` }));
    el.appendChild(TK.ui.card("Evidence index", TK.ui.table(["Id", "Packed as", "Kind", "Window (UTC)", "What it shows", "Masked", "SHA-256 as packed"], res.items.map((i) => [i.id, i.newName, KIND[i.kind], Number.isFinite(i.from) ? `${TK.fmtTime(i.from)}${i.to !== i.from ? " to " + TK.fmtTime(i.to, { timeOnly: true }) : ""}` : "–", i.what || "", i.nMasked ? `${i.nMasked} identit${i.nMasked === 1 ? "y" : "ies"}` : i.binIds ? "in clear: binary" : "none found", (i.shaP || "").slice(0, 12) + "…"]))));
  }

  /* ---------- deliverables ---------- */
  function indexRows(res) { return res.items.map((i) => [i.id, i.newName, i.name, KIND[i.kind], i.node || "", Number.isFinite(i.from) ? TK.fmtTime(i.from, { sec: true }) : "", Number.isFinite(i.to) ? TK.fmtTime(i.to, { sec: true }) : "", i.what || "", i.nMasked || 0, i.binIds ? "identities in clear (binary)" : "", i.masked !== undefined ? TK.utf8(i.masked).length : i.size, i.shaP, i.sha]); }
  const indexHead = ["Id", "Packed as", "Original name", "Kind", "Node", "From (UTC)", "To (UTC)", "What it shows", "Identities masked", "Note", "Bytes as packed", "SHA-256 as packed", "SHA-256 as received"];
  function checklist(res) { return TK.xlsx.write([{ name: "Checklist", headers: ["Required item", "Kind", "Rule", "Status", "File", "To collect", "Source"], rows: res.checks.map((c) => [c.label, KIND[c.r.kind] || c.r.kind, c.r.rule, c.ok ? "collected" : "outstanding", c.file ? c.file.id : "", c.need || "", c.r.src]), flagCol: 3 }], { title: `Missing-log checklist ${res.inc}` }); }
  async function timelinePdf(res) {
    const blocks = [{ kv: [["Incident", res.inc], ["Node", `${res.node || "–"}${res.rel ? ", release " + res.rel : ""}`], ["Symptom", (res.noteTxt.split(/\r?\n/).find((l) => /symptom/i.test(l)) || res.sym || "–").replace(/^symptom:\s*/i, "")], ["First seen", Number.isFinite(res.firstSeen) ? TK.fmtTime(res.firstSeen) : "–"], ["Restarts", res.rs.map((r) => TK.fmtTime(r.t, { sec: true })).join("; ") || "none found"], ["Pack status", res.verdict]] }];
    blocks.push({ svg: timelineSvg(res), caption: "Events in UTC" });
    if (res.impact) blocks.push({ h: "Impact" }, { p: `During the ${res.impact.hours} restart hour${nS(res.impact.hours)}, ${res.impact.kpi} averaged ${TK.fmt(res.impact.during, 2)}, against ${TK.fmt(res.impact.base, 2)} in the same hours a week earlier (baseline). Source: ${res.items.find((i) => i.kind === "kpi").id}.` }, { svg: impactSvg(res), caption: `${res.impact.kpi}, dashed: a week earlier` });
    blocks.push({ h: "Evidence" }, { table: { headers: ["Id", "Packed as", "Kind", "What it shows"], rows: res.items.map((i) => [i.id, i.newName, KIND[i.kind], i.what || ""]) } });
    if (res.missing.length) blocks.push({ h: "Outstanding" }, { bullets: res.missing.map((c) => `${c.label}: collect ${c.need}`) });
    return TK.makeDoc({ title: `Timeline and impact · ${res.inc}`, subtitle: `${res.node || ""} · ${res.verdict}`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }
  async function pack(res) {
    const files = res.items.map((i) => ({ name: `${res.inc}/${i.newName}`, data: i.masked !== undefined ? TK.utf8(i.masked) : i.f.bytes }));
    files.push({ name: `${res.inc}/Evidence_Index.csv`, data: TK.csv.stringify(indexHead, indexRows(res)) });
    files.push({ name: `${res.inc}/Timeline_And_Impact.pdf`, data: await timelinePdf(res) });
    files.push({ name: `${res.inc}/Missing_Log_Checklist.xlsx`, data: checklist(res) });
    return { filename: TK.fileName(`Ticket_Pack_${res.inc}`, "zip"), data: TK.zip.write(files) };
  }

  TK.tool({
    code: "OM-03", name: "Vendor Ticket Pack", cat: "Operations & Maintenance",
    value: "Checks the files collected for a fault against the vendor's list, names what is still missing with node and time, masks identities and packs the rest with an index.",
    who: "For NOC engineers who open tickets with a vendor.",
    intro: "Load what you have collected so far, the symptom note and the vendor's list for the release. The restarts are read from the alarms and logs, so a missing dump is named by the restart it belongs to.",
    seeHint: "What the vendor will ask for, what is collected, what is still missing, and the pack ready to submit",
    inputs: [
      { id: "files", name: "Exports, logs, traces and dumps", get: "management system, element manager, probe and the node itself", fmt: "Alarm and KPI exports as CSV, logs as text, PCAP, dump or core files as the node wrote them", accept: "" },
      { id: "note", name: "Symptom note", get: "the engineer on shift", fmt: "A few lines of text with the time it was first seen, in UTC", accept: ".txt,.md", optional: true },
      { id: "guide", name: "Troubleshooting guide list", get: "your vendor's documentation for that release", fmt: "CSV or Excel: node type, release, symptom, item, kind (alarm, log, dump, pcap, kpi, config), rule (window, per restart, one), source", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "inc", name: "Incident number", get: "your ticket system", fmt: "It names the pack and every file in it.", field: { type: "text", value: "INC5120", sample: true } },
      { id: "node", name: "Node", get: "your inventory", fmt: "The name as written in the files.", field: { type: "text", value: "CORE-AMF-02", sample: true } },
      { id: "rel", name: "Node release", get: "software version of the node", fmt: "Compared with the release in the vendor's list.", field: { type: "text", value: "C-24.1", sample: true } },
      { id: "sym", name: "Symptom", get: "your own words", fmt: "Compared with the symptom in the vendor's list.", field: { type: "text", value: "restart", sample: true } },
    ],
    steps: ["Integrity check", "Indexed", "Time to UTC", "Masking verified", "Compared with vendor list", "Gaps listed"],
    miss: "Without the vendor's list the files are still checked, masked and indexed, but nothing can be called complete.",
    limits: ["It checks that a file is there and covers the time, not that its content explains the fault.", "Identities are masked in text files. A trace or a dump is packed as it is: when one holds identities in clear, the result says so.", "Dump files are matched to a restart by the date and time in their name, read as UTC, within ten minutes.", "It does not send the ticket. You upload the pack yourself."],
    sample, run, render,
    facts: (r) => ({ files: r.items.length, events: r.events.length, restarts: r.rs.length, restart_times: r.rs.map((x) => TK.fmtTime(x.t, { sec: true, noZone: true })).join(", "), identities_masked: r.nm, required: r.checks.length, collected: r.checks.length - r.missing.length, missing: r.missing.map((c) => c.label).join("; "), success_in_restart_hours: r.impact ? r.impact.during : "", success_week_before: r.impact ? r.impact.base : "", trace_packets: TK.sum(r.items.map((i) => i.packets || 0)), dump_checksums: r.items.filter((i) => i.kind === "dump").map((i) => i.sha.slice(0, 16)).sort().join(" ") }),
    verdict: (r) => {
      const m = r.missing.length, a = r.otherRel ? `The vendor's list you loaded is not for release ${r.rel}, so the pack cannot be checked yet` : !r.req.length ? "No vendor list is loaded, so nothing can be called complete yet" : m ? `<b>Do not submit yet: ${m} of ${r.checks.length} required item${nS(r.checks.length)} ${m === 1 ? "is" : "are"} missing</b>: ${r.missing.slice(0, 2).map((c) => (c.label.charAt(0).toLowerCase() + c.label.slice(1)).replace(": restart", ", restart")).join(" and ")}${m > 2 ? ` and ${m - 2} more` : ""}` : `<b>Ready to submit:</b> all ${r.checks.length} required items are there`;
      return `${a}. The files show ${r.rs.length || "no"} restart${nS(r.rs.length)}${r.node ? ` of ${r.node}` : ""}${r.impact ? `, and in those hours ${r.impact.kpi.replace(/_/g, " ")} ${r.impact.during < r.impact.base ? "fell to" : "stood at"} ${TK.fmt(r.impact.during, 1)}, against ${TK.fmt(r.impact.base, 1)} a week earlier` : ""}.${r.nm ? ` ${r.nm} subscriber identit${r.nm === 1 ? "y was" : "ies were"} masked.` : ""}`;
    },
    deliver: [
      { name: "Ticket_Pack", fmt: ["zip"], desc: "All files renamed to match the index, with the timeline, the index and the list of what is missing.", make: async (res) => pack(res) },
      { name: "Timeline_And_Impact", fmt: ["pdf"], desc: "The events in UTC, the drop against the week before, and the list of evidence.", make: async (res) => ({ filename: TK.fileName(`Timeline_And_Impact_${res.inc}`, "pdf"), data: await timelinePdf(res) }) },
      { name: "Evidence_Index", fmt: ["xlsx"], desc: "One row per file: new and old name, period, content, checksums as packed and as received.", make: async (res) => TK.xlsx.write([{ name: "Evidence index", headers: indexHead, rows: indexRows(res) }], { title: `Evidence index ${res.inc}` }) },
      { name: "Missing_Log_Checklist", fmt: ["xlsx"], desc: "Each required item with its status and, if missing, what to collect, from where and for which time.", make: async (res) => checklist(res) },
    ],
    money: { terms: [{ id: "a", label: "Days saved per ticket" }, { id: "b", label: "Tickets per year" }, { id: "c", label: "Cost of a day of open fault" }], ops: ["×", "×"], expr: "a*b*c", result: "Value per year", note: "Your ticket history tells how many days a vendor waits for missing files; the cost of a day is yours." },
    tech: ["Before the first upload, so that the vendor does not send the ticket back for more logs", "While the node still holds the dump of the last restart", "When logs with subscriber numbers must leave the company", "To hand an open case from one shift to the next"],
  });
})();
