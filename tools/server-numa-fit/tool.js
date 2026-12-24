/* CLD-01 Server NUMA Fit */
(function () {
  const HUE = ["var(--teal)", "var(--purple)", "var(--blue)", "var(--amber)", "var(--green)", "var(--navy)", "var(--red)"];
  /* sample: six two-socket servers and the machines of a packet core; made up for this page */
  function sample() {
    const s = ["server,numa_node,cores,memory_gb,nic_ports"], v = ["vm,vcpus,memory_gb,nic_ports,spread_group,can_split,now_server,now_numa"];
    for (let i = 1; i <= 6; i++) [0, 1].forEach((n) => s.push([`CMP-0${i}`, n, 24, 192, n === 0 ? 4 : i >= 4 ? 4 : 0].join(",")));
    const add = (n, c, m, p, g, sp, where) => where.forEach(([a, b], i) => v.push([`${n}-${i + 1}`, c, m, p, g ? n : "", sp ? "yes" : "no", `CMP-0${a}`, b].join(",")));
    add("UPF", 20, 64, 2, true, false, [[1, 0], [2, 0], [3, 1], [4, 0]]); add("SMF", 16, 48, 1, true, false, [[1, 1], [2, 1], [5, 0]]); add("AMF", 12, 40, 1, true, false, [[1, 0], [4, 1], [5, 1]]); add("UDM", 12, 96, 0, true, false, [[3, 0], [4, 1]]);
    add("DB", 24, 160, 0, true, true, [[2, "0;1"], [5, "0;1"], [3, "0;1"]]); add("IMS", 8, 32, 1, true, false, [[1, 0], [2, 0], [3, 0], [4, 0]]); add("DNS", 4, 16, 0, true, false, [[1, 1], [5, 0]]); add("PROBE", 6, 24, 2, false, false, [[3, 1], [5, 1]]); add("LOG", 28, 128, 0, false, true, [[4, "0;1"]]); add("BIG", 52, 140, 0, false, true, [[2, "0;1"]]); add("TEST", 8, 48, 0, false, false, [[1, 1], [3, 0]]);
    return { srv: [{ name: "servers.csv", data: s.join("\n") }], vms: [{ name: "machines.csv", data: v.join("\n") }] };
  }
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0), yes = (v) => /^(y|yes|true|1)$/i.test(String(v).trim());
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, F = ctx.files, th = Number(o.threads), N = [], V = []; let bad = 0;
    if (!F.srv.length || !F.vms.length) ctx.fail(F.srv.length ? "The list of machines is missing." : "The list of servers is missing.", [{ what: "Servers", how: "One row per NUMA node: server, numa_node, cores, memory_gb, nic_ports." }, { what: "Machines", how: "One row per VM or pod: vm, vcpus, memory_gb, nic_ports; spread_group, can_split, now_server and now_numa when you have them." }]);
    for (const f of F.srv) { const t = await f.table(), ix = [t.idx([/server|host|node_name|machine/i]), t.idx([/numa|socket/i]), t.idx([/core|cpu/i]), t.idx([/mem|ram/i]), t.idx([/nic|port|vf/i])]; if (ix.some((i) => i < 0)) ctx.fail(`${f.name} has no column for ${["server", "numa_node", "cores", "memory_gb", "nic_ports"].filter((_, i) => ix[i] < 0).join(", ")}.`, [{ what: "Servers", how: "Read them from the hardware: physical cores and memory of each socket, and the ports whose card sits on it." }]); t.rows.forEach((x) => { const c = TK.num(x[ix[2]]), m = TK.num(x[ix[3]]), p = TK.num(x[ix[4]]) || 0; if (!(c > 0) || !(m > 0)) { bad++; return; } N.push({ s: String(x[ix[0]]).trim(), n: String(x[ix[1]]).trim(), cores: c, mem: m, nic: p, C: Math.max(0, c - o.hostc) * th, M: Math.max(0, m - o.hostm), P: p, its: [] }); }); }
    for (const f of F.vms) { const t = await f.table(), ix = { v: t.idx([/^(vm|pod|name|machine|instance)/i]), c: t.idx([/cpu|core/i]), m: t.idx([/mem|ram/i]), p: t.idx([/nic|port|vf/i]), g: t.idx([/spread|group|affinity/i]), sp: t.idx([/split/i]), ns: t.idx([/now.*(server|host)/i]), nn: t.idx([/now.*(numa|socket)/i]) }; if (ix.v < 0 || ix.c < 0 || ix.m < 0) ctx.fail(`${f.name} needs the columns vm, vcpus and memory_gb.`, [{ what: "Machines", how: `Found: ${t.headers.join(", ") || "none"}.` }]); const g = (x, k) => (ix[k] < 0 ? "" : String(x[ix[k]] ?? "").trim()); t.rows.forEach((x) => { const c = TK.num(x[ix.c]), m = TK.num(x[ix.m]); if (!(c > 0) || !(m > 0)) { bad++; return; } V.push({ v: g(x, "v"), c, m, p: TK.num(g(x, "p")) || 0, g: g(x, "g"), sp: yes(g(x, "sp")), ns: g(x, "ns"), nn: g(x, "nn").split(/[;+/ ]+/).filter(Boolean) }); }); }
    if (!N.length || !V.length) ctx.fail("No server or no machine could be read.", [{ what: "Numbers", how: "Cores and memory must be above zero." }]);
    N.sort((a, b) => cmp(a.s, b.s) || cmp(a.n, b.n)); ctx.step(0, bad ? "warn" : "ok", `${TK.uniq(N.map((n) => n.s)).length} servers with ${N.length} NUMA nodes, ${V.length} machines${bad ? `; ${bad} rows without sizes left out` : ""}`);
    /* today: a crossing is a machine on two nodes, or one whose card sits on another node */
    const has = V.filter((v) => v.ns && v.nn.length), now = has.map((v) => { const at = N.filter((n) => n.s === v.ns && v.nn.includes(n.n)); return { v, why: v.nn.length > 1 ? "runs across sockets" : v.p > 0 && !at.some((n) => n.nic > 0) ? "its network card is on the other socket" : "" }; }).filter((x) => x.why);
    ctx.step(1, has.length ? (now.length ? "warn" : "ok") : "warn", has.length ? `${now.length} of ${has.length} machines cross sockets today` : "no present placement given");
    const big = Math.max(...N.map((n) => n.C)), srvHas = (s, g) => g && N.some((n) => n.s === s && n.its.some((i) => i.v.g === g)), put = (n, v, c, m, p, part) => { n.C -= c; n.M -= m; n.P -= p; n.its.push({ v, c, m, p, part }); }, left = [], split = [];
    const halve = (v) => { for (const s of TK.uniq(N.map((n) => n.s))) { if (srvHas(s, v.g)) continue; const two = N.filter((n) => n.s === s && n.C >= v.c / 2 && n.M >= v.m / 2).slice(0, 2), nic = two.find((n) => n.P >= v.p); if (two.length === 2 && nic) { two.forEach((n) => put(n, v, v.c / 2, v.m / 2, n === nic ? v.p : 0, true)); v.at = two; split.push(v); return true; } } return false; };
    const tight = (v, not) => N.filter((n) => n !== not && n.C >= v.c && n.M >= v.m && n.P >= v.p && !srvHas(n.s, v.g)).sort((a, b) => a.C - b.C || a.M - b.M || cmp(a.s, b.s) || cmp(a.n, b.n))[0], off = (n, it) => { n.C += it.c; n.M += it.m; n.P += it.p; n.its.splice(n.its.indexOf(it), 1); };
    /* make room for v by moving one other machine */
    const shift = (v) => { for (const n of N) for (const it of n.its.filter((i) => !i.part).sort((a, b) => cmp(a.v.v, b.v.v))) { off(n, it); if (n.C >= v.c && n.M >= v.m && n.P >= v.p && !srvHas(n.s, v.g)) { put(n, v, v.c, v.m, v.p); const to = tight(it.v, n); if (to) { put(to, it.v, it.c, it.m, it.p); it.v.at = [to]; v.at = [n]; return true; } off(n, n.its[n.its.length - 1]); } put(n, it.v, it.c, it.m, it.p); } return false; };
    V.filter((v) => v.sp && v.c > big).sort((a, b) => b.c - a.c || cmp(a.v, b.v)).forEach(halve);
    V.filter((v) => !v.at).sort((a, b) => (b.p > 0) - (a.p > 0) || b.c - a.c || b.m - a.m || cmp(a.v, b.v)).forEach((v) => {
      const c = tight(v); if (c) { put(c, v, v.c, v.m, v.p); v.at = [c]; } else left.push(v); });
    const out = []; let tries = 0; left.forEach((v) => {
      const done = (tries++ < 60 && shift(v)) || (v.sp && halve(v));
      if (!done) { const w = N.filter((n) => !srvHas(n.s, v.g)); v.why = !N.some((n) => (n.cores - o.hostc) * th >= v.c) ? "wants more vCPUs than any socket has" : !w.length ? "its spread group already uses every server" : !w.some((n) => n.C >= v.c) ? "no socket has that many vCPUs left" : !w.some((n) => n.C >= v.c && n.M >= v.m) ? "no socket has that much memory left beside the vCPUs" : "no socket with free network ports has room"; out.push(v); }
    });
    ctx.step(2, out.length ? "bad" : split.length ? "warn" : "ok", `${V.length - out.length - split.length} on one socket, ${split.length} split over two, ${out.length} without a place`);
    const more = TK.sum(N.map((n) => Math.min(Math.floor(n.C / o.tryc), Math.floor(n.M / o.trym)))), empty = [...TK.groupBy(N, (n) => n.s)].filter(([, l]) => l.every((n) => !n.its.length)).map((x) => x[0]); ctx.step(3, "ok", `${more} more of ${o.tryc} vCPUs and ${o.trym} GB would fit`);
    return { N, V, now, has: has.length, out, split, more, empty, o, th, free: TK.sum(N.map((n) => n.C)), fam: TK.uniq(V.map((v) => fam(v))) };
  }
  const fam = (v) => v.g || v.v.replace(/[-_ ]?\d+$/, "");
  /* own picture: each server opened up, sockets side by side, machines as blocks as wide as their cores */
  function board(res) {
    const w = 760, L = 74, gap = 14, bw = (w - L - gap) / 2, S = [...TK.groupBy(res.N, (n) => n.s)].slice(0, 16), rows = S.flatMap(([s, l]) => TK.range(Math.ceil(l.length / 2)).map((k) => [k ? "" : s, l.slice(k * 2, k * 2 + 2)])), rh = 84, mc = Math.max(...res.N.map((n) => n.cores)); let s = "";
    rows.forEach(([name, l], i) => { const y = i * rh + 4; s += `<text x="0" y="${y + 38}" class="vl">${TK.esc(TK.viz.fit(name, 13, true, L - 6))}</text>`; if (l.length > 1) s += `<line x1="${L + bw}" x2="${L + bw + gap}" y1="${y + 36}" y2="${y + 36}" stroke="var(--ink)" stroke-width="3"/>`;
      l.forEach((n, j) => { const x = L + j * (bw + gap), px = (bw - 12) / mc / res.th, W = n.cores * res.th * px + 12; let a = x + 6; const hw = res.o.hostc * res.th * px;
        s += `<rect x="${x}" y="${y + 6}" width="${W}" height="62" rx="6" fill="var(--soft)" stroke="var(--line)"/>`; for (let p = 0; p < Math.min(8, n.nic); p++) s += `<rect x="${x + W - 16 - p * 14}" y="${y}" width="10" height="9" rx="1.5" fill="${p < n.P ? "var(--surface)" : "var(--ink)"}" stroke="var(--ink)"/>`;
        s += `<rect x="${a}" y="${y + 14}" width="${Math.max(0, hw - 1.5)}" height="32" fill="var(--muted)" opacity=".45"><title>kept for the host</title></rect>`; a += hw;
        n.its.forEach((it) => { const ww = it.c * px, c = HUE[res.fam.indexOf(fam(it.v)) % HUE.length]; s += `<g><title>${TK.esc(`${it.v.v}: ${it.c} vCPUs, ${it.m} GB${it.part ? ", half of it here" : ""}`)}</title><rect x="${a.toFixed(1)}" y="${y + 14}" width="${(ww - 1.5).toFixed(1)}" height="32" rx="3" fill="${c}"${it.part ? ' stroke="var(--red)" stroke-width="3"' : ""}/>${ww > 30 ? `<text x="${(a + ww / 2).toFixed(1)}" y="${y + 34}" text-anchor="middle" class="vb">${TK.esc(TK.viz.fit(it.v.v, 12, true, ww - 6))}</text>` : ""}</g>`; a += ww; });
        const u = 1 - n.M / n.mem; s += `<rect x="${x + 6}" y="${y + 53}" width="${W - 12}" height="8" rx="4" fill="var(--surface)"/><rect x="${x + 6}" y="${y + 53}" width="${(W - 12) * u}" height="8" rx="4" fill="${u > 0.95 ? "var(--red)" : "var(--navy)"}"/>`; }); });
    return TK.viz.svg(w, rows.length * rh, s);
  }
  const ph = ["Machine", "Server", "NUMA node", "vCPUs", "Memory GB", "Network ports", "Note"], pr = (r) => r.V.map((v) => [v.v, v.at ? v.at[0].s : "no place", v.at ? v.at.map((n) => n.n).join(" and ") : "", v.c, v.m, v.p, v.why || (v.at.length > 1 ? "split in two halves" : "")]).sort((a, b) => cmp(a[1], b[1]) || cmp(a[2], b[2]) || cmp(a[0], b[0]));
  TK.tool({
    code: "CLD-01", name: "Server NUMA Fit", cat: "Telco cloud",
    value: "Places virtual machines or pods so that each one keeps its cores, memory and network card on one socket, and shows what crosses sockets today and what will not fit.",
    who: "For telco cloud engineers who place packet core and other latency-sensitive functions.",
    intro: "Load one row per NUMA node of your servers and one row per machine. The result is a placement you can copy into your scheduler rules.",
    inputs: [
      { id: "srv", name: "Servers", get: "hardware inventory or lscpu and lspci on each host", fmt: "CSV or Excel, one row per NUMA node: server, numa_node, cores, memory_gb, nic_ports", accept: ".csv,.xlsx,.txt" },
      { id: "vms", name: "Machines to place", get: "flavour list or pod requests", fmt: "CSV or Excel: vm, vcpus, memory_gb, nic_ports; optional spread_group, can_split, now_server, now_numa", accept: ".csv,.xlsx,.txt" },
      { id: "threads", name: "vCPUs on one core", get: "your host setting", fmt: "Two when both threads of a core are given to machines.", choice: [["2", "Two, one per thread"], ["1", "One, threads left idle"]] },
      { id: "hostc", name: "Cores kept for the host", get: "your host setting", fmt: "Physical cores taken off every NUMA node.", field: { value: 2, min: 0, step: 1, unit: "cores", sample: true } },
      { id: "hostm", name: "Memory kept for the host", get: "your host setting", fmt: "Taken off every NUMA node.", field: { value: 12, min: 0, step: "any", unit: "GB", sample: true } },
      { id: "tryc", name: "Next machine to try, vCPUs", get: "your next order", fmt: "How many more of this size fit after the plan.", field: { value: 8, min: 1, step: 1, sample: true } },
      { id: "trym", name: "Next machine to try, memory", get: "your next order", fmt: "Memory of the same machine.", field: { value: 32, min: 1, step: "any", unit: "GB", sample: true } },
    ],
    steps: ["Read servers and machines", "Check today", "Place", "Look at what is left"],
    miss: "Without the present placement the crossings of today are not counted. Without NIC ports per NUMA node the run stops.",
    limits: ["Machines larger than a socket are split first, then those with network ports go in, then the largest, each into the tightest socket that holds it. One other machine may be moved to make room. The plan is valid; a longer search could sometimes place one more.", "vCPUs are treated as pinned: no two machines share one.", "A split machine is cut into two equal halves on one server. Its guest must be told about the two nodes.", "It does not read live hosts and moves nothing."],
    sources: [["OpenStack Nova: CPU topologies", "https://docs.openstack.org/nova/latest/admin/cpu-topologies.html", "pinning, NUMA nodes of a guest and spreading over sockets"], ["Kubernetes: Topology Manager", "https://kubernetes.io/docs/tasks/administer-cluster/topology-manager/", "keeping cores, memory and devices of a pod on one node"]],
    seo: "Plan which virtual machine goes on which server socket: cores, memory and network card on one NUMA node, crossings today and what will not fit.",
    sample, run, useTz: false,
    facts: (r) => ({ machines: r.V.length, one_socket: r.V.filter((v) => v.at && v.at.length === 1).length, split: r.split.map((v) => v.v).sort().join("; "), no_place: r.out.map((v) => v.v).sort().join("; "), crossing_now: r.now.map((x) => x.v.v).sort().join("; "), free_vcpus: r.free, more: r.more, plan: r.V.filter((v) => v.at).map((v) => v.v + "@" + v.at.map((n) => n.s + "/" + n.n).join("+")).sort().join(" ") }),
    verdict: (r) => `${r.out.length ? `<b>${r.out.length} of ${r.V.length} machines ${r.out.length === 1 ? "has" : "have"} no place</b>: ${r.out.slice(0, 4).map((v) => v.v).join(", ")}${r.out.length > 4 ? " and others" : ""}` : `All <b>${r.V.length} machines</b> fit`}. ${r.V.filter((v) => v.at && v.at.length === 1).length} stay on one socket and ${r.split.length} ${r.split.length === 1 ? "is" : "are"} split.${r.has ? ` Today <b>${r.now.length}</b> ${r.now.length === 1 ? "crosses" : "cross"} sockets.` : ""} After the plan ${r.more} more of ${r.o.tryc} vCPUs and ${r.o.trym} GB fit.`,
    render(res, el) {
      const cap = TK.sum(res.N.map((n) => Math.max(0, n.cores - res.o.hostc) * res.th)); el.append(TK.ui.tiles([{ k: "On one socket", v: String(res.V.filter((v) => v.at && v.at.length === 1).length), d: `of ${res.V.length} machines`, state: "good" }, { k: "Split in the plan", v: String(res.split.length), d: res.has ? `${res.now.length} cross today` : "today not given", state: res.split.length ? "warn" : "good" }, { k: "No place", v: String(res.out.length), d: res.out.length ? "see the reason below" : "all placed", state: res.out.length ? "bad" : "good" }, { k: "vCPUs left", v: String(res.free), d: `of ${cap}`, state: "info" }, { k: "Room for more", v: String(res.more), d: `of ${res.o.tryc} vCPUs, ${res.o.trym} GB`, state: "info" }]));
      const c = board(res); el.append(TK.ui.card("The plan, socket by socket", c, { svg: c, png: "numa_plan", note: "A block is one machine, as wide as its cores; a red outline marks a split one. Grey is kept for the host. The squares on top are network ports, black when used. The bar below is memory, red when almost full." }));
      if (res.out.length) el.append(TK.ui.card("Machines without a place", TK.ui.table(["Machine", "Why", "vCPUs", "Memory GB", "Network ports"], res.out.map((v) => [v.v, v.why, v.c, v.m, v.p]))));
      if (res.now.length) el.append(TK.ui.card("Crossing sockets today", TK.ui.table(["Machine", "Why", "Server", "Moves to"], res.now.map((x) => [x.v.v, x.why, x.v.ns, x.v.at ? x.v.at.map((n) => n.s + ", node " + n.n).join(" and ") : "no place"]))));
      el.append(TK.ui.card("Room left on each socket", TK.ui.table(["Server", "NUMA node", "vCPUs left", "Memory left GB", "Ports left", "Machines"], res.N.map((n) => [n.s, n.n, n.C, n.M, n.P, n.its.map((i) => i.v.v).join(", ")]), { max: 40 })));
    },
    deliver: [
      { name: "Placement_plan", fmt: ["csv", "xlsx"], desc: "Machine, server, NUMA node and note; the workbook adds what is left on each socket.", make: (r, fmt) => (fmt === "csv" ? TK.csv.stringify(ph, pr(r)) : TK.xlsx.write([{ name: "Plan", headers: ph, rows: pr(r) }, { name: "Left", headers: ["server", "numa_node", "vcpus_left", "memory_left_gb", "ports_left"], rows: r.N.map((n) => [n.s, n.n, n.C, n.M, n.P]) }])) },
      { name: "NUMA_fit_report", fmt: ["pdf", "docx"], desc: "The socket picture, the placement and the machines that need another server.", make: (r, fmt, ctx) => TK.makeDoc({ title: "NUMA fit report", subtitle: `${r.V.length} machines on ${TK.uniq(r.N.map((n) => n.s)).length} servers`, meta: TK.reportMeta(ctx), blocks: [{ svg: board(r), caption: "Blocks are machines, as wide as their cores" }, { h: "Placement" }, { table: { headers: ph, rows: pr(r) } }] }, fmt) },
    ],
    tech: ["Before a new function is accepted on existing servers", "When a user plane machine loses packets under load and its card may be on the far socket", "Sizing the next server order from what did not fit"],
  });
})();
