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
/* CF-02 Parameter Audit */
(function () {
  const UNIT = { us: ["t", 1e-6], ms: ["t", 1e-3], s: ["t", 1], sec: ["t", 1], min: ["t", 60], db: ["db", 1], dbm: ["dbm", 1], hz: ["f", 1], khz: ["f", 1e3], mhz: ["f", 1e6], "%": ["pct", 1], percent: ["pct", 1] };
  const normU = (u) => String(u || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  /* value from one unit to another; NaN when they do not convert */
  const conv = (v, from, to) => { const a = normU(from), b = normU(to); if (a === b) return v; const A = UNIT[a], B = UNIT[b]; if (!A || !B || A[0] !== B[0]) return NaN; return (v * A[1]) / B[1]; };
  const isNum = (v) => v !== "" && v !== null && v !== undefined && Number.isFinite(TK.num(v));
  const fmtNum = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000));
  const show = (v, u) => (v === undefined || v === null || v === "" ? "–" : typeof v === "number" ? `${fmtNum(v)}${u ? " " + u : ""}` : String(v));
  const wild = (s) => !s || /^(\*|all|any)$/i.test(String(s).trim());

  /* ---------- sample: one vendor, 84 sites in three clusters, a release reference from TS 36.331 ranges, a golden baseline; illustrative ---------- */
  function sample() {
    const S = [];
    for (let i = 0; i < 84; i++) { const num = 501 + i; S.push({ num, id: "S" + num, cluster: i < 30 ? "Cluster 11" : i < 57 ? "Cluster 12" : "Cluster 13", band: i < 30 ? 3 : 20 }); }
    const old = new Set([570, 583]);                                 // two nodes still on the earlier release
    const hyst = new Set(), t310 = new Set();
    S.filter((s) => s.num >= 531 && s.num <= 543).forEach((s) => [1, 2, 3].forEach((k) => { if (!(s.num === 543 && k === 3)) hyst.add(`L${s.num}${k}`); }));   // a swap batch left 6 dB
    [561, 562, 563].forEach((n) => [1, 2, 3].forEach((k) => t310.add(`L${n}${k}`)));                                                                        // an old trial value
    const rows = [];
    for (const s of S) {
      const ne = `NE=${s.id}`; rows.push([ne, "site", "enb_id", 10000 + s.num], [ne, "site", "sw_release", old.has(s.num) ? "A-23.2" : "A-23.4"]);
      for (let k = 1; k <= 3; k++) {
        const name = `L${s.num}${k}`, dn = `${ne},CELL=${name}`, b3 = s.band === 3;
        rows.push([dn, "cell", "cell_id", k], [dn, "cell", "band", s.band], [dn, "cell", "earfcn_dl", b3 ? 1300 : 6300], [dn, "cell", "pci", (3 * (s.num - 500) + k - 1) % 504], [dn, "cell", "cellReselectionPriority", b3 ? 5 : 3], [dn, "cell", "qRxLevMin", -62], [dn, "cell", "referenceSignalPower", b3 ? 18 : 15], [dn, "cell", "t310", t310.has(name) ? 1500 : 1000], [dn, "cell", "n310", 10], [dn, "cell", "admin_state", "UNLOCKED"]);
        const rp = `${dn},REPORT=A3`; rows.push([rp, "report_config", "hysteresis", hyst.has(name) ? 12 : 6], [rp, "report_config", "a3Offset", 3], [rp, "report_config", "timeToTrigger", 320], [rp, "report_config", "triggerQuantity", "rsrp"]);
      }
    }
    const cm = "# vendor: Sample vendor A; release: A-23.4; exported: 2026-10-11T02:00:00+02:00; export: bulk configuration - cells and report configurations (illustrative)\r\n" + csvT(["object", "class", "parameter", "value"], rows);
    // reference for release A-23.4: ranges as TS 36.331 defines the information elements; raw values as the export carries them
    const R = (cls, p, mn, mx, list, sc, u, src) => [cls, p, "A-23.4", mn, mx, list, sc, u, "", src];
    const ref = [
      R("report_config", "hysteresis", 0, 30, "", 0.5, "dB", "TS 36.331 Hysteresis ::= INTEGER (0..30), value x 0.5 dB"),
      R("report_config", "a3Offset", -30, 30, "", 0.5, "dB", "TS 36.331 a3-Offset INTEGER (-30..30), value x 0.5 dB"),
      R("report_config", "timeToTrigger", "", "", "0;40;64;80;100;128;160;256;320;480;512;640;1024;1280;2560;5120", 1, "ms", "TS 36.331 TimeToTrigger ::= ENUMERATED {ms0 ... ms5120}"),
      R("report_config", "triggerQuantity", "", "", "rsrp;rsrq", "", "", "TS 36.331 triggerQuantity ENUMERATED {rsrp, rsrq}"),
      R("cell", "cellReselectionPriority", 0, 7, "", 1, "", "TS 36.331 CellReselectionPriority ::= INTEGER (0..7)"),
      R("cell", "qRxLevMin", -70, -22, "", 2, "dBm", "TS 36.331 Q-RxLevMin ::= INTEGER (-70..-22), value x 2 dBm"),
      R("cell", "referenceSignalPower", -60, 50, "", 1, "dBm", "TS 36.331 PDSCH-ConfigCommon referenceSignalPower INTEGER (-60..50) dBm"),
      R("cell", "t310", "", "", "0;50;100;200;500;1000;2000", 1, "ms", "TS 36.331 t310 ENUMERATED {ms0, ms50, ms100, ms200, ms500, ms1000, ms2000}"),
      R("cell", "n310", "", "", "1;2;3;4;6;8;10;20", 1, "", "TS 36.331 n310 ENUMERATED {n1, n2, n3, n4, n6, n8, n10, n20}"),
    ];
    const refCsv = csvT(["class", "parameter", "release", "min", "max", "allowed_values", "scale", "unit", "default", "source"], ref);
    // golden baseline from the RNO team, per cell type
    const G = [["*", "hysteresis", 3, "dB", "Handover margin"], ["*", "a3Offset", 1.5, "dB", ""], ["*", "timeToTrigger", 320, "ms", ""], ["*", "triggerQuantity", "rsrp", "", ""], ["LTE B3 macro", "cellReselectionPriority", 5, "", "capacity layer"], ["LTE B20 macro", "cellReselectionPriority", 3, "", "coverage layer"], ["*", "qRxLevMin", -124, "dBm", ""], ["LTE B3 macro", "referenceSignalPower", 18, "dBm", ""], ["LTE B20 macro", "referenceSignalPower", 15, "dBm", ""], ["*", "t310", 1, "s", "radio link failure timer"], ["*", "n310", 10, "", ""]];
    const gold = xlsxT([{ name: "Golden LTE", headers: ["cell_type", "parameter", "golden_value", "unit", "note"], rows: G }], { title: "Golden baseline (illustrative)" });
    const types = csvT(["cell", "site", "cell_type", "layer", "cluster"], S.flatMap((s) => [1, 2, 3].map((k) => [`L${s.num}${k}`, s.id, s.band === 3 ? "LTE B3 macro" : "LTE B20 macro", s.band === 3 ? "capacity" : "coverage", s.cluster])));
    return { cm: [{ name: "bulk_cm_cluster11-13_2026-10-11.csv", data: cm }], ref: [{ name: "parameter_reference_A-23.4.csv", data: refCsv }], gold: [{ name: "golden_baseline_LTE.xlsx", data: gold }], types: [{ name: "cell_types_and_layers.csv", data: types }] };
  }

  /* ---------- readers ---------- */
  async function tablesOf(f) { if (f.kind === "xlsx") return (await f.sheets()).filter((t) => t.rows.length); return [await TK.cfx.tableOf(f)]; }
  async function readRef(ctx, files) {
    const rows = []; let noRel = 0;
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const ix = { p: tb.idx([/^(parameter|param|attribute|setting|parameter[ _]?name|name)$/i]), c: tb.idx([/^(class|mo[ _]?class|object[ _]?(type|class)|mo)$/i]), r: tb.idx([/^(release|sw[ _]?release|version|software[ _]?version)$/i]), mn: tb.idx([/^(min|minimum|range[ _]?min|lower)$/i]), mx: tb.idx([/^(max|maximum|range[ _]?max|upper)$/i]), l: tb.idx([/^(allowed[ _]?values|values|enum(eration)?|value[ _]?list)$/i]), sc: tb.idx([/^(scale|step|multiplier|resolution|factor)$/i]), u: tb.idx([/^(unit|units)$/i]), d: tb.idx([/^(default|default[ _]?value)$/i]), s: tb.idx([/^(source|reference|document|page|section)$/i]) };
      if (ix.p < 0) { ctx.log(`${tb.name}: no parameter column, not used as a reference`, "w"); continue; }
      tb.rows.forEach((r) => {
        const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : "");
        const p = g(ix.p); if (!p) return; const rel = g(ix.r); if (!rel) { noRel++; return; }
        const list = g(ix.l) ? g(ix.l).split(/[;|,]/).map((x) => x.trim()).filter((x) => x !== "") : null;
        rows.push({ param: p, cls: g(ix.c), release: rel, min: isNum(g(ix.mn)) ? TK.num(g(ix.mn)) : NaN, max: isNum(g(ix.mx)) ? TK.num(g(ix.mx)) : NaN, list, scale: isNum(g(ix.sc)) ? TK.num(g(ix.sc)) : 1, scaled: isNum(g(ix.sc)), unit: g(ix.u), def: g(ix.d), src: g(ix.s) || f.name, file: f.name });
      });
    }
    if (noRel) ctx.log(`${noRel} reference row(s) without a release were not used: a range can change between releases`, "w");
    return { rows, noRel };
  }
  async function readGold(ctx, files) {
    const rows = [];
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const ix = { t: tb.idx([/^(cell[ _]?type|type|layer|scope|applies[ _]?to|profile)$/i]), cl: tb.idx([/^(cluster|area|region)$/i]), c: tb.idx([/^(class|mo[ _]?class|object[ _]?type)$/i]), p: tb.idx([/^(parameter|param|setting|attribute|parameter[ _]?name)$/i]), v: tb.idx([/^(golden[ _]?value|golden|value|expected|target|baseline)$/i]), u: tb.idx([/^(unit|units)$/i]), tol: tb.idx([/^(tolerance|tol|margin)$/i]) };
      if (ix.p < 0 || ix.v < 0) { ctx.log(`${tb.name}: needs a parameter and a golden value column`, "w"); continue; }
      tb.rows.forEach((r) => { const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); const p = g(ix.p), v = g(ix.v); if (!p || v === "") return; rows.push({ type: g(ix.t), cluster: g(ix.cl), cls: g(ix.c), param: p, value: v, num: isNum(v) ? TK.num(v) : NaN, unit: g(ix.u), tol: isNum(g(ix.tol)) ? Math.abs(TK.num(g(ix.tol))) : 0, file: f.name }); });
    }
    return rows;
  }
  async function readTypes(ctx, files) {
    const m = new Map();
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const ix = { c: tb.idx([/^(cell|cell[ _]?(name|id)|cellname)$/i, /cell/i]), t: tb.idx([/^(cell[ _]?type|type|profile)$/i]), l: tb.idx([/^(layer)$/i]), cl: tb.idx([/^(cluster|area|region)$/i]) };
      if (ix.c < 0) { ctx.log(`${tb.name}: no cell column`, "w"); continue; }
      tb.rows.forEach((r) => { const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); if (g(ix.c)) m.set(g(ix.c).toUpperCase(), { type: g(ix.t), layer: g(ix.l), cluster: g(ix.cl) }); });
    }
    return m;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, X = TK.cfx;
    if (!(F.cm || []).length) ctx.fail("The live configuration is needed.", [{ what: "Live configuration", how: "OSS bulk CM export (ENM, U2020/MAE, NetAct, UME): XML or CSV, all cells to audit, with their child objects." }]);
    if (!(F.ref || []).length && !(F.gold || []).length) ctx.fail("Nothing to check the values against.", [{ what: "Parameter reference per release", how: "From your vendor's documentation for that release, as a table: parameter, release, min, max or allowed values, scale, unit, source." }, { what: "Golden baseline", how: "From your optimisation team: cell type, parameter, golden value, unit." }]);
    // step 0: integrity
    ctx.step(0, "run");
    const exps = await X.read(ctx, F.cm, {});
    exps.forEach((e) => (e.loaded || e.held ? ctx.log(`${e.name}: ${e.style}, ${TK.fmt(e.objs.size)} objects`) : ctx.log(`${e.name}: ${e.why}`, "e")));
    const ref = await readRef(ctx, F.ref), gold = await readGold(ctx, F.gold), types = await readTypes(ctx, F.types);
    if (!exps.some((e) => e.loaded || e.held)) ctx.fail("The configuration could not be read.", [{ what: "Bulk configuration export", how: "XML (3GPP bulk CM, or object lists with distName or fdn) or CSV (one line per parameter, or one line per object)." }]);
    ctx.step(0, "ok", `${exps.length} export(s); reference: ${ref.rows.length} row(s)${ref.noRel ? `, ${ref.noRel} without a release not used` : ""}; baseline: ${gold.length} row(s); ${types.size ? `${TK.fmt(types.size)} cells typed` : "cell types from band"}`);
    // step 1: release identified
    ctx.step(1, "run");
    const L = exps.filter((e) => e.loaded), H = exps.filter((e) => e.held);
    H.forEach((e) => ctx.log(`${e.name}: held, the export states no release`, "w"));
    if (!L.length) ctx.fail("The export states no release, so its values cannot be read against a reference.", [{ what: "The release of the export", how: "Export with the node software version, or add a header line: # release: <your release>." }]);
    const V = X.view(L);
    const relCells = {}; V.cells.forEach((c) => (relCells[c.release] = (relCells[c.release] || 0) + 1));
    const refRels = TK.uniq(ref.rows.map((r) => r.release));
    const noRef = Object.keys(relCells).filter((r) => ref.rows.length && !refRels.some((x) => x.toLowerCase() === r.toLowerCase()));
    ctx.step(1, noRef.length ? "warn" : "ok", Object.entries(relCells).map(([r, n]) => `${n} cells on ${r}`).join(", ") + (noRef.length ? `; no reference for ${noRef.join(", ")}: their values stay unverified` : ""));
    // step 2: units decoded
    ctx.step(2, "run");
    const audited = new Set(ref.rows.map((r) => r.param.toLowerCase()).concat(gold.map((g) => g.param.toLowerCase())));
    const cellOf = new Map(); V.cells.forEach((c) => c.objs.forEach((ob) => cellOf.set(ob.obj, c)));
    const vals = [];
    for (const e of L) for (const ob of e.objs.values()) {
      let c = cellOf.get(ob.obj); if (!c) { let dn = ob.obj; for (let k = 0; k < 6 && !c; k++) { dn = X.parent(dn); if (!dn) break; c = cellOf.get(dn); } if (c) cellOf.set(ob.obj, c); }
      if (!c) continue;
      for (const [p, raw] of Object.entries(ob.p)) { if (audited.has(p.toLowerCase())) vals.push({ c, ob, param: p, raw }); }
    }
    const refFor = (v) => { const rs = ref.rows.filter((r) => r.param.toLowerCase() === v.param.toLowerCase() && r.release.toLowerCase() === String(v.c.release).toLowerCase()); return rs.find((r) => r.cls && r.cls.toLowerCase() === String(v.ob.cls).toLowerCase()) || rs.find((r) => !r.cls) || null; };
    const scales = new Map();
    vals.forEach((v) => { v.ref = refFor(v); if (v.ref) { v.unit = v.ref.unit; v.dec = isNum(v.raw) ? TK.num(v.raw) * v.ref.scale : v.raw; if (v.ref.scaled && v.ref.scale !== 1) scales.set(v.param, `×${fmtNum(v.ref.scale)}${v.ref.unit ? " " + v.ref.unit : ""}`); } });
    ctx.step(2, "ok", `${TK.fmt(vals.length)} values on ${TK.fmt(TK.uniq(vals.map((v) => v.c)).length)} cells; decoded with the reference: ${scales.size ? Array.from(scales.entries()).map(([p, s]) => `${p} ${s}`).join(", ") : "no scaling needed"}`);
    // step 3: range check against the reference for the node's release
    ctx.step(3, "run");
    vals.forEach((v) => {
      if (!ref.rows.length) { v.range = "not run"; return; }
      if (!v.ref) { v.range = "unverified"; v.why = refRels.some((r) => r.toLowerCase() === String(v.c.release).toLowerCase()) ? `no reference row for ${v.param} in ${v.c.release}` : `no reference for release ${v.c.release}`; return; }
      const r = v.ref;
      if (r.list) { const ok = r.list.some((x) => (isNum(x) && isNum(v.raw) ? TK.num(x) === TK.num(v.raw) : x.toLowerCase() === String(v.raw).toLowerCase())); v.range = ok ? "ok" : "out"; v.rangeTxt = r.list.map((x) => (isNum(x) ? fmtNum(TK.num(x) * r.scale) : x)).join(", ") + (r.unit ? " " + r.unit : ""); return; }
      if (!isNum(v.raw)) { v.range = "out"; v.rangeTxt = "a number"; return; }
      const n = TK.num(v.raw); const lo = r.min, hi = r.max; v.rangeTxt = `${Number.isFinite(lo) ? fmtNum(lo * r.scale) : "…"} to ${Number.isFinite(hi) ? fmtNum(hi * r.scale) : "…"}${r.unit ? " " + r.unit : ""}`;
      v.range = (Number.isFinite(lo) && n < lo) || (Number.isFinite(hi) && n > hi) ? "out" : "ok";
    });
    const nOut = vals.filter((v) => v.range === "out").length, nUnv = vals.filter((v) => v.range === "unverified").length;
    ctx.step(3, nOut ? "bad" : nUnv ? "warn" : "ok", ref.rows.length ? `${TK.fmt(vals.filter((v) => v.range === "ok").length)} in range, ${nOut} out of the documented range, ${TK.fmt(nUnv)} unverified` : "not run: no reference loaded");
    // step 4: baseline check against the golden value for the cell type
    ctx.step(4, "run");
    const typeOf = (c) => { const t = types.get(c.name.toUpperCase()); return { type: (t && t.type) || `${c.tech || "Cell"} ${TK.cfx.bandLabel(c.band, c.tech)}`.trim(), cluster: (t && t.cluster) || "–", layer: (t && t.layer) || "" }; };
    V.cells.forEach((c) => Object.assign(c, { ty: typeOf(c) }));
    vals.forEach((v) => {
      if (!gold.length) { v.base = "not run"; return; }
      const cand = gold.filter((g) => g.param.toLowerCase() === v.param.toLowerCase() && (wild(g.type) || g.type.toLowerCase() === v.c.ty.type.toLowerCase()) && (wild(g.cluster) || g.cluster.toLowerCase() === v.c.ty.cluster.toLowerCase()) && (!g.cls || g.cls.toLowerCase() === String(v.ob.cls).toLowerCase()));
      if (!cand.length) { v.base = gold.some((g) => g.param.toLowerCase() === v.param.toLowerCase()) ? "no golden" : "not run"; return; }
      const g = cand.sort((a, b) => (wild(b.type) ? 0 : 2) + (wild(b.cluster) ? 0 : 1) + (b.cls ? 1 : 0) - ((wild(a.type) ? 0 : 2) + (wild(a.cluster) ? 0 : 1) + (a.cls ? 1 : 0)))[0];
      v.gold = g;
      if (/^raw$/i.test(g.unit)) { v.goldShow = g.value + " (raw)"; v.base = isNum(g.value) && isNum(v.raw) ? (Math.abs(TK.num(v.raw) - g.num) <= g.tol + 1e-9 ? "ok" : "off") : String(v.raw).toLowerCase() === g.value.toLowerCase() ? "ok" : "off"; if (v.base === "off" && isNum(v.raw) && isNum(g.value)) v.gap = TK.num(v.raw) - g.num; return; }
      if (!v.ref) { v.base = "unverified"; v.why = v.why || `no reference for ${v.c.release}: unit and scale unknown`; return; }
      if (!isNum(g.value)) { v.goldShow = g.value; v.base = String(v.raw).toLowerCase() === g.value.toLowerCase() ? "ok" : "off"; return; }
      if (!g.unit && v.ref.unit) { v.base = "unverified"; v.why = `golden value has no unit, the reference unit is ${v.ref.unit}`; return; }
      const gv = g.unit ? conv(g.num, g.unit, v.ref.unit || g.unit) : g.num;
      if (!Number.isFinite(gv)) { v.base = "unverified"; v.why = `golden unit ${g.unit} does not convert to ${v.ref.unit}`; return; }
      v.goldDec = gv; v.goldShow = show(gv, v.ref.unit); const tol = g.unit ? Math.abs(conv(g.tol, g.unit, v.ref.unit || g.unit)) || 0 : g.tol;
      if (!isNum(v.dec)) { v.base = "off"; return; }
      v.base = Math.abs(v.dec - gv) <= tol + 1e-9 ? "ok" : "off"; if (v.base === "off") v.gap = v.dec - gv;
    });
    const nOff = vals.filter((v) => v.base === "off").length;
    ctx.step(4, nOff ? "bad" : "ok", gold.length ? `${TK.fmt(vals.filter((v) => v.base === "ok").length)} on baseline, ${nOff} off baseline, ${TK.fmt(vals.filter((v) => v.base === "unverified").length)} unverified, ${vals.filter((v) => v.base === "no golden").length} with no golden value for their cell type` : "not run: no golden baseline loaded");
    // step 5: deviations listed, grouped, corrections prepared
    ctx.step(5, "run");
    const dev = vals.filter((v) => v.range === "out" || v.base === "off");
    const groups = new Map();
    dev.forEach((v) => { const k = [v.c.ty.cluster, v.param, show(v.dec !== undefined ? v.dec : v.raw, v.unit), v.range, v.base].join("|"); if (!groups.has(k)) groups.set(k, { cluster: v.c.ty.cluster, param: v.param, live: show(v.dec !== undefined ? v.dec : v.raw, v.unit), gold: v.goldShow || "–", out: v.range === "out", off: v.base === "off", range: v.rangeTxt || "", vs: [] }); groups.get(k).vs.push(v); });
    const G = Array.from(groups.values()).sort((a, b) => b.vs.length - a.vs.length);
    const corr = [], held = [];
    dev.forEach((v) => {
      const r = v.ref, g = v.gold;
      if (!g) { held.push({ v, why: "no golden value: needs an engineering decision" }); return; }
      if (/^raw$/i.test(g.unit)) { corr.push({ v, raw: g.value, show: g.value + " (raw)" }); return; }
      if (!r) { held.push({ v, why: "no reference for this release" }); return; }
      if (!Number.isFinite(v.goldDec)) { if (!isNum(g.value)) corr.push({ v, raw: g.value, show: g.value }); else held.push({ v, why: "golden value not comparable" }); return; }
      const raw = v.goldDec / (r.scale || 1); const rr = Math.round(raw);
      if (Math.abs(raw - rr) > 1e-6) { held.push({ v, why: `golden ${v.goldShow} is not a whole step of ${fmtNum(r.scale)} ${r.unit}` }); return; }
      const inList = !r.list || r.list.some((x) => isNum(x) && TK.num(x) === rr), inRange = (!Number.isFinite(r.min) || rr >= r.min) && (!Number.isFinite(r.max) || rr <= r.max);
      if (!inList || !inRange) { held.push({ v, why: `golden ${v.goldShow} is outside the documented range` }); return; }
      corr.push({ v, raw: String(rr), show: v.goldShow });
    });
    const cellsToFix = TK.uniq(dev.map((v) => v.c));
    const clusters = TK.uniq(V.cells.map((c) => c.ty.cluster)).sort();
    const params = TK.uniq(vals.map((v) => v.param));
    ctx.step(5, dev.length ? "warn" : "ok", `${cellsToFix.length} cell(s) to correct: ${G.slice(0, 3).map((g) => `${g.vs.length} × ${g.param} ${g.live}`).join(", ")}${G.length > 3 ? "…" : ""}; ${corr.length} correction line(s) ready, ${held.length} held back`);
    return { exps, L, H, V, vals, dev, G, corr, held, cellsToFix, clusters, params, ref, gold, types, noRef, relCells, nOut, nOff, nUnv: vals.filter((v) => v.range === "unverified" || v.base === "unverified").length };
  }

  /* ---------- visuals ---------- */
  function diffSvg(res, cluster) {
    const vs = res.vals.filter((v) => v.c.ty.cluster === cluster && v.gold);
    const by = new Map(); vs.forEach((v) => { const live = show(v.dec !== undefined ? v.dec : v.raw, v.unit); const k = v.param + "|" + v.goldShow + "|" + live + "|" + (v.range === "out" ? "out" : v.base); if (!by.has(k)) by.set(k, { p: v.param, g: v.goldShow || "–", l: v.range === "out" ? `${live} · out of range` : v.base === "unverified" ? "unverified" : live, ch: v.range === "out" || v.base === "off", unv: v.base === "unverified", cells: new Set() }); by.get(k).cells.add(v.c); });
    const rows = Array.from(by.values()).sort((a, b) => (a.p < b.p ? -1 : a.p > b.p ? 1 : (a.ch ? 1 : 0) - (b.ch ? 1 : 0)));
    const w = 760, rh = 30, T = 30, h = T + rows.length * rh + 44;
    let s = `<text x="0" y="18" class="vs">Cells</text><text x="110" y="18" class="vs">Setting</text><text x="380" y="18" class="vs">Golden</text><text x="540" y="18" class="vs">Live</text>`;
    rows.forEach((r, i) => { const y = T + i * rh, c = r.ch ? "var(--red)" : r.unv ? "var(--amber)" : "var(--green)"; s += `<rect x="0" y="${y}" width="${w}" height="${rh - 4}" rx="6" fill="${r.ch ? "var(--focus)" : "var(--soft)"}"/><rect x="0" y="${y}" width="5" height="${rh - 4}" rx="2" fill="${c}"/><text x="12" y="${y + 18}" class="vl">${r.cells.size} cell${r.cells.size === 1 ? "" : "s"}</text><text x="110" y="${y + 18}" class="vl">${TK.esc(TK.viz.clip(r.p, 32))}</text><text x="380" y="${y + 18}" class="vl">${TK.esc(r.g)}</text><text x="540" y="${y + 18}" class="vl" fill="${r.ch ? "var(--red)" : r.unv ? "var(--amber)" : "var(--ink)"}">${TK.esc(TK.viz.clip(r.l, 30))}</text>`; });
    const nFix = TK.uniq(vs.filter((v) => v.range === "out" || v.base === "off").map((v) => v.c)).length;
    s += `<text x="0" y="${h - 14}" class="vt" fill="${nFix ? "var(--red)" : "var(--green)"}">${nFix ? `${nFix} cell${nFix === 1 ? "" : "s"} to correct in ${TK.esc(cluster)} · everything else ${rows.some((r) => r.unv) ? "matches or is unverified" : "matches"}` : `${TK.esc(cluster)} matches its baseline`}</text>`;
    return TK.viz.svg(w, h, s);
  }
  /* one ruler per setting: documented range, golden values, live values sized by cells */
  function rulerSvg(res) {
    const ps = res.params.filter((p) => res.vals.some((v) => v.param === p && v.ref && isNum(v.raw)));
    const w = 760, rh = 64, T = 8, L0 = 210, R0 = w - 60, h = T + ps.length * rh + 44;
    let s = "";
    ps.forEach((p, i) => {
      const vs = res.vals.filter((v) => v.param === p && v.ref && isNum(v.raw)); const r = vs[0].ref; const y = T + i * rh + 30;
      const pts = (r.list ? r.list.filter(isNum).map((x) => TK.num(x) * r.scale) : [r.min * r.scale, r.max * r.scale]).filter(Number.isFinite).concat(vs.map((v) => v.dec)).concat(vs.filter((v) => Number.isFinite(v.goldDec)).map((v) => v.goldDec));
      let lo = Math.min(...pts), hi = Math.max(...pts); if (hi === lo) { lo -= 1; hi += 1; } const pad = (hi - lo) * 0.04; lo -= pad; hi += pad;
      const Xf = (v) => L0 + ((R0 - L0) * (v - lo)) / (hi - lo);
      s += `<text x="0" y="${y - 6}" class="vl">${TK.esc(TK.viz.clip(p, 26))}</text><text x="0" y="${y + 12}" class="vs">${TK.esc(TK.viz.clip(r.list ? "allowed values" : `range ${fmtNum(r.min * r.scale)} to ${fmtNum(r.max * r.scale)}`, 24))}${r.unit ? " · " + TK.esc(r.unit) : ""}</text>`;
      if (r.list) { s += `<line x1="${L0}" x2="${R0}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="2"/>`; r.list.filter(isNum).forEach((x) => { const xx = Xf(TK.num(x) * r.scale); s += `<rect x="${xx - 1.5}" y="${y - 7}" width="3" height="14" rx="1" fill="var(--teal)" opacity="0.7"/>`; }); }
      else s += `<rect x="${Xf(r.min * r.scale)}" y="${y - 5}" width="${Math.max(2, Xf(r.max * r.scale) - Xf(r.min * r.scale))}" height="10" rx="5" fill="color-mix(in srgb, var(--teal) 28%, var(--surface))"/>`;
      TK.uniq(vs.filter((v) => Number.isFinite(v.goldDec)).map((v) => v.goldDec)).forEach((g) => { const xx = Xf(g); s += `<path d="M${xx},${y - 13} l6,6 l-6,6 l-6,-6 Z" fill="var(--navy)"/>`; });
      const by = new Map(); vs.forEach((v) => { const k = v.dec; if (!by.has(k)) by.set(k, { n: 0, bad: false }); const b = by.get(k); b.n++; if (v.range === "out" || v.base === "off") b.bad = true; });
      const max = Math.max(...Array.from(by.values()).map((b) => b.n));
      Array.from(by.entries()).forEach(([k, b]) => { const xx = Xf(k); const rr = 4 + 8 * Math.sqrt(b.n / max); s += `<circle cx="${xx}" cy="${y + 18}" r="${rr.toFixed(1)}" fill="${b.bad ? "var(--red)" : "var(--green)"}" opacity="0.8"/>`; if (b.bad) { const lab = `${b.n} at ${fmtNum(k)}${r.unit ? " " + r.unit : ""}`, right = xx + rr + 8 + lab.length * 6.6 < w; s += `<text x="${right ? xx + rr + 6 : xx - rr - 6}" y="${y + 23}" text-anchor="${right ? "start" : "end"}" class="vs" fill="var(--red)">${TK.esc(lab)}</text>`; } });
    });
    s += `<text x="0" y="${h - 24}" class="vs">band or ticks: documented range or allowed values · dark diamond: golden value</text><text x="0" y="${h - 6}" class="vs">dots: live values, sized by cells, red when wrong</text>`;   // the key on two lines, inside the chart
    return TK.viz.svg(w, h, s);
  }
  function heatSvg(res) {
    const ps = res.params.filter((p) => res.vals.some((v) => v.param === p && v.base !== "not run")), cl = res.clusters;
    const vals = cl.map((c) => ps.map((p) => { const vs = res.vals.filter((v) => v.c.ty.cluster === c && v.param === p); const bad = TK.uniq(vs.filter((v) => v.range === "out" || v.base === "off").map((v) => v.c)).length, n = TK.uniq(vs.map((v) => v.c)).length, unv = vs.some((v) => v.base === "unverified" || v.range === "unverified"); return !n ? NaN : bad ? 0.55 + 0.45 * (bad / n) : unv ? NaN : 0.05; }));   // any cell to correct shows amber to red; unverified only shows grey
    const txt = cl.map((c, i) => ps.map((p, j) => { const vs = res.vals.filter((v) => v.c.ty.cluster === c && v.param === p); const bad = TK.uniq(vs.filter((v) => v.range === "out" || v.base === "off").map((v) => v.c)).length, unv = vs.filter((v) => v.base === "unverified" || v.range === "unverified").length; return vs.length ? (bad ? String(bad) : unv ? "?" : "✓") : ""; }));
    return TK.viz.heat(cl, ps, vals, txt, { lw: 120, cw: Math.max(64, Math.min(110, 640 / ps.length)) });
  }

  function render(res, el) {
    const nVals = res.vals.length;
    el.append(TK.ui.tiles([
      { k: "Values checked", v: TK.fmt(nVals), d: `${TK.fmt(TK.uniq(res.vals.map((v) => v.c)).length)} cells · ${res.params.length} settings`, state: "info" },
      { k: "Cells to correct", v: String(res.cellsToFix.length), d: res.G.slice(0, 2).map((g) => `${g.vs.length} × ${g.param}`).join(" · ") || "everything matches", state: res.cellsToFix.length ? "bad" : "good" },
      { k: "Out of documented range", v: String(res.nOut), d: res.ref.rows.length ? "against the reference of each node's release" : "no reference loaded", state: res.nOut ? "bad" : "good" },
      { k: "Unverified", v: TK.fmt(res.nUnv), d: res.noRef.length ? `no reference for ${res.noRef.join(", ")}` : "every value had a reference", state: res.nUnv ? "warn" : "good" },
    ]));
    const worst = res.clusters.slice().sort((a, b) => res.dev.filter((v) => v.c.ty.cluster === b).length - res.dev.filter((v) => v.c.ty.cluster === a).length)[0];
    if (worst) { const ds = diffSvg(res, worst); el.appendChild(cardT(`Golden baseline against live · ${worst}`, ds, { svg: ds, png: `Baseline_vs_Live_${worst}`, src: "values decoded with the reference unit and scale for each node's release" })); }
    el.appendChild(cardT("Findings", TK.ui.findings(res.G.slice(0, 8).map((g) => ({ t: `${g.vs.length} cell${g.vs.length === 1 ? "" : "s"} in ${g.cluster}: ${g.param} ${g.live}${g.out ? ", outside the documented range" : ""}`, x: `${g.off ? `Golden ${g.gold}. ` : ""}${g.out ? `Documented: ${g.range} (${g.vs[0].ref.src}). ` : ""}Cells: ${g.vs.slice(0, 8).map((v) => v.c.name).join(", ")}${g.vs.length > 8 ? "…" : ""}.`, ref: `Release ${TK.uniq(g.vs.map((v) => v.c.release)).join(", ")} · object ${g.vs[0].ob.cls}`, tone: g.out ? "red" : "amber" })).concat(res.noRef.length ? [{ t: `${TK.uniq(res.vals.filter((v) => v.range === "unverified").map((v) => v.c)).length} cells unverified: no reference for ${res.noRef.join(", ")}`, x: "Their values were not range-checked and not compared in engineering units: add the parameter reference for that release.", tone: "teal" }] : [])), { src: `${res.G.length} group(s) of deviations` }));
    const rs = rulerSvg(res); el.appendChild(cardT("Every setting against its range and golden value", rs, { svg: rs, png: "Settings_Range_Golden" }));
    if (res.gold.length) { const hs = heatSvg(res); el.appendChild(cardT("Cells off baseline, per cluster and setting", hs, { svg: hs, png: "Deviation_Heat", src: "number: cells to correct · ✓ all on baseline · ? some values unverified" })); }
    el.appendChild(cardT("Every deviation", TK.ui.table(["Cell", "Cluster", "Type", "Release", "Object", "Setting", "Golden", "Live", "Raw", "Documented", "Check"], res.dev.map((v) => [v.c.name, v.c.ty.cluster, v.c.ty.type, v.c.release, v.ob.cls, v.param, v.goldShow || "–", show(v.dec !== undefined ? v.dec : v.raw, v.unit), String(v.raw), v.rangeTxt || "–", v.range === "out" ? TK.ui.pill("out of range", "red") : TK.ui.pill("off baseline", "amber")]), { max: 16 })));
    const unv = res.vals.filter((v) => v.range === "unverified" || v.base === "unverified");
    if (unv.length) el.appendChild(cardT("Unverified values, waiting for a reference", TK.ui.table(["Cell", "Release", "Setting", "Raw value", "Why"], unv.map((v) => [v.c.name, v.c.release, v.param, String(v.raw), v.why || "no reference"]), { max: 10 }), { note: "These values were not judged. Add the parameter reference for the release and run again." }));
  }

  /* ---------- deliverables ---------- */
  const devRow = (v) => [v.c.name, v.c.site, v.c.ty.cluster, v.c.ty.type, v.c.release, v.ob.obj, v.ob.cls, v.param, v.goldShow || "", show(v.dec !== undefined ? v.dec : v.raw, v.unit), String(v.raw), v.unit || "", v.rangeTxt || "", v.range, v.base, Number.isFinite(v.gap) ? Math.round(v.gap * 1000) / 1000 : "", v.ref ? v.ref.src : ""];
  const devHead = ["Cell", "Site", "Cluster", "Cell type", "Release", "Object", "Class", "Setting", "Golden", "Live", "Raw", "Unit", "Documented range", "Range check", "Baseline check", "Gap", "Reference"];
  function xlsx(res) {
    return xlsxT([
      { name: "Deviations", headers: devHead, rows: res.dev.map(devRow), flagCol: 13 },
      { name: "By cluster", headers: ["Cluster", "Setting", "Golden", "Live", "Cells", "Out of range"], rows: res.G.map((g) => [g.cluster, g.param, g.gold, g.live, g.vs.length, g.out ? "yes" : ""]) },
      { name: "Unverified", headers: ["Cell", "Release", "Object", "Setting", "Raw", "Why"], rows: res.vals.filter((v) => v.range === "unverified" || v.base === "unverified").map((v) => [v.c.name, v.c.release, v.ob.obj, v.param, String(v.raw), v.why || "no reference"]) },
      { name: "All values checked", headers: devHead, rows: res.vals.map(devRow) },
      { name: "Reference used", headers: ["Class", "Parameter", "Release", "Min (raw)", "Max (raw)", "Allowed (raw)", "Scale", "Unit", "Default", "Source"], rows: res.ref.rows.map((r) => [r.cls, r.param, r.release, Number.isFinite(r.min) ? r.min : "", Number.isFinite(r.max) ? r.max : "", r.list ? r.list.join(";") : "", r.scale, r.unit, r.def || "", r.src]) },
      { name: "Baseline used", headers: ["Cell type", "Cluster", "Class", "Parameter", "Golden", "Unit", "Tolerance"], rows: res.gold.map((g) => [g.type || "*", g.cluster || "*", g.cls, g.param, g.value, g.unit, g.tol]) },
    ], { title: "Parameter deviations" });
  }
  async function pdf(res) {
    const blocks = [{ tiles: [{ k: "Values checked", v: TK.fmt(res.vals.length) }, { k: "Cells to correct", v: String(res.cellsToFix.length) }, { k: "Out of range", v: String(res.nOut) }, { k: "Unverified", v: TK.fmt(res.nUnv) }] }];
    blocks.push({ p: `Configuration: ${res.L.map((e) => `${e.name} (${e.vendor}, release ${e.release})`).join("; ")}. Reference: ${TK.uniq(res.ref.rows.map((r) => r.file + " · " + r.release)).join("; ") || "none"}. Baseline: ${TK.uniq(res.gold.map((g) => g.file)).join(", ") || "none"}.` });
    const ranked = res.clusters.map((c) => ({ c, n: TK.uniq(res.dev.filter((v) => v.c.ty.cluster === c).map((v) => v.c)).length })).sort((a, b) => b.n - a.n);
    blocks.push({ h: "Clusters ranked by cells to correct" }, { table: { headers: ["Cluster", "Cells to correct", "Settings off", "Cells"], rows: ranked.map((x) => [x.c, String(x.n), TK.uniq(res.dev.filter((v) => v.c.ty.cluster === x.c).map((v) => v.param)).join(", ") || "none", String(res.V.cells.filter((c) => c.ty.cluster === x.c).length)]) } });
    if (res.gold.length) blocks.push({ svg: heatSvg(res), caption: "Cells off baseline per cluster and setting" });
    ranked.filter((x) => x.n).forEach((x) => { blocks.push({ h: x.c, level: 2 }, { svg: diffSvg(res, x.c), caption: `Golden against live, ${x.c}` }); res.G.filter((g) => g.cluster === x.c).forEach((g) => blocks.push({ kv: [["Setting", `${g.param} (${g.vs[0].ob.cls})`], ["Cells", `${g.vs.length}: ${g.vs.slice(0, 12).map((v) => v.c.name).join(", ")}${g.vs.length > 12 ? "…" : ""}`], ["Golden", g.gold], ["Live", g.live], ["Documented", g.range ? `${g.range} (${g.vs[0].ref ? g.vs[0].ref.src : ""})` : "–"], ["Check", g.out ? "outside the documented range" : "off baseline"]] })); });
    blocks.push({ svg: rulerSvg(res), caption: "Every setting against its range and golden value" });
    if (res.nUnv) blocks.push({ h: "Unverified" }, { p: `${TK.fmt(res.nUnv)} value(s) could not be verified${res.noRef.length ? `: no reference for ${res.noRef.join(", ")}` : ""}. They were not assumed correct; add the reference and run again.` });
    if (res.held.length) blocks.push({ h: "Held back from the correction file" }, { table: { headers: ["Cell", "Setting", "Live", "Why"], rows: res.held.slice(0, 40).map((h) => [h.v.c.name, h.v.param, String(h.v.raw), h.why]) } });
    return docT({ title: "Cluster summary", subtitle: `${res.cellsToFix.length} cells to correct · ${TK.fmt(res.vals.length)} values checked`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }
  function corrCsv(res) {
    if (!res.corr.length) throw new Error("No correction to write: every checked value is on baseline, or the deviations need a decision (see the held-back list).");
    return csvT(["cell", "object", "class", "setting", "current_value", "new_value", "new_value_engineering", "release", "reason"], res.corr.map((x) => [x.v.c.name, x.v.ob.obj, x.v.ob.cls, x.v.param, x.v.raw, x.raw, x.show, x.v.c.release, x.v.range === "out" ? `outside documented range (${x.v.rangeTxt}); golden ${x.v.goldShow}` : `off baseline: golden ${x.v.goldShow}, live ${show(x.v.dec, x.v.unit)}`]));
  }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "CF-02", name: "Parameter Audit", cat: "Configuration & Parameters", kit: "RAN · RF · Core Toolkit", value: "Checks every cell setting twice: against the range that the vendor documents for the node's release, and against your own golden value for that type of cell. It lists the cells to correct with the value to put back.",
    intro: "Load the live configuration, then a table of documented ranges, your golden baseline, or both. Values are first turned into real units with the documented step, so a margin stored as 6 half-decibel steps is compared as 3 dB.",
    seeHint: "Deviations by cluster and setting, each with its golden value, its documented range and the cells involved",
    inputs: [
      { id: "cm", name: "Live configuration", get: "OSS bulk CM export · ENM · U2020/MAE · NetAct · UME", fmt: "XML or CSV with all cells and the objects under them", accept: ".xml,.csv,.txt,.zip,.xlsx" },
      { id: "ref", name: "Parameter reference per release", get: "your vendor's documentation for that release", fmt: "CSV or Excel: parameter, release, min, max or allowed values, scale, unit, source", accept: ".csv,.xlsx,.xml,.txt", optional: true },
      { id: "gold", name: "Golden baseline", get: "Your optimisation team", fmt: "Excel or CSV: cell type, setting, golden value, unit", accept: ".xlsx,.csv,.txt", optional: true },
      { id: "types", name: "Cell types and layers", get: "Planning database or your optimisation team", fmt: "CSV: cell, cell type, layer, cluster. Without it the type is taken from the band.", accept: ".csv,.xlsx,.txt", optional: true },
    ],
    steps: ["Integrity check", "Release identified", "Units decoded", "Range check", "Baseline check", "Deviations listed"],
    miss: "A value with no reference for the release of its node is marked unverified. It is not counted as correct and no correction is written for it.",
    sample, run: runTidy, render: renderTidy,
    who: "For radio optimisation and configuration teams that keep a golden baseline.",
    limits: ["It judges a value only against the ranges and golden values you load. It holds no vendor's parameter list of its own.", "A value inside its range and equal to the baseline can still be wrong for one special cell. Give that cell its own type or cluster in the baseline.", "The golden value must land on a whole step of the documented scale, otherwise the correction is held back and the reason is given."],
    sources: [["3GPP TS 36.331", "https://www.3gpp.org/dynareport/36331.htm", "the ranges and steps used in the sample reference: hysteresis, A3 offset, time to trigger, T310, N310 and cell selection"], "The ranges for your own network come from the reference table you load."],
    facts: (r) => { const g = r.G.slice().sort((a, b) => b.vs.length - a.vs.length)[0]; return { values: r.vals.length, cells: TK.uniq(r.vals.map((v) => v.c)).length, out_of_range: r.nOut, off_baseline: r.nOff, unverified: r.nUnv, cells_to_correct: r.cellsToFix.length, largest_group: g ? `${g.cluster} ${g.param} ${g.vs.length}` : "none", settings_off: TK.uniq(r.dev.map((v) => v.param)).sort().join(", "), corrections_ready: r.corr.length, cells_out_of_t310_list: TK.uniq(r.dev.filter((v) => v.param === "t310").map((v) => v.c.name)).sort().join(", ") }; },
    verdict: (r) => { const n = r.cellsToFix.length, cells = TK.uniq(r.vals.map((v) => v.c)).length, un = r.nUnv ? ` ${TK.fmt(r.nUnv)} value${r.nUnv === 1 ? " stays" : "s stay"} unverified${r.noRef.length ? ` because no reference was loaded for ${r.noRef.join(", ")}` : ""}.` : ""; if (!n) return `${TK.fmt(r.vals.length)} values on ${TK.fmt(cells)} cells were checked and none is wrong.${un}`; const g = r.G[0]; return `<b>${n} of ${TK.fmt(cells)} cells</b> need a correction. The largest group is ${g.vs.length} cell${g.vs.length === 1 ? "" : "s"} in ${g.cluster} with ${g.param} at <b>${g.live}</b>${g.gold !== "–" ? ` where the baseline says ${g.gold}` : ""}.${r.nOut ? ` ${TK.fmt(r.nOut)} value${r.nOut === 1 ? " is" : "s are"} outside the documented range.` : " No value is outside its documented range."}${un}`; },
    deliver: [
      { name: "Parameter_Deviations", fmt: ["xlsx"], desc: "Each wrong value with its cell, golden value, live value, documented range and source, and a tab with every value that was checked.", make: async (res) => xlsx(res) },
      { name: "Cluster_Summary", fmt: ["pdf"], desc: "Clusters in order of cells to correct, with the settings behind them, for the optimisation meeting.", make: async (res) => pdf(res) },
      { name: "Corrections_For_CF05", fmt: ["csv"], desc: "One line for each correction, in the columns that the Change Script tool (CF-05) reads.", make: async (res) => corrCsv(res) },
    ],
    money: { terms: [{ id: "a", label: "Cells corrected", auto: (res) => res.cellsToFix.length }, { id: "b", label: "Traffic lost per cell" }, { id: "c", label: "Revenue per unit of traffic" }, { id: "d", label: "Audit days saved" }, { id: "e", label: "Daily engineering cost" }], ops: ["×", "×", "+", "×"], expr: "a*b*c+d*e", result: "Value recovered", note: "Traffic per cell and revenue come from your own data. The audit fills in the number of cells to correct." },
    tech: [
      "After a swap or a software upgrade, to find the cells that kept a default or an old trial value.",
      "Before an optimisation round, so that tuning starts from a network that follows its own baseline.",
      "When a baseline is agreed with a managed-services partner and has to be proved each month.",
    ],
  });
})();
