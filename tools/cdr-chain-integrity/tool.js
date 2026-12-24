/* BIL-01 CDR Chain Integrity */
(function () {
  const H = 3600000;
  /* sample: record files collected from three charging nodes over two days; made up for this page */
  function sample() {
    const r = TK.rng(4101), rows = ["node,file_seq,first_record,last_record,records,collected_at,billed_records"], T0 = Date.UTC(2026, 9, 5, 22);
    [["CG-1", 7100, 880000, 96], ["CG-2", 3310, 120000, 96], ["CG-3", 512, 40000, 96]].forEach(([n, s0, r0, k], ni) => {
      let rec = r0;
      for (let i = 0; i < k; i++) {
        const c = Math.round(900 + 700 * Math.sin((i / 48) * 2 * Math.PI) + r() * 260 + ni * 140), a = rec, b = rec + c - 1; rec = b + 1;
        if (n === "CG-2" && i >= 41 && i <= 43) continue;                    // three files never collected
        if (n === "CG-3" && i === 70) rec += 412;                             // records skipped inside the numbering
        const lost = n === "CG-1" && i === 58 ? 377 : r() < 0.04 ? 1 + Math.floor(r() * 6) : 0;
        const line = [n, s0 + i, a, b, c, TK.fmtTime(T0 + i * H / 2 + r() * 300000, { noZone: true, sec: true }) + "Z", c - lost].join(",");
        rows.push(line); if (n === "CG-1" && i === 33) rows.push(line);        // collected twice
      }
    });
    return { files: [{ name: "record_files_two_days.csv", data: rows.join("\n") }] };
  }
  async function run(ctx) {
    ctx.step(0, "run");
    if (!ctx.files.files.length) ctx.fail("A list of collected record files is needed.", [{ what: "Collection log", how: "One row per file from the mediation system: node, file sequence number, first and last record number, record count, collection time, records passed to billing." }]);
    const all = []; let bad = 0;
    for (const f of ctx.files.files) {
      const t = await f.table(), ix = { node: t.idx([/^node/i, /charging|source|gateway/i]), seq: t.idx([/file.*(seq|no|num)/i, /^seq/i]), a: t.idx([/first.*rec/i, /from.*rec/i]), b: t.idx([/last.*rec/i, /to.*rec/i]), n: t.idx([/^records$/i, /record.*count|count/i]), at: t.idx([/collect|time|date/i]), bill: t.idx([/bill|rated|output/i]) };
      if (ix.node < 0 || ix.seq < 0) ctx.fail(`${f.name} has no node or file sequence column.`, [{ what: "Columns", how: "Name them node and file_seq; first_record, last_record, records and billed_records are used when present." }]);
      t.rows.forEach((x) => { const g = (k) => (ix[k] < 0 ? NaN : TK.num(x[ix[k]])); if (!Number.isFinite(g("seq"))) { bad++; return; } all.push({ node: String(x[ix.node]).trim(), seq: g("seq"), a: g("a"), b: g("b"), n: g("n"), bill: g("bill"), at: ix.at < 0 ? NaN : TK.parseTime(x[ix.at]) }); });
    }
    ctx.step(0, bad ? "warn" : "ok", `${all.length} file rows read${bad ? `, ${bad} without a sequence number left out` : ""}`);
    const nodes = [], issues = []; let price = ctx.opts.price;
    TK.groupBy(all, (x) => x.node).forEach((xs, node) => {
      xs = TK.sortBy(xs, (x) => x.seq); const uniq = [], seen = new Map();
      xs.forEach((x) => { if (seen.has(x.seq)) { issues.push({ node, kind: "collected twice", at: x.at, seq: String(x.seq), files: 1, recs: x.n, x: "the same file number appears again: bill it once" }); } else { seen.set(x.seq, x); uniq.push(x); } });
      let missing = 0, skipped = 0, drop = 0;
      uniq.forEach((x, i) => {
        const p = uniq[i - 1];
        if (p && x.seq > p.seq + 1) { const k = x.seq - p.seq - 1, recs = x.a - p.b - 1; missing += k; issues.push({ node, kind: "file missing", at: p.at, seq: k === 1 ? String(p.seq + 1) : `${p.seq + 1} to ${x.seq - 1}`, files: k, recs: Number.isFinite(recs) ? recs : NaN, x: "file numbers jump: ask the node for these files before its store is overwritten" }); if (Number.isFinite(recs)) skipped += recs; }
        else if (p && Number.isFinite(x.a) && Number.isFinite(p.b) && x.a > p.b + 1) { const g = x.a - p.b - 1; skipped += g; issues.push({ node, kind: "record gap", at: x.at, seq: String(x.seq), files: 0, recs: g, x: "file numbers run on but record numbers jump: records were lost before the file was closed" }); }
        if (Number.isFinite(x.bill) && Number.isFinite(x.n) && x.bill < x.n) { drop += x.n - x.bill; issues.push({ node, kind: "not billed", at: x.at, seq: String(x.seq), files: 0, recs: x.n - x.bill, x: "collected but not passed on: look in the reject queue" }); }
      });
      const got = TK.sum(uniq.map((x) => x.n));
      nodes.push({ node, files: uniq.length, twice: xs.length - uniq.length, missing, skipped, drop, got, whole: got + skipped ? (got - drop) / (got + skipped) : NaN, xs: uniq });
    });
    const sum = (k) => TK.sum(nodes.map((n) => n[k])), lost = sum("skipped") + sum("drop");
    ctx.step(1, sum("missing") ? "bad" : "ok", `${sum("missing")} missing files, ${sum("twice")} collected twice`); ctx.step(2, lost ? "warn" : "ok", `${TK.fmt(lost)} records did not reach billing`);
    issues.sort((x, y) => (y.recs || 0) - (x.recs || 0)); nodes.sort((x, y) => x.whole - y.whole);
    return { nodes, issues, files: sum("files"), missing: sum("missing"), twice: sum("twice"), skipped: sum("skipped"), drop: sum("drop"), got: sum("got"), lost, inFiles: TK.sum(issues.filter((i) => i.kind === "file missing").map((i) => i.recs)), whole: (sum("got") - sum("drop")) / (sum("got") + sum("skipped")), value: Number.isFinite(price) ? price * lost : NaN };
  }
  /* own picture: one row of links per node, a broken link where the chain breaks */
  function chain(res) {
    const w = 940, L = 70, bw = w - L - 10; let s = "", y = 16;
    res.nodes.forEach((n) => {
      const a = n.xs[0].seq, b = n.xs[n.xs.length - 1].seq, k = b - a + 1, dx = bw / k, have = new Map(n.xs.map((x) => [x.seq, x])), isg = new Map(res.issues.filter((i) => i.node === n.node && i.kind === "record gap").map((i) => [Number(i.seq), i]));
      s += `<text x="0" y="${y + 18}" class="vl">${TK.esc(n.node)}</text><text x="0" y="${y + 34}" class="vs">${TK.pct(n.whole, 2)}</text>`;
      for (let q = a; q <= b; q++) { const x = have.get(q), X = L + (q - a) * dx, part = x && x.bill < x.n, c = !x ? "var(--red)" : isg.has(q) ? "var(--purple)" : part ? "var(--amber)" : "var(--teal)", h = x ? 26 : 6, big = part && (x.n - x.bill) / x.n > 0.05; s += `<rect x="${X.toFixed(1)}" y="${y + (x ? 4 : 14)}" width="${Math.max(1.2, dx - 1.6).toFixed(1)}" height="${h}" rx="1.5" fill="${c}"${part && !big ? ' opacity=".6"' : ""}><title>${TK.esc(`File ${q}: ${x ? `${x.n} records, ${x.n - x.bill || 0} not billed` : "never collected"}`)}</title></rect>`; }
      s += `<text x="${L}" y="${y + 46}" class="vs">${a}</text><text x="${w - 10}" y="${y + 46}" text-anchor="end" class="vs">${b}</text>`; y += 66;
    });
    [["var(--teal)", "whole"], ["var(--red)", "file missing"], ["var(--purple)", "record gap before it"], ["var(--amber)", "part not billed"]].forEach(([c, t], i) => { s += `<rect x="${L + i * 170}" y="${y}" width="12" height="12" rx="2" fill="${c}"/><text x="${L + 18 + i * 170}" y="${y + 11}" class="vs">${t}</text>`; });
    return TK.viz.svg(w, y + 20, s);
  }
  const TONE = { "file missing": "red", "record gap": "purple", "not billed": "amber", "collected twice": "navy" };
  const rowsOf = (res) => res.issues.map((i) => [i.node, i.kind, i.seq, i.recs, i.at, i.x]);
  TK.tool({
    code: "BIL-01", name: "CDR Chain Integrity", cat: "Charging and billing",
    value: "Finds call and data records that left the charging node and never reached billing: missing files, gaps in the numbering, files taken twice and records dropped on the way.",
    who: "For revenue assurance and mediation teams.",
    intro: "Load the collection log of your mediation system. File and record numbers are followed node by node, so a hole shows up even when nobody raised an alarm.",
    inputs: [
      { id: "files", name: "Collection log", get: "mediation system, one row per collected file", fmt: "CSV or Excel: node, file sequence, first and last record number, record count, collection time, records passed to billing", accept: ".csv,.xlsx,.txt" },
      { id: "price", name: "Average value of one record", get: "finance", fmt: "Turns lost records into money. Leave it empty to count records only.", field: { value: 12, sample: true, unit: "RWF", min: 0, step: "any" } },
    ],
    steps: ["Read the log", "Follow the file numbers", "Follow the record numbers"],
    miss: "Without record numbers the tool still finds missing and repeated files, and says that records inside files were not checked.",
    limits: ["It works on the log, not on the records: it says how many are lost and where, not what each one was worth.", "A node that restarts its numbering looks like a gap. Split the log at the restart."],
    sources: [["3GPP TS 32.297", "https://www.3gpp.org/dynareport/32297.htm", "charging record files and their sequence numbers"]],
    sample, run, facts: (r) => ({ files: r.files, missing: r.missing, twice: r.twice, skipped: r.skipped, not_billed: r.drop, collected: r.got, whole_pct: r.whole * 100, value: r.value }),
    verdict: (r) => (r.lost ? `<b>${TK.fmt(r.lost)}</b> records never reached billing, ${TK.pct(1 - r.whole, 2)} of what the nodes wrote. ${r.missing ? `<b>${r.missing} files</b> were never collected, which is ${TK.pct(r.inFiles / r.lost, 0)} of the loss` : "No file is missing"}; the weakest chain is <b>${r.nodes[0].node}</b>.` : `Every record in the log reached billing across ${r.files} files.`),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Records not billed", v: TK.fmt(res.lost), d: `${TK.pct(1 - res.whole, 2)} of records written`, state: res.lost ? "bad" : "good" }, { k: "Files never collected", v: String(res.missing), d: `of ${res.files + res.missing} numbered`, state: res.missing ? "bad" : "good" }, { k: "Files taken twice", v: String(res.twice), d: res.twice ? "bill each once" : "none", state: res.twice ? "warn" : "good" }, { k: "Value at your price", v: Number.isFinite(res.value) ? "RWF " + TK.fmt(res.value) : "not set", d: "lost records × your value", state: "info" }]));
      const c = chain(res); el.append(TK.ui.card("The chain, file by file", c, { svg: c, png: "record_file_chain", src: "one bar per file number; the percentage is records billed out of records written" }));
      el.append(TK.ui.card("Breaks, largest first", TK.ui.table(["Node", "Break", "File number", "Records", "Collected (UTC)", "What to do"], res.issues.map((i) => [i.node, TK.ui.pill(i.kind, TONE[i.kind]), i.seq, i.recs, TK.fmtTime(i.at, { noZone: true }), i.x]), { max: 25 })));
      el.append(TK.ui.card("By node", TK.ui.table(["Node", "Files", "Missing", "Twice", "Records lost in gaps", "Collected, not billed", "Reached billing"], res.nodes.map((n) => [n.node, n.files, n.missing, n.twice, n.skipped, n.drop, TK.pct(n.whole, 2)]))));
    },
    deliver: [
      { name: "Record_chain_report", fmt: ["pdf", "docx"], desc: "The finding, the chain picture and every break, for the billing meeting.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Record chain report", subtitle: `${TK.fmt(res.lost)} records did not reach billing`, meta: TK.reportMeta(ctx), blocks: [{ h: "The chain, file by file" }, { svg: chain(res), caption: "One bar per file number" }, { h: "Breaks, largest first" }, { table: { headers: ["Node", "Break", "File", "Records", "What to do"], rows: res.issues.slice(0, 40).map((i) => [i.node, i.kind, i.seq, i.recs, i.x]) } }] }, fmt) },
      { name: "Recollection_list", fmt: ["csv", "xlsx"], desc: "The breaks with node, file numbers and record counts, ready to send to the node owner.", make: (res, fmt) => { const h = ["node", "break", "file_number", "records", "collected_at_utc", "action"], r = rowsOf(res).map((x) => [x[0], x[1], x[2], x[3], TK.fmtTime(x[4], { noZone: true }), x[5]]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Breaks", headers: h, rows: r }]); } },
    ],
    money: { terms: [{ id: "n", label: "Records lost", auto: (r) => r.lost }, { id: "p", label: "Value of one record", unit: "RWF", ph: "e.g. 12" }, { id: "k", label: "Periods like this in a year", ph: "e.g. 182" }], ops: ["×", "×"], expr: "n*p*k", result: "Loss in a year at this rate", unit: "RWF" },
    tech: ["Weekly check that every numbered file reached mediation", "Proof for the node owner when files must be sent again", "A before and after figure when a collection fault is fixed"],
  });
})();
