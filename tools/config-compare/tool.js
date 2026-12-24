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
/* CF-03 Config Compare */
(function () {
  const H = 3600000, D = 86400000;
  const isNum = (v) => v !== "" && v !== null && v !== undefined && Number.isFinite(TK.num(v));
  const unitOf = (p) => (/_deg$/i.test(p) ? "°" : /_dbm$/i.test(p) ? " dBm" : /_db$/i.test(p) ? " dB" : /_ms$/i.test(p) ? " ms" : /_s$/i.test(p) ? " s" : /_mhz$/i.test(p) ? " MHz" : "");
  const showV = (p, v) => (v === "" || v === undefined || v === null ? "–" : isNum(v) && unitOf(p) ? `${v}${unitOf(p)}` : String(v));
  const dayLab = (t) => { if (!Number.isFinite(t)) return "time unknown"; const d = new Date(t); return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, "0")} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${TK.fmtTime(t, { timeOnly: true })}`; };
  const mean = (a) => (a.length ? TK.sum(a) / a.length : NaN);
  /* two-sided critical z for a significance level (complementary error function, Numerical Recipes erfcc; bisection) */
  const erfc = (x) => { const z = Math.abs(x), t = 1 / (1 + 0.5 * z); const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))); return x >= 0 ? r : 2 - r; };
  const zCrit = (alpha) => { let lo = 0, hi = 12; for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (erfc(m / Math.SQRT2) > alpha) lo = m; else hi = m; } return (lo + hi) / 2; };

  /* ---------- sample: a week of nightly snapshots (one night missing), change records, hourly KPIs; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(303);
    const sites = TK.range(16).map((i) => ({ num: 321 + i, x: (i % 4) * 1.5, y: Math.floor(i / 4) * 1.5 }));
    const LAY = [{ band: 3, ch: 1300 }, { band: 20, ch: 6300 }, { band: 7, ch: 3100 }];
    const cells = [];
    sites.forEach((s, si) => { for (let i = 1; i <= 9; i++) { const li = Math.floor((i - 1) / 3), sec = (i - 1) % 3; cells.push({ name: `${s.num}${i}`, s, i, li, band: LAY[li].band, ch: LAY[li].ch, pci: li * 60 + 3 * si + sec, tilt: [4, 4, 4, 2, 2, 3, 4, 4, 3][i - 1] + (s.num !== 330 && rnd() < 0.25 ? 1 : 0), power: li === 1 ? 46 : 43, admin: "UNLOCKED", nbr: [] }); } });
    const cell = (n) => cells.find((c) => c.name === n);
    const dist = (a, b) => Math.hypot(a.s.x - b.s.x, a.s.y - b.s.y);
    cells.forEach((c) => { const same = cells.filter((t) => t !== c && t.li === c.li); c.nbr = same.filter((t) => t.s === c.s).concat(same.filter((t) => t.s !== c.s && dist(c, t) <= 3.2).sort((a, b) => dist(c, a) - dist(c, b) || (a.name < b.name ? -1 : 1)).slice(0, 9)).map((t) => t.name); });
    const extra = (n) => { const c = cell(n); return cells.filter((t) => t.li === c.li && t.s !== c.s && !c.nbr.includes(t.name)).sort((a, b) => dist(c, a) - dist(c, b) || (a.name < b.name ? -1 : 1)); };
    const add1 = extra("3251").slice(0, 2).map((t) => t.name), add2 = extra("3252").slice(0, 2).map((t) => t.name);
    const del1 = cell("3291").nbr.filter((n) => !n.startsWith("329")).slice(-2), del2 = cell("3292").nbr.filter((n) => !n.startsWith("329")).slice(-1);
    const usedPci = new Set(cells.filter((c) => c.li === cell("3335").li).map((c) => c.pci)); let newPci = 100; while (usedPci.has(newPci)) newPci++;
    const L = (s) => TK.parseTime(s + "+02:00");
    // what happened on the network, in order (local time +02:00)
    const EV = [
      { t: L("2026-10-04T22:30"), f: () => { cell("3251").nbr.push(...add1); cell("3252").nbr.push(...add2); } },
      { t: L("2026-10-04T23:15"), f: () => (cell("3314").tilt += 1) },
      { t: L("2026-10-05T21:30"), f: () => ["3321", "3322", "3323"].forEach((n) => (cell(n).power = 46)) },
      { t: L("2026-10-05T23:00"), f: () => (cell("3307").tilt = 9) },                       // nobody recorded this one
      { t: L("2026-10-06T15:00"), f: () => (cell("3307").tilt = 4) },                       // the rollback
      { t: L("2026-10-08T10:00"), f: () => (cell("3335").pci = newPci) },                    // nor this one, on the night with no snapshot
      { t: L("2026-10-08T22:30"), f: () => { cell("3291").nbr = cell("3291").nbr.filter((n) => !del1.includes(n)); cell("3292").nbr = cell("3292").nbr.filter((n) => !del2.includes(n)); } },
      { t: L("2026-10-09T21:00"), f: () => (cell("3336").admin = "LOCKED") },
    ];
    const snapAt = (label, iso) => {
      const rows = [];
      sites.forEach((s) => { const ne = `NE=S${s.num}`; rows.push([ne, "site", "enb_id", 10000 + s.num], [ne, "site", "sw_release", "A-23.4"]);
        cells.filter((c) => c.s === s).forEach((c) => { const dn = `${ne},CELL=${c.name}`; rows.push([dn, "cell", "cell_id", c.i], [dn, "cell", "band", c.band], [dn, "cell", "earfcn_dl", c.ch], [dn, "cell", "pci", c.pci], [dn, "cell", "tac", 330], [dn, "cell", "elec_tilt_deg", c.tilt], [dn, "cell", "max_tx_power_dbm", c.power], [dn, "cell", "admin_state", c.admin]); c.nbr.forEach((n) => rows.push([`${dn},NBR=${n}`, "neighbour", "target_cell", n])); }); });
      return { name: `bulk_cm_${label}.csv`, data: `# vendor: Sample vendor A; release: A-23.4; exported: ${iso}; export: nightly bulk configuration snapshot (illustrative)\r\n` + csvT(["object", "class", "parameter", "value"], rows) };
    };
    const snaps = [], gold = [snapAt("approved_baseline_2026-09-30", "2026-09-30T02:00:00+02:00")];
    let k = 0;
    for (const d of ["04", "05", "06", "07", "09", "10"]) { const iso = `2026-10-${d}T02:00:00+02:00`, t = TK.parseTime(iso); while (k < EV.length && EV[k].t < t) EV[k++].f(); snaps.push(snapAt(`2026-10-${d}`, iso)); }
    // change records from the ticketing system: one was never applied, two changes have no record
    const rec = [["CHG-4101", "3251;3252", "2026-10-04 22:00", "2026-10-04 23:30", "RNO west", "Add neighbours for 3251 and 3252"], ["CHG-4102", "3314", "2026-10-04 23:00", "2026-10-04 23:30", "RNO west", "Tilt 3314 one degree down"], ["CHG-4107", "3321;3322;3323", "2026-10-05 21:00", "2026-10-05 22:00", "Optimisation", "Raise max power on 3321-3323"], ["CHG-4108", "3334", "2026-10-05 22:00", "2026-10-05 23:00", "Optimisation", "A3 offset change on 3334"], ["CHG-4112", "3307", "2026-10-06 14:30", "2026-10-06 15:30", "NOC", "Roll back tilt on 3307 to 4 degrees"], ["CHG-4115", "3291;3292", "2026-10-08 22:00", "2026-10-08 23:00", "RNO west", "Delete unused neighbours of 3291 and 3292"], ["CHG-4120", "S333", "2026-10-09 20:30", "2026-10-09 21:30", "Field team", "Lock 3336 for antenna work"]];
    // hourly KPIs for the cells around the change (local time, no zone in the file)
    const kpiCells = ["3301", "3302", "3303", "3304", "3305", "3306", "3307", "3308", "3309", "3321", "3322", "3323"];
    const shape = (h) => 0.22 + 0.78 * Math.max(0, Math.sin(((h - 5) / 19) * Math.PI)) ** 1.3;
    const kr = [];
    const t0 = TK.parseTime("2026-10-04T00:00+02:00");
    kpiCells.forEach((n, ci) => { const c = cell(n); const base = (c.li === 0 ? 700 : c.li === 1 ? 420 : 950) * (0.85 + 0.03 * ci);
      for (let h = 0; h < 168; h++) { const t = t0 + h * H; let f = shape((h + 0) % 24) * (1 + 0.04 * Math.sin(h / 24));
        const tilted = t >= L("2026-10-05T23:00") && t < L("2026-10-06T15:00");
        if (n === "3307" && tilted) f *= 0.55; if ((n === "3308" || n === "3309") && tilted) f *= 1.12; if (["3321", "3322", "3323"].includes(n) && t >= L("2026-10-05T21:30")) f *= 1.06;
        const vol = base * f * (1 + rnd.norm(0, 0.045)); const d = new Date(t + 2 * H);
        kr.push([`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:00`, n, Math.round(vol * 10) / 10, Math.round((vol / 9.5) * (1 + rnd.norm(0, 0.04)) * 10) / 10]); } });
    return { snap: snaps, chg: [{ name: "itsm_changes_week41.csv", data: csvT(["change_id", "objects", "planned_start", "planned_end", "owner", "summary"], rec) }], kpi: [{ name: "kpi_hourly_week41.csv", data: csvT(["time", "cell", "dl_volume_mb", "avg_connected_users"], kr) }], gold };
  }

  /* ---------- readers ---------- */
  async function readRec(ctx, files) {
    const out = [];
    for (const f of files || []) {
      const tb = await f.table();
      const ix = { id: tb.idx([/^(change[ _]?(id|number|no)|id|number|ticket|cr|rfc)$/i, /change/i]), o: tb.idx([/^(objects?|ci|configuration[ _]?items?|cells?|sites?|nodes?|targets?|affected)/i]), s: tb.idx([/^(planned[ _]?start|start|begin|from|implemented|time|date)/i, /start/i]), e: tb.idx([/^(planned[ _]?end|end|finish|to|until)/i, /end/i]), w: tb.idx([/owner|assignee|implementer|group|team/i]), d: tb.idx([/summary|description|title|short/i]) };
      if (ix.o < 0 || ix.s < 0) { ctx.log(`${f.name}: needs an object and a time column`, "w"); continue; }
      tb.rows.forEach((r) => { const s = TK.parseTime(r[ix.s]), e = ix.e >= 0 ? TK.parseTime(r[ix.e]) : NaN; if (!Number.isFinite(s)) return; out.push({ id: ix.id >= 0 ? String(r[ix.id]) : `record ${out.length + 1}`, objs: String(r[ix.o]).split(/[;,|\s]+/).map((x) => x.trim()).filter(Boolean), start: s, end: Number.isFinite(e) ? e : s + H, owner: ix.w >= 0 ? String(r[ix.w]) : "", what: ix.d >= 0 ? String(r[ix.d]) : "", file: f.name, hits: [] }); });
    }
    return out;
  }
  async function readKpi(ctx, files) {
    const S = new Map(); const names = [];
    for (const f of files || []) {
      const tb = await f.table();
      const ti = tb.idx([/^(time|timestamp|date[ _]?time|start[ _]?time|period[ _]?start|begin[ _]?time)$/i, /time|date/i]), ci = tb.idx([/^(cell|cell[ _]?(name|id)|object|moid|eutrancell|nrcell)$/i, /cell/i]);
      if (ti < 0 || ci < 0) { ctx.log(`${f.name}: needs a time and a cell column`, "w"); continue; }
      const ks = tb.headers.map((h, i) => i).filter((i) => i !== ti && i !== ci && tb.rows.slice(0, 60).some((r) => isNum(r[i])));
      ks.forEach((i) => { if (!names.includes(tb.headers[i])) names.push(tb.headers[i]); });
      tb.rows.forEach((r) => { const t = TK.parseTime(r[ti]); if (!Number.isFinite(t)) return; const c = String(r[ci]).trim().toUpperCase(); if (!S.has(c)) S.set(c, new Map()); const m = S.get(c); ks.forEach((i) => { if (!isNum(r[i])) return; const k = tb.headers[i]; if (!m.has(k)) m.set(k, new Map()); m.get(k).set(t, TK.num(r[i])); }); });
    }
    return { S, names };
  }
  /* the hour inside a window where a KPI steps, against its usual value at that hour: the median of the other days.
     One day earlier is not enough: a dip that ended yesterday would show again today as a false rise. */
  function stepIn(m, t0, t1) {
    const day = new Map(); m.forEach((v, t) => { const h = ((t % D) + D) % D; if (!day.has(h)) day.set(h, []); day.get(h).push([t, v]); });
    const r = (t) => { const a = m.get(t); if (!Number.isFinite(a)) return NaN; const o = day.get(((t % D) + D) % D).filter((x) => x[0] !== t).map((x) => x[1]), b = o.length ? TK.median(o) : NaN; return b > 0 ? a / b : NaN; };
    let best = null, n = 0;
    for (let t = Math.ceil(t0 / H) * H; t <= t1; t += H) {
      const a = [], b = []; for (let k = 1; k <= 6; k++) { a.push(r(t - k * H)); b.push(r(t + (k - 1) * H)); }
      const A = a.filter(Number.isFinite), B = b.filter(Number.isFinite); if (A.length < 4 || B.length < 4) continue; n++;
      const ma = mean(A), mb = mean(B), sd = Math.sqrt((TK.sum(A.map((x) => (x - ma) ** 2)) + TK.sum(B.map((x) => (x - mb) ** 2))) / Math.max(1, A.length + B.length - 2)) || 1e-3;
      const z = Math.abs(mb - ma) / (sd * Math.sqrt(1 / A.length + 1 / B.length));
      if (!best || z > best.z) best = { t, z, ma, mb, change: mb / ma - 1 };
    }
    if (best) best.tests = n;
    return best;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts, X = TK.cfx, mode = o.mode || "seq";
    if (!(F.snap || []).length) ctx.fail("Configuration snapshots are needed.", [{ what: "Nightly configuration snapshots", how: "Scheduled OSS bulk CM export (ENM, U2020/MAE, NetAct, UME): XML or CSV, one per night; two are enough for one comparison." }]);
    // step 0: integrity
    ctx.step(0, "run");
    const exps = (await X.read(ctx, F.snap, {})).filter((e) => { if (!(e.loaded || e.held)) { ctx.log(`${e.name}: ${e.why}`, "e"); return false; } return true; });
    const goldE = mode === "gold" ? (await X.read(ctx, F.gold || [], {})).filter((e) => e.loaded || e.held) : [];
    if (mode === "gold" && !goldE.length) ctx.fail("Comparing against a golden configuration needs the golden file.", [{ what: "Golden configuration", how: "An approved snapshot (same OSS export format) under Golden configuration, or switch the comparison back to night against night." }]);
    if (!exps.length) ctx.fail("None of the snapshots could be read.", [{ what: "Configuration snapshot", how: "XML or CSV bulk CM export straight from the OSS." }]);
    exps.forEach((e) => ctx.log(`${e.name}: ${e.style}, ${TK.fmt(e.objs.size)} objects${e.held ? " · release not stated: compared as exported" : ""}`));
    ctx.step(0, "ok", `${exps.length} snapshot file(s), ${TK.fmt(TK.sum(exps.map((e) => e.objs.size)))} objects${goldE.length ? `; golden: ${goldE.map((e) => e.name).join(", ")}` : ""}`);
    // step 1: snapshots aligned in time, grouped per night
    ctx.step(1, "run");
    exps.forEach((e) => { if (!Number.isFinite(e.exportedMs)) { const m = /(20\d\d)[-_]?([01]\d)[-_]?([0-3]\d)/.exec(e.name); if (m) { e.exportedMs = TK.parseTime(`${m[1]}-${m[2]}-${m[3]} 00:00`); e.timeFrom = "file name"; } } else e.timeFrom = "export"; });
    const untimed = exps.filter((e) => !Number.isFinite(e.exportedMs));
    if (untimed.length && exps.length - untimed.length < 2 && mode !== "gold") ctx.fail("The snapshots carry no time, so they cannot be put in order.", [{ what: "Snapshot time", how: "Keep the export header or footer time, or put the date in each file name (YYYY-MM-DD)." }]);
    untimed.forEach((e) => ctx.log(`${e.name}: no time in the export or its name, left out`, "w"));
    const timed = exps.filter((e) => Number.isFinite(e.exportedMs)).sort((a, b) => a.exportedMs - b.exportedMs);
    const snaps = []; timed.forEach((e) => { const last = snaps[snaps.length - 1]; if (last && e.exportedMs - last.t0 <= 6 * H) { last.exps.push(e); last.t = Math.max(last.t, e.exportedMs); } else snaps.push({ t0: e.exportedMs, t: e.exportedMs, exps: [e] }); });
    snaps.forEach((s, i) => { s.i = i; s.objs = new Map(); s.exps.forEach((e) => e.objs.forEach((ob, k) => s.objs.set(k, ob))); s.label = dayLab(s.t); });
    const gaps = []; const iv = snaps.slice(1).map((s, i) => s.t - snaps[i].t); const med = iv.length ? TK.median(iv) : NaN;
    snaps.slice(1).forEach((s, i) => { const d = s.t - snaps[i].t; if (Number.isFinite(med) && d > 1.5 * med) { gaps.push({ a: snaps[i], b: s, missing: Math.round(d / med) - 1 }); s.afterGap = true; } });
    if (snaps.length < 2 && mode !== "gold") ctx.fail("Two snapshots from different times are needed for a comparison.", [{ what: "A second snapshot", how: "Add the previous night's export, or compare against a golden configuration." }]);
    gaps.forEach((g) => ctx.log(`No snapshot between ${g.a.label} and ${g.b.label} (${g.missing} missing): differences in that window cannot be dated more closely`, "w"));
    ctx.step(1, gaps.length ? "warn" : "ok", `${snaps.length} snapshot(s), ${snaps.length ? `${snaps[0].label} to ${snaps[snaps.length - 1].label}` : ""}${Number.isFinite(med) ? `, every ${TK.fmtDur(med)}` : ""}${gaps.length ? `; ${gaps.reduce((a, g) => a + g.missing, 0)} missing, shown as a gap, not bridged` : ""}`);
    // step 2: time to UTC
    ctx.step(2, "run");
    const st = TK.time.stats; const offs = Object.keys(st.offsets).map((z) => TK.fmtOffset(Number(z)));
    ctx.step(2, "ok", `snapshot times ${offs.length ? `stamped ${offs.join(", ")}` : "with no zone, read in the page time zone"}; everything shown in UTC`);
    // step 3: objects matched, pair by pair
    ctx.step(3, "run");
    let pairs = [];
    if (mode === "gold") { const g = { i: -1, t: Math.max(...goldE.map((e) => e.exportedMs).filter(Number.isFinite), -Infinity), exps: goldE, objs: new Map(), golden: true }; goldE.forEach((e) => e.objs.forEach((ob, k) => g.objs.set(k, ob))); g.label = "golden" + (Number.isFinite(g.t) ? ` (${dayLab(g.t)})` : ""); pairs = [[g, snaps[snaps.length - 1]]]; }
    else if (mode === "ends") pairs = [[snaps[0], snaps[snaps.length - 1]]];
    else pairs = snaps.slice(1).map((s, i) => [snaps[i], s]);
    const cellSet = new Set(); [snaps, pairs.flat()].flat().forEach((s) => s.objs.forEach((ob, k) => { if (ob.kind === "cell") cellSet.add(k); }));
    const cellOf = (dn) => { let d = dn; for (let k = 0; k < 6 && d; k++) { if (cellSet.has(d)) return X.short(d); d = X.parent(d); } return ""; };
    let matched = 0;
    const diffs = [];
    pairs.forEach(([A, B], pi) => {
      A.objs.forEach((ob, k) => { if (B.objs.has(k)) matched++; });
      TK.cfg.diff(A.objs, B.objs).forEach((d) => { const ob = B.objs.get(d.obj) || A.objs.get(d.obj); diffs.push(Object.assign({ pi, A, B, cls: d.cls || (ob ? ob.cls : ""), kindO: ob ? ob.kind : "", cell: cellOf(d.obj), site: ob ? ob.site : X.siteOfDn(d.obj), name: X.short(d.obj) }, d)); });
    });
    ctx.step(3, "ok", `${pairs.length} comparison(s): ${TK.fmt(matched)} object pairs matched by name, ${diffs.filter((d) => d.kind === "added" && d.param === "(object)").length} objects created, ${diffs.filter((d) => d.kind === "removed" && d.param === "(object)").length} removed`);
    // step 4: every difference stamped with the snapshot that first shows it
    ctx.step(4, "run");
    diffs.forEach((d) => { d.gold = !!d.A.golden; d.from = d.A.t; d.to = d.B.t; d.stamp = d.B.label; d.gap = !!d.B.afterGap && mode === "seq"; d.setting = d.param === "(object)" ? (d.kindO === "relation" ? "Neighbour list" : `${d.cls} object`) : d.param; d.before = d.param === "(object)" ? (d.kind === "removed" ? (d.kindO === "relation" ? `includes ${d.name}` : "exists") : "–") : showV(d.param, d.a); d.after = d.param === "(object)" ? (d.kind === "added" ? (d.kindO === "relation" ? `adds ${d.name}` : "created") : "–") : showV(d.param, d.b); });
    ctx.step(4, diffs.length ? "warn" : "ok", `${diffs.length} difference(s)${mode === "seq" ? `, each stamped with the first snapshot that shows it${gaps.length ? "; those after a missing night carry the wider window" : ""}` : ""}`);
    // step 5: matched to change records; KPI steps located inside each window
    ctx.step(5, "run");
    const recs = await readRec(ctx, F.chg), K = await readKpi(ctx, F.kpi);
    diffs.forEach((d) => {
      const ids = [d.cell, d.site, d.name].filter(Boolean).map((x) => x.toUpperCase()); const dnU = d.obj.toUpperCase();
      d.recs = recs.filter((r) => r.start <= d.to && r.end >= d.from && r.objs.some((x) => { const u = x.toUpperCase(); return ids.includes(u) || dnU.split(/[,/]/).some((p) => p.split("=")[1] === u); }));
      d.recs.forEach((r) => r.hits.push(d)); d.recorded = d.recs.length > 0;
    });
    const unrec = diffs.filter((d) => !d.recorded), notSeen = recs.filter((r) => !r.hits.length && (mode !== "seq" || (r.start <= snaps[snaps.length - 1].t && r.end >= snaps[0].t)));
    // KPI step for each cell with an unrecorded or recorded change, inside the window that holds it
    const steps = [];
    const groups = new Map(); diffs.filter((d) => d.cell && d.param !== "(object)").forEach((d) => { const k = d.cell + "|" + d.pi; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); });
    groups.forEach((ds) => { const d = ds[0]; const m = K.S.get(d.cell.toUpperCase()); if (!m) return; K.names.forEach((kn) => { const ser = m.get(kn); if (!ser) return; const s = stepIn(ser, d.from, d.to); if (!s) return; const zc = zCrit(0.001 / Math.max(1, s.tests)); if (s.z >= zc && Math.abs(s.change) >= 0.1) steps.push({ ds, cell: d.cell, kpi: kn, t: s.t, change: s.change, z: s.z, crit: zc, pi: d.pi }); }); });
    steps.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    ctx.step(5, unrec.length ? "warn" : "ok", recs.length ? `${diffs.length - unrec.length} difference(s) matched to ${recs.filter((r) => r.hits.length).length} record(s); ${unrec.length} with no record; ${notSeen.length} record(s) not seen in the configuration${steps.length ? `; ${steps.length} KPI step(s) located` : ""}` : `no change records loaded: ${unrec.length} difference(s) listed unmatched`);
    const site2 = String(o.pair || "").split(/[,;]|\bvs\b|\bagainst\b/i).map((x) => x.trim()).filter(Boolean);
    const sv = site2.length === 2 ? siteVsSite(snaps.length ? snaps[snaps.length - 1] : pairs[0][1], site2[0], site2[1]) : null;
    if (site2.length && site2.length !== 2) ctx.log(`Site against site needs two site names, e.g. S330, S331`, "w");
    return { mode, exps, snaps, gaps, pairs, diffs, unrec, recs, notSeen, K, steps, sv, med, cellsUnrec: TK.uniq(unrec.map((d) => d.cell).filter(Boolean)) };
  }
  /* two sites of the latest snapshot, object by object: names mapped by the site number */
  function siteVsSite(S, a, b) {
    const da = (a.match(/\d+/) || [""])[0], db = (b.match(/\d+/) || [""])[0]; if (!da || !db) return { a, b, rows: [], note: "site names need their number" };
    const onA = Array.from(S.objs.values()).filter((ob) => ob.site && ob.site.toUpperCase() === a.toUpperCase() && ob.kind !== "relation");
    const rows = []; let nA = 0, nB = 0;
    onA.forEach((ob) => { const k = ob.obj.split(da).join(db); const ob2 = S.objs.get(k); if (!ob2) { nA++; return; } TK.uniq(Object.keys(ob.p).concat(Object.keys(ob2.p))).forEach((p) => { if (ob.p[p] !== ob2.p[p]) rows.push({ objA: TK.cfx.short(ob.obj), objB: TK.cfx.short(ob2.obj), cls: ob.cls, p, va: ob.p[p] === undefined ? "–" : ob.p[p], vb: ob2.p[p] === undefined ? "–" : ob2.p[p], id: !!TK.cfg.pick({ [p]: 1 }, [].concat(TK.cfx.F.code.LTE, TK.cfx.F.code.NR, TK.cfx.F.cid, TK.cfx.F.nodeId, TK.cfx.F.target)) }); }); });
    Array.from(S.objs.values()).forEach((ob) => { if (ob.site && ob.site.toUpperCase() === b.toUpperCase() && ob.kind !== "relation" && !S.objs.has(ob.obj.split(db).join(da))) nB++; });
    const nbr = (site) => { const m = {}; S.objs.forEach((ob) => { if (ob.kind === "relation" && ob.site && ob.site.toUpperCase() === site.toUpperCase()) { const parent = TK.cfx.short(TK.cfx.parent(ob.obj)); m[parent] = (m[parent] || 0) + 1; } }); return m; };
    return { a, b, rows, onlyA: nA, onlyB: nB, nbrA: nbr(a), nbrB: nbr(b), da, db };
  }

  /* ---------- visuals ---------- */
  function focusOf(res) { const st = res.steps.find((s) => s.ds.some((d) => !d.recorded)); const d = st ? st.ds.find((x) => !x.recorded) : res.unrec.find((x) => x.cell && x.param !== "(object)") || res.diffs.find((x) => x.cell && x.param !== "(object)") || null; return d ? { d, st: st && st.ds.includes(d) ? st : null } : null; }
  function diffSvg(res) {
    const f = focusOf(res); if (!f) return "";
    const d = f.d, A = d.A, B = d.B; const site = d.site; const changed = res.diffs.filter((x) => x.pi === d.pi && x.cell === d.cell && x.param !== "(object)").map((x) => x.param);
    const cellDn = Array.from(B.objs.values()).find((ob) => ob.kind === "cell" && TK.cfx.short(ob.obj) === d.cell); const band = cellDn ? cellDn.p.band : null;
    const cellsDn = Array.from(B.objs.values()).filter((ob) => ob.kind === "cell" && ob.site === site && (band === null || ob.p.band === band)).map((ob) => ob.obj).sort();
    const nb = (S, dn) => Array.from(S.objs.keys()).filter((k) => k.startsWith(dn + ",") && S.objs.get(k).kind === "relation").length;
    const rows = [];
    cellsDn.forEach((dn) => { const nm = TK.cfx.short(dn), a = A.objs.get(dn), b = B.objs.get(dn); if (!a || !b) return; if (nm === d.cell) rows.push({ o: nm, p: "Neighbour list", l: `${nb(A, dn)} entries`, r: `${nb(B, dn)} entries`, ch: nb(A, dn) !== nb(B, dn) }); TK.uniq(changed.concat(["elec_tilt_deg", "max_tx_power_dbm"].filter((p) => p in b.p))).forEach((p) => { if (nm !== d.cell && !changed.includes(p) && p !== changed[0]) return; if (!(p in a.p) && !(p in b.p)) return; rows.push({ o: nm, p, l: showV(p, a.p[p]), r: showV(p, b.p[p]), ch: a.p[p] !== b.p[p] }); }); });
    const w = 760, rh = 30, T = 30, h = T + rows.length * rh + 44; let s = `<text x="0" y="18" class="vs">Cell</text><text x="120" y="18" class="vs">Setting</text><text x="380" y="18" class="vs">${TK.esc(A.golden ? "Golden" : dayLab(A.t))}</text><text x="560" y="18" class="vs">${TK.esc(dayLab(B.t))}</text>`;
    rows.forEach((r, i) => { const y = T + i * rh; s += `<rect x="0" y="${y}" width="${w}" height="${rh - 4}" rx="6" fill="${r.ch ? "var(--focus)" : "var(--soft)"}"/><rect x="0" y="${y}" width="5" height="${rh - 4}" rx="2" fill="${r.ch ? "var(--red)" : "var(--green)"}"/><text x="12" y="${y + 18}" class="vl">${TK.esc(r.o)}</text><text x="120" y="${y + 18}" class="vl">${TK.esc(TK.viz.clip(r.p, 30))}</text><text x="380" y="${y + 18}" class="vl">${TK.esc(r.l)}</text><text x="560" y="${y + 18}" class="vl" fill="${r.ch ? "var(--red)" : "var(--ink)"}">${TK.esc(r.r)}</text>`; });
    const nd = rows.filter((r) => r.ch).length;
    s += `<text x="0" y="${h - 14}" class="vt" fill="${d.recorded ? "var(--teal)" : "var(--red)"}">${nd} difference${nd === 1 ? "" : "s"} · ${d.recorded ? `recorded in ${TK.esc(d.recs.map((r) => r.id).join(", "))}` : "in no change record"}</text>`;
    return { svg: TK.viz.svg(w, h, s), title: `Cells ${cellsDn.map((x) => TK.cfx.short(x)).join(", ")} · ${A.golden ? "golden" : dayLab(A.t).slice(0, 10)} against ${dayLab(B.t).slice(0, 10)}` };
  }
  function timelineSvg(res) {
    const S = res.snaps; if (S.length < 2 || res.mode !== "seq") return "";
    const w = 760, h = 230, L0 = 52, R0 = w - 52, t0 = S[0].t, t1 = S[S.length - 1].t; const Xf = (t) => L0 + ((R0 - L0) * (t - t0)) / (t1 - t0 || 1); const base = 160;
    let s = `<line x1="${L0}" x2="${R0}" y1="${base}" y2="${base}" stroke="var(--line)" stroke-width="2"/>`;
    const maxN = Math.max(1, ...res.pairs.map(([A, B]) => res.diffs.filter((d) => d.B === B).length));
    res.gaps.forEach((g) => { s += `<rect x="${Xf(g.a.t)}" y="${base - 120}" width="${Xf(g.b.t) - Xf(g.a.t)}" height="120" fill="url(#hatch)" opacity="0.6"/><text x="${(Xf(g.a.t) + Xf(g.b.t)) / 2}" y="${base - 126}" text-anchor="middle" class="vs" fill="var(--amber)">${g.missing} night missing</text>`; });
    res.pairs.forEach(([A, B]) => { const ds = res.diffs.filter((d) => d.B === B), rec = ds.filter((d) => d.recorded).length, un = ds.length - rec; const x0 = Xf(A.t) + 10, x1 = Xf(B.t) - 10, cx = (x0 + x1) / 2, bw = Math.min(70, x1 - x0); const hr = (100 * rec) / maxN, hu = (100 * un) / maxN;
      if (rec) s += `<rect x="${cx - bw / 2}" y="${base - hr}" width="${bw}" height="${hr}" rx="5" fill="var(--teal)"/>`; if (un) s += `<rect x="${cx - bw / 2}" y="${base - hr - hu}" width="${bw}" height="${hu}" rx="5" fill="var(--red)"/>`;
      s += `<text x="${cx}" y="${base - hr - hu - 6}" text-anchor="middle" class="vl">${ds.length}</text>${un ? `<text x="${cx}" y="${base - hr - hu - 22}" text-anchor="middle" class="vs" fill="var(--red)">${un} unrecorded</text>` : ""}`; });
    S.forEach((sn) => { const x = Xf(sn.t); s += `<circle cx="${x}" cy="${base}" r="6" fill="var(--navy)"/><text x="${x}" y="${base + 22}" text-anchor="middle" class="vs">${TK.esc(dayLab(sn.t).slice(0, 10))}</text>`; });
    res.notSeen.forEach((r, i) => { const x = Xf(TK.clamp(r.start, t0, t1)); s += `<path d="M${x},${base + 36} l6,8 l-12,0 Z" fill="var(--amber)"/><text x="${x}" y="${base + 58}" text-anchor="middle" class="vs" fill="var(--amber)">${TK.esc(r.id)} not seen</text>`; });
    s += `<defs><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="8" fill="var(--amber)" opacity="0.35"/></pattern></defs>`;
    return TK.viz.svg(w, h, s);
  }
  function kpiSvg(res) {
    const f = focusOf(res); const st = f && f.st; const cell = st ? st.cell : res.steps[0] ? res.steps[0].cell : null; if (!cell) return "";
    const kn = st ? st.kpi : res.steps[0].kpi; const m = res.K.S.get(cell.toUpperCase()); if (!m || !m.get(kn)) return "";
    const ts = Array.from(m.get(kn).keys()).sort((a, b) => a - b); const t0 = ts[0], n = Math.round((ts[ts.length - 1] - t0) / H) + 1; if (n < 3 || n > 2000) return "";
    const dd = res.diffs.find((d) => d.cell === cell); const B = dd ? dd.B : null; const me = B ? Array.from(B.objs.values()).find((ob) => ob.kind === "cell" && TK.cfx.short(ob.obj) === cell) : null;
    const sib = me ? Array.from(B.objs.values()).filter((ob) => ob.kind === "cell" && ob !== me && ob.site === me.site && ob.p.band === me.p.band).map((ob) => TK.cfx.short(ob.obj).toUpperCase()).filter((c) => res.K.S.has(c)).slice(0, 2) : [];
    const vals = (c) => TK.range(n).map((i) => { const v = res.K.S.get(c).get(kn); return v ? v.get(t0 + i * H) : NaN; });
    const xl = TK.range(n).map((i) => { const t = t0 + i * H; return new Date(t).getUTCHours() === 0 ? dayLab(t).slice(0, 10) : ""; });   // one label per UTC midnight
    const series = [{ name: cell, values: vals(cell.toUpperCase()), color: "var(--red)", width: 2.4 }].concat(sib.map((c, k) => ({ name: c, values: vals(c), color: k ? "var(--teal)" : "var(--navy)", width: 1.4 })));
    const cellSteps = res.steps.filter((s) => s.cell === cell && s.kpi === kn).sort((a, b) => a.t - b.t);
    const d0 = (cellSteps.find((s) => s.ds.some((x) => !x.recorded)) || cellSteps[0] || {}).ds; const band = d0 ? { from: Math.max(0, Math.round((d0[0].from - t0) / H)), to: Math.min(n - 1, Math.round((d0[0].to - t0) / H)), label: "between the two snapshots" } : null;
    const Xi = (i) => 54 + ((760 - 54 - 16) * i) / Math.max(n - 1, 1);
    let ann = "";
    cellSteps.forEach((s, k) => { const i = Math.round((s.t - t0) / H); if (i < 0 || i >= n) return; const d = s.ds[0], x = Xi(i), c = d.recorded ? "var(--teal)" : "var(--red)", left = k % 2 === 0; const u = unitOf(d.param).trim(); ann += `<line x1="${x}" x2="${x}" y1="64" y2="286" stroke="${c}" stroke-width="2" stroke-dasharray="5 4"/><text x="${left ? x - 8 : x + 8}" y="${82 + 18 * k}" text-anchor="${left ? "end" : "start"}" class="vl" style="fill:${c};paint-order:stroke;stroke:var(--surface);stroke-width:6px;stroke-linejoin:round">${TK.esc(`${d.a}${u === "°" ? "°" : ""} → ${d.b}${u === "°" ? "°" : ""} · ${d.recorded ? d.recs[0].id : "no record"}`)}</text>`; });
    const svg = TK.viz.line(series, xl, { h: 320, band, ylabel: kn, legend: true, xstep: 1 }).replace(/<\/svg>$/, ann + "</svg>");
    return { svg, cell, kpi: kn };
  }

  function render(res, el) {
    const nU = res.unrec.length;
    el.append(TK.ui.tiles([
      { k: "Snapshots", v: String(res.snaps.length), d: res.gaps.length ? `${res.gaps.reduce((a, g) => a + g.missing, 0)} night(s) missing, shown as a gap` : res.snaps.length ? `${res.snaps[0].label.slice(0, 10)} to ${res.snaps[res.snaps.length - 1].label.slice(0, 10)}` : "", state: res.gaps.length ? "warn" : "info" },
      { k: "Differences", v: String(res.diffs.length), d: `${TK.uniq(res.diffs.map((d) => d.cell || d.site)).length} object(s) changed · ${res.mode === "seq" ? "night against night" : res.mode === "ends" ? "first against last" : "against golden"}`, state: "info" },
      { k: "With no change record", v: String(nU), d: nU ? TK.uniq(res.unrec.map((d) => `${d.cell || d.name} ${d.setting}`)).slice(0, 2).join(" · ") : "every difference has a record", state: nU ? "bad" : "good" },
      { k: "Records not seen", v: String(res.notSeen.length), d: res.notSeen.length ? res.notSeen.map((r) => r.id).slice(0, 3).join(", ") : res.recs.length ? "every record shows in the configuration" : "no records loaded", state: res.notSeen.length ? "warn" : "good" },
    ]));
    const dv = diffSvg(res); if (dv) el.appendChild(cardT(dv.title, dv.svg, { svg: dv.svg, png: "Config_Difference", src: "values as exported · units from the parameter names" }));
    const ks = kpiSvg(res);
    if (ks) { const st = res.steps.find((s) => s.cell === ks.cell && s.kpi === ks.kpi && s.ds.some((d) => !d.recorded)) || res.steps.find((s) => s.cell === ks.cell); el.appendChild(cardT(`${ks.kpi} on ${ks.cell}, with the change marked`, ks.svg, { svg: ks.svg, png: `KPI_With_Change_Marked_${ks.cell}`, src: "hourly · UTC · shaded: between the two snapshots", note: st ? `The step: ${TK.fmt(st.change * 100, 0)} % against its usual value at those hours, starting ${dayLab(st.t)} UTC, inside the snapshot window (z ${TK.fmt(st.z, 1)}, above ${TK.fmt(st.crit, 1)} after testing every hour of the window).` : "" })); }
    const tl = timelineSvg(res); if (tl) el.appendChild(cardT("Differences per night, against the change records", tl, { svg: tl, png: "Differences_Per_Night", src: "red: no change record · other bars: recorded · triangle: a record that shows no change" }));
    el.appendChild(cardT("Findings", TK.ui.findings(
      TK.uniq(res.unrec.map((d) => d.cell + "|" + d.pi)).slice(0, 6).map((k) => { const ds = res.unrec.filter((d) => d.cell + "|" + d.pi === k), d = ds[0]; const st = res.steps.find((s) => s.ds.includes(d)); return { t: `${d.cell || d.name}: ${ds.map((x) => `${x.setting} ${x.before} → ${x.after}`).join(", ")}, in no change record`, x: `First seen in the snapshot of ${d.stamp} UTC; window ${dayLab(d.from)} to ${dayLab(d.to)} UTC${d.gap ? " (a night is missing, so the window is wider)" : ""}.${st ? ` ${st.kpi} steps ${TK.fmt(st.change * 100, 0)} % at ${dayLab(st.t)} UTC.` : ""}`, ref: "Action: find the owner, then keep or roll back", tone: "red" }; })
        .concat(res.notSeen.map((r) => ({ t: `${r.id} recorded, not seen in the configuration`, x: `${r.what || "Change"} (objects ${r.objs.join(", ")}), ${dayLab(r.start)} to ${dayLab(r.end)} UTC: no difference on these objects in that window.`, ref: "Action: check whether it was applied, rolled back, or recorded against the wrong object", tone: "amber" })))
        .concat(res.diffs.filter((d) => d.recorded).length ? [{ t: `${res.diffs.filter((d) => d.recorded).length} difference(s) match their change records`, x: TK.uniq(res.diffs.filter((d) => d.recorded).flatMap((d) => d.recs.map((r) => r.id))).join(", "), tone: "teal" }] : [])), { src: "red: unrecorded · amber: records with nothing to show" }));
    el.appendChild(cardT("Every difference", TK.ui.table(["First seen", "Cell or object", "Setting", "Before", "After", "Record"], res.diffs.map((d) => [d.gold ? "against golden" : d.stamp, d.cell ? (d.param === "(object)" ? `${d.cell}` : d.cell) : d.name, d.setting, d.before, d.after, d.recorded ? TK.ui.pill(d.recs.map((r) => r.id).join(", "), "teal") : TK.ui.pill("no record", "red")]), { max: 30 })));
    if (res.sv) { const sv = res.sv; el.appendChild(cardT(`${sv.a} against ${sv.b}, latest snapshot`, TK.ui.table(["Object", "Setting", sv.a, sv.b, "Kind"], sv.rows.map((r) => [`${r.objA} / ${r.objB}`, r.p, String(r.va), String(r.vb), r.id ? TK.ui.pill("identity, differs by design", "teal") : TK.ui.pill("differs", "amber")]), { max: 30 }), { note: `Objects matched by replacing ${sv.da} with ${sv.db} in their names; ${sv.onlyA} object(s) only on ${sv.a}, ${sv.onlyB} only on ${sv.b}. Neighbour lists: ${Object.entries(sv.nbrA).map(([c, n]) => `${c} ${n}`).join(", ")} against ${Object.entries(sv.nbrB).map(([c, n]) => `${c} ${n}`).join(", ")}.` })); }
  }

  /* ---------- deliverables ---------- */
  const dRow = (d) => [d.gold ? "latest against golden" : TK.fmtTime(d.to), d.gold ? "golden" : TK.fmtTime(d.from), d.cell, d.site, d.obj, d.cls, d.setting, d.param === "(object)" ? "" : d.param, d.before, d.after, d.kind, d.recorded ? d.recs.map((r) => r.id).join(", ") : "no record", d.gap ? "window spans a missing snapshot" : ""];
  const dHead = ["First seen in snapshot (UTC)", "Previous snapshot (UTC)", "Cell", "Site", "Object", "Class", "Setting", "Parameter", "Before", "After", "Change", "Record", "Note"];
  function xlsx(res) {
    return xlsxT([
      { name: "Differences", headers: dHead, rows: res.diffs.map(dRow), flagCol: 11 },
      { name: "Unrecorded", headers: dHead, rows: res.unrec.map(dRow) },
      { name: "Records check", headers: ["Record", "Objects", "Start (UTC)", "End (UTC)", "Owner", "Summary", "Differences matched", "Status"], rows: res.recs.map((r) => [r.id, r.objs.join(", "), TK.fmtTime(r.start), TK.fmtTime(r.end), r.owner, r.what, r.hits.length, r.hits.length ? "seen in the configuration" : res.notSeen.includes(r) ? "not seen" : "outside the snapshots"]) },
      { name: "Snapshots", headers: ["Snapshot (UTC)", "Files", "Objects", "Time from", "Note"], rows: res.snaps.map((s) => [TK.fmtTime(s.t), s.exps.map((e) => e.name).join(", "), s.objs.size, s.exps.map((e) => e.timeFrom).join(", "), s.afterGap ? "follows a missing snapshot" : ""]) },
      { name: "KPI steps", headers: ["Cell", "KPI", "Step at (UTC)", "Change against the usual value at that hour", "z", "Threshold z", "Difference behind it", "Record"], rows: res.steps.map((s) => [s.cell, s.kpi, TK.fmtTime(s.t), `${TK.fmt(s.change * 100, 1)} %`, Math.round(s.z * 10) / 10, Math.round(s.crit * 10) / 10, s.ds.map((d) => `${d.param} ${d.a} -> ${d.b}`).join("; "), s.ds.some((d) => !d.recorded) ? "no record" : s.ds[0].recs.map((r) => r.id).join(", ")]) },
    ].concat(res.sv ? [{ name: "Site against site", headers: ["Object", "Setting", res.sv.a, res.sv.b, "Identity"], rows: res.sv.rows.map((r) => [`${r.objA} / ${r.objB}`, r.p, r.va, r.vb, r.id ? "yes" : ""]) }] : []), { title: "Configuration differences" });
  }
  async function html(res) {
    const blocks = [{ tiles: [{ k: "Snapshots", v: String(res.snaps.length) }, { k: "Differences", v: String(res.diffs.length) }, { k: "No change record", v: String(res.unrec.length) }, { k: "Records not seen", v: String(res.notSeen.length) }] }];
    const dv = diffSvg(res); if (dv) blocks.push({ h: dv.title }, { svg: dv.svg, caption: "Values as exported" });
    const ks = kpiSvg(res); if (ks) blocks.push({ h: `${ks.kpi} on ${ks.cell}` }, { svg: ks.svg, caption: "Hourly, UTC; shaded: between the two snapshots" });
    const tl = timelineSvg(res); if (tl) blocks.push({ h: "Differences per night" }, { svg: tl, caption: "Red: no change record; other bars: recorded; triangle: a record that shows no change" });
    blocks.push({ h: "Every difference" }, { table: { headers: ["First seen (UTC)", "Cell", "Setting", "Before", "After", "Record"], rows: res.diffs.map((d) => [d.gold ? "against golden" : TK.fmtTime(d.to), d.cell || d.name, d.setting, d.before, d.after, d.recorded ? d.recs.map((r) => r.id).join(", ") : "no record"]) } });
    if (res.notSeen.length) blocks.push({ h: "Records not seen in the configuration" }, { table: { headers: ["Record", "Objects", "Window (UTC)", "Summary"], rows: res.notSeen.map((r) => [r.id, r.objs.join(", "), `${TK.fmtTime(r.start)} to ${TK.fmtTime(r.end)}`, r.what]) } });
    return docT({ title: "Configuration differences", subtitle: `${res.snaps.length} snapshots · ${res.diffs.length} differences · ${res.unrec.length} with no record`, meta: TK.reportMeta(TK.S.ctx), blocks }, "html");
  }
  async function kpiPng(res) { const ks = kpiSvg(res); if (!ks) throw new Error("No KPI series covers a changed cell: add the hourly KPI export for the same days."); const im = await pngT(ks.svg, "png", 2); return { filename: TK.fileName(`KPI_With_Change_Marked_${ks.cell}`, "png"), data: im.bytes }; }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "CF-03", name: "Config Compare", cat: "Configuration & Parameters", kit: "RAN · RF · Core Toolkit", value: "Compares nightly configuration exports object by object and lists every value that changed. Each change is matched with your change records, so you see the ones nobody recorded and the hour at which a KPI of the same cell moved.",
    intro: "Load two or more configuration snapshots. Add the change records to separate planned changes from unrecorded ones, and hourly KPIs for the same days to see what each change did to the cell.",
    seeHint: "The difference behind a KPI drop, the changes nobody recorded, and the records with nothing to show",
    tz: 120,
    inputs: [
      { id: "snap", name: "Nightly configuration snapshots", get: "Scheduled OSS bulk CM export · ENM · U2020/MAE · NetAct · UME", fmt: "XML or CSV, one file for each night", accept: ".xml,.csv,.txt,.zip,.xlsx" },
      { id: "chg", name: "Change records", get: "ITSM change export", fmt: "CSV: change id, objects, planned start, planned end, owner, summary", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "kpi", name: "KPI series", get: "OSS PM export", fmt: "CSV: time, cell and one column per KPI, every hour for the same days", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "gold", name: "Golden configuration", get: "An approved snapshot from the same OSS", fmt: "XML or CSV. It is used only when you compare with the golden configuration.", accept: ".xml,.csv,.txt,.zip,.xlsx", optional: true },
      { id: "mode", name: "Comparison", get: "Your question", fmt: "Night against night, first against last, or the latest against golden", choice: [["seq", "Each night against the night before"], ["ends", "First snapshot against the last"], ["gold", "Latest snapshot against the golden configuration"]] },
      { id: "pair", name: "Site against site", get: "Two site names", fmt: "For example S330, S331. Their objects are compared in the latest snapshot.", field: { type: "text", value: "", placeholder: "S330, S331" } },
    ],
    steps: ["Integrity check", "Snapshots aligned", "Time to UTC", "Objects matched", "Differences stamped", "Records matched"],
    miss: "When a night has no snapshot, the tool shows the gap and gives the change the wider window. It does not guess on which of the nights the change was made.",
    sample, run: runTidy, render: renderTidy,
    who: "For operations, optimisation and change control teams.",
    limits: ["It sees only what the exports hold. A value that was changed and changed back between two snapshots does not show.", "A change and a KPI step in the same window happened together. That does not prove that one caused the other, so check the cell before you roll back.", "The hour of a KPI step needs hourly KPIs, with at least four hours on each side of the step. A step under 10 % is not reported, because daily noise can look the same.", "A record that names a whole site covers every change on that site in its time window. Comparing night by night keeps these windows short."],
    facts: (r) => ({ snapshots: r.snaps.length, nights_missing: TK.sum(r.gaps.map((g) => g.missing)), differences: r.diffs.length, unrecorded: r.unrec.length, unrecorded_list: TK.uniq(r.unrec.map((d) => `${d.cell || d.name} ${d.param}`)).sort().slice(0, 12).join(", "), records_not_seen: r.notSeen.map((x) => x.id).sort().join(", "), kpi_steps: r.steps.map((s) => `${s.cell} ${s.kpi} ${new Date(s.t).toISOString().slice(0, 16).replace("T", " ")}`).sort().join(", "), largest_step_pct: r.steps.length ? 100 * r.steps[0].change : 0 }),
    verdict: (r) => {
      const n = r.diffs.length, u = r.unrec, how = r.mode === "gold" ? "The latest snapshot differs from the golden configuration in" : `Between ${r.snaps.length} snapshots there are`;
      if (!n) return r.mode === "gold" ? "The latest snapshot is the same as the golden configuration." : `Nothing changed between the ${r.snaps.length} snapshots.`;
      const seen = r.notSeen.length ? ` ${r.notSeen.length === 1 ? `Record ${r.notSeen[0].id} was` : `${r.notSeen.length} change records were`} never applied, or applied to another object.` : "", head = `${how} <b>${n} difference${n === 1 ? "" : "s"}</b>`;
      if (!r.recs.length) return `${head}. No change records were loaded, so none could be explained.`;
      if (!u.length) return `${head}, and each has a change record.${seen}`;
      const st = r.steps.find((s) => s.ds.some((d) => !d.recorded)), d = st ? st.ds.find((x) => !x.recorded) : u[0];
      return `${head} and <b>${u.length} ${u.length === 1 ? "has" : "have"} no change record</b>. ${d.param === "(object)" ? `On ${d.cell || d.name} an entry was ${d.kind === "removed" ? "removed" : "created"}` : `On ${d.cell || d.name}, ${d.setting} went from ${d.before} to ${d.after}`}${st ? `, and ${st.kpi} ${st.change < 0 ? "fell" : "rose"} by ${TK.fmt(Math.abs(st.change) * 100, 0)} % from ${dayLab(st.t)} UTC` : ""}.${seen}`;
    },
    deliver: [
      { name: "Config_Diff", fmt: ["xlsx", "html"], desc: "Every difference with its old value, new value, time window and change record, and tabs for the records check and the KPI steps.", make: async (res, f) => (f === "html" ? html(res) : xlsx(res)) },
      { name: "Unrecorded_Changes", fmt: ["csv"], desc: "Only the differences that no change record explains, ready to send to the teams that have access.", make: async (res) => { if (!res.unrec.length) throw new Error("Every difference has a change record."); return csvT(["first_seen_snapshot_utc", "previous_snapshot_utc", "cell", "site", "object", "setting", "before", "after", "note"], res.unrec.map((d) => [TK.fmtTime(d.to), TK.fmtTime(d.from), d.cell, d.site, d.obj, d.setting, d.before, d.after, d.gap ? "window spans a missing snapshot" : ""])); } },
      { name: "KPI_With_Change_Marked", fmt: ["png"], desc: "The KPI of the changed cell and its neighbours on the same site, with the hour of the change marked.", make: async (res) => kpiPng(res) },
    ],
    money: { terms: [{ id: "a", label: "Hours of degradation avoided" }, { id: "b", label: "Revenue per cell-hour" }, { id: "c", label: "Cells affected", auto: (res) => res.cellsUnrec.length }], ops: ["×", "×"], expr: "a*b*c", result: "Value per incident", note: "Revenue for one cell and one hour comes from your finance team. The number of cells with unrecorded changes is filled in for you." },
    tech: [
      "The morning after a KPI drop, to see what was changed on the cell during the night.",
      "Weekly control of the change process: changes without a record, and records without a change.",
      "Before handing over an area, to compare the live network with the approved configuration.",
      "To compare two sites with the same equipment when one works well and the other does not.",
    ],
  });
})();
