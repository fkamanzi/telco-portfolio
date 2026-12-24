/* AU-01 Evidence Locker */
(function () {
  const ZERO = "0".repeat(64), HEAD = ["seq", "file", "bytes", "sha256", "collected_by", "collected_at", "what", "previous", "chain"];
  const hex = async (u8) => {
    if (typeof crypto === "undefined" || !crypto.subtle) throw new TK.FailClosed("This browser cannot work out SHA-256 on this page.", [{ what: "Browser", how: "Open the page over https in a current Chrome, Edge, Firefox or Safari." }]);
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", u8)), (x) => x.toString(16).padStart(2, "0")).join("");
  };
  /* the value that locks a row: every field of the row plus the lock of the row before it */
  const lock = (e) => hex(TK.utf8([e.seq, e.file, e.bytes, e.sha, e.by, e.at, e.what, e.prev].join("|")));
  const base = (n) => String(n).split(/[\\/]/).pop();
  async function append(rows, files, by, at, what) {
    const out = rows.slice(); let prev = out.length ? out[out.length - 1].chain : ZERO, seq = out.reduce((m, r) => Math.max(m, Number(r.seq) || 0), 0);
    for (const f of files) { const e = { seq: String(++seq), file: f.name, bytes: String(f.size), sha: f.sha, by, at, what, prev }; e.chain = await lock(e); prev = e.chain; out.push(e); }
    return out;
  }
  const manCsv = (rows) => TK.csv.stringify(HEAD, rows.map((r) => [r.seq, r.file, r.bytes, r.sha, r.by, r.at, r.what, r.prev, r.chain]));

  /* sample: a sealed folder of audit evidence, and the same folder three weeks later; made up for this page */
  async function sample() {
    const r = TK.rng(9101), csv = (h, n, f) => [h].concat(TK.range(n).map(f)).join("\n") + "\n";
    const now = [
      ["access_list_core_2026-10.csv", csv("user,role,last_login", 42, (i) => `u-${100 + i},${r.pick(["read", "operate", "admin"])},2026-10-${String(1 + (i * 7) % 28).padStart(2, "0")}`)],
      ["alarm_history_week42.csv", csv("raised,node,severity", 160, (i) => `2026-10-${12 + (i % 7)} ${String(i % 24).padStart(2, "0")}:15,CG-${1 + (i % 3)},${r.pick(["minor", "major", "critical"])}`)],
      ["change_tickets_october.csv", csv("ticket,node,start,end,status", 64, (i) => `CH-${2400 + i},S${101 + (i * 3) % 40},2026-10-${String(1 + i % 30).padStart(2, "0")} 23:00,2026-10-${String(1 + i % 30).padStart(2, "0")} 23:59,approved`)],
      ["cell_list_2026-10-15.csv", csv("cell,site,lat,lon", 210, (i) => `S${101 + Math.floor(i / 3)}-${1 + (i % 3)},S${101 + Math.floor(i / 3)},${(-1.9 - r() * 0.2).toFixed(5)},${(30 + r() * 0.2).toFixed(5)}`)],
      ["fuel_receipts_october.csv", csv("site,date,litres,amount", 88, (i) => `S${101 + (i % 44)},2026-10-${String(1 + (i * 5) % 30).padStart(2, "0")},${120 + r.int(0, 80)},${210000 + r.int(0, 90000)}`)],
      ["kpi_report_october.csv", csv("day,area,drop_rate_pct", 93, (i) => `2026-10-${String(1 + Math.floor(i / 3)).padStart(2, "0")},Area ${i % 3 + 1},${(0.4 + r() * 0.5).toFixed(2)}`)],
      ["backup_log_nodes.txt", TK.range(75).map((i) => `2026-10-${String(1 + (i % 30)).padStart(2, "0")} 02:00 node CG-${1 + (i % 3)} copy ${r() < 0.05 ? "not finished" : "finished"}`).join("\n") + "\n"],
      ["interview_notes_noc.txt", "Interview with the shift lead, 14 October 2026.\nThe shift book is on paper. Handover is read out, not signed.\nTwo admin accounts are shared between shifts.\n"],
      ["power_meter_readings.csv", csv("site,date,kwh", 132, (i) => `S${101 + (i % 44)},2026-10-${10 + Math.floor(i / 44) * 7},${(4100 + r() * 900).toFixed(1)}`)],
      ["signalling_capture_10min.pcap", TK.pcap.write(TK.range(60).map((i) => TK.gen.frame(Date.UTC(2026, 9, 14, 9) + i * 900, "10.0.0.1", "10.0.0.2", TK.gen.udp(5060, 5060, TK.utf8("sample message " + i)), 17)))],
      ["site_photos_index.csv", csv("site,photo,taken", 40, (i) => `S${101 + i},IMG_${3300 + i}.jpg,2026-10-${String(5 + (i % 20)).padStart(2, "0")}`)],
      ["vendor_acceptance_form.txt", "Acceptance of site S118. Result: accepted with two open points.\nOpen point 1: door lock. Open point 2: spare battery string.\n"],
    ].map(([name, d]) => ({ name, u8: typeof d === "string" ? TK.utf8(d) : d, d }));
    const sealed = []; for (const f of now) sealed.push({ name: f.name, size: f.u8.length, sha: await hex(f.u8) });
    let rows = await append([], sealed.slice(0, 7), "auditor A. Sample", "2026-10-16 09:40", "Request R-01, first delivery");
    rows = await append(rows, sealed.slice(7), "auditor B. Sample", "2026-10-19 14:05", "Request R-01, second delivery");
    rows[8] = Object.assign({}, rows[8], { by: "auditor A. Sample" });                                    // a name altered in the list after sealing
    const later = now.filter((f) => f.name !== "backup_log_nodes.txt").map((f) => ({ name: f.name, data: f.d }));   // one file gone
    const k = later.find((f) => f.name === "fuel_receipts_october.csv"); k.data = k.data.replace(/,(\d{3}),(\d{6})\n/, (m, a, b) => `,${Number(a) + 60},${b}\n`);   // one figure altered
    later.find((f) => f.name === "vendor_acceptance_form.txt").name = "S118_acceptance_final.txt";         // renamed, same content
    later.push({ name: "kpi_report_october_v2.csv", data: later.find((f) => f.name === "kpi_report_october.csv").data + "2026-11-01,Area 1,0.44\n" });
    return { evidence: later, manifest: [{ name: "evidence_manifest_2026-10-19.csv", data: manCsv(rows) }] };
  }

  async function readManifest(ctx, fs) {
    const rows = []; let chained = true;
    for (const f of fs) {
      const lines = f.kind === "text" ? f.text().split(/\r?\n/).filter((x) => x.trim()) : [], plain = lines.length && lines.every((x) => /^[0-9a-f]{64}[ \t]+\*?\S/i.test(x));
      if (plain) { chained = false; lines.forEach((x, i) => { const m = /^([0-9a-f]{64})[ \t]+\*?(.+)$/i.exec(x); rows.push({ seq: String(i + 1), file: base(m[2].trim()), bytes: "", sha: m[1].toLowerCase(), by: "", at: "", what: "", prev: "", chain: "" }); }); continue; }
      const t = await f.table(), ix = { seq: t.idx([/^(seq|no|nr|number)$/i]), file: t.idx([/^file/i, /name/i]), bytes: t.idx([/byte|size/i]), sha: t.idx([/sha.?256/i, /^(hash|digest)$/i]), by: t.idx([/collected.?by|^who/i]), at: t.idx([/collected.?at|^when/i]), what: t.idx([/^what|note|source/i]), prev: t.idx([/^prev/i]), chain: t.idx([/^chain|^lock/i]) };
      if (ix.file < 0 || ix.sha < 0) ctx.fail(`${f.name} has no file name or SHA-256 column.`, [{ what: "Manifest", how: "Use a manifest saved by this tool, a list made with sha256sum, or a table with the columns file and sha256." }]);
      if (ix.prev < 0 || ix.chain < 0) chained = false;
      t.rows.forEach((x, i) => { const g = (k) => (ix[k] < 0 ? "" : String(x[ix[k]]).trim()); if (/^[0-9a-f]{64}$/i.test(g("sha"))) rows.push({ seq: g("seq") || String(i + 1), file: g("file"), bytes: g("bytes"), sha: g("sha").toLowerCase(), by: g("by"), at: g("at"), what: g("what"), prev: g("prev").toLowerCase(), chain: g("chain").toLowerCase() }); });
    }
    if (!rows.length) ctx.fail("The manifest holds no SHA-256 values.", [{ what: "Manifest", how: "Each row needs a 64-character SHA-256 value." }]);
    return { rows, chained };
  }

  async function run(ctx) {
    const fs = ctx.files.evidence, by = ctx.opts.by, at = ctx.opts.at, what = ctx.opts.what;
    if (!fs.length) ctx.fail("There are no evidence files to seal or check.", [{ what: "Evidence files", how: "Choose every file you received, of any type. They are read in this browser only." }]);
    if (!by || !Number.isFinite(TK.parseTime(at))) ctx.fail("A seal needs a name and a time.", [{ what: "Collected by", how: "The person who received the files." }, { what: "Collected at", how: "Date and time, for example 2026-11-09 10:20." }]);
    ctx.step(0, "run"); const files = [];
    for (const f of fs) files.push({ name: f.name, size: f.size, sha: await hex(f.bytes) });
    const bySha = TK.groupBy(files, (f) => f.sha), copies = Array.from(bySha.values()).filter((g) => g.length > 1);
    ctx.step(0, "ok", `${files.length} files hashed, ${TK.fmt(TK.sum(files.map((f) => f.size)) / 1024, 0)} KB${copies.length ? `, ${copies.length} held more than once` : ""}`);
    const man = ctx.files.manifest.length ? await readManifest(ctx, ctx.files.manifest) : { rows: [], chained: true }, broken = [];
    if (man.rows.length && man.chained) {
      let prev = ZERO;
      for (const e of man.rows) { const okLink = e.prev === prev, okRow = (await lock(e)) === e.chain; e.state = okLink && okRow ? "ok" : okLink ? "row altered" : "link broken"; if (e.state !== "ok") broken.push(e); prev = e.chain; }
    }
    const head = man.rows.length ? man.rows[man.rows.length - 1].chain : "", seal = String(ctx.opts.seal || "").toLowerCase().replace(/\s/g, ""), sealOk = seal && head ? head.startsWith(seal) && seal.length >= 8 : null;
    ctx.step(1, !man.rows.length ? "ok" : !man.chained ? "warn" : broken.length || sealOk === false ? "bad" : "ok", !man.rows.length ? "no earlier manifest: a new chain starts here" : !man.chained ? `${man.rows.length} rows without a chain: only the files can be checked` : `${man.rows.length} rows followed, ${broken.length} do not hold`);
    /* the last row for a file name is the one that counts */
    const last = new Map(), known = new Set(); man.rows.forEach((e) => { last.set(e.file, e); known.add(e.sha); });
    const here = new Map(files.map((f) => [f.name, f])), out = [];
    last.forEach((e, name) => {
      const f = here.get(name);
      if (f) out.push({ file: name, state: f.sha === e.sha ? "same" : "changed", e, f });
      else { const twin = files.find((x) => x.sha === e.sha && !last.has(x.name)); out.push({ file: name, state: twin ? "renamed" : "missing", e, f: twin }); }
    });
    const taken = new Set(out.filter((x) => x.f).map((x) => x.f.name)), fresh = files.filter((f) => !taken.has(f.name));
    fresh.forEach((f) => out.push({ file: f.name, state: "new", e: null, f }));
    const n = (s) => out.filter((x) => x.state === s).length;
    ctx.step(2, n("changed") || n("missing") ? "bad" : "ok", man.rows.length ? `${n("same")} same, ${n("changed")} changed, ${n("missing")} missing, ${n("renamed")} renamed, ${n("new")} new` : `${files.length} new`);
    const add = files.filter((f) => !last.has(f.name) || last.get(f.name).sha !== f.sha), next = await append(man.chained ? man.rows : [], man.chained ? add : files, by, at, what);
    ctx.step(3, "ok", `${next.length - (man.chained ? man.rows.length : 0)} rows added, the last lock starts ${next[next.length - 1].chain.slice(0, 12)}`);
    return { files, man, broken, out, next, head: next[next.length - 1].chain, oldHead: head, sealOk, copies, checked: man.rows.length > 0, n: { same: n("same"), changed: n("changed"), missing: n("missing"), renamed: n("renamed"), new: n("new") }, by, at };
  }

  const COL = { same: "var(--teal)", changed: "var(--red)", missing: "var(--red)", renamed: "var(--amber)", new: "var(--blue)" }, TONE = { same: "green", changed: "red", missing: "red", renamed: "amber", new: "navy" };
  /* own picture: a wall of locker doors in the order of the chain; a door stands open where the evidence no longer holds */
  function wall(res) {
    const rows = res.next.slice(0, 48), st = new Map(res.out.map((x) => [x.file, x])), per = 4, w = 940, gx = 26, dw = (w - gx * (per - 1)) / per, dh = 88, gy = 30, lastOf = new Map(); let s = "";
    res.next.forEach((e) => lastOf.set(e.file, e));
    const old = res.man.chained ? res.man.rows.length : 0;
    rows.forEach((e, i) => {
      const c = i % per, r = Math.floor(i / per), x = c * (dw + gx), y = 8 + r * (dh + gy), o = st.get(e.file), added = i >= old;
      const state = added ? (o && o.state === "changed" ? "changed copy" : "new") : o ? o.state : "same", col = added ? "var(--blue)" : COL[state], bad = state === "changed" || state === "missing", br = !added && e.state && e.state !== "ok";
      if (i) { const lc = br && e.state === "link broken" ? "var(--red)" : "var(--ink)"; if (c) s += br && e.state === "link broken" ? `<path d="M${x - gx} ${y + 44}h8M${x - 8} ${y + 44}h8" stroke="${lc}" stroke-width="4"/>` : `<path d="M${x - gx} ${y + 44}h${gx}" stroke="${lc}" stroke-width="4"/>`; else s += `<path d="M${w - dw / 2} ${y - gy}v${gy / 2}H${dw / 2}v${gy / 2}" fill="none" stroke="${lc}" stroke-width="4"${lc === "var(--red)" ? ' stroke-dasharray="10 9"' : ""}/>`; }
      s += `<g><title>${TK.esc(`${e.file}: ${state}${br ? ", " + e.state : ""}`)}</title><rect x="${x}" y="${y}" width="${dw}" height="${dh}" rx="6" fill="${bad ? "var(--soft)" : "var(--surface)"}" stroke="${br ? "var(--red)" : "var(--line)"}" stroke-width="${br ? 3 : 1.5}"/>`;
      if (bad) s += `<path d="M${x} ${y}l16 10v${dh - 20}l-16 10z" fill="${col}"/>`; else s += `<rect x="${x}" y="${y}" width="9" height="${dh}" rx="3" fill="${col}"/>`;
      s += `<text x="${x + 24}" y="${y + 21}" class="vl">${TK.esc(TK.viz.fit(e.file, 13, true, dw - 32))}</text><text x="${x + 24}" y="${y + 40}" class="vs" font-family="var(--font-mono)">${e.sha.slice(0, 8)}…${e.sha.slice(-4)}</text><text x="${x + 24}" y="${y + 58}" class="vs">${TK.esc(TK.viz.fit(`${e.seq} · ${e.at || "no date"}`, 12, false, dw - 32))}</text>`;
      s += `<text x="${x + 24}" y="${y + 77}" class="vl" fill="${br ? "var(--red)" : col}">${br ? (e.state === "row altered" ? "list row altered" : "chain broken here") : state === "same" ? "holds" : state === "new" ? "added now" : state === "changed copy" ? "changed copy, added now" : state}</text></g>`;
    });
    return TK.viz.svg(w, 8 + Math.ceil(rows.length / per) * (dh + gy) - gy + 10, s);
  }
  const why = (x) => (x.state === "same" ? "content is exactly what was sealed" : x.state === "changed" ? `size ${x.e.bytes ? TK.fmt(TK.num(x.e.bytes)) + " then, " : ""}${TK.fmt(x.f.size)} bytes now: ask who edited it and keep both copies` : x.state === "missing" ? "sealed earlier, not among the files loaded" : x.state === "renamed" ? `same content, now called ${x.f.name}` : "not in the earlier manifest");
  const ORDER = ["changed", "missing", "renamed", "new", "same"], sorted = (res) => TK.sortBy(res.out, (x) => ORDER.indexOf(x.state));
  const s1 = (n, a, b) => `${TK.fmt(n)} ${n === 1 ? a : b}`;
  TK.tool({
    code: "AU-01", name: "Evidence Locker", cat: "Network audit",
    value: "Gives each audit file a SHA-256 fingerprint and locks who, when and what into a chained manifest. Load the files again later and it shows which are the same, changed, missing or new.",
    who: "For auditors, fraud teams and anyone who must show that a file was not touched.",
    intro: "Load the evidence as you received it. Add an earlier manifest to check the files against it, or leave that box empty to seal them for the first time.",
    seo: "Seal audit files with SHA-256 in a chained manifest, then check later copies: same, changed, missing, renamed or new. Files stay in your browser.",
    inputs: [
      { id: "evidence", name: "Evidence files", get: "the people who delivered them, as received", fmt: "Any type and any number of files: exports, logs, captures, photos, signed forms", accept: "" },
      { id: "manifest", name: "Earlier manifest", get: "the CSV this tool saved when the files were sealed", fmt: "CSV with the locked rows, a sha256sum list, or any table with file and sha256", accept: ".csv,.txt,.xlsx,.sha256", optional: true },
      { id: "by", name: "Collected by", get: "you", fmt: "Written into every new row.", field: { type: "text", value: "auditor A. Sample", sample: true } },
      { id: "at", name: "Collected at", get: "you", fmt: "Date and time of this delivery.", field: { type: "text", value: "2026-11-09 10:20", sample: true } },
      { id: "what", name: "What this delivery is", get: "you", fmt: "Request number or reason.", field: { type: "text", value: "Request R-01, check before the report", sample: true } },
      { id: "seal", name: "Last lock you wrote down", get: "your notebook or the signed receipt", fmt: "Optional. The first 8 or more characters of the last lock, kept outside this list.", field: { type: "text", value: "", placeholder: "e.g. 3fa91c0b" } },
    ],
    useTz: false, steps: ["Hash each file", "Follow the chain", "Compare the files", "Lock the new rows"],
    miss: "Without an earlier manifest nothing can be compared, so the files are sealed as a first delivery. Without a name and a time no seal is made.",
    limits: ["It proves that a file is unchanged since it was sealed, not that it was true on the day you received it.", "Someone who rewrites the whole list can make a new chain that holds. Write the last lock on the signed receipt, outside the list.", "File names count without their folders, so two files with one name need different names first."],
    sources: [["FIPS 180-4", "https://csrc.nist.gov/pubs/fips/180-4/upd1/final", "the SHA-256 hash"], ["ISO/IEC 27037", "https://www.iso.org/standard/44381.html", "identifying, collecting and preserving digital evidence"]],
    sample, run,
    facts: (r) => ({ files: r.files.length, same: r.n.same, changed: r.n.changed, missing: r.n.missing, renamed: r.n.renamed, new: r.n.new, broken_rows: r.broken.map((e) => e.seq).join(" "), problem_files: r.out.filter((x) => x.state === "changed" || x.state === "missing").map((x) => x.file).sort().join(" "), last_lock: r.head, rows_in_new_manifest: r.next.length }),
    verdict: (r) => {
      if (!r.checked) return `<b>${s1(r.files.length, "file is", "files are")} sealed</b> for the first time. Write down the last lock, <b>${r.head.slice(0, 12)}</b>, somewhere outside the list.`;
      const p = r.n.changed + r.n.missing, chain = !r.man.chained ? "The list has no chain, so the list itself cannot be checked." : r.broken.length ? `The list itself was also touched: ${s1(r.broken.length, "row does", "rows do")} not hold (${r.broken.slice(0, 4).map((e) => e.seq).join(", ")}).` : r.sealOk === false ? "The last lock is not the one you wrote down, so the list was replaced." : "Every row of the list holds.";
      return (p ? `<b>${s1(p, "file no longer holds", "files no longer hold")}</b>: ${r.n.changed} changed and ${r.n.missing} missing out of ${r.n.same + r.n.changed + r.n.missing + r.n.renamed} sealed.` : `All <b>${r.n.same + r.n.renamed}</b> sealed files are still exactly what was received.`) + " " + chain;
    },
    render(res, el) {
      const p = res.n.changed + res.n.missing;
      el.append(TK.ui.tiles([
        { k: "Files that hold", v: String(res.n.same + res.n.renamed), d: res.checked ? `of ${res.n.same + res.n.renamed + p} sealed${res.n.renamed ? `, ${res.n.renamed} renamed` : ""}` : "nothing sealed before", state: res.checked && !p ? "good" : "info" },
        { k: "Changed", v: String(res.n.changed), d: res.n.changed ? "content differs" : "none", state: res.n.changed ? "bad" : "good" }, { k: "Missing", v: String(res.n.missing), d: res.n.missing ? "sealed, not here now" : "none", state: res.n.missing ? "bad" : "good" },
        { k: "New", v: String(res.n.new), d: "added to the chain", state: "info" },
        { k: "Rows of the list that hold", v: res.checked && res.man.chained ? `${res.man.rows.length - res.broken.length} / ${res.man.rows.length}` : "no chain yet", d: res.broken.length ? "someone edited the list" : res.sealOk ? "last lock matches yours" : res.sealOk === false ? "last lock is not yours" : "list as sealed", state: res.broken.length || res.sealOk === false ? "bad" : "good" }]));
      const c = wall(res); el.append(TK.ui.card("The locker, in chain order", c, { svg: c, png: "evidence_locker", src: res.next.length > 48 ? `first 48 of ${res.next.length} rows` : "each door is one locked row", note: "A red edge on an open door means the file changed or is gone. A red frame means the row in the list was edited after it was locked." }));
      el.append(TK.ui.card("File by file", TK.ui.table(["File", "State", "What it means", "SHA-256 now", "Sealed by", "Sealed at"], sorted(res).map((x) => [x.file, TK.ui.pill(x.state, TONE[x.state]), why(x), x.f ? x.f.sha.slice(0, 16) + "…" : "", x.e ? x.e.by : "", x.e ? x.e.at : ""]), { max: 40 })));
      if (res.broken.length) el.append(TK.ui.card("Rows of the list that do not hold", TK.ui.table(["Row", "File", "Break", "What to do"], res.broken.map((e) => [e.seq, e.file, TK.ui.pill(e.state, "red"), e.state === "row altered" ? "a field in this row was changed after sealing: compare it with the signed receipt" : "a row before this one was removed, added or moved"]), { max: 30 })));
      if (res.copies.length) el.append(TK.ui.card("Same content under several names", TK.ui.table(["Files", "Copies"], res.copies.map((g) => [g.map((f) => f.name).join(", "), g.length]))));
      el.append(TK.ui.card("The lock to write down", TK.h("p", { style: { fontFamily: "var(--font-mono)", overflowWrap: "anywhere", margin: "0" } }, res.head), { note: "Put it on the signed receipt. Next time, type it in the box named Last lock you wrote down: a list that was replaced as a whole then shows." }));
    },
    deliver: [
      { name: "Evidence_manifest", fmt: ["csv"], desc: "The chained list with this delivery added: keep it next to the files and load it at the next check.", make: (res) => manCsv(res.next) },
      { name: "Evidence_receipt", fmt: ["pdf", "docx"], desc: "Files, fingerprints, collector and the last lock, with lines for two signatures.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Evidence receipt", subtitle: `${res.files.length} files, collected by ${res.by} at ${res.at}`, meta: TK.reportMeta(ctx), blocks: [{ callout: { text: `Last lock of the chain: ${res.head}` } }, { h: "Files" }, { table: { headers: ["File", "State", "Bytes", "SHA-256"], rows: sorted(res).map((x) => [x.file, x.state, x.f ? x.f.size : "", x.f ? x.f.sha.match(/.{1,16}/g).join(" ") : "not here"]) } }, { h: "The locker, in chain order" }, { svg: wall(res), caption: "Each door is one locked row" }, { h: "Signatures" }, { p: "Delivered by: ______________________________   Date: ______________" }, { p: "Received by: ______________________________   Date: ______________" }] }, fmt) },
      { name: "Evidence_check", fmt: ["xlsx"], desc: "The comparison and the state of each locked row, on two sheets.", make: (res) => TK.xlsx.write([{ name: "Files", headers: ["file", "state", "meaning", "sha256_now", "sha256_sealed"], rows: sorted(res).map((x) => [x.file, x.state, why(x), x.f ? x.f.sha : "", x.e ? x.e.sha : ""]) }, { name: "Chain", headers: HEAD.concat("row_state"), rows: res.next.map((e, i) => [Number(e.seq), e.file, TK.num(e.bytes), e.sha, e.by, e.at, e.what, e.prev, e.chain, i < res.man.rows.length && res.man.chained ? e.state : "added now"]) }]) },
    ],
    tech: ["Seal log exports on the day they arrive, before anyone opens them in a spreadsheet", "Show that the file behind a finding is the one the node owner delivered", "Check a shared folder again before the report goes out"],
  });
})();
