/* CYB-02 Crypto Quantum Clock */
(function () {
  /* how each algorithm stands against a large quantum computer. Post-quantum names are looked for first, so a hybrid counts as protected */
  const PQ = /ML-?KEM|ML-?DSA|SLH-?DSA|KYBER|DILITHIUM|SPHINCS|XMSS|\bLMS\b|\bHSS\b/i, OLD = /\bRC4\b|\b3DES\b|\bTDES\b|\bDES\b|\bMD5\b/i;
  const PUB = /RSA|ECDHE?|ECDSA|EDDSA|ED25519|ED448|X25519|X448|ECIES|ECMQV|\bMQV\b|\bDHE?\b|DIFFIE|\bDSA\b|ELGAMAL|P-?256|P-?384/i, SYM = /AES|SNOW|\bZUC\b|CHACHA|SHA-?[23]|SHA-?(256|384|512)|HMAC|MILENAGE|TUAK|CAMELLIA/i;
  const kind = (a) => { const s = a.replace(/_/g, "-"), m = /RSA[- ]?(\d{3,5})/i.exec(s); if (PQ.test(s)) return "protected"; if (OLD.test(s) || (m && +m[1] < 2048)) return "retired"; if (PUB.test(s)) return "breakable"; if (SYM.test(s)) return "symmetric"; return "unknown"; };
  const SAY = { protected: ["post-quantum", "green"], retired: ["already too weak", "red"], breakable: ["breakable later", "amber"], symmetric: ["symmetric", "navy"], unknown: ["not recognised", "purple"] };
  function sample() {
    const L = `system,use,algorithm,data_life_years,migration_years,owner
Subscriber key store backups,key exchange,RSA-2048,15,2,Core network
Subscriber identity protection,key exchange,ECIES P-256,10,3,Core network
N32 roaming link,key exchange,TLS 1.3 ECDHE X25519,7,2,Roaming team
Base station IPsec tunnels,key exchange,IKEv2 DH group 14,5,4,Transport
Lawful request archive,encryption,RSA-3072 key wrap,20,1.5,Legal and compliance
Charging record archive,key exchange,RSA-2048,10,1,Billing
Customer web portal,key exchange,X25519MLKEM768,3,0.5,Digital channels
Mobile money API,key exchange,TLS 1.2 ECDHE-RSA-AES256-GCM,7,1.5,Mobile money
Node software signing,signature,ECDSA P-256,12,2.5,Vendor management
SIM profile download,signature,ECDSA P-256,8,4,Devices and SIM
Remote access VPN,key exchange,IKEv2 ECDH P-384,4,1,IT service desk
Internal certificate authority,signature,RSA-4096,10,2,IT service desk
Radio air interface,encryption,128-bit AES and SNOW 3G,1,5,Radio network
Data warehouse disks,encryption,AES-256,10,1,Data team
Site gate controllers,encryption,3DES,2,2,Facilities
Staff e-mail,signature,RSA-2048,3,1,IT service desk
Interconnect billing files,key exchange,OpenPGP RSA-1024,6,0.5,Billing
Vendor remote support tunnel,key exchange,vendor private scheme,3,1,Vendor management
Monitoring probes,key exchange,TLS 1.3 ECDHE P-256,1,1.5,O&M centre
Firmware update server,signature,SLH-DSA,10,1,Vendor management`;
    return { systems: [{ name: "cryptography_inventory.csv", data: L }] };
  }
  async function run(ctx) {
    ctx.step(0, "run"); const now = ctx.opts.now, Q = ctx.opts.year, teams = Math.floor(ctx.opts.teams);
    if (!ctx.files.systems.length) ctx.fail("A list of systems and their algorithms is needed.", [{ what: "Cryptography inventory", how: "CSV or Excel: system, use, algorithm, data_life_years, migration_years, owner." }]);
    if (!(now > 2000) || !(Q > 2000)) ctx.fail("The two years are needed.", [{ what: "Today's year and the assumed year", how: "Write both as four figures. The assumed year is your own planning decision." }]);
    if (!(teams >= 1)) ctx.fail("The number of migrations at once is missing.", [{ what: "Migrations at once", how: "How many systems your teams can change side by side, 1 or more." }]);
    const all = [], skipped = [];
    for (const f of ctx.files.systems) {
      const t = await f.table(), ix = { s: t.idx([/^(system|asset|application|name)/i]), u: t.idx([/^use|purpose/i]), a: t.idx([/algor|cipher|crypto/i]), x: t.idx([/life|secret|shelf|retention/i]), y: t.idx([/migrat|change.*year|effort/i]), o: t.idx([/owner|team/i]) };
      if (ix.s < 0 || ix.a < 0 || ix.x < 0 || ix.y < 0) ctx.fail(`${f.name} lacks a column that the sum needs.`, [{ what: "Columns", how: "system, algorithm, data_life_years (how long the data must stay secret or the signature trusted) and migration_years (how long the change takes). use and owner are optional." }]);
      t.rows.forEach((r) => { const g = (k) => (ix[k] < 0 ? "" : String(r[ix[k]] ?? "").trim()), x = TK.num(g("x")), y = TK.num(g("y")), k = kind(g("a")); if (!g("s")) return; const n = { s: g("s"), use: g("u"), a: g("a"), x, y, o: g("o"), k }; if (k === "breakable" && !(x >= 0 && y >= 0)) { skipped.push(n); return; } all.push(n); });
    }
    if (!all.length) ctx.fail("No system could be read from the list.", [{ what: "Rows", how: "At least one system with an algorithm and both year figures." }]);
    ctx.step(0, skipped.length ? "warn" : "ok", `${all.length} systems read${skipped.length ? `, ${skipped.length} without year figures left out` : ""}`);
    const c = (k) => all.filter((n) => n.k === k), q = c("breakable");
    ctx.step(1, c("unknown").length ? "warn" : "ok", `${q.length} breakable later, ${c("protected").length} post-quantum, ${c("symmetric").length} symmetric, ${c("retired").length} already too weak, ${c("unknown").length} not recognised`);
    q.forEach((n) => { n.start = Q - n.x - n.y; n.slack = n.start - now; n.late = n.slack < 0; });
    q.sort((a, b) => a.start - b.start || (a.s < b.s ? -1 : 1));
    const free = Array(teams).fill(now); q.forEach((n, i) => { const k = free.indexOf(Math.min(...free)); n.i = i + 1; n.from = free[k]; n.done = free[k] = free[k] + n.y; n.open = Math.max(0, n.done - (Q - n.x)); });   // least slack first, next free team
    ctx.step(2, q.some((n) => n.late) ? "bad" : "ok", `${q.filter((n) => n.late).length} already late against ${Q}`); const end = q.length ? Math.max(...free) : now;
    ctx.step(3, end > 2035 ? "warn" : "ok", q.length ? `with ${teams} at once, the last migration ends in ${TK.fmt(end, 1).replace(",", "")}` : "nothing to migrate");
    return { all, q, skipped, late: q.filter((n) => n.late), exposed: q.filter((n) => n.open > 1e-9), old: c("retired"), unk: c("unknown"), ok: c("protected"), sym: c("symmetric"), now, Q, teams, end };
  }
  const yr = (v) => TK.fmt(v, Number.isInteger(Math.round(v * 10) / 10) ? 0 : 1).replace(",", "");
  /* own picture: change time, then the life of the last data protected the old way, against the assumed year */
  function clock(res, list) {
    const xs = list || res.q.slice(0, 20), w = 860, L = 246, R = 96, rh = 34, T = 62, h = T + xs.length * rh + 44, lo = Math.floor(res.now), hi = Math.ceil(Math.max(res.Q + 2, ...xs.map((n) => res.now + n.x + n.y))), X = (y) => L + ((w - L - R) * (y - lo)) / (hi - lo); let s = "";
    const st = hi - lo > 26 ? 5 : hi - lo > 12 ? 2 : 1;
    for (let y = Math.ceil(lo / st) * st; y <= hi; y += st) s += `<line x1="${X(y)}" x2="${X(y)}" y1="${T - 6}" y2="${h - 40}" stroke="var(--line)"/>${Math.abs(X(y) - X(res.Q)) > 34 ? `<text x="${X(y)}" y="${T - 14}" text-anchor="middle" class="vs">${y}</text>` : ""}`;
    s += `<rect x="${X(res.Q)}" y="${T - 6}" width="${X(hi) - X(res.Q)}" height="${h - 34 - T}" fill="var(--red)" opacity=".09"/>`;
    xs.forEach((n, i) => {
      const y = T + i * rh, a = X(res.now), b = X(res.now + n.y), c = X(res.now + n.y + n.x), q = X(res.Q);
      s += `<text x="0" y="${y + 19}" class="vl">${TK.esc(TK.viz.fit(`${n.i}. ${n.s}`, 13, true, L - 12))}</text><rect x="${a}" y="${y + 5}" width="${Math.max(2, b - a)}" height="18" fill="var(--navy)"/><rect x="${b}" y="${y + 5}" width="${Math.max(0, Math.min(c, q) - b)}" height="18" fill="var(--blue)" opacity=".5"/>${c > q ? `<rect x="${Math.max(b, q)}" y="${y + 5}" width="${c - Math.max(b, q)}" height="18" fill="var(--red)"/>` : ""}`;
      s += `<text x="${w}" y="${y + 19}" text-anchor="end" class="vl" fill="${n.late ? "var(--red)" : "var(--green)"}">${n.late ? `${yr(-n.slack)} y late` : `${yr(n.slack)} y left`}</text>`;
    });
    s += `<line x1="${X(res.Q)}" x2="${X(res.Q)}" y1="${T - 22}" y2="${h - 34}" stroke="var(--red)" stroke-width="2.5"/><text x="${X(res.Q)}" y="${T - 28}" text-anchor="middle" class="vl" fill="var(--red)">assumed year ${res.Q}</text>`;
    let lx = 0; [["var(--navy)", 1, "time to migrate"], ["var(--blue)", 0.5, "data must still hold"], ["var(--red)", 1, "still needed after the assumed year"]].forEach(([c, o, t]) => { s += `<rect x="${lx}" y="${h - 18}" width="13" height="13" fill="${c}" opacity="${o}"/><text x="${lx + 19}" y="${h - 7}" class="vs">${t}</text>`; lx += TK.viz.tw(t, 12) + 48; });
    return TK.viz.svg(w, h, s);
  }
  const HD = ["Order", "System", "Algorithm", "Data life", "Migration", "Latest start", "Years left", "Planned start", "Planned end", "Years of exposed data", "Owner"], row = (n) => [n.i, n.s, n.a, n.x, n.y, yr(n.start), Math.round(n.slack * 10) / 10, yr(n.from), yr(n.done), Math.round(n.open * 10) / 10, n.o];
  const S = (n, a, b) => (n === 1 ? a : b);
  const ALG = [["FIPS 203", "ML-KEM", "key establishment", "final since 13 August 2024"], ["FIPS 204", "ML-DSA", "signatures", "final since 13 August 2024"], ["FIPS 205", "SLH-DSA", "signatures built on hash functions", "final since 13 August 2024"]];
  TK.tool({
    code: "CYB-02", name: "Crypto Quantum Clock", cat: "Network security", useTz: false,
    value: "Works out which systems are already late for post-quantum cryptography, from how long their data must stay secret, how long the change takes and the year you plan for.",
    who: "For security architects and the people who own keys, certificates and archives.",
    intro: "Load your cryptography inventory and choose the year you want to be safe from. Each public-key system is tested with the Mosca inequality: data life plus migration time must fit before that year.",
    inputs: [
      { id: "systems", name: "Cryptography inventory", get: "certificate inventory, design documents, vendor answers", fmt: "CSV or Excel: system, use, algorithm, data_life_years, migration_years, owner", accept: ".csv,.xlsx,.txt" },
      { id: "year", name: "Assumed year", get: "you", fmt: "The year from which you assume a quantum computer can break today's public keys. Nobody knows it: try several.", field: { value: 2035, sample: true, min: 2026, max: 2100, step: 1 } },
      { id: "now", name: "Year of this check", get: "you", fmt: "Decimals are allowed, for example 2026.9.", field: { value: 2027, sample: true, min: 2020, max: 2100, step: "any" } },
      { id: "teams", name: "Migrations at once", get: "your project office", fmt: "How many systems can be changed side by side.", field: { value: 3, sample: true, min: 1, max: 50, step: 1 } },
    ],
    steps: ["Read the inventory", "Sort the algorithms", "Test each against the year", "Plan the order"],
    miss: "A public-key system without data life or migration time is left out and counted. An algorithm it does not recognise is listed for you to settle, never judged.",
    limits: ["The assumed year is yours. The tool does not predict when such a computer will exist.", "Algorithms are recognised by name. A vendor's private scheme has to be asked about.", "For signatures, data life means how long the signature must stay trusted. Recorded traffic cannot be opened through a signature, so an old signature can also be renewed.", "Symmetric ciphers are left out of the queue. Key length still deserves its own review."],
    sources: [["NIST FIPS 203", "https://csrc.nist.gov/pubs/fips/203/final", "ML-KEM, key establishment"], ["NIST FIPS 204", "https://csrc.nist.gov/pubs/fips/204/final", "ML-DSA, signatures"], ["NIST FIPS 205", "https://csrc.nist.gov/pubs/fips/205/final", "SLH-DSA, hash-based signatures"], ["NIST IR 8547", "https://nvlpubs.nist.gov/nistpubs/ir/2026/NIST.IR.8547.pdf", "October 2026: quantum-vulnerable public-key algorithms deprecated after 2030 and disallowed after 2035 in NIST standards"], ["M. Mosca, Cybersecurity in an era with quantum computers", "https://eprint.iacr.org/2015/1075", "the inequality of data life, migration time and the assumed year"]],
    sample, run, facts: (r) => ({ systems: r.all.length, breakable: r.q.length, late: r.late.length, late_names: r.late.map((n) => n.s).sort().join("; "), order: r.q.map((n) => n.s).join("; "), exposed_in_plan: r.exposed.length, plan_end: Math.round(r.end * 1000) / 1000, retired: r.old.map((n) => n.s).sort().join("; "), unknown: r.unk.length, post_quantum: r.ok.length }),
    verdict: (r) => (r.q.length ? `Against ${r.Q}, <b>${r.late.length}</b> of ${r.q.length} public-key ${S(r.q.length, "system is", "systems are")} already late${r.late.length ? `. The worst is <b>${r.q[0].s}</b>, which should have started in ${yr(r.q[0].start)}` : ""}. With ${r.teams} ${S(r.teams, "migration", "migrations")} at once the work ends in <b>${yr(r.end)}</b>${r.old.length ? `, and ${r.old.length} ${S(r.old.length, "system uses", "systems use")} an algorithm that is too weak today` : ""}.` : `No system on the list rests on a public-key algorithm that a quantum computer would break.${r.old.length ? ` ${r.old.length} ${S(r.old.length, "uses", "use")} an algorithm that is already too weak.` : ""}`),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Already late", v: String(res.late.length), d: `of ${res.q.length} public-key systems`, state: res.late.length ? "bad" : "good" }, { k: "Least time left", v: res.q.length ? `${yr(res.q[0].slack)} years` : "none", d: res.q.length ? res.q[0].s : "nothing to migrate", state: res.late.length ? "bad" : "good" }, { k: "Work ends in", v: yr(res.end), d: `${res.teams} at once, ${res.exposed.length} finish after their date`, state: res.end > 2035 ? "warn" : "info" }, { k: "Too weak today", v: String(res.old.length), d: res.old.length ? "replace without waiting" : "none found", state: res.old.length ? "bad" : "good" }, { k: "Already post-quantum", v: String(res.ok.length), d: res.unk.length ? `${res.unk.length} not recognised` : "every name recognised", state: res.unk.length ? "warn" : "good" }]));
      if (res.q.length) {
        const c = clock(res); el.append(TK.ui.card("The clock, least time left first", c, { svg: c, png: "quantum_clock", src: `if every change began in ${yr(res.now)}` }));
        const out = TK.h("p", { style: { margin: "8px 0 0" } }), box = TK.h("div"), y0 = Math.ceil(res.now), sl = TK.h("input", { type: "range", min: y0, max: y0 + 25, value: TK.clamp(res.Q, y0, y0 + 25), "aria-label": "Assumed year", style: { width: "100%", minHeight: "44px" }, oninput: () => draw() }), late = (Y) => res.q.filter((n) => Y - n.x - n.y < res.now).length;
        const draw = () => { const Y = Number(sl.value), ys = TK.range(26).map((i) => y0 + i); out.innerHTML = ""; out.append(TK.h("b", `${Y}: `), `${late(Y)} of ${res.q.length} systems late, ${res.q.length - late(Y)} still in time.`); const W = 860, H = 190, bw = (W - 10) / 26, m = res.q.length; box.innerHTML = `<div class="vizbox">${TK.viz.svg(W, H, ys.map((v, i) => { const n = late(v), hh = (120 * n) / m; return `<rect x="${5 + i * bw}" y="${145 - hh}" width="${bw - 4}" height="${Math.max(2, hh)}" rx="3" fill="${v === Y ? "var(--red)" : "var(--muted)"}" opacity="${v === Y ? 1 : 0.4}"/><text x="${5 + i * bw + bw / 2 - 2}" y="${138 - hh}" text-anchor="middle" class="vs">${n}</text>${i % 3 === 0 ? `<text x="${5 + i * bw + bw / 2 - 2}" y="164" text-anchor="middle" class="vs">${v}</text>` : ""}`; }).join("") + `<text x="${W / 2}" y="186" text-anchor="middle" class="vs">systems late, by the year you assume</text>`)}</div>`; };
        el.append(TK.ui.card("What if the year is different?", TK.h("div", sl, out, box))); draw();
        el.append(TK.ui.card("Order of migration", TK.ui.table(HD, res.q.map(row), { max: 40, dec: 1, rowClass: (r) => (r[6] < 0 ? "flag" : "") }), { note: `Planned dates come from ${res.teams} at once, least time left first. Exposed data is what was still protected the old way after the last safe day.` }));
      }
      const rest = [].concat(res.old, res.unk, res.skipped, res.sym, res.ok); if (rest.length) el.append(TK.ui.card("Not in the queue", TK.ui.table(["System", "Algorithm", "Standing", "Owner"], rest.map((n) => [n.s, n.a, res.skipped.includes(n) ? TK.ui.pill("years missing", "purple") : TK.ui.pill(...SAY[n.k]), n.o]), { max: 30 })));
      el.append(TK.ui.card("What to migrate to", TK.ui.table(["Standard", "Algorithm", "Used for", "Status"], ALG)));
    },
    deliver: [
      { name: "Quantum_migration_plan", fmt: ["pdf", "docx"], desc: "The clock, the order with planned dates, and the systems that need an answer from a vendor.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Post-quantum migration plan", subtitle: `${res.late.length} of ${res.q.length} public-key systems already late against ${res.Q}`, meta: TK.reportMeta(ctx, [["Assumed year", String(res.Q)], ["Migrations at once", String(res.teams)]]), blocks: (res.q.length ? [{ svg: clock(res), caption: "Migration time, then data life, against the assumed year" }, { h: "Order of migration" }, { table: { headers: ["Order", "System", "Algorithm", "Latest start", "Years left", "Planned end"], rows: res.q.map((n) => [n.i, n.s, n.a, yr(n.start), yr(n.slack), yr(n.done)]) } }] : []).concat([{ h: "Too weak today" }, { p: res.old.map((n) => `${n.s} (${n.a})`).join(", ") || "None." }, { h: "Ask the vendor" }, { p: res.unk.map((n) => `${n.s} (${n.a})`).join(", ") || "Every algorithm was recognised." }, { h: "Standards to move to" }, { table: { headers: ["Standard", "Algorithm", "Used for", "Status"], rows: ALG } }]) }, fmt) },
      { name: "Migration_queue", fmt: ["xlsx", "csv"], desc: "One row per public-key system with latest start, years left and planned dates.", make: (res, fmt) => { const r = res.q.map(row); return fmt === "csv" ? TK.csv.stringify(HD, r) : TK.xlsx.write([{ name: "Queue", headers: HD, rows: r }, { name: "Not in the queue", headers: ["System", "Algorithm", "Standing", "Owner"], rows: res.all.filter((n) => n.k !== "breakable").map((n) => [n.s, n.a, SAY[n.k][0], n.o]) }]); } },
    ],
    tech: ["Deciding which archive or link to move first when budget covers only a few", "Preparing the question to vendors whose algorithm is not named", "Showing a board how the answer changes when the assumed year moves"],
    seo: "Test every system against the year you plan for: data life plus migration time shows which public-key systems are late and in what order to move them.",
  });
})();
