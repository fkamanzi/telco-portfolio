/* INT-01 Identity Clash */
(function () {
  const T = { GUMMEI: "MME identity (GUMMEI)", GUAMI: "AMF identity (GUAMI)", TAC: "4G tracking area code", TAC5: "5G tracking area code", LAC: "Location area code", PC: "Signalling point code", GT: "Global title", IP: "IP range", HOST: "Host name" };
  const RES = { TAC: [0, 0xfffe], LAC: [0, 0xfffe], TAC5: [0, 0xfffffe] }, BITS = { TAC: 16, LAC: 16, TAC5: 24 };
  const typeOf = (s) => { s = String(s).trim(); return /^gummei/i.test(s) ? "GUMMEI" : /^guami/i.test(s) ? "GUAMI" : /^(5gs?[ _-]?tac|tac[ _-]?5g|nr[ _-]?tac)/i.test(s) ? "TAC5" : /^tac/i.test(s) ? "TAC" : /^lac/i.test(s) ? "LAC" : /^(pc|opc|dpc|spc|ispc|nspc|(signalling )?point[ _-]?code)/i.test(s) ? "PC" : /^(gt|global[ _-]?title)/i.test(s) ? "GT" : /^(ip|subnet|prefix|cidr)/i.test(s) ? "IP" : /^(host|fqdn)/i.test(s) ? "HOST" : null; };
  const int = (s) => { s = String(s).trim(); return /^0x[0-9a-f]+$/i.test(s) || /^\d+$/.test(s) ? Number(s) : NaN; };
  const hex = (v, n) => "0x" + v.toString(16).toUpperCase().padStart(n, "0");
  const mapOf = (r, s, p) => ({ g: r * 256 + (s >> 2), c: (s & 3) * 64 + p });
  /* addresses as big integers, so IPv4 and IPv6 share one path */
  function ip(s) {
    const m = /^([^/]+)(?:\/(\d+))?$/.exec(s.trim()); if (!m) return null; let v = 0n, n = 32;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(m[1])) { for (const x of m[1].split(".")) { if (Number(x) > 255) return null; v = v * 256n + BigInt(x); } }
    else if (/^[0-9a-f:]+$/i.test(m[1]) && m[1].includes(":")) { n = 128; const h = m[1].split("::"); if (h.length > 2) return null; const a = h[0] ? h[0].split(":") : [], b = h.length > 1 && h[1] ? h[1].split(":") : [], f = 8 - a.length - b.length; if (h.length > 1 ? f < 1 : f !== 0) return null; for (const x of a.concat(Array(Math.max(0, f)).fill("0"), b)) { if (!/^[0-9a-f]{1,4}$/i.test(x)) return null; v = v * 65536n + BigInt("0x" + x); } }
    else return null;
    const len = m[2] === undefined ? n : Number(m[2]); if (len > n) return null;
    const size = 1n << BigInt(n - len), a = (v / size) * size; return { n, len, a, b: a + size - 1n, size, off: a !== v };
  }
  const ipText = (v, n) => (n === 32 ? [24n, 16n, 8n, 0n].map((k) => (v >> k) & 255n).join(".") : TK.range(8).map((i) => ((v >> BigInt(112 - 16 * i)) & 65535n).toString(16)).join(":"));
  /* reads one written identity: a comparable key, or what is wrong with it */
  function read(type, raw, scope, pcFmt) {
    const s = String(raw).trim(), o = { type, raw: s, scope }, bad = (t) => Object.assign(o, { err: t });
    if (!s) return bad("no value written");
    if (type === "GUMMEI" || type === "GUAMI") {
      const p = s.split(/[-/.:\s]+/), k = type === "GUMMEI" ? 4 : 5; if (p.length !== k) return bad(`${k} parts are expected, ${p.length} found`);
      if (!/^\d{3}$/.test(p[0]) || !/^\d{2,3}$/.test(p[1])) return bad("MCC has 3 digits and MNC 2 or 3"); o.plmn = p[0] + "-" + p[1];
      const lim = type === "GUMMEI" ? [["MME group ID", 16], ["MME code", 8]] : [["AMF region ID", 8], ["AMF set ID", 10], ["AMF pointer", 6]]; o.f = p.slice(2).map(int);
      for (let i = 0; i < lim.length; i++) if (!(o.f[i] >= 0 && o.f[i] < 2 ** lim[i][1])) return bad(`${lim[i][0]} ${p[i + 2]} does not fit in ${lim[i][1]} bits (0 to ${2 ** lim[i][1] - 1})`);
      o.key = o.plmn + "|" + o.f.join("|"); const m = type === "GUAMI" ? mapOf(...o.f) : { g: o.f[0], c: o.f[1] }; o.mme = o.plmn + "|" + m.g + "|" + m.c; o.m = m; return o;
    }
    if (BITS[type]) { const v = int(s), n = BITS[type]; if (!(v >= 0 && v < 2 ** n)) return bad(`does not fit in ${n} bits (0 to ${2 ** n - 1})`); if (RES[type].includes(v)) return bad(`${hex(v, n / 4)} is reserved for "no valid area"`); o.v = v; o.key = scope + "|" + v; return o; }
    if (type === "PC") { const w = pcFmt === "888" ? [8, 8, 8] : [3, 8, 3], n = w[0] + w[1] + w[2], p = s.split(/[-.]/); let v; if (p.length === 1) v = int(s); else if (p.length === 3) { const q = p.map(int); if (!q.every((x, i) => x >= 0 && x < 2 ** w[i])) return bad(`a part does not fit the ${w.join("-")} layout`); v = q[0] * 2 ** (w[1] + w[2]) + q[1] * 2 ** w[2] + q[2]; } if (!(v >= 0 && v < 2 ** n)) return bad(`does not fit in ${n} bits`); o.v = v; o.key = scope + "|" + v; return o; }
    if (type === "GT") { const d = s.replace(/^\+/, "").replace(/[\s-]/g, ""); if (!/^\d+$/.test(d)) return bad("holds something that is not a digit"); if (d.length > 15) return bad(`${d.length} digits, and E.164 allows 15`); o.key = scope + "|" + d; return o; }
    if (type === "IP") { const r = ip(s); if (!r) return bad("is not an address or a range"); o.ip = r; o.key = scope + "|" + r.n + "|" + r.a + "/" + r.len; return o; }
    const d = s.toLowerCase().replace(/\.$/, ""); if (d.length > 253) return bad(`${d.length} characters, and 253 is the most`); const l = d.split(".").find((x) => !/^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(x)); if (l !== undefined) return bad(`label "${l.slice(0, 20)}" breaks the rule: 1 to 63 letters, digits or hyphens`); o.key = d; return o;
  }
  function sample() {
    const r = TK.rng(9101), P = [], U = [], u = (n, t, v, s) => U.push([n, t, v, s || ""].join(",")), p = (n, t, v, s) => P.push([n, t, v, s || ""].join(","));
    [1, 2, 3].forEach((i) => { u("MME-" + i, "GUMMEI", `001-01-${0x8001}-${i}`); u("MME-" + i, "Host name", `mme${i}.core.example.net`); u("MME-" + i, "IP range", `10.20.${i}.0/28`, "SIG"); u("MME-" + i, "Point code", `2-10-${i}`, "NAT0"); });
    u("MME-4", "GUMMEI", `001-01-${0x8101}-65`); u("AMF-1", "GUAMI", "001-01-130-4-1"); u("AMF-2", "GUAMI", "001-01-130-4-2");
    for (let i = 0; i < 60; i++) u("RAN area " + (101 + i), "TAC", String(4100 + i), "001-01");
    for (let i = 0; i < 40; i++) u("RAN area " + (101 + i), "LAC", String(2100 + i), "001-01");
    u("RAN area 190", "LAC", String(0x8001), "001-01");
    for (let i = 0; i < 24; i++) u("NR area " + (201 + i), "5G TAC", String(500100 + i), "001-01");
    for (let i = 0; i < 18; i++) { u("STP peer " + (i + 1), "Point code", `2-${20 + i}-${r.int(0, 7)}`, "NAT0"); u("HLR part " + (i + 1), "Global title", `25078800${String(4100 + i)}`); }
    for (let i = 0; i < 44; i++) u("VLAN " + (300 + i), "IP range", `10.${30 + (i >> 3)}.${(i & 7) * 16}.0/${r.pick([22, 23, 24, 24])}`, i % 3 ? "SIG" : "OAM");
    const N = "AMF-3";
    p(N, "GUAMI", "001-01-129-4-65"); p(N, "GUAMI", "001-01-129-4-3"); p("AMF-4", "GUAMI", "001-01-129-5-1"); p("AMF-5", "GUAMI", "001-01-130-4-2"); p("AMF-6", "GUAMI", "001-01-131-9-4");
    p("MME-5", "GUMMEI", `001-01-${0x8001}-3`); p("MME-6", "GUMMEI", `001-01-${0x8002}-1`); p("MME-7", "GUMMEI", "001-01-1201-1");
    for (let i = 0; i < 16; i++) p("RAN area " + (301 + i), "TAC", String(i === 5 ? 4131 : i === 11 ? 65534 : 4300 + i), "001-01");
    for (let i = 0; i < 12; i++) p("NR area " + (401 + i), "5G TAC", String(i === 7 ? 16777300 : i === 9 ? 500606 : 500600 + i), "001-01");
    for (let i = 0; i < 6; i++) p("RAN area " + (301 + i), "LAC", String(2300 + i), "001-01");
    ["AMF-3", "AMF-4", "AMF-5", "AMF-6", "MME-5", "MME-6"].forEach((n, i) => { p(n, "Host name", i === 4 ? "mme_5.core.example.net" : `${n.toLowerCase().replace("-", "")}.core.example.net`); p(n, "IP range", ["10.31.40.0/26", "10.20.8.0/28", "10.20.9.0/28", "10.20.10.0/28", "10.20.2.8/29", "10.20.11.0/28"][i], "SIG"); });
    p("MME-6", "Host name", "mme1.core.example.net"); p("MME-5", "Point code", "2-10-5", "NAT0"); p("MME-6", "Point code", "2-10-3", "NAT0"); p("SMSC-2", "Point code", "2-300-1", "NAT0"); p("SMSC-2", "Global title", "250788005200"); p("HLR-9", "Global title", "250788004107"); p("HLR-9", "Global title", "2507880052010099");
    return { plan: [{ name: "planned_identities.csv", data: "node,identity,value,scope\n" + P.join("\n") }], inuse: [{ name: "identities_in_use.csv", data: "node,identity,value,scope\n" + U.join("\n") }] };
  }
  async function load(ctx, id, what) {
    const out = [], skip = new Map(); if (!ctx.files[id].length) ctx.fail(`The list of ${what} is needed.`, [{ what: "Identity list", how: "One row per identity with the columns node, identity (GUMMEI, GUAMI, TAC, 5G TAC, LAC, point code, global title, IP range, host name), value and, where it applies, scope." }]);
    for (const f of ctx.files[id]) { const t = await f.table(), n = t.idx([/^(node|owner|element|name)$/i, /node|owner|element/i]), k = t.idx([/^(identity|type|id_?type|kind)$/i, /identity|type|kind/i]), v = t.idx([/^value$/i, /value|address/i]), s = t.idx([/scope|plmn|vrf|network/i]); if (n < 0 || k < 0 || v < 0) ctx.fail(`${f.name} needs the columns node, identity and value.`, [{ what: "Columns found", how: t.headers.join(", ") || "none" }]);
      t.rows.forEach((r) => { const ty = typeOf(r[k]); if (!ty) { skip.set(String(r[k]).trim(), (skip.get(String(r[k]).trim()) || 0) + 1); return; } out.push(Object.assign(read(ty, r[v], s < 0 ? "" : String(r[s]).trim(), ctx.opts.pc), { node: String(r[n]).trim(), src: id })); }); }
    if (!out.length) ctx.fail(`No known identity was found in the list of ${what}.`, [{ what: "Identity names", how: "Write GUMMEI, GUAMI, TAC, 5G TAC, LAC, point code, global title, IP range or host name in the identity column." }]);
    return { out, skip };
  }
  const OVER = "overlaps another range", RULE = { size: "does not fit", dup: "already taken", twice: "planned twice", map: "same MME identity after mapping", over: OVER, lac: "LAC equals an MME group ID", top: "top bit of the MME group ID is 0", edge: "range does not start on its boundary", own: "already on this node" };
  async function run(ctx) {
    ctx.step(0, "run"); const A = await load(ctx, "plan", "planned identities"), B = await load(ctx, "inuse", "identities in use"), plan = A.out, used = B.out, all = plan.concat(used), skipped = TK.sum([...A.skip.values(), ...B.skip.values()]);
    ctx.step(0, skipped ? "warn" : "ok", `${plan.length} planned, ${used.length} in use${skipped ? `, ${skipped} rows of an unknown kind left out` : ""}`);
    plan.forEach((x) => { x.iss = []; if (x.err) x.iss.push({ rule: "size", tone: "red", who: [], n: 0, x: x.err }); });
    ctx.step(1, plan.some((x) => x.err) ? "bad" : "ok", `${plan.filter((x) => x.err).length} planned values break a length or range rule`);
    const add = (x, rule, tone, ys, note) => { if (ys.length) x.iss.push({ rule, tone, who: ys.slice(0, 5).map((y) => y.node + (y.type === "IP" || rule === "lac" || rule === "map" ? " " + y.raw : "")), n: ys.length, x: note }); };
    const byKey = TK.groupBy(all.filter((x) => !x.err), (x) => x.type + "|" + x.key), byM = TK.groupBy(all.filter((x) => x.mme), (x) => x.mme), lacs = TK.groupBy(all.filter((x) => x.type === "LAC" && !x.err), (x) => x.v), gids = TK.groupBy(all.filter((x) => x.type === "GUMMEI" && !x.err), (x) => x.f[0]);
    plan.forEach((x) => {
      if (x.err) return; const g = byKey.get(x.type + "|" + x.key).filter((y) => y !== x), oth = g.filter((y) => y.node !== x.node);
      add(x, "dup", "red", oth.filter((y) => y.src === "inuse"), "in use today"); add(x, "twice", "red", oth.filter((y) => y.src === "plan"), "two new nodes were given the same value"); if (!oth.length) add(x, "own", "navy", g, "nothing to change");
      if (x.mme) { add(x, "map", "red", byM.get(x.mme).filter((y) => y.type !== x.type && y.node !== x.node), `both read as MME group ${hex(x.m.g, 4)}, code ${x.m.c} when a phone moves between 5G and 4G`); }
      if (x.type === "LAC") add(x, "lac", "amber", (gids.get(x.v) || []).filter((y) => !x.scope || y.plmn === x.scope), "a node cannot tell from the old identity whether the phone came from 2G/3G or 4G");
      if (x.type === "GUMMEI") { add(x, "lac", "amber", (lacs.get(x.f[0]) || []).filter((y) => !y.scope || y.scope === x.plmn), "a node cannot tell from the old identity whether the phone came from 2G/3G or 4G"); if (x.f[0] < 32768) x.iss.push({ rule: "top", tone: "amber", who: [], n: 0, x: "TS 23.003 sets it to 1 so that group IDs and location areas stay apart" }); }
      if (x.type === "IP" && x.ip.off) x.iss.push({ rule: "edge", tone: "amber", who: [], n: 0, x: `the range really starts at ${ipText(x.ip.a, x.ip.n)}` });
    });
    ctx.step(2, "ok", "Equal values, and AMF identities as a 4G node reads them");
    /* prefix ranges are nested or apart: one walk in address order with a stack of the open ranges finds every overlap */
    TK.groupBy(all.filter((x) => x.ip), (x) => x.scope + "|" + x.ip.n).forEach((xs) => { xs.sort((p, q) => (p.ip.a < q.ip.a ? -1 : p.ip.a > q.ip.a ? 1 : p.ip.len - q.ip.len)); const st = [], hit = new Map(), put = (x, y) => { if (x.src === "plan") { if (!hit.has(x)) hit.set(x, []); hit.get(x).push(y); } }; xs.forEach((x) => { while (st.length && st[st.length - 1].ip.b < x.ip.a) st.pop(); st.forEach((y) => { if (y.node !== x.node && y.key !== x.key && (y.src === "plan" || x.src === "plan")) { put(x, y); put(y, x); } }); st.push(x); }); hit.forEach((ys, x) => add(x, "over", "red", ys, "the same addresses would answer in two places")); });
    const isBad = (x) => x.iss.some((i) => i.tone === "red"), bad = plan.filter(isBad), warn = plan.filter((x) => !isBad(x) && x.iss.some((i) => i.tone === "amber"));
    ctx.step(3, bad.length ? "bad" : "ok", `${bad.length} planned identities cannot be used as written`);
    /* next free value of the same kind, never offered twice */
    const taken = new Set(byKey.keys()), tm = new Set(byM.keys()), ranges = TK.groupBy(all.filter((x) => x.ip).map((x) => ({ k: x.scope + "|" + x.ip.n, a: x.ip.a, b: x.ip.b })), (x) => x.k); ranges.forEach((rs, k) => { const m = []; rs.sort((p, q) => (p.a < q.a ? -1 : p.a > q.a ? 1 : 0)).forEach((r) => { const l = m[m.length - 1]; if (l && r.a <= l.b + 1n) { if (r.b > l.b) l.b = r.b; } else m.push({ a: r.a, b: r.b }); }); ranges.set(k, m); });   // blocks in use, joined and in order
    bad.forEach((x) => {
      if (x.err && !BITS[x.type]) return; let v = null;
      if (x.type === "GUMMEI") for (let k = 1; k < 256 && !v; k++) { const c = (x.f[1] + k) % 256, m = `${x.plmn}|${x.f[0]}|${c}`; if (!tm.has(m)) { tm.add(m); v = `${x.plmn}-${x.f[0]}-${c}`; } }
      else if (x.type === "GUAMI") for (let k = 1; k < 64 && !v; k++) { const c = (x.f[2] + k) % 64, q = mapOf(x.f[0], x.f[1], c), m = `${x.plmn}|${q.g}|${q.c}`; if (!tm.has(m)) { tm.add(m); v = `${x.plmn}-${x.f[0]}-${x.f[1]}-${c}`; } }
      else if (BITS[x.type] || x.type === "PC") { if (x.err) { const near = plan.filter((y) => y.type === x.type && !y.err && y.scope === x.scope).map((y) => y.v); if (!near.length) return; x.v = near.reduce((a, b) => Math.max(a, b)); } const n = BITS[x.type] || (ctx.opts.pc === "888" ? 24 : 14); for (let k = 1; k < 2 ** n && !v; k++) { const c = (x.v + k) % 2 ** n, q = `${x.type}|${x.scope}|${c}`; if (!taken.has(q) && !(RES[x.type] || []).includes(c)) { taken.add(q); v = x.type === "PC" && /[-.]/.test(x.raw) ? (ctx.opts.pc === "888" ? [c >> 16, (c >> 8) & 255, c & 255] : [c >> 11, (c >> 3) & 255, c & 7]).join("-") : String(c); } } }
      else if (x.type === "IP") { const rs = ranges.get(x.scope + "|" + x.ip.n); let a = x.ip.a, lo = 0, hi = rs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (rs[m].b < a) lo = m + 1; else hi = m; } while (lo < rs.length && rs[lo].a <= a + x.ip.size - 1n) { a = (rs[lo].b / x.ip.size + 1n) * x.ip.size; while (lo < rs.length && rs[lo].b < a) lo++; } if (a + x.ip.size <= 1n << BigInt(x.ip.n)) { rs.splice(lo, 0, { a, b: a + x.ip.size - 1n }); v = ipText(a, x.ip.n) + "/" + x.ip.len; } }
      x.free = v;
    });
    ctx.step(4, "ok", `${bad.filter((x) => x.free).length} free values offered instead`);
    const cnt = (r) => plan.filter((x) => x.iss.some((i) => i.rule === r)).length;
    return { plan, used, bad, warn, skipped, clean: plan.length - bad.length - warn.length, cnt: Object.fromEntries(Object.keys(RULE).map((r) => [r, cnt(r)])) };
  }
  /* own picture 1: every planned identity as a tile, by kind */
  function wall(res) {
    const w = 940, L = 210, cs = 25, per = Math.floor((w - L - 110) / cs); let y = 8, s = "";
    Object.keys(T).forEach((t) => {
      const xs = res.plan.filter((x) => x.type === t); if (!xs.length) return; const o = TK.sortBy(xs, (x) => (res.bad.includes(x) ? 0 : res.warn.includes(x) ? 1 : 2)).slice(0, per * 5), rows = Math.ceil(o.length / per);
      s += `<text x="0" y="${y + 16}" class="vl">${TK.esc(T[t])}</text>`;
      o.forEach((x, i) => { const b = x.iss.some((q) => q.tone === "red"), a = x.iss.some((q) => q.tone === "amber"), X = L + (i % per) * cs, Y = y + Math.floor(i / per) * cs; s += `<g><title>${TK.esc(`${x.node}: ${x.raw}${x.iss.length ? ", " + x.iss.map((q) => RULE[q.rule]).join(", ") : ", free"}`)}</title><rect x="${X}" y="${Y}" width="21" height="21" rx="4" fill="${b ? "var(--red)" : a ? "var(--amber)" : "var(--teal)"}"${b || a ? "" : ' opacity=".45"'}/>${b ? `<path d="M${X + 6.5} ${Y + 6.5}l8 8m0 -8l-8 8" stroke="var(--surface)" stroke-width="2.4" stroke-linecap="round"/>` : ""}</g>`; });
      const nb = xs.filter((x) => res.bad.includes(x)).length; s += `<text x="${w - 4}" y="${y + 16}" text-anchor="end" class="vv">${nb ? `${nb} of ${xs.length}` : xs.length + " free"}</text>`; y += rows * cs + 13;
    });
    [["var(--red)", "cannot be used"], ["var(--amber)", "usable, look first"], ["var(--teal)", "free"]].forEach(([c, t], i) => { s += `<rect x="${L + i * 165}" y="${y}" width="13" height="13" rx="3" fill="${c}"${i === 2 ? ' opacity=".45"' : ""}/><text x="${L + 20 + i * 165}" y="${y + 11}" class="vs">${t}</text>`; });
    return TK.viz.svg(w, y + 20, s);
  }
  /* own picture 2: the 24 bits of an AMF identity, and what a 4G node reads in the same bits */
  function bits(r, st, p, who) {
    const w = 940, x0 = 124, cw = 33, m = mapOf(r, st, p), b = (r * 65536 + st * 64 + p).toString(2).padStart(24, "0"), up = [["AMF region ID", 0, 8, r, "var(--teal)"], ["AMF set ID", 8, 10, st, "var(--navy)"], ["AMF pointer", 18, 6, p, "var(--purple)"]], dn = [["MME group ID", 0, 16, `${m.g} (${hex(m.g, 4)})`], ["MME code", 16, 8, String(m.c)]]; let s = `<text x="0" y="86" class="vl">5G reads</text><text x="0" y="152" class="vl">4G reads</text>`;
    up.forEach(([t, a, n, v, c]) => { s += `<text x="${x0 + a * cw + 1}" y="16" class="vs">${t}</text><text x="${x0 + a * cw + 1}" y="36" class="vv">${v}</text><path d="M${x0 + a * cw + 1} 54v-7h${n * cw - 5}v7" fill="none" stroke="${c}" stroke-width="2"/>`; for (let i = a; i < a + n; i++) s += `<rect x="${x0 + i * cw}" y="60" width="${cw - 4}" height="42" rx="4" fill="${c}"/><text x="${x0 + i * cw + (cw - 4) / 2}" y="86" text-anchor="middle" class="vbig">${b[i]}</text>`; });
    dn.forEach(([t, a, n, v]) => { s += `<rect x="${x0 + a * cw}" y="112" width="${n * cw - 4}" height="64" rx="6" fill="var(--soft)" stroke="var(--line)"/><text x="${x0 + a * cw + 14}" y="138" class="vs">${t}, ${n} bits</text><text x="${x0 + a * cw + 14}" y="161" class="vv">${v}</text>`; });
    s += `<text x="${x0}" y="202" class="vl"${who.length ? ' fill="var(--red)"' : ""}>${TK.esc(who.length ? "Already held by " + who.slice(0, 3).join(", ") : "No node in either list holds this MME identity")}</text>`; return TK.viz.svg(w, 212, s);
  }
  const say = (x) => x.iss.filter((i) => i.tone !== "navy").map((i) => RULE[i.rule]).join(", "), det = (x) => x.iss.map((i) => (i.n ? `${i.who.join(", ")}${i.n > i.who.length ? ` and ${i.n - i.who.length} more` : ""}: ${i.x}` : i.x)).join(". "), listed = (res) => res.bad.concat(res.warn);
  const HD = ["Node", "Identity", "Planned value", "Finding", "Against and why", "Free value to use"];
  TK.tool({
    code: "INT-01", name: "Identity Clash", cat: "Core integration", useTz: false,
    value: "Compares the identities planned for new core nodes with those already in use, and finds duplicates, overlapping ranges, values of the wrong size and AMF identities that turn into another node's MME identity.",
    who: "For core planners who hand out identities before a node goes live.",
    intro: "Load the identities of the new nodes and the register of what is in use. Each planned value is checked for its size, for an equal or overlapping value elsewhere, and for how a 4G node would read it.",
    inputs: [
      { id: "plan", name: "Planned identities", get: "the design workbook of the new nodes", fmt: "CSV or Excel: node, identity, value, scope. GUMMEI is written MCC-MNC-group-code and GUAMI MCC-MNC-region-set-pointer. Numbers are decimal unless they begin with 0x.", accept: ".csv,.xlsx,.txt" },
      { id: "inuse", name: "Identities in use", get: "the numbering register or a configuration export", fmt: "The same columns. Scope is the PLMN for area codes, the routing domain for IP ranges and the network for point codes: values only clash inside one scope.", accept: ".csv,.xlsx,.txt" },
      { id: "pc", name: "Point code layout", get: "", fmt: "How point codes are written in your network.", choice: [["383", "14 bits, 3-8-3 (ITU international)"], ["888", "24 bits, 8-8-8"]] },
    ],
    steps: ["Read both lists", "Check sizes and reserved values", "Look for equal values", "Look for overlapping ranges", "Find free values"],
    miss: "A row whose identity name is not known is left out and counted. A list without node, identity and value columns stops the run.",
    limits: ["It knows only what is in the two lists: an identity that nobody registered cannot be found.", "Give area codes per area, not per cell, or every cell of an area looks like a second owner.", "Two AMFs may share a pointer on purpose. The tool still shows them, because it cannot see the intention."],
    sources: [["3GPP TS 23.003", "https://www.3gpp.org/dynareport/23003.htm", "sizes of GUMMEI, GUAMI, LAC and TAC, reserved values, and the mapping between 5G and 4G identities"], ["ITU-T Q.708", "https://www.itu.int/rec/T-REC-Q.708", "international point codes of 14 bits"], ["ITU-T E.164", "https://www.itu.int/rec/T-REC-E.164", "numbers of up to 15 digits"], ["RFC 1123", "https://www.rfc-editor.org/rfc/rfc1123", "letters, digits and hyphens in host names"]],
    sample, run, facts: (r) => ({ planned: r.plan.length, cannot_use: r.bad.length, look_first: r.warn.length, wrong_size: r.cnt.size, taken: r.cnt.dup, mapped: r.cnt.map, overlap: r.cnt.over, bad_list: r.bad.map((x) => x.node + "=" + x.raw).sort().join("; "), mapped_nodes: r.plan.filter((x) => x.iss.some((i) => i.rule === "map")).map((x) => x.node).sort().join(",") }),
    verdict: (r) => (r.bad.length ? `<b>${r.bad.length} of ${r.plan.length}</b> planned identities cannot be used as written: ${[["dup", "taken today"], ["twice", "planned twice"], ["over", "overlapping a range"], ["map", "clashing after the 5G to 4G mapping"], ["size", "of the wrong size or reserved"]].filter(([k]) => r.cnt[k]).map(([k, t]) => `${r.cnt[k]} ${t}`).join(", ")}. ${r.warn.length ? `<b>${r.warn.length}</b> more should be looked at first.` : "The others are free."}` : `All <b>${r.plan.length}</b> planned identities are free${r.warn.length ? `, and ${r.warn.length} should be looked at before use` : ""}.`),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Cannot be used as written", v: String(res.bad.length), d: `of ${res.plan.length} planned`, state: res.bad.length ? "bad" : "good" }, { k: "Clash only after 5G to 4G mapping", v: String(res.cnt.map), d: res.cnt.map ? "not visible in the lists" : "none", state: res.cnt.map ? "bad" : "good" }, { k: "Overlapping IP ranges", v: String(res.cnt.over), d: "same routing domain", state: res.cnt.over ? "bad" : "good" }, { k: "Wrong size or reserved", v: String(res.cnt.size), d: "the node would refuse it", state: res.cnt.size ? "bad" : "good" }, { k: "Usable, look first", v: String(res.warn.length), d: "allowed but risky", state: res.warn.length ? "warn" : "good" }]));
      const s = wall(res); el.append(TK.ui.card("Planned identities by kind", s, { svg: s, png: "planned_identities", src: "one square per planned identity" }));
      const gs = res.plan.filter((x) => x.type === "GUAMI" && !x.err), first = gs.find((x) => x.iss.some((i) => i.rule === "map")) || gs[0], box = TK.h("div.vizbox"), mk = (v, max) => TK.h("input", { type: "number", min: 0, max, value: v }), f0 = first ? first.f : [128, 4, 1], a = mk(f0[0], 255), b = mk(f0[1], 1023), c = mk(f0[2], 63);
      const pl = first ? first.plmn : (res.plan.concat(res.used).find((x) => x.plmn) || { plmn: "" }).plmn, sel = TK.h("select", { "aria-label": "Planned AMF identity", onchange: () => { const x = gs[Number(sel.value)]; [a, b, c].forEach((q, i) => { q.value = x.f[i]; }); draw(); } }, gs.map((x, i) => TK.h("option", { value: i, selected: x === first }, `${x.node}: ${x.raw}`)));
      const draw = () => { const v = [TK.clamp(Math.round(TK.num(a.value)) || 0, 0, 255), TK.clamp(Math.round(TK.num(b.value)) || 0, 0, 1023), TK.clamp(Math.round(TK.num(c.value)) || 0, 0, 63)], m = mapOf(...v), who = res.plan.concat(res.used).filter((x) => x.type === "GUMMEI" && x.mme === `${gs.length ? gs[Number(sel.value) || 0].plmn : pl}|${m.g}|${m.c}`).map((x) => x.node + (x.src === "plan" ? " (planned)" : "")); box.innerHTML = bits(...v, who); };
      [a, b, c].forEach((q) => q.addEventListener("input", draw)); draw(); const lab = (t, q) => TK.h("label", { style: { fontSize: "13.5px" } }, t, TK.h("br"), q);
      el.append(TK.ui.card("How a 4G node reads an AMF identity", TK.h("div", TK.h("div", { style: { display: "flex", flexWrap: "wrap", gap: "10px 16px", margin: "0 0 12px" } }, gs.length ? lab("Planned AMF identity", sel) : null, lab("Region", a), lab("Set", b), lab("Pointer", c)), box), { note: "Change region, set or pointer to try another value against both lists. The bits stay in place and only the borders between the fields move." }));
      el.append(listed(res).length ? TK.ui.card("What to change", TK.ui.table(HD, listed(res).map((x) => [x.node, T[x.type], x.raw, TK.ui.pill(say(x), res.bad.includes(x) ? "red" : "amber"), det(x), x.free || (res.bad.includes(x) ? "choose by hand" : "")]), { max: 40 }), { note: "A free value is the next one that neither list holds. Each is offered once." }) : TK.ui.findings([{ t: "Nothing to change", x: "Every planned identity has a valid size and no other owner.", tone: "green" }]));
    },
    deliver: [
      { name: "Identity_check_report", fmt: ["pdf", "docx"], desc: "The count by kind, the picture and each value to change, for the design review.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Identity check of new nodes", subtitle: `${res.bad.length} of ${res.plan.length} planned identities cannot be used as written`, meta: TK.reportMeta(ctx), blocks: [{ h: "Planned identities by kind" }, { svg: wall(res), caption: "One square per planned identity" }, { h: "What to change" }, listed(res).length ? { table: { headers: ["Node", "Identity", "Planned", "Finding", "Against and why", "Free value"], rows: listed(res).slice(0, 80).map((x) => [x.node, T[x.type], x.raw, say(x), det(x), x.free || ""]) } } : { p: "Every planned identity is free and of a valid size." }] }, fmt) },
      { name: "Corrected_identity_plan", fmt: ["csv", "xlsx"], desc: "All planned rows with the finding and the free value beside each one, ready to paste back into the design.", make: (res, fmt) => { const h = ["node", "identity", "planned_value", "scope", "result", "why", "free_value"], r = res.plan.map((x) => [x.node, T[x.type], x.raw, x.scope, res.bad.includes(x) ? "cannot be used" : res.warn.includes(x) ? "look first" : "free", det(x), x.free || ""]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Plan", headers: h, rows: r }]); } },
    ],
    tech: ["Before the identities of a new MME or AMF are loaded, so that a phone moving between 5G and 4G is sent back to the right node", "When two networks are joined and both bring their own area codes, point codes and address plan", "When a vendor returns a filled-in data sheet and somebody has to say yes to it"],
    seo: "Check planned GUMMEI, GUAMI, TAC, LAC, point codes, global titles, IP ranges and host names against those in use, including the 5G to 4G mapping.",
  });
})();
