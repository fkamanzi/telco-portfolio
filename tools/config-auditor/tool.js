/* Configuration workbench shared by the CF tools: every export read on its own with its vendor, release and export time;
   object kinds; one cell view across vendors; neighbour relations and external cell definitions resolved across exports. */
(function () {
  const X = (TK.cfx = {});
  const pick = (p, pats) => TK.cfg.pick(p || {}, pats);

  /* ---------- object names ---------- */
  X.rdns = (dn) => {
    const s = String(dn || "").trim(); if (!s) return [];
    if (s.includes("=")) return s.split(/[,/](?=\s*[\w:.\-]+\s*=)/).map((q) => { const i = q.indexOf("="); return [q.slice(0, i).trim().replace(/^\w+:/, ""), q.slice(i + 1).trim()]; });
    if (s.includes("/")) return s.split("/").filter(Boolean).map((q) => { const m = /^([A-Za-z_]+)-(.+)$/.exec(q.trim()); return m ? [m[1], m[2]] : ["", q.trim()]; });
    return [["", s]];
  };
  X.short = (dn) => { const r = X.rdns(dn); return r.length ? r[r.length - 1][1] : String(dn || ""); };
  X.lastKey = (dn) => { const r = X.rdns(dn); return r.length ? r[r.length - 1][0] : ""; };
  X.parent = (dn) => { const s = String(dn || ""); if (!s.includes("=")) { const j = s.lastIndexOf("/"); return j > 0 ? s.slice(0, j) : ""; } const m = /^(.*)[,/]\s*[\w:.\-]+\s*=[^,/]*$/.exec(s); return m ? m[1] : ""; };
  const NODE_K = /^(MeContext|ManagedElement|NE|NEName|NE_Name|Site|SiteId|Node|NodeB|eNodeB|gNodeB|MRBTS|LNBTS|WBTS|BTS|BCF)$/i;
  X.siteOfDn = (dn) => { for (const [k, v] of X.rdns(dn)) if (NODE_K.test(k) && v && !/^\d$/.test(v)) return v; return ""; };

  /* ---------- parameter families, matched by name across vendors; the name used is always reported ---------- */
  X.F = {
    code: {
      LTE: [/^(pci|physCellId|phyCellId|physicalCellId|physicalLayerCellId|physicalCellIdentity)$/i, /^pci$/i],
      NR: [/^(nRPCI|nrPci|nr_pci|pci|physCellId|phyCellId|physicalCellId)$/i, /pci$/i],
      UMTS: [/^(primaryScramblingCode|psc|scramblingCode|primaryScramCode|primary_scrambling_code)$/i, /scrambl|^psc$/i],
      GSM: [/^(bsic)$/i],
    },
    carrier: {
      LTE: [/^(earfcnDl|earfcndl|earfcn_dl|dlEarfcn|dl_earfcn|dlChannelNumber)$/i, /^earfcn$/i, /earfcn.?dl|dl.?earfcn/i],
      NR: [/^(arfcnDL|arfcnDl|nRARFCNDL|nrArfcnDl|arfcn_dl|dl_arfcn|nr_arfcn_dl|dlNrArfcn)$/i, /^(nrArfcn|nRARFCN|nr_arfcn|arfcn)$/i, /^(ssbFrequency|ssbArfcn)$/i, /arfcn.?dl|dl.?arfcn/i],
      UMTS: [/^(uarfcnDl|uarfcndl|uarfcn_dl|dl_uarfcn|uarfcnDownlink)$/i, /^uarfcn$/i, /uarfcn/i],
      GSM: [/^(bcch|bcchFrequency|bcch_arfcn|bcchNo)$/i],
    },
    band: [/^(band|freqBand|frequencyBand|bandIndicator|band_indicator|freq_band|nRFreqBand|operatingBand|bandNumber|band_number)$/i],
    tac: [/^(tac|nRTAC|nrTac|nr_tac|trackingAreaCode|tracking_area_code|lac|locationAreaCode)$/i],
    tilt: [/^(electricalAntennaTilt|eTilt|elec_tilt|elec_tilt_deg|electrical_tilt|retTilt|digitalTilt)$/i, /elec.?tilt|ret.?tilt|digital.?tilt/i, /tilt/i],
    power: [/^(configuredMaxTxPower|maxTxPower|max_tx_power|max_tx_power_dbm|maximumTransmissionPower|maxTransmitPower)$/i, /max.?tx.?power|max.?transmi/i],
    admin: [/^(administrativeState|adminState|admin_state|administrative_state)$/i],
    cid: [/^(cellLocalId|cellId|cell_id|localCellId|cell_local_id)$/i],
    nodeId: [/^(eNBId|eNodeBId|enb_id|enodeb_id|gNBId|gnb_id|gnodeb_id|nodeId|node_id|rncId|bscId)$/i],
    name: [/^(cellName|cell_name)$/i],
    site: [/^(site|site[ _]?id|site[ _]?name|node|nodeb|enodeb|gnodeb|ne|ne[ _]?name|bts|mrbts)$/i],
    source: [/^(source[ _]?cell|src[ _]?cell|local[ _]?cell|serving[ _]?cell|from[ _]?cell)$/i],
    target: [/^(adjacentCell|adjacentNRCellRef|adjacentCellRef|adjacentUtranCellRef|adjacentGeranCellRef|target[ _]?cell|targetCellName|targetCellId|neighbou?r[ _]?cell|nbr[ _]?cell|to[ _]?cell)$/i, /^adjacent.*(cell|ref)$|^target/i],
    release: [/^(swVersion|softwareVersion|sw[ _]?version|sw[ _]?release|swRelease|software[ _]?release)$/i],
  };

  X.tech = (cls, p) => {
    const c = String(cls || "");
    if (/eutran|lte|^lncel|^enb/i.test(c)) return "LTE";
    if (/^nr|nrcell|gnb|nrducell|^nr_/i.test(c)) return "NR";
    if (/utran|umts|wcdma|^ucell|^wcel/i.test(c)) return "UMTS";
    if (/geran|gsm|gcell/i.test(c)) return "GSM";
    const keys = " " + Object.keys(p || {}).join(" ") + " ";
    if (/ (nRPCI|arfcnDL|arfcnDl|nRARFCN\w*|nrArfcn\w*|nr_arfcn\w*|arfcn_dl|nRTAC|nr_pci) /i.test(keys)) return "NR";
    if (/uarfcn|scrambl| psc /i.test(keys)) return "UMTS";
    if (/earfcn| pci /i.test(keys)) return "LTE";
    if (/ bcch\w* | bsic /i.test(keys)) return "GSM";
    return "";
  };
  X.kind = (cls, p) => {
    const c = String(cls || "");
    if (c) {
      if (/freq/i.test(c) && /relation|rel$/i.test(c)) return "other";
      if (/relation|neighbo|^lnrel$|adjacen|^nrel$|^nbr$/i.test(c) || /(?<!utra|gera)ncell$/i.test(c)) return "relation";   // UTRANNCELL is a neighbour, EUtranCell is a cell
      if (/^ext|external/i.test(c)) return /cell|cel$/i.test(c) ? "external" : "extnode";
      if (/cell|cel$/i.test(c)) return "cell";
      if (/^(ManagedElement|MeContext|site|NE|node|MRBTS|LNBTS|WBTS|BTS|BCF|NodeB|eNodeB|gNodeB)$/i.test(c) || (/function$/i.test(c) && /^(ENB|GNB|RNC|BSC|NodeB)/i.test(c))) return "node";
      return "other";
    }
    if (pick(p, X.F.target)) return "relation";
    if (X.tech("", p)) return "cell";
    return "other";
  };
  X.bandNum = (v) => { const m = /(\d{1,3})/.exec(String(v === undefined ? "" : v)); return m ? Number(m[1]) : NaN; };
  X.bandLabel = (b, tech) => (!Number.isFinite(b) ? "" : tech === "NR" ? "n" + b : "B" + b);
  X.isDn = (s) => /[\w\-]+\s*=\s*[^,]+,|^[\w\-]+\s*=/.test(String(s || ""));

  /* ---------- export metadata (vendor, release, export time) from headers and footers ---------- */
  X.headMeta = (text, isXml) => {
    const head = text.slice(0, 6000), tail = text.slice(-3000), m = {};
    if (isXml) {
      let r = /vendorName\s*=\s*"([^"]*)"/i.exec(head); if (r && r[1].trim()) m.vendor = r[1].trim();
      r = /<(?:\w+:)?fileFooter\b[^>]*\bdateTime\s*=\s*"([^"]+)"/i.exec(tail) || /<(?:\w+:)?log\b[^>]*\bdateTime\s*=\s*"([^"]+)"/i.exec(head) || /<(?:\w+:)?fileHeader\b[^>]*\bdateTime\s*=\s*"([^"]+)"/i.exec(head);
      if (r) m.exported = r[1];
      return m;
    }
    const lines = head.split(/\r?\n/).slice(0, 8).filter((l) => /^\s*(#|\/\/|--|;)/.test(l));
    const t = lines.join(" ");
    let r = /vendor\s*[:=]\s*([^;\r\n]+)/i.exec(t); if (r) m.vendor = r[1].trim();
    r = /(?:release|sw[ _]?version|software version)\s*[:=]\s*([\w.\-]+)/i.exec(t); if (r) m.release = r[1].trim();
    r = /(?:exported|export time|generated)\s*[:=]\s*([0-9T:+\-Z. ]{10,30})/i.exec(t); if (r) m.exported = r[1].trim();
    return m;
  };
  /* "file = release" or "file = vendor / release", separated by ; or new lines; "*" applies to every export without one */
  X.parseRel = (t) => String(t || "").split(/[;\n]+/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const i = s.indexOf("="); if (i < 0) return null; const key = s.slice(0, i).trim().toLowerCase(), rhs = s.slice(i + 1).trim(); const j = rhs.indexOf("/");
    return j >= 0 ? { key, vendor: rhs.slice(0, j).trim(), release: rhs.slice(j + 1).trim() } : { key, release: rhs };
  }).filter((x) => x && x.key && x.release);
  const relFor = (e, rel) => { const n = e.name.toLowerCase(), b = n.replace(/\.[^.]+$/, ""), f = e.file.toLowerCase(); return (rel || []).find((r) => r.key === n || r.key === f || r.key.replace(/\.[^.]+$/, "") === b) || (rel || []).find((r) => r.key === "*") || null; };
  const mostCommon = (xs) => { const c = {}; xs.forEach((x) => (c[x] = (c[x] || 0) + 1)); return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || ""; };

  /* ---------- read every export on its own ---------- */
  X.read = async (ctx, files, o) => {
    o = o || {}; const out = [];
    const add = async (file, entry, getText, isXml, sheets) => {
      const e = { id: out.length, file, entry: entry || "", name: entry ? entry.split("/").pop() : file, recs: [], meta: {}, errors: [], style: "" };
      try {
        if (sheets) {
          for (const tb of sheets) { const r = TK.cfg.fromTable(tb); const cls = /·\s*(.+)$/.exec(tb.name); r.recs.forEach((x) => { if (!x.cls && cls) x.cls = cls[1].trim(); }); e.recs.push(...r.recs); if (r.meta.error) e.errors.push(`${tb.name}: ${r.meta.error}`); }
          e.style = `spreadsheet, ${sheets.length} sheet(s)`;
        } else {
          const text = await getText(); e.bytes = text.length; Object.assign(e.meta, X.headMeta(text, isXml));
          if (isXml) { const r = TK.cfg.flattenXml(text); e.recs = r.recs; e.style = r.meta.style === "3GPP bulk CM" ? "3GPP bulk CM XML" : "XML, " + r.meta.style; if (r.meta.vendor && !e.meta.vendor) e.meta.vendor = r.meta.vendor; if (r.meta.release) e.meta.fileRelease = r.meta.release; }
          else { const tb = TK.tableFromText(e.name, text); const r = TK.cfg.fromTable(tb); e.recs = r.recs; e.style = r.meta.style === "long table" ? "CSV, one line per parameter" : r.meta.style === "wide table" ? "CSV, one line per object" : "CSV"; if (r.meta.error) e.errors.push(r.meta.error); }
        }
      } catch (err) { e.errors.push(err.message); }
      out.push(e);
    };
    for (const f of files || []) {
      if (f.kind === "zip") { const es = (await f.entries()).filter((x) => /\.(xml|csv|txt)$/i.test(x.name) && !/\/$/.test(x.name)); if (!es.length) out.push({ id: out.length, file: f.name, entry: "", name: f.name, recs: [], meta: {}, errors: ["no XML or CSV inside the zip"], style: "zip" }); for (const x of es) await add(f.name, x.name, () => x.text(), /\.xml$/i.test(x.name)); }
      else if (f.kind === "xlsx") await add(f.name, "", null, false, await f.sheets());
      else if (f.kind === "xml" || f.kind === "pmxml") await add(f.name, "", async () => f.text(), true);
      else if (["text", "json"].includes(f.kind)) await add(f.name, "", async () => f.text(), false);
      else out.push({ id: out.length, file: f.name, entry: "", name: f.name, recs: [], meta: {}, errors: [`not a configuration export (${f.kind})`], style: f.kind });
    }
    out.forEach((e) => X.organise(e, o.rel));
    return out;
  };
  /* objects, kinds, sites, node releases; vendor and release decided; exports without a release are held */
  X.organise = (e, rel) => {
    const objs = new Map();
    for (const x of e.recs) { let ob = objs.get(x.obj); if (!ob) { ob = { obj: x.obj, cls: x.cls, p: {}, e }; objs.set(x.obj, ob); } ob.p[x.param] = x.value; if (!ob.cls && x.cls) ob.cls = x.cls; }
    e.objs = objs; const nodeRel = {};
    for (const ob of objs.values()) {
      ob.kind = X.kind(ob.cls, ob.p); ob.site = X.siteOfDn(ob.obj) || ((pick(ob.p, X.F.site) || {}).value || "");
      const r = pick(ob.p, X.F.release); if (r && (ob.kind === "node" || ob.kind === "other")) nodeRel[ob.site || X.short(ob.obj)] = r.value;
    }
    e.nodeRel = nodeRel;
    const m = relFor(e, rel), rels = Object.values(nodeRel);
    e.release = e.meta.release || e.meta.fileRelease || mostCommon(rels) || "";
    e.relSrc = e.meta.release ? "export header" : e.meta.fileRelease ? "node software version" : rels.length ? "node software version" : "";
    if (!e.release && m) { e.release = m.release; e.relSrc = "stated by you"; }
    e.vendor = e.meta.vendor || (m && m.vendor) || "";
    e.exportedMs = e.meta.exported ? TK.parseTime(e.meta.exported) : NaN;
    e.failed = e.errors.length > 0 && !objs.size; e.empty = !objs.size;
    e.held = !e.failed && !e.empty && !e.release;
    e.loaded = !e.failed && !e.empty && !e.held;
    e.why = e.failed ? e.errors.join("; ") : e.empty ? "no objects found" : e.held ? "no release stated in the export" : "";
    if (!e.vendor) e.vendor = "Vendor not stated";
    return e;
  };

  /* ---------- one cell view across exports ---------- */
  X.view = (exps) => {
    const cells = [], rels = [], exts = [], maps = new Map();
    const note = (e, item, cls, name) => { const k = [e.vendor, e.release, item, cls, name].join("\u0001"); maps.set(k, (maps.get(k) || 0) + 1); };
    for (const e of exps) {
      e.cells = []; e.byName = new Map(); e.extByName = new Map(); const byKey = new Map();
      for (const ob of e.objs.values()) {
        if (ob.kind !== "cell") continue;
        let name = X.short(ob.obj); if (/^\d{1,3}$/.test(name)) { const nm = pick(ob.p, X.F.name); name = nm ? nm.value : `${ob.site || "?"}-${name}`; }
        const key = `${ob.site}|${name}`.toUpperCase(); let c = byKey.get(key);
        if (!c) { c = { key: e.id + "|" + key, name, site: ob.site, e, vendor: e.vendor, release: e.nodeRel[ob.site] || e.release, tech: "", objs: [], p: {}, classes: [], nbr: [], flags: [] }; byKey.set(key, c); e.cells.push(c); cells.push(c); if (!e.byName.has(name.toUpperCase())) e.byName.set(name.toUpperCase(), c); }
        c.objs.push(ob); if (!c.classes.includes(ob.cls)) c.classes.push(ob.cls); Object.assign(c.p, ob.p); ob.cell = c;
      }
      for (const c of e.cells) {
        c.tech = X.tech(c.classes.join(" "), c.p) || X.tech("", c.p) || "";
        const T = c.tech || "LTE", cls = c.classes.join("+");
        const g = (item, pats) => { const r = pick(c.p, pats); if (r) note(e, item, cls, r.name); return r; };
        let code = g("Code (PCI, PSC)", X.F.code[T] || X.F.code.LTE);
        if (!code && T === "LTE") { const gr = pick(c.p, [/cellIdGroup$/i]), sb = pick(c.p, [/subCellId$/i]); if (gr && sb && Number.isFinite(TK.num(gr.value)) && Number.isFinite(TK.num(sb.value))) { code = { name: `3 × ${gr.name} + ${sb.name}`, value: String(3 * TK.num(gr.value) + TK.num(sb.value)) }; note(e, "Code (PCI, PSC)", cls, code.name + " (TS 36.211 §6.11)"); } }
        c.code = code ? TK.num(code.value) : NaN; c.codeName = code ? code.name : "";
        const car = g("DL carrier", X.F.carrier[T] || []); c.carrier = car ? TK.num(car.value) : NaN; c.carrierName = car ? car.name : "";
        const bd = g("Band", X.F.band); c.bandStated = bd ? X.bandNum(bd.value) : NaN;
        c.bandsCalc = TK.cfg.bandsOfT(c.carrier, T);
        c.band = Number.isFinite(c.bandStated) ? c.bandStated : c.bandsCalc.length === 1 ? c.bandsCalc[0] : NaN; c.bandSrc = Number.isFinite(c.bandStated) ? "stated" : c.bandsCalc.length ? "from carrier" : "";
        const tac = g("TAC / LAC", X.F.tac); c.tac = tac ? String(tac.value) : "";
        const tl = g("Tilt", X.F.tilt); c.tilt = tl ? TK.num(tl.value) : NaN;
        const pw = g("Max power", X.F.power); c.power = pw ? TK.num(pw.value) : NaN;
        const ad = g("Admin state", X.F.admin); c.admin = ad ? ad.value : "";
        const ci = g("Cell id", X.F.cid); c.cid = ci ? String(ci.value) : "";
        c.nodeId = "";
        for (const ob of c.objs) { let dn = ob.obj; for (let k = 0; k < 8 && !c.nodeId; k++) { dn = X.parent(dn); if (!dn) break; const po = e.objs.get(dn); const ni = po && pick(po.p, X.F.nodeId); if (ni) { c.nodeId = String(ni.value); note(e, "Node id", po.cls, ni.name); } } if (c.nodeId) break; }
        if (!c.nodeId) { const ni = pick(c.p, X.F.nodeId); if (ni) c.nodeId = String(ni.value); }
      }
      for (const ob of e.objs.values()) {
        if (ob.kind === "external") {
          const T = X.tech(ob.cls, ob.p) || "LTE"; const po = e.objs.get(X.parent(ob.obj));
          const num = (pats) => { const r = pick(ob.p, pats); return r ? TK.num(r.value) : NaN; };
          const tac = pick(ob.p, X.F.tac), cid = pick(ob.p, X.F.cid), nid = pick(ob.p, X.F.nodeId) || (po && pick(po.p, X.F.nodeId));
          const x = { e, ob, name: X.short(ob.obj), tech: T, code: num(X.F.code[T] || X.F.code.LTE), carrier: num(X.F.carrier[T] || []), tac: tac ? String(tac.value) : "", cid: cid ? String(cid.value) : "", nodeId: nid ? String(nid.value) : "", holder: po ? X.short(po.obj) : "" };
          exts.push(x); if (!e.extByName.has(x.name.toUpperCase())) e.extByName.set(x.name.toUpperCase(), x); ob.ext = x;
        }
      }
      for (const ob of e.objs.values()) {
        if (ob.kind !== "relation") continue;
        let src = null, dn = ob.obj;
        for (let k = 0; k < 4 && !src; k++) { dn = X.parent(dn); if (!dn) break; const po = e.objs.get(dn); if (po && po.cell) src = po.cell; }
        if (!src) { const s = pick(ob.p, X.F.source); if (s) src = e.byName.get(String(s.value).toUpperCase()) || null; }
        const t = pick(ob.p, X.F.target); if (t) note(e, "Neighbour target", ob.cls, t.name);
        rels.push({ e, ob, src, raw: t ? String(t.value) : X.short(ob.obj), via: t ? t.name : "object name" });
      }
    }
    // resolve every relation inside its own export: a cell it defines, an external definition it holds, or nothing
    const allByName = new Map(); cells.forEach((c) => { const k = c.name.toUpperCase(); if (!allByName.has(k)) allByName.set(k, []); allByName.get(k).push(c); });
    for (const r of rels) {
      const e = r.e; const exact = X.isDn(r.raw) ? e.objs.get(r.raw) : null; const nm = X.short(r.raw).toUpperCase(); const extKey = X.isDn(r.raw) && /^ext|external/i.test(X.lastKey(r.raw));
      if (exact && exact.cell) { r.kind = "internal"; r.cell = exact.cell; }
      else if (exact && exact.ext) { r.kind = "external"; r.ext = exact.ext; }
      else if (!extKey && e.byName.get(nm) && (!X.isDn(r.raw) || !X.siteOfDn(r.raw) || X.siteOfDn(r.raw).toUpperCase() === (e.byName.get(nm).site || "").toUpperCase())) { r.kind = "internal"; r.cell = e.byName.get(nm); }
      else if (e.extByName.get(nm)) { r.kind = "external"; r.ext = e.extByName.get(nm); }
      else { r.kind = "missing"; r.elsewhere = (allByName.get(nm) || []).filter((c) => c.e !== e); }
      r.tname = r.cell ? r.cell.name : r.ext ? r.ext.name : X.short(r.raw);
      if (r.src) r.src.nbr.push(r);
    }
    // every external definition checked against the real cell, found by name, then by node id and cell id
    const byGid = new Map(); cells.forEach((c) => { if (c.nodeId && c.cid) { const k = `${c.tech}|${c.nodeId}|${c.cid}`; if (!byGid.has(k)) byGid.set(k, []); byGid.get(k).push(c); } });
    for (const x of exts) {
      let real = (allByName.get(x.name.toUpperCase()) || []).find((c) => c.e !== x.e) || null; let how = real ? "name" : "";
      if (!real && x.nodeId && x.cid) { const g = (byGid.get(`${x.tech}|${x.nodeId}|${x.cid}`) || []).find((c) => c.e !== x.e); if (g) { real = g; how = "node id and cell id"; } }
      x.real = real; x.how = how; x.diffs = [];
      if (real) {
        if (Number.isFinite(x.code) && Number.isFinite(real.code) && x.code !== real.code) x.diffs.push({ item: "code", def: x.code, real: real.code, name: real.codeName });
        if (Number.isFinite(x.carrier) && Number.isFinite(real.carrier) && x.carrier !== real.carrier) x.diffs.push({ item: "carrier", def: x.carrier, real: real.carrier, name: real.carrierName });
        if (x.tac && real.tac && TK.num(x.tac) !== TK.num(real.tac)) x.diffs.push({ item: "tac", def: x.tac, real: real.tac });
      }
      x.status = !real ? "unverified" : x.diffs.length ? "stale" : "ok";
    }
    const mapping = Array.from(maps.entries()).map(([k, n]) => { const [vendor, release, item, cls, name] = k.split("\u0001"); return { vendor, release, item, cls, name, n }; });
    return { cells, rels, exts, allByName, byGid, mapping };
  };

  /* ---------- plan and inventory files: CSV, spreadsheet, or flat XML (one element per row, values as attributes or leaf children) ---------- */
  X.tableOf = async (f) => {
    if (f.kind !== "xml") return f.table();
    const d = new DOMParser().parseFromString(f.text(), "application/xml"); if (d.getElementsByTagName("parsererror").length) throw new Error(`${f.name}: XML could not be parsed`);
    const rows = [], heads = [];
    Array.from(d.getElementsByTagName("*")).forEach((el) => { const v = {}; Array.from(el.attributes || []).forEach((a) => { if (!/^xmlns/.test(a.name)) v[a.name] = a.value; }); Array.from(el.children).forEach((c) => { if (!c.children.length) v[c.localName] = c.textContent.trim(); }); const ks = Object.keys(v); if (ks.length >= 3 && Array.from(el.children).every((c) => !c.children.length)) { ks.forEach((k) => { if (!heads.includes(k)) heads.push(k); }); rows.push(v); } });
    return new TK.Table(f.name, heads, rows.map((r) => heads.map((h) => (r[h] === undefined ? "" : r[h]))));
  };

  /* ---------- a CF workbook read back as a previous load ---------- */
  X.readWorkbook = async (f) => {
    if (f.kind !== "xlsx") return null;
    const sh = await TK.xlsx.read(f.bytes); const log = sh.find((s) => /^load log$/i.test(s.name));
    const cls = sh.filter((s) => s.rows.length > 1 && String(s.rows[0][0]) === "Object" && String(s.rows[0][5]) === "Class");
    if (!cls.length) return null;
    const meta = {}; if (log && log.rows.length > 1) { const h = log.rows[0].map(String); const iv = h.indexOf("Vendor"), ir = h.indexOf("Release"), ix = h.indexOf("Exported"), is = h.indexOf("Status"); log.rows.slice(1).forEach((r) => { if (is >= 0 && !/^loaded/i.test(String(r[is]))) return; const v = String(r[iv] || ""); if (!meta[v]) meta[v] = { release: String(r[ir] || ""), exported: String(r[ix] || "") }; }); }
    const by = new Map();
    for (const s of cls) {
      const h = s.rows[0].map(String);
      for (const r of s.rows.slice(1)) {
        const v = String(r[3] || "Vendor not stated"); let e = by.get(v);
        if (!e) { e = { id: 1000 + by.size, file: f.name, entry: "", name: `${f.name} · ${v}`, recs: [], meta: { vendor: v, release: String(r[4] || (meta[v] || {}).release || ""), exported: (meta[v] || {}).exported || "" }, errors: [], style: "earlier workbook" }; by.set(v, e); }
        for (let i = 6; i < h.length; i++) if (r[i] !== "" && r[i] !== undefined) e.recs.push({ obj: String(r[0]), cls: String(r[5]), param: h[i], value: String(r[i]) });
      }
    }
    return Array.from(by.values()).map((e) => X.organise(e, []));
  };

  /* ---------- change history between two loads, vendor by vendor ---------- */
  X.changes = (cur, prev) => {
    const V = (s) => String(s || "").trim().toLowerCase();
    const vend = TK.uniq(cur.filter((e) => e.loaded).map((e) => V(e.vendor))).filter((v) => prev.some((p) => p.loaded && V(p.vendor) === v));
    const rows = []; const span = {};
    for (const v of vend) {
      const A = new Map(), B = new Map();
      prev.filter((p) => p.loaded && V(p.vendor) === v).forEach((p) => p.objs.forEach((ob, k) => A.set(k, ob)));
      cur.filter((e) => e.loaded && V(e.vendor) === v).forEach((e) => e.objs.forEach((ob, k) => B.set(k, ob)));
      const vName = (cur.find((e) => V(e.vendor) === v) || {}).vendor || v;
      TK.cfg.diff(A, B).forEach((d) => { const ob = B.get(d.obj) || A.get(d.obj); rows.push(Object.assign({ vendor: vName, cls: d.cls || (ob ? ob.cls : ""), name: X.short(d.obj), site: ob ? ob.site : "" }, d)); });
      const t0 = Math.max(...prev.filter((p) => p.loaded && V(p.vendor) === v).map((p) => p.exportedMs).filter(Number.isFinite)), t1 = Math.max(...cur.filter((e) => e.loaded && V(e.vendor) === v).map((e) => e.exportedMs).filter(Number.isFinite));
      span[vName] = { from: t0, to: t1 };
    }
    const notCompared = TK.uniq(cur.filter((e) => e.loaded && !vend.includes(V(e.vendor))).map((e) => e.vendor));
    return { rows, span, vendors: vend, notCompared };
  };
})();

/* @engines: cf */
/* VOICE-04 Config Auditor */
(function () {
  const plural = (n, w) => `${TK.fmt(n)} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : w + "s"}`;
  const typeOf = (node, hint) => { const s = `${hint || ""} ${node}`.toUpperCase(); return /GNB|GNODEB/.test(s) ? "gNB" : /ENB|ENODEB/.test(s) ? "eNB" : /SBC/.test(s) ? "SBC" : /P-?CSCF/.test(s) ? "P-CSCF" : /S-?CSCF/.test(s) ? "S-CSCF" : /PCRF/.test(s) ? "PCRF" : /PCF/.test(s) ? "PCF" : /MME/.test(s) ? "MME" : /AMF/.test(s) ? "AMF" : /SMF/.test(s) ? "SMF" : /UPF/.test(s) ? "UPF" : /PGW|SGW/.test(s) ? "PGW" : /TAS/.test(s) ? "TAS" : "node"; };
  const nodeOf = (obj) => { const m = /(?:^|[,/])\s*(?:NE|ME|MANAGEDELEMENT|NODE|SITE)\s*=\s*([^,/]+)/i.exec(obj); return m ? m[1].trim() : String(obj).split(/[,/]/)[0].replace(/^\w+=/, "").trim(); };
  const setOf = (v) => String(v || "").split(/[;,|/]/).map((x) => x.trim().toUpperCase()).filter(Boolean).sort().join(";");

  /* ---------- sample: RAN and core exports in two releases, the agreed voice profile, parameter references per release and voice calls per node; parameter names and values illustrative ---------- */
  function sample() {
    const rnd = TK.rng(804), ran = [], core = [];
    for (let i = 1; i <= 12; i++) { const n = `ENB-31${String(i).padStart(2, "0")}`; ran.push([`NE=${n}`, "voice", "qci1_dscp", 34], [`NE=${n}`, "voice", "qci5_dscp", 26], [`NE=${n}`, "node", "cluster", "Cluster 3"]); }
    for (let i = 1; i <= 8; i++) { const n = `ENB-41${String(i).padStart(2, "0")}`; ran.push([`NE=${n}`, "voice", "qci1_dscp", 46], [`NE=${n}`, "voice", "qci5_dscp", 26], [`NE=${n}`, "node", "cluster", "Cluster 4"]); }
    for (let i = 1; i <= 6; i++) { const n = `GNB-22${String(i).padStart(2, "0")}`; ran.push([`NE=${n}`, "voice", "vonr_switch", i === 1 ? "off" : "on"], [`NE=${n}`, "voice", "5qi1_dscp", 46], [`NE=${n}`, "voice", "vonr_inactivity_timer_s", i === 4 ? 7200 : 600], [`NE=${n}`, "voice", "voice_trace_level", "standard"], [`NE=${n}`, "node", "cluster", "Cluster 2"]); }
    const ranCsv = "# vendor: Sample vendor A; release: A-23.4; exported: 2026-10-11T02:00:00+02:00; export: voice-related objects (illustrative names)\r\n" + TK.csv.stringify(["object", "class", "parameter", "value"], ran);
    core.push(["NE=MME-POOL-1", "apn", "ims_apn", "ims"], ["NE=P-CSCF-1", "sip", "sip_signalling_qci", 5], ["NE=P-CSCF-1", "sip", "preconditions", "on"], ["NE=PCRF-1", "policy", "voice_qci", 1], ["NE=SBC-1", "media", "codec_list", "AMR-WB"], ["NE=SBC-2", "media", "codec_list", "AMR-WB;EVS"]);
    const coreCsv = "# vendor: Sample vendor B; release: I-21.3; exported: 2026-10-11T02:10:00+02:00; export: IMS, policy and SBC voice settings (illustrative names)\r\n" + TK.csv.stringify(["object", "class", "parameter", "value"], core);
    const sbc3 = TK.csv.stringify(["object", "class", "parameter", "value"], [["NE=SBC-3", "media", "codec_list", "AMR-WB;EVS"]]);
    const prof = TK.xlsx.write([{ name: "Voice profile", headers: ["item", "scope", "parameter", "expected", "note"], rows: [
      ["Voice bearer DSCP", "eNB", "qci1_dscp", 46, "EF for voice media"], ["SIP signalling bearer DSCP", "eNB", "qci5_dscp", 26, "AF31 for SIP"], ["Voice QoS flow DSCP", "gNB", "5qi1_dscp", 46, "EF for voice media"], ["VoNR", "gNB", "vonr_switch", "on", "every gNB in the VoNR area"],
      ["IMS APN in profile", "MME", "ims_apn", "ims", ""], ["SIP signalling bearer", "P-CSCF", "sip_signalling_qci", 5, "QCI 5"], ["Preconditions", "P-CSCF", "preconditions", "on", ""], ["Voice bearer QCI", "PCRF", "voice_qci", 1, "QCI 1"], ["Codecs offered", "SBC", "codec_list", "AMR-WB;EVS", "both, EVS first where supported"],
    ] }], { title: "Agreed voice profile (illustrative)" });
    const ref = TK.csv.stringify(["parameter", "release", "min", "max", "allowed_values", "unit", "default", "source"], [
      ["qci1_dscp", "A-23.4", 0, 63, "", "", 46, "Sample vendor A reference, release A-23.4 (illustrative)"], ["qci5_dscp", "A-23.4", 0, 63, "", "", 26, "Sample vendor A reference, release A-23.4 (illustrative)"], ["5qi1_dscp", "A-23.4", 0, 63, "", "", 46, "Sample vendor A reference, release A-23.4 (illustrative)"], ["vonr_switch", "A-23.4", "", "", "on;off", "", "off", "Sample vendor A reference, release A-23.4 (illustrative)"], ["vonr_inactivity_timer_s", "A-23.4", 10, 3600, "", "s", 600, "Sample vendor A reference, release A-23.4 (illustrative)"],
      ["sip_signalling_qci", "I-21.3", 1, 9, "", "", 5, "Sample vendor B reference, release I-21.3 (illustrative)"], ["voice_qci", "I-21.3", 1, 9, "", "", 1, "Sample vendor B reference, release I-21.3 (illustrative)"], ["preconditions", "I-21.3", "", "", "on;off", "", "on", "Sample vendor B reference, release I-21.3 (illustrative)"], ["codec_list", "I-21.3", "", "", "", "", "AMR-WB;EVS", "Sample vendor B reference, release I-21.3 (illustrative)"], ["ims_apn", "I-21.3", "", "", "", "", "ims", "Sample vendor B reference, release I-21.3 (illustrative)"],
    ]);
    const calls = ["node,type,cluster,date,voice_calls"];
    for (let d = 5; d <= 11; d++) { const dt = `2026-10-${String(d).padStart(2, "0")}`; for (let i = 1; i <= 12; i++) calls.push(`ENB-31${String(i).padStart(2, "0")},eNB,Cluster 3,${dt},${Math.round(3600 + rnd() * 900)}`); for (let i = 1; i <= 8; i++) calls.push(`ENB-41${String(i).padStart(2, "0")},eNB,Cluster 4,${dt},${Math.round(3000 + rnd() * 800)}`); for (let i = 1; i <= 6; i++) calls.push(`GNB-22${String(i).padStart(2, "0")},gNB,Cluster 2,${dt},${Math.round(800 + rnd() * 250)}`); calls.push(`SBC-1,SBC,,${dt},${Math.round(31000 + rnd() * 3000)}`, `SBC-2,SBC,,${dt},${Math.round(27000 + rnd() * 3000)}`, `SBC-3,SBC,,${dt},${Math.round(9000 + rnd() * 1000)}`, `P-CSCF-1,P-CSCF,,${dt},${Math.round(68000 + rnd() * 4000)}`); }
    return {
      ran: [{ name: "bulk_cm_ran_voice_A-23.4.csv", data: ranCsv }],
      core: [{ name: "core_ims_sbc_voice_I-21.3.csv", data: coreCsv }, { name: "sbc3_export_no_header.csv", data: sbc3 }],
      profile: [{ name: "agreed_voice_profile.xlsx", data: prof }],
      ref: [{ name: "parameter_reference_A-23.4_I-21.3.csv", data: ref }],
      calls: [{ name: "voice_calls_per_node_7d.csv", data: calls.join("\r\n") }],
    };
  }

  /* ---------- analysis ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  const g = (r, i) => (i >= 0 ? String(r[i] === undefined || r[i] === null ? "" : r[i]).trim() : "");
  async function run(ctx) {
    const F = ctx.files; ctx.step(0, "run");
    const exps = await TK.cfx.read(ctx, (F.ran || []).concat(F.core || []), { rel: TK.cfx.parseRel(ctx.opts.rel) });
    if (!exps.some((e) => e.objs && e.objs.size)) ctx.fail("Configuration exports are needed: the audit reads what is live on your nodes.", [{ what: "RAN configuration exports", how: "OSS bulk CM export (ENM, U2020/MAE, NetAct, UME): XML or CSV, all eNBs and gNBs." }, { what: "Core, IMS and SBC configuration", how: "Element manager export per node: native export or CSV, current release." }]);
    // the agreed profile
    const prof = []; for (const f of F.profile || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re), c = { it: I([/^(item|setting|check|name)$/i]), sc: I([/^(scope|node[ _]?type|applies[ _]?to|where)$/i]), p: I([/^(parameter|param|attribute)$/i]), e: I([/^(expected|agreed|value|target|profile[ _]?value)$/i]), n: I([/^(note|comment|why)$/i]) }; if (c.p < 0 || c.e < 0) continue; tb.rows.forEach((r) => { if (!g(r, c.p)) return; prof.push({ item: g(r, c.it) || g(r, c.p), scope: g(r, c.sc), p: g(r, c.p), exp: g(r, c.e), note: g(r, c.n) }); }); }
    if (!prof.length) ctx.fail("The agreed voice profile is needed: live values are checked against what your team signed off.", [{ what: "Agreed voice profile", how: "Spreadsheet from your engineering team: item, scope, parameter, expected value." }]);
    // references per release
    const REF = new Map(); for (const f of F.ref || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re), c = { p: I([/^(parameter|param|attribute|name)$/i]), r: I([/^(release|sw[ _]?release|version)$/i]), mn: I([/^(min|minimum)$/i]), mx: I([/^(max|maximum)$/i]), l: I([/^(allowed[ _]?values|values|enum)$/i]), u: I([/^(unit|units)$/i]), d: I([/^(default)$/i]), s: I([/^(source|reference|document)$/i]) }; if (c.p < 0) continue; tb.rows.forEach((r) => REF.set(`${g(r, c.p).toLowerCase()}|${g(r, c.r)}`, { min: TK.num(r[c.mn]), max: TK.num(r[c.mx]), list: g(r, c.l) ? g(r, c.l).split(/[;|]/).map((x) => x.trim().toLowerCase()) : null, unit: g(r, c.u), def: g(r, c.d), src: g(r, c.s) })); }
    // voice calls per node
    const CALLS = new Map(), META = new Map(); let days = 0;
    for (const f of F.calls || []) { const tb = await f.table(), I = (re) => tb.idx(re), c = { n: I([/^(node|ne|element|name)$/i, /node/i]), ty: I([/^(type|node[ _]?type)$/i]), cl: I([/^(cluster|area|region)$/i]), d: I([/^(date|day|time)$/i]), v: I([/^(voice[ _]?calls|calls|call[ _]?attempts|voice[ _]?attempts)$/i, /call/i]) }; if (c.n < 0 || c.v < 0) continue; const ds = new Set(); tb.rows.forEach((r) => { const n = g(r, c.n).toUpperCase(); CALLS.set(n, (CALLS.get(n) || 0) + (TK.num(r[c.v]) || 0)); ds.add(g(r, c.d)); if (!META.has(n)) META.set(n, { type: g(r, c.ty), cluster: g(r, c.cl) }); }); days = Math.max(days, ds.size); }
    const perDay = (n) => (days && CALLS.has(String(n).toUpperCase()) ? CALLS.get(String(n).toUpperCase()) / days : NaN);   // a node absent from the call file has no figure, not zero
    ctx.step(0, exps.some((e) => e.failed) ? "warn" : "ok", `${exps.length} export(s): ${exps.map((e) => `${e.name} (${e.objs ? e.objs.size : 0} objects)`).join(", ")}; profile: ${plural(prof.length, "item")}; references: ${REF.size} parameter-release pairs; calls: ${CALLS.size ? `${CALLS.size} nodes over ${days} days` : "none"}`);
    ctx.step(1, exps.some((e) => e.held) ? "warn" : "ok", exps.map((e) => `${e.name}: ${e.release ? `${e.vendor}, release ${e.release} (${e.relSrc})` : "release not identified: range check held, profile check only"}`).join("; "));
    // settings per node, from every export
    const S = []; exps.forEach((e) => { if (!e.objs) return; e.objs.forEach((ob) => { const node = nodeOf(ob.obj), meta = META.get(node.toUpperCase()) || {}; const cl = ob.p.cluster || meta.cluster || ""; Object.entries(ob.p).forEach(([p, v]) => { if (p === "cluster") return; S.push({ node, type: meta.type || typeOf(node, ob.cls), cluster: cl, obj: ob.obj, p, v: String(v), rel: e.release, vendor: e.vendor, src: e.name }); }); }); });
    const nodes = TK.uniq(S.map((s) => s.node)), relN = TK.uniq(S.map((s) => s.rel).filter(Boolean));
    ctx.step(2, "ok", `${TK.fmt(S.length)} settings on ${nodes.length} nodes decoded with their export's release${relN.length ? ` (${relN.join(", ")})` : ""}`);
    // range check against the documentation for the release
    S.forEach((s) => { if (!s.rel) { s.range = "held"; return; } const r = REF.get(`${s.p.toLowerCase()}|${s.rel}`); if (!r) { s.range = "unverified"; return; } s.ref = r; if (r.list) s.range = r.list.includes(s.v.toLowerCase()) ? "ok" : "out"; else if (Number.isFinite(r.min) || Number.isFinite(r.max)) { const v = TK.num(s.v); s.range = !Number.isFinite(v) ? "out" : (Number.isFinite(r.min) && v < r.min) || (Number.isFinite(r.max) && v > r.max) ? "out" : "ok"; } else s.range = "ok"; });
    const outR = S.filter((s) => s.range === "out"), unv = S.filter((s) => s.range === "unverified"), held = S.filter((s) => s.range === "held");
    ctx.step(3, outR.length || unv.length ? "warn" : "ok", `${S.filter((s) => s.range === "ok").length} inside the documented range for their release, ${outR.length} outside${outR.length ? ` (${outR.map((s) => `${s.node} ${s.p}=${s.v}`).join(", ")})` : ""}, ${unv.length} without a reference: unverified, never assumed${held.length ? `, ${held.length} held for an unidentified release` : ""}`);
    // profile check
    const inScope = (s, it) => { if (s.p.toLowerCase() !== it.p.toLowerCase()) return false; const sc = it.scope.trim(); if (!sc || /^(\*|all)$/i.test(sc)) return true; return sc.split(/[;,]/).some((x) => { x = x.trim().toUpperCase(); return s.type.toUpperCase() === x || s.node.toUpperCase() === x || s.cluster.toUpperCase() === x || s.node.toUpperCase().startsWith(x); }); };
    const same = (a, b) => (/[;|]/.test(a + b) ? setOf(a) === setOf(b) : String(a).trim().toLowerCase() === String(b).trim().toLowerCase() || (Number.isFinite(TK.num(a)) && TK.num(a) === TK.num(b)));
    const MM = [], checked = [];
    prof.forEach((it) => { const ss = S.filter((s) => inScope(s, it)); it.n = ss.length; ss.forEach((s) => { checked.push(s); if (!same(s.v, it.exp)) MM.push(Object.assign({ it }, s)); }); });
    const missing = prof.filter((it) => !it.n);
    ctx.step(4, MM.length ? "warn" : "ok", `${checked.length} live values checked against ${prof.length} profile items: ${MM.length} mismatch(es)${missing.length ? `; not found in any export: ${missing.map((it) => it.item).join(", ")}` : ""}`);
    // grouped by item and live value, ranked by the calls they touch
    const groups = Array.from(TK.groupBy(MM.concat(outR.map((s) => Object.assign({ it: { item: `Out of range: ${s.p}`, scope: s.type, exp: s.ref ? (s.ref.list ? s.ref.list.join(" or ") : `${Number.isFinite(s.ref.min) ? s.ref.min : ""} to ${Number.isFinite(s.ref.max) ? s.ref.max : ""}${s.ref.unit ? " " + s.ref.unit : ""}`) : "", note: s.ref ? s.ref.src : "", range: true } }, s))), (m) => `${m.it.item}|${m.v}|${m.cluster || m.type}`)).map(([, ms]) => {
      const ns = TK.uniq(ms.map((m) => m.node)), known = ns.map(perDay).filter(Number.isFinite), calls = known.length ? TK.sum(known) : NaN, m0 = ms[0], all = S.filter((s) => s.p === m0.p && (m0.cluster ? s.cluster === m0.cluster : s.type === m0.type)).length;
      return { item: m0.it.item, scope: ns.length > 1 ? `${m0.type} ${m0.cluster || ""}`.trim() + ` (${ns.length} nodes)` : ns[0], nodes: ns, exp: m0.it.exp, live: m0.v, p: m0.p, calls, range: !!m0.it.range, every: ns.length > 1 && ns.length === TK.uniq(S.filter((s) => s.p === m0.p && s.cluster === m0.cluster && s.cluster).map((s) => s.node)).length, rel: m0.rel, src: m0.src, ms, note: m0.it.note, all };
    }).sort((a, b) => (b.calls || 0) - (a.calls || 0));
    const totalCalls = TK.sum(nodes.filter((n) => /ENB|GNB/i.test(typeOf(n))).map(perDay).filter(Number.isFinite));
    ctx.step(5, groups.length ? "warn" : "ok", groups.length ? groups.map((x) => `${x.scope} ${x.item}: ${x.live} instead of ${x.exp}${Number.isFinite(x.calls) && x.calls ? `, ${TK.fmt(x.calls, 0)} calls a day` : ""}`).join("; ") : "no mismatch");
    return { exps, prof, S, MM, groups, outR, unv, held, missing, checked, nodes, perDay, days, totalCalls };
  }

  /* ---------- visuals ---------- */
  function diffSvg(res) {
    const rows = []; const seen = new Set();
    res.groups.forEach((x) => { rows.push({ o: x.scope, p: x.item, l: x.exp, r: x.live, ch: true }); seen.add(`${x.p}|${x.scope}`); });
    res.prof.forEach((it) => { if (rows.length >= 9 || res.groups.some((x) => x.p === it.p)) return; const ss = res.checked.filter((s) => s.p.toLowerCase() === it.p.toLowerCase()); if (ss.length) rows.push({ o: TK.uniq(ss.map((s) => s.type)).join(", ") + (ss.length > 1 ? ` (${TK.uniq(ss.map((s) => s.node)).length} nodes)` : ""), p: it.item, l: it.exp, r: ss[0].v, ch: false }); });
    const w = 800, rh = 40, T = 50, h = T + rows.length * rh + 44; let s = `<text x="0" y="18" class="vt">Agreed voice profile vs live configuration</text><text x="12" y="42" class="vs">Node</text><text x="250" y="42" class="vs">Item</text><text x="490" y="42" class="vs">Agreed</text><text x="640" y="42" class="vs">Live</text>`;
    rows.forEach((x, i) => { const y = T + i * rh; s += `<rect x="0" y="${y}" width="${w}" height="${rh - 6}" rx="8" fill="${x.ch ? "var(--focus)" : "var(--surface)"}" stroke="${x.ch ? "var(--red)" : "var(--line)"}"/><text x="12" y="${y + 22}" class="vl">${TK.esc(TK.viz.clip(x.o, 30))}</text><text x="250" y="${y + 22}" class="vs">${TK.esc(TK.viz.clip(x.p.replace(/^Out of range: /, ""), 32))}</text><text x="490" y="${y + 22}" class="vv">${TK.esc(TK.viz.clip(String(x.l).replace(/;/g, ", "), 18))}</text><text x="640" y="${y + 22}" class="vv" ${x.ch ? 'fill="var(--red)"' : ""}>${TK.esc(TK.viz.clip(String(x.r).replace(/;/g, ", "), 18))}</text>`; });
    s += `<text x="0" y="${h - 14}" class="vl" fill="${res.groups.length ? "var(--red)" : "var(--green)"}">${TK.esc(res.groups.length ? `${plural(res.groups.length, "mismatch")}${res.groups[0] && res.groups[0].every ? ` · ${res.groups[0].scope.replace(/ \(\d+ nodes\)/, "")} is wrong on every node` : ""}` : "no mismatch")}</text>`;
    return TK.viz.svg(w, h, s);
  }
  function rankSvg(res) {
    const G = res.groups.filter((x) => Number.isFinite(x.calls)); if (!G.length) return "";
    return TK.viz.bars(G.map((x) => ({ label: `${x.scope} · ${x.item}`, sub: `live ${String(x.live).replace(/;/g, ", ")}, agreed ${String(x.exp).replace(/;/g, ", ")}`, value: x.calls, text: `${TK.fmt(x.calls, 0)}/day`, color: x.range ? "var(--amber)" : "var(--red)" })), { lw: 380, vw: 90 });
  }
  function rangeSvg(res) {
    const by = Array.from(TK.groupBy(res.S, (s) => s.rel || "release not identified")).map(([rel, ss]) => [rel, ["ok", "out", "unverified", "held"].map((k) => ss.filter((s) => s.range === k).length)]);
    const cols = ["inside range", "outside", "unverified", "held"], vals = by.map(([, v]) => v.map((n, j) => (n ? [0.1, 0.9, 0.5, 0.5][j] : NaN))), txt = by.map(([, v]) => v.map((n) => (n ? String(n) : "")));
    return TK.viz.heat(by.map(([r]) => `release ${r}`.replace("release release", "release")), cols, vals, txt, { lw: 220, cw: 130 });
  }
  function render(res, el) {
    const top = res.groups[0];
    el.append(TK.ui.tiles([
      { k: "Settings checked", v: TK.fmt(res.S.length), d: `${res.nodes.length} nodes · ${TK.uniq(res.S.map((s) => s.rel).filter(Boolean)).join(", ") || "no release"}`, state: "info" },
      { k: "Profile mismatches", v: String(res.groups.filter((x) => !x.range).length), d: `${res.MM.length} settings`, state: res.MM.length ? "bad" : "good" },
      { k: "Outside documented range", v: String(res.outR.length), d: "for their release", state: res.outR.length ? "warn" : "good" },
      { k: "Unverified", v: String(res.unv.length + res.held.length), d: "no reference or no release", state: res.unv.length + res.held.length ? "warn" : "good" },
      { k: "Calls touched", v: top && Number.isFinite(top.calls) ? `${TK.fmt(top.calls, 0)}/day` : "–", d: top ? `worst: ${top.scope.replace(/ \(\d+ nodes\)/, "")}` : "none", state: top ? "bad" : "good" },
    ]));
    const df = diffSvg(res); el.appendChild(TK.ui.card("Profile vs live", df, { svg: df, png: "Profile_vs_Live", src: "each live value against the profile your team signed off · names as in your exports" }));
    const rk = rankSvg(res); if (rk) el.appendChild(TK.ui.card("Mismatches ranked by calls affected", rk, { svg: rk, png: "Mismatches_Ranked", src: `voice calls a day on the nodes concerned, over ${res.days} days` }));
    const rg = rangeSvg(res); el.appendChild(TK.ui.card("Documented range per release", rg, { svg: rg, png: "Range_Check", src: "each value against the reference for the release on its export" }));
    el.appendChild(TK.ui.card("Every mismatch", TK.ui.table(["Node", "Item", "Parameter", "Agreed", "Live", "Calls a day", "Release", "Export"], res.groups.flatMap((x) => x.ms.map((m) => [m.node, x.item, m.p, String(x.exp), m.v, TK.fmt(res.perDay(m.node), 0), m.rel || "not identified", m.src])), { max: 60 })));
    if (res.unv.length || res.held.length) el.appendChild(TK.ui.card("Not verified", TK.ui.table(["Node", "Parameter", "Live", "Why"], res.unv.concat(res.held).map((s) => [s.node, s.p, s.v, s.range === "held" ? "release of the export not identified" : `no reference for ${s.p} in release ${s.rel}`]), { max: 30 }), { note: "Add the reference for the release, or state the release of the export, and run again." }));
  }

  /* ---------- deliverables ---------- */
  const fixRows = (res) => res.groups.flatMap((x) => x.ms.filter((m) => !x.range || (m.ref && m.ref.def)).map((m) => [m.node, m.obj, m.p, m.v, x.range ? m.ref.def : String(x.exp), m.rel || "", x.range ? `back inside the documented range (reference default)` : `agreed profile: ${x.item}`]));
  async function summaryDoc(res) {
    const blocks = [{ svg: diffSvg(res), caption: "Agreed profile vs live" }, { h: "Mismatches, by calls affected" }, { table: { headers: ["Where", "Item", "Agreed", "Live", "Calls a day"], rows: res.groups.map((x) => [x.scope, x.item, String(x.exp), String(x.live), Number.isFinite(x.calls) ? TK.fmt(x.calls, 0) : "–"]) } }];
    if (res.unv.length || res.held.length) blocks.push({ callout: { tone: "amber", text: `${res.unv.length + res.held.length} setting(s) unverified: no reference for their release, or no release on the export. Never assumed.` } });
    blocks.push({ h: "How it was checked" }, { bullets: ["Every export is read with its own vendor and release.", "Each value is checked against the documented range for that release, and against the voice profile your team signed off.", "Mismatches are ranked by the voice calls a day on the nodes they touch."] });
    return TK.makeDoc({ title: "Voice configuration audit", subtitle: `${plural(res.groups.length, "finding")} · ${TK.fmt(res.S.length)} settings on ${res.nodes.length} nodes`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }

  TK.tool({
    code: "VOICE-04", name: "Config Auditor", cat: "Voice toolkit", kit: "VoLTE · VoNR", value: "Compares the voice settings live on your radio, core and SBC nodes with the profile your team agreed, and ranks every mismatch by the calls that pass through it.",
    intro: "Load the configuration exports and the table of agreed settings. Your list of documented ranges adds a second check for each release, and the voice calls per node put the mismatches in order.",
    /*who*/ who: "For voice, transport and core engineers who keep QoS settings the same everywhere.", /*end*/
    /*limits*/ limits: [
      "It knows only the parameters named in your profile and your reference list. A setting that is in neither is not judged.",
      "A mismatch is a difference from what you agreed. Whether customers hear it depends on load and on the rest of the path.",
      "The same call can pass a radio node and an SBC, so calls of different mismatches must not be added together.",
      "The fix sheet is a proposal. It has to go through your change process before anything is loaded on a node.",
    ], /*end*/
    /*sources*/ sources: [
      ["RFC 3246", "https://www.rfc-editor.org/rfc/rfc3246", "expedited forwarding, DSCP 46, which the sample profile asks for on voice media"],
      ["3GPP TS 23.203", "https://www.3gpp.org/dynareport/23203.htm", "the QCI table: QCI 1 for conversational voice, QCI 5 for IMS signalling"],
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const n = r.groups.length, m = r.groups[0], sh = (x) => String(x).replace(/;/g, " and "), un = r.unv.length + r.held.length, ms = r.MM.length + r.outR.length;
      if (!n) return `All ${r.checked.length} live values checked match your agreed profile.${un ? ` ${plural(un, "setting")} could not be checked against a documented range.` : ""}`;
      const many = m.nodes.length > 1;
      return `<b>${plural(n, "mismatch")}</b> on ${plural(TK.uniq(r.groups.flatMap((x) => x.nodes)).length, "node")}. The largest is ${m.range ? `${m.p} at ${sh(m.live)}, outside its documented range,` : `${m.item} at <b>${sh(m.live)}</b> instead of ${sh(m.exp)}`} on ${many ? `${m.nodes.length} ${m.ms[0].type} nodes${m.ms[0].cluster ? ` in ${m.ms[0].cluster}` : ""}` : m.nodes[0]}${Number.isFinite(m.calls) && m.calls ? `, which carr${many ? "y" : "ies"} <b>${TK.fmt(m.calls, 0)}</b> voice calls a day` : ""}.${un ? ` ${plural(un, "setting")} could not be checked against a documented range.` : ""}`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { settings: r.S.length, nodes: r.nodes.length, checked: r.checked.length, mismatched: r.MM.length, out_of_range: r.outR.map((s) => `${s.node} ${s.p}`).join(", "), unverified: r.unv.length, no_release: r.held.map((s) => s.node).join(", "), order: r.groups.map((x) => x.p).join(", ") };
      r.groups.forEach((x) => { f[`${x.p} nodes`] = x.nodes.length; f[`${x.p} calls a day`] = x.calls; }); return f;
    }, /*end*/
    seeHint: "Profile against live, every mismatch ranked by the calls it touches, and what could not be verified",
    inputs: [
      { id: "ran", name: "RAN configuration exports", get: "OSS bulk CM export · ENM · U2020/MAE · NetAct · UME", fmt: "XML or CSV · all eNBs and gNBs · release in the export", accept: ".xml,.csv,.txt,.zip,.xlsx" },
      { id: "core", name: "Core, IMS and SBC configuration", get: "Element manager export per node", fmt: "Native export or CSV · current release", accept: ".xml,.csv,.txt,.zip,.xlsx", optional: true },
      { id: "profile", name: "Agreed voice profile", get: "Your engineering team", fmt: "Spreadsheet · item, scope, parameter, expected value", accept: ".xlsx,.csv,.txt" },
      { id: "ref", name: "Parameter references", get: "Your vendor's documentation for that release", fmt: "Per release · parameter, ranges or allowed values, default, unit", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "calls", name: "Voice calls per node", get: "OSS PM export", fmt: "CSV · node, type, cluster, date, voice calls", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "rel", name: "Release of an export without one", get: "Your inventory", fmt: "file = release, or file = vendor / release, separated by ;", field: { type: "text", value: "", placeholder: "e.g. sbc3_export.csv = Sample vendor B / I-21.3" } },
    ],
    steps: ["Integrity check", "Release identified", "Decoded per release", "Range check", "Profile check", "Ranked by calls affected"],
    miss: "If a parameter has no documented range for its release, or an export names no release, the value is marked unverified. The check against your profile still runs.",
    sample, run, render,
    deliver: [
      { name: "Voice_Mismatches_Ranked", fmt: ["xlsx"], desc: "Each mismatch with its nodes, the agreed and live value and the calls a day.", make: async (res) => TK.xlsx.write([{ name: "Mismatches", headers: ["Rank", "Where", "Item", "Parameter", "Agreed", "Live", "Nodes", "Calls a day", "Release", "Export"], rows: res.groups.map((x, i) => [i + 1, x.scope, x.item, x.p, String(x.exp), String(x.live), x.nodes.join(" "), Number.isFinite(x.calls) ? Math.round(x.calls) : "", x.rel || "", x.src]) }, { name: "Per node", headers: ["Node", "Type", "Cluster", "Parameter", "Agreed", "Live", "Calls a day"], rows: res.groups.flatMap((x) => x.ms.map((m) => [m.node, m.type, m.cluster, m.p, String(x.exp), m.v, Math.round(res.perDay(m.node)) || ""])) }, { name: "Unverified", headers: ["Node", "Parameter", "Live", "Why"], rows: res.unv.concat(res.held).map((s) => [s.node, s.p, s.v, s.range === "held" ? "release not identified" : `no reference for release ${s.rel}`]) }], { title: "Voice mismatches ranked" }) },
      { name: "Fix_Sheet", fmt: ["csv"], desc: "One row for each correction, with the current and the target value.", make: async (res) => TK.csv.stringify(["node", "object", "parameter", "current_value", "target_value", "release", "why"], fixRows(res)) },
      { name: "Audit_Summary", fmt: ["pdf"], desc: "The result on one page for the voice owner.", make: async (res) => summaryDoc(res) },
    ],
    money: { terms: [{ id: "a", label: "Calls a day, worst mismatch", auto: (res) => { const c = res.groups.map((x) => x.calls).filter(Number.isFinite); return c.length ? Math.round(Math.max(...c)) : NaN; } }, { id: "b", label: "Share degraded" }, { id: "c", label: "Revenue per call" }, { id: "d", label: "Audit hours saved" }, { id: "e", label: "Hourly cost" }], ops: ["×", "×", "+", "×"], expr: "a*b*c+d*e", result: "Value protected per day", note: "The calls a day of the largest mismatch are filled in. The share of them that suffers and the revenue per call are yours." },
    tech: [
      "The check after a software upgrade, when some settings fall back to a default.",
      "Finding one cluster that marks voice with a different DSCP from the rest of the network.",
      "Preparing a VoNR launch, to see that every gNB and SBC carries the agreed settings.",
      "Giving the change team a list of nodes with the current and the target value.",
    ],
  });
})();
