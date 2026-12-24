/* A small XML reader for places without a browser (the command-line check of this tool). In a browser the built-in one is used. */
if (typeof DOMParser === "undefined") globalThis.DOMParser = class {
  parseFromString(text) {
    const un = (t) => t.replace(/&(lt|gt|quot|apos|amp);/g, (m, k) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[k]);
    class El {
      constructor(n) { this.tagName = n; this.localName = n.split(":").pop(); this.children = []; this.attributes = []; this.txt = ""; }
      get textContent() { return this.txt + this.children.map((c) => c.textContent).join(""); }
      hasAttribute(n) { return this.attributes.some((a) => a.name === n); }
      getAttribute(n) { const a = this.attributes.find((x) => x.name === n); return a ? a.value : null; }
      getElementsByTagName(n) { const o = []; const go = (e) => e.children.forEach((c) => { if (n === "*" || c.tagName === n) o.push(c); go(c); }); go(this); return o; }
      getElementsByTagNameNS(u, n) { return this.getElementsByTagName("*").filter((e) => n === "*" || e.localName === n); }
    }
    const doc = new El("#document"), st = [doc], re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<(\/?)([\w:.\-]+)((?:\s+[\w:.\-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g; let m, bad = false;
    while ((m = re.exec(text))) {
      const top = st[st.length - 1];
      if (m[6] !== undefined) top.txt += un(m[6]); else if (m[1] !== undefined) top.txt += m[1];
      else if (m[3] && m[2]) { if (top.tagName !== m[3]) bad = true; else st.pop(); }
      else if (m[3]) { const e = new El(m[3]); for (const a of m[4].matchAll(/([\w:.\-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) e.attributes.push({ name: a[1], value: un(a[2] !== undefined ? a[2] : a[3]) }); top.children.push(e); if (!m[5]) st.push(e); }
    }
    if (bad || st.length > 1) doc.children.push(new El("parsererror")); doc.documentElement = doc.children[0]; return doc;
  }
};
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
/* CF-01 Config Workbook */
(function () {
  const TONE = { fix: "red", check: "amber", info: "teal" };
  const SEVTXT = { fix: "fix", check: "check", info: "note" };
  const ORDER = ["held", "code_site", "code_nbr", "band", "gid", "ext", "orphan", "plan", "inv", "ext_unverified", "release"];
  const VCOL = ["var(--navy)", "var(--purple)", "var(--teal)", "var(--blue)", "var(--amber)", "var(--green)"];
  const codeWord = (t) => (t === "UMTS" ? "PSC" : t === "GSM" ? "BSIC" : "PCI");
  const chWord = (t) => (t === "NR" ? "NR-ARFCN" : t === "UMTS" ? "UARFCN" : t === "GSM" ? "ARFCN" : "EARFCN");
  const bandTxt = (c) => (Number.isFinite(c.band) ? TK.cfx.bandLabel(c.band, c.tech) + (c.bandSrc === "from carrier" ? " (from carrier)" : "") : c.bandsCalc && c.bandsCalc.length > 1 ? c.bandsCalc.map((b) => TK.cfx.bandLabel(b, c.tech)).join("/") : "–");
  const cellCheck = (c) => (c.flags.some((f) => f.sev === "fix") ? "fix" : c.flags.some((f) => f.sev === "check") ? "check" : "ok");
  const pillOf = (s) => TK.ui.pill(s, s === "fix" ? "red" : s === "check" ? "amber" : s === "ok" ? "green" : "teal");
  const cv = (v) => (typeof v === "string" && /^-?(0|[1-9]\d{0,13})(\.\d*[1-9])?$/.test(v) ? Number(v) : v === undefined || v === null ? "" : v);   // numbers stay numbers; "001" and "1.50" stay text, exactly as exported
  const mostCommon = (xs) => { const c = {}; xs.forEach((x) => (c[x] = (c[x] || 0) + 1)); return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || ""; };
  const SHORT = { code_site: "same code twice", code_nbr: "neighbours share a code", band: "carrier not in band", ext: "out-of-date definition", orphan: "missing neighbour", gid: "duplicate identity", inv: "not in inventory", plan: "plan differs" };

  /* ---------- sample: three vendors' exports, a legacy export without a release, plan, inventory, last week's load; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(1101), P = TK.geo.proj(-1.946, 30.058), r6 = (v) => Math.round(v * 1e6) / 1e6;
    const S = [];
    const put = (num, x, y, area, vendor) => { const xm = x * 1000 + rnd.norm(0, 90), ym = y * 1000 + rnd.norm(0, 90); const ll = P.ll(xm, ym); S.push({ id: "S" + num, num, x: xm / 1000, y: ym / 1000, lat: r6(ll[0]), lon: r6(ll[1]), area, vendor, rot: ((num * 47) % 60) - 30 }); };
    for (let k = 0; k < 40; k++) put(101 + k, -3.15 + 0.9 * (k % 8), -1.8 + 0.9 * Math.floor(k / 8), "core", "A");
    let n2 = 0; for (let i = 1; i < 8; i++) for (let j = 0; j < 7; j++) { const x = -8.4 + 2.2 * i, y = -6 + 2 * j; if (Math.abs(x) < 3.6 && Math.abs(y) < 2.2) continue; put(201 + n2++, x, y, "sub", "A"); }
    for (let k = 0; k < 30; k++) put(301 + k, -2.45 + 1.1 * (k % 6), -1.95 + 1.1 * Math.floor(k / 6), "nr", "B");
    for (let k = 0; k < 40; k++) put(401 + k, 9.4 + 2.6 * Math.floor(k / 8), -7 + 1.75 * (k % 8), "rural", "C");
    const site = (n) => S.find((s) => s.num === n);
    const C = [];
    for (const s of S) {
      const xx = s.num % 100;
      for (let k = 0; k < 3; k++) {
        const b = { site: s, k, az: (k * 120 + s.rot + 360) % 360, name: (s.area === "nr" ? "N" : "L") + s.num + (k + 1) };
        if (s.area === "core") C.push(Object.assign(b, { tech: "LTE", band: 3, ch: 1300, code: 181 + 3 * xx + k, tac: 110, tilt: 4 + (rnd() < 0.3 ? 1 : 0), power: 43 }));
        else if (s.area === "sub") C.push(Object.assign(b, { tech: "LTE", band: 20, ch: 6300, code: 27 + 3 * xx + k, tac: s.x < 0 ? 120 : 121, tilt: 2 + (rnd() < 0.4 ? 1 : 0), power: 46 }));
        else if (s.area === "rural") C.push(Object.assign(b, { tech: "LTE", band: 20, ch: 6300, code: 150 + 3 * xx + k, tac: s.y < 0 ? 140 : 141 }));
        else C.push(Object.assign(b, { tech: "NR", band: 78, ch: 632628, code: 372 + 3 * xx + k, tac: 210 }));
      }
    }
    const cell = (n) => C.find((c) => c.name === n);
    [["L1101", 4], ["L1102", 4], ["L1103", 6], ["L2201", 2], ["L2202", 2]].forEach(([n, t]) => (cell(n).tilt = t));
    // neighbour lists: same carrier, in front of the sector, nearest first; sister sectors always; a few layer changes on vendor A
    const dist = (a, b) => Math.hypot(a.site.x - b.site.x, a.site.y - b.site.y);
    const brg = (a, b) => ((Math.atan2(b.site.x - a.site.x, b.site.y - a.site.y) * 180) / Math.PI + 360) % 360;
    const angd = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
    const NB = new Map(), spare = new Map();
    for (const c of C) {
      const same = C.filter((t) => t !== c && t.tech === c.tech && t.ch === c.ch);
      const far = c.site.area === "core" ? 2.0 : c.site.area === "nr" ? 2.4 : 5.6, N = c.site.area === "core" ? 10 : c.site.area === "nr" ? 9 : 8;
      const cand = same.filter((t) => t.site !== c.site && dist(c, t) <= far).map((t) => ({ t, s: dist(c, t) * (1 + 0.7 * (1 - Math.cos((angd(c.az, brg(c, t)) * Math.PI) / 180))) })).sort((a, b) => a.s - b.s || (a.t.name < b.t.name ? -1 : 1));
      const list = same.filter((t) => t.site === c.site).concat(cand.slice(0, N).map((x) => x.t));
      if (c.site.vendor === "A") list.push(...C.filter((t) => t.site.vendor === "A" && t.ch !== c.ch && dist(c, t) <= 2.6).sort((a, b) => dist(c, a) - dist(c, b)).slice(0, 2));
      NB.set(c.name, list); spare.set(c.name, cand[N] ? cand[N].t : null);
    }
    // two cells listing both L1112 and L1141 (they will share a PCI after this week's change)
    const s114 = site(114); const dd = (c) => Math.hypot(c.site.x - s114.x, c.site.y - s114.y);
    let both = C.filter((c) => c.site.area === "core" && c.site.num !== 111 && c.site.num !== 114 && NB.get(c.name).some((t) => t.name === "L1112") && dd(c) <= 2.2).sort((a, b) => dd(a) - dd(b)).slice(0, 3);
    if (!both.length) both = [cell("L1123")];
    both.forEach((c) => { const L = NB.get(c.name); ["L1112", "L1141"].forEach((n) => { if (!L.some((t) => t.name === n)) L.push(cell(n)); }); });
    // border cells most used across the vendor boundary
    const incoming = (pred) => { const m = new Map(); for (const c of C) if (pred(c)) for (const t of NB.get(c.name)) m.set(t, (m.get(t) || 0) + 1); return m; };
    const fromC = incoming((c) => c.site.vendor === "C"), fromA = incoming((c) => c.site.vendor === "A");
    const top = (m, v) => Array.from(m.keys()).filter((t) => t.site.vendor === v && t.site.num !== 240).sort((a, b) => m.get(b) - m.get(a) || (a.name < b.name ? -1 : 1))[0];
    const Xc = top(fromC, "A"), Yc = top(fromA, "C");
    // last week's values, then this week's changes
    C.forEach((c) => (c.prev = { code: c.code, ch: c.ch, tilt: c.tilt }));
    cell("L1103").code = 211; cell("L1112").code = 223; cell("L2202").ch = 1850;   // PCI re-plan batch and a typed carrier
    Xc.code = 150;                                                                   // vendor A re-planned a border cell; vendor C's definition was not updated
    Yc.oldCode = Yc.code; Yc.code = 151; Yc.prev.code = 151;                        // vendor C re-planned earlier; vendor A still holds the old code
    const tuned = C.filter((c) => c.site.vendor === "A" && c.site.num !== 240 && !["L1101", "L1102", "L1103", "L2201", "L2202"].includes(c.name));
    for (let i = 0; i < 12; i++) { const c = tuned[Math.floor(rnd() * tuned.length)]; c.prev.tilt = Math.max(0, c.tilt + (rnd() < 0.5 ? -1 : 1)); }
    // vendor A: CSV, one line per parameter, release in the header
    const buildA = (cur) => {
      const rows = [], alive = (t) => cur || !t.site || t.site.num !== 240;
      for (const s of S.filter((x) => x.vendor === "A" && (cur || x.num !== 240))) {
        const ne = `NE=S${s.num}`, old = [236, 239].concat(cur ? [] : [231, 233]).includes(s.num);
        rows.push([ne, "site", "enb_id", 10000 + s.num], [ne, "site", "sw_release", old ? "A-23.2" : "A-23.4"]);
        for (const c of C.filter((x) => x.site === s)) {
          const v = cur ? c : c.prev, dn = `${ne},CELL=${c.name}`;
          rows.push([dn, "cell", "cell_id", c.k + 1], [dn, "cell", "band", c.band], [dn, "cell", "earfcn_dl", v.ch], [dn, "cell", "pci", v.code], [dn, "cell", "tac", c.tac], [dn, "cell", "elec_tilt_deg", v.tilt], [dn, "cell", "max_tx_power_dbm", c.power], [dn, "cell", "admin_state", "UNLOCKED"]);
          let L = NB.get(c.name).filter(alive);
          if (!cur && c.name === "L1151" && spare.get("L1151")) L = L.concat([spare.get("L1151")]);
          if (c.name === "L2152") L = L.concat([{ name: "L2299" }]);
          if (c.name === "L2071") L = L.concat([{ name: "L5011" }]);
          for (const t of L) { const q = `${dn},NBR=${t.name}`; rows.push([q, "neighbour", "target_cell", t.name], [q, "neighbour", "ho_allowed", "true"]); }
        }
      }
      const ext = TK.uniq(C.filter((c) => c.site.vendor === "A" && (cur || c.site.num !== 240)).flatMap((c) => NB.get(c.name)).filter((t) => t.site.vendor === "C").map((t) => t.name)).sort().map(cell);
      for (const t of ext) { const q = `OSS=A,EXTCELL=${t.name}`; rows.push([q, "external_cell", "enb_id", 20000 + t.site.num], [q, "external_cell", "cell_id", t.k + 1], [q, "external_cell", "pci", t === Yc ? Yc.oldCode : t.code], [q, "external_cell", "earfcn_dl", t.ch], [q, "external_cell", "tac", t.tac]); }
      const q5 = "OSS=A,EXTCELL=L5011"; rows.push([q5, "external_cell", "enb_id", 50501], [q5, "external_cell", "cell_id", 1], [q5, "external_cell", "pci", 33], [q5, "external_cell", "earfcn_dl", 6300], [q5, "external_cell", "tac", 150]);
      return `# vendor: Sample vendor A; release: A-23.4; exported: ${cur ? "2026-10-11" : "2026-10-04"}T02:00:00+02:00; export: bulk configuration - all managed objects (illustrative)\r\n` + csvT(["object", "class", "parameter", "value"], rows);
    };
    const head = (v, nrm) => `<?xml version="1.0" encoding="UTF-8"?>\n<!-- Illustrative sample export: Sample vendor ${v}, 3GPP bulk CM file format (TS 32.615), ${nrm} -->\n`;
    // vendor C: 3GPP bulk CM XML, E-UTRAN NRM names, external definitions for the border
    const buildC = () => {
      const dnC = (t) => `SubNetwork=SampleC,MeContext=S${t.site.num},ManagedElement=1,ENBFunction=1,EUtranCellFDD=${t.name}`;
      const dnX = (t) => `SubNetwork=SampleC,ExternalENBFunction=S${t.site.num},ExternalEUtranCellFDD=${t.name}`;
      let x = head("C", "E-UTRAN NRM names (TS 32.762)") + `<bulkCmConfigDataFile xmlns="http://www.3gpp.org/ftp/specs/archive/32_series/32.615#configData" xmlns:xn="http://www.3gpp.org/ftp/specs/archive/32_series/32.625#genericNrm" xmlns:en="http://www.3gpp.org/ftp/specs/archive/32_series/32.765#eutranNrm">\n<fileHeader fileFormatVersion="32.615 V9.2" vendorName="Sample vendor C"/>\n<configData dnPrefix="SampleC">\n<xn:SubNetwork id="SampleC">\n`;
      const ext = new Map();
      for (const s of S.filter((q) => q.vendor === "C")) {
        x += `<xn:MeContext id="S${s.num}"><xn:ManagedElement id="1"><xn:attributes><xn:swVersion>C-22.1</xn:swVersion></xn:attributes>\n<en:ENBFunction id="1"><en:attributes><en:eNBId>${20000 + s.num}</en:eNBId></en:attributes>\n`;
        for (const c of C.filter((q) => q.site === s)) {
          x += `<en:EUtranCellFDD id="${c.name}"><en:attributes><en:cellLocalId>${c.k + 1}</en:cellLocalId><en:pci>${c.code}</en:pci><en:tac>${c.tac}</en:tac><en:earfcnDl>${c.ch}</en:earfcnDl><en:earfcnUl>${c.ch + 18000}</en:earfcnUl><en:administrativeState>UNLOCKED</en:administrativeState></en:attributes>\n`;
          for (const t of NB.get(c.name)) { const isA = t.site.vendor === "A"; if (isA) ext.set(t.name, t); x += `<en:EUtranRelation id="${t.name}"><en:attributes><en:adjacentCell>${isA ? dnX(t) : dnC(t)}</en:adjacentCell><en:isHOAllowed>true</en:isHOAllowed></en:attributes></en:EUtranRelation>\n`; }
          if (c.name === "L4331") x += `<en:EUtranRelation id="L4411"><en:attributes><en:adjacentCell>SubNetwork=SampleC,MeContext=S441,ManagedElement=1,ENBFunction=1,EUtranCellFDD=L4411</en:adjacentCell><en:isHOAllowed>true</en:isHOAllowed></en:attributes></en:EUtranRelation>\n`;
          x += `</en:EUtranCellFDD>\n`;
        }
        x += `</en:ENBFunction></xn:ManagedElement></xn:MeContext>\n`;
      }
      const bySite = new Map(); ext.forEach((t) => { if (!bySite.has(t.site.num)) bySite.set(t.site.num, []); bySite.get(t.site.num).push(t); });
      for (const [num, ts] of Array.from(bySite.entries()).sort((a, b) => a[0] - b[0])) {
        x += `<en:ExternalENBFunction id="S${num}"><en:attributes><en:eNBId>${10000 + num}</en:eNBId></en:attributes>\n`;
        ts.sort((a, b) => (a.name < b.name ? -1 : 1)).forEach((t) => (x += `<en:ExternalEUtranCellFDD id="${t.name}"><en:attributes><en:cellLocalId>${t.k + 1}</en:cellLocalId><en:pci>${t === Xc ? Xc.prev.code : t.code}</en:pci><en:tac>${t.tac}</en:tac><en:earfcnDl>${t.ch}</en:earfcnDl></en:attributes></en:ExternalEUtranCellFDD>\n`));
        x += `</en:ExternalENBFunction>\n`;
      }
      return x + `</xn:SubNetwork>\n</configData>\n<fileFooter dateTime="2026-10-11T01:30:00+02:00"/>\n</bulkCmConfigDataFile>\n`;
    };
    // vendor B: 3GPP bulk CM XML, NR NRM names
    const buildB = () => {
      const dnB = (t) => `SubNetwork=SampleB,MeContext=S${t.site.num},ManagedElement=1,GNBCUCPFunction=1,NRCellCU=${t.name}`;
      let x = head("B", "NR NRM names (TS 28.541)") + `<bulkCmConfigDataFile xmlns="http://www.3gpp.org/ftp/specs/archive/32_series/32.615#configData" xmlns:xn="http://www.3gpp.org/ftp/specs/archive/32_series/32.625#genericNrm" xmlns:nn="http://www.3gpp.org/ftp/specs/archive/28_series/28.541#nrNrm">\n<fileHeader fileFormatVersion="32.615 V9.2" vendorName="Sample vendor B"/>\n<configData dnPrefix="SampleB">\n<xn:SubNetwork id="SampleB">\n`;
      for (const s of S.filter((q) => q.vendor === "B")) {
        const cs = C.filter((q) => q.site === s);
        x += `<xn:MeContext id="S${s.num}"><xn:ManagedElement id="1"><xn:attributes><xn:swVersion>B-24.0</xn:swVersion></xn:attributes>\n<nn:GNBDUFunction id="1"><nn:attributes><nn:gNBId>${30000 + s.num}</nn:gNBId><nn:gNBIdLength>24</nn:gNBIdLength><nn:gNBDUId>1</nn:gNBDUId></nn:attributes>\n`;
        cs.forEach((c) => (x += `<nn:NRCellDU id="${c.name}"><nn:attributes><nn:cellLocalId>${c.k + 1}</nn:cellLocalId><nn:nRPCI>${c.code}</nn:nRPCI><nn:nRTAC>${c.tac}</nn:nRTAC><nn:arfcnDL>${c.ch}</nn:arfcnDL><nn:bSChannelBwDL>100</nn:bSChannelBwDL><nn:administrativeState>UNLOCKED</nn:administrativeState></nn:attributes></nn:NRCellDU>\n`));
        x += `</nn:GNBDUFunction>\n<nn:GNBCUCPFunction id="1"><nn:attributes><nn:gNBId>${30000 + s.num}</nn:gNBId><nn:gNBIdLength>24</nn:gNBIdLength></nn:attributes>\n`;
        cs.forEach((c) => { x += `<nn:NRCellCU id="${c.name}"><nn:attributes><nn:cellLocalId>${c.k + 1}</nn:cellLocalId></nn:attributes>\n`; NB.get(c.name).forEach((t) => (x += `<nn:NRCellRelation id="${t.name}"><nn:attributes><nn:adjacentNRCellRef>${dnB(t)}</nn:adjacentNRCellRef><nn:isHOAllowed>true</nn:isHOAllowed></nn:attributes></nn:NRCellRelation>\n`)); x += `</nn:NRCellCU>\n`; });
        x += `</nn:GNBCUCPFunction></xn:ManagedElement></xn:MeContext>\n`;
      }
      return x + `</xn:SubNetwork>\n</configData>\n<fileFooter dateTime="2026-10-11T01:45:00+02:00"/>\n</bulkCmConfigDataFile>\n`;
    };
    // a legacy export that states no release: it is held until the release is confirmed
    const umts = csvT(["cell", "site", "uarfcn_dl", "psc", "lac", "band"], S.filter((s) => s.area === "core").flatMap((s) => [0, 1, 2].map((k) => [`U${s.num}${k + 1}`, s.id, 10713, (3 * (s.num % 100) + k) % 512, 1100, 1])));
    // planning database: not updated after this week's changes; one site planned but not built
    const ll241 = P.ll(-8400, 0), ll441 = P.ll(22400, -7000);
    const plan = C.map((c) => { const v = c.site.vendor === "A" ? c.prev : c; return [c.site.id, c.name, c.tech, c.band, v.ch, c === Yc ? Yc.oldCode : v.code, Math.round(c.az), c.tilt !== undefined ? c.prev.tilt : c.tech === "NR" ? 6 : 3, c.site.lat, c.site.lon]; });
    [0, 1, 2].forEach((k) => plan.push(["S241", `L241${k + 1}`, "LTE", 20, 6300, 27 + k, k * 120, 2, r6(ll241[0]), r6(ll241[1])]));
    // inventory: the new site is not in it yet; a dismantled site still is
    const area = (s) => (s.area === "core" || s.area === "nr" ? "Central" : s.area === "sub" ? (s.x < 0 ? "West" : "East") : "Rural");
    const inv = S.filter((s) => s.num !== 240).map((s) => [s.id, `Sample site ${s.num}`, `Plot ${s.num}, ${area(s)} district (illustrative)`, s.lat, s.lon, s.area === "nr" ? "Outdoor cabinet, 3 active antenna units" : "Outdoor cabinet, 3 radio units", s.area === "rural" ? "Grid + generator" : "Grid + batteries"]);
    inv.push(["S441", "Sample site 441", "Plot 441, Rural district (illustrative)", r6(ll441[0]), r6(ll441[1]), "Outdoor cabinet, 3 radio units", "Grid + generator"]);
    return {
      cm: [{ name: "bulk_cm_vendorA_2026-10-11.csv", data: buildA(true) }, { name: "bulk_cm_vendorB_nr_2026-10-11.xml", data: buildB() }, { name: "bulk_cm_vendorC_2026-10-11.xml", data: buildC() }, { name: "umts_cells_export.csv", data: umts }],
      plan: [{ name: "planning_db_export.csv", data: csvT(["site", "cell", "technology", "band", "dl_channel", "code", "azimuth", "tilt", "lat", "lon"], plan) }],
      inv: [{ name: "site_inventory.csv", data: csvT(["site_id", "site_name", "address", "lat", "lon", "equipment", "power"], inv) }],
      prev: [{ name: "bulk_cm_vendorA_2026-10-04.csv", data: buildA(false) }],
    };
  }

  /* ---------- plan and inventory ---------- */
  async function readPlan(ctx, files) {
    if (!(files || []).length) return null; const rows = [];
    for (const f of files) {
      let tb; try { tb = await TK.cfx.tableOf(f); } catch (e) { ctx.log(e.message, "e"); continue; }
      const ix = { cell: tb.idx([/^(cell|cell[ _]?(name|id)|cellname|sector[ _]?name)$/i, /cell/i]), site: tb.idx([/^(site|site[ _]?(id|name)|node|enodeb|gnodeb)$/i]), tech: tb.idx([/^(tech|technology|rat|system)$/i]), band: tb.idx([/^(band|freq[ _]?band|frequency[ _]?band)$/i]), ch: tb.idx([/^(dl[ _]?channel|earfcn(_?dl)?|dl[ _]?earfcn|arfcn(_?dl)?|nr[ _]?arfcn|uarfcn(_?dl)?|carrier|channel)$/i, /earfcn|arfcn|channel/i]), code: tb.idx([/^(code|pci|psc|nr[ _]?pci|scrambling[ _]?code)$/i, /pci|psc/i]), lat: tb.idx([/^(lat|latitude)$/i]), lon: tb.idx([/^(lon|lng|long|longitude)$/i]) };
      if (ix.cell < 0) { ctx.log(`${f.name}: no cell column in the plan`, "w"); continue; }
      const n = (r, i) => (i >= 0 && String(r[i]).trim() !== "" ? TK.num(r[i]) : NaN);
      tb.rows.forEach((r) => { const name = String(r[ix.cell] || "").trim(); if (name) rows.push({ name, site: ix.site >= 0 ? String(r[ix.site]).trim() : "", tech: ix.tech >= 0 ? String(r[ix.tech]).trim() : "", band: ix.band >= 0 ? TK.cfx.bandNum(r[ix.band]) : NaN, ch: n(r, ix.ch), code: n(r, ix.code), lat: n(r, ix.lat), lon: n(r, ix.lon), file: f.name }); });
    }
    return { rows, by: new Map(rows.map((r) => [r.name.toUpperCase(), r])) };
  }
  async function readInv(ctx, files) {
    if (!(files || []).length) return null; const m = new Map();
    for (const f of files) {
      let tb; try { tb = await TK.cfx.tableOf(f); } catch (e) { ctx.log(e.message, "e"); continue; }
      const ix = { site: tb.idx([/^(site|site[ _]?(id|code|ref)|siteid)$/i, /^site/i]), name: tb.idx([/^(site[ _]?name|name)$/i]), addr: tb.idx([/^(address|location|street)$/i, /address/i]), lat: tb.idx([/^(lat|latitude)$/i]), lon: tb.idx([/^(lon|lng|long|longitude)$/i]), eq: tb.idx([/equipment|hardware|kit/i]), pw: tb.idx([/power/i]) };
      if (ix.site < 0) { ctx.log(`${f.name}: no site column in the inventory`, "w"); continue; }
      const g = (r, i) => (i >= 0 ? String(r[i]).trim() : "");
      tb.rows.forEach((r) => { const id = g(r, ix.site); if (id) m.set(id.toUpperCase(), { id, name: g(r, ix.name), addr: g(r, ix.addr), lat: TK.num(g(r, ix.lat)), lon: TK.num(g(r, ix.lon)), eq: g(r, ix.eq), pw: g(r, ix.pw) }); });
    }
    return m;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts, X = TK.cfx;
    if (!(F.cm || []).length) ctx.fail("At least one bulk configuration export is needed.", [{ what: "Bulk configuration export", how: "OSS bulk CM export (ENM, U2020/MAE, NetAct, UME): XML or CSV, all managed objects, one file per OSS; a zip of several is fine." }]);
    // step 0: integrity
    ctx.step(0, "run");
    const rel = X.parseRel(o.rel);
    const exps = await X.read(ctx, F.cm, { rel });
    exps.forEach((e) => (e.failed || e.empty ? ctx.log(`${e.name}: ${e.why}`, "e") : ctx.log(`${e.name}: ${e.style}, ${TK.fmt(e.objs.size)} objects, ${TK.fmt(e.recs.length)} values`)));
    const bad = exps.filter((e) => e.failed || e.empty);
    if (bad.length === exps.length) ctx.fail("None of the files could be read as a configuration export.", [{ what: "Bulk configuration export", how: "XML (3GPP bulk CM, or object lists with distName or fdn) or CSV (one line per parameter, or one line per object), straight from the OSS; a zip of several is fine." }]);
    ctx.step(0, bad.length ? "warn" : "ok", `${exps.length - bad.length} of ${exps.length} export(s) readable${bad.length ? `; not readable: ${bad.map((e) => e.name).join(", ")}` : ""}`);
    // step 1: vendor and release
    ctx.step(1, "run");
    const L = exps.filter((e) => e.loaded), H = exps.filter((e) => e.held);
    L.forEach((e) => { const nr = TK.uniq(Object.values(e.nodeRel)); ctx.log(`${e.name}: ${e.vendor}, release ${e.release} (${e.relSrc})${nr.length > 1 ? `; nodes on ${nr.join(", ")}` : ""}${Number.isFinite(e.exportedMs) ? `; exported ${TK.fmtTime(e.exportedMs)}` : ""}`); });
    H.forEach((e) => ctx.log(`${e.name}: held, the export states no release; confirm it under "Releases not stated in an export"`, "w"));
    if (!L.length) ctx.fail("Every readable export was held: none states its release, so none can be read against its object model.", [{ what: "The release of each export", how: `Type it under "Releases not stated in an export", as file name = release (or file name = vendor / release), e.g. ${H[0].name} = its release.` }]);
    ctx.step(1, H.length ? "warn" : "ok", `${TK.uniq(L.map((e) => e.vendor)).length} vendor(s), ${TK.uniq(L.map((e) => e.vendor + "|" + e.release)).length} release(s)${H.length ? `; ${H.length} export(s) held until the release is confirmed` : ""}`);
    // step 2: parsed per object model, one cell view
    ctx.step(2, "run");
    const V = X.view(L);
    const objs = L.flatMap((e) => Array.from(e.objs.values()));
    const classes = new Map(); objs.forEach((ob) => { const k = ob.cls || "(no class)"; let c = classes.get(k); if (!c) { c = { cls: k, kind: ob.kind, n: 0, vendors: new Set(), objs: [] }; classes.set(k, c); } c.n++; c.vendors.add(ob.e.vendor); c.objs.push(ob); });
    ctx.step(2, "ok", `${TK.fmt(objs.length)} objects in ${classes.size} object types: ${TK.fmt(V.cells.length)} cells, ${TK.fmt(V.rels.length)} neighbour relations, ${TK.fmt(V.exts.length)} external cell definitions; parameter names kept as exported`);
    // step 3: cross-checked
    ctx.step(3, "run");
    const prevAll = [];
    for (const f of F.prev || []) { let wb = null; try { wb = await X.readWorkbook(f); } catch (e) { wb = null; } if (wb) prevAll.push(...wb); else prevAll.push(...(await X.read(ctx, [f], { rel }))); }
    prevAll.filter((p) => !p.loaded).forEach((p) => ctx.log(`Previous load ${p.name}: ${p.why || "not loaded"}`, "w"));
    const prevL = prevAll.filter((p) => p.loaded);
    const CH = prevL.length ? X.changes(L, prevL) : null;
    if (CH) CH.notCompared.forEach((v) => ctx.log(`${v}: no previous load, no change history`, "w"));
    const plan = await readPlan(ctx, F.plan), inv = await readInv(ctx, F.inv);
    const nRes = V.rels.filter((r) => r.kind !== "missing").length;
    ctx.step(3, "ok", `${TK.fmt(nRes)} of ${TK.fmt(V.rels.length)} relations resolved; ${V.exts.filter((x) => x.real).length} of ${V.exts.length} external definitions matched to the live cell${plan ? `; plan: ${TK.fmt(plan.rows.length)} cells` : "; no plan loaded"}${inv ? `; inventory: ${TK.fmt(inv.size)} sites` : ""}${CH ? `; ${TK.fmt(CH.rows.length)} changes against the previous load` : ""}`);
    // step 4: consistency rules
    ctx.step(4, "run");
    const FD = [], checks = [], intro = new Set();
    const add = (f) => { FD.push(f); (f.mark || f.cells || []).forEach((c) => c.flags.push(f)); return f; };
    const chBy = new Map(); if (CH) CH.rows.forEach((r) => { if (!chBy.has(r.obj)) chBy.set(r.obj, []); chBy.get(r.obj).push(r); });
    const since = (cells, pf) => {
      if (!CH) return "";
      const hits = [];
      cells.forEach((c) => c.objs.forEach((ob) => (chBy.get(ob.obj) || []).forEach((r) => { const want = pf ? pf(c) : null; if (r.param === "(object)") { if (r.kind === "added") hits.push(`${c.name} created`); } else if (!want || want.includes(r.param)) { hits.push(`${c.name} ${r.param} ${r.a === "" ? "–" : r.a} → ${r.b === "" ? "–" : r.b}`); intro.add(r.param); } })));
      const covered = cells.some((c) => CH.span[c.vendor]);
      return hits.length ? "Introduced in this load: " + TK.uniq(hits).join("; ") : covered ? "No change to these values since the previous load" : "";
    };
    const planSays = (cells, item) => { if (!plan) return ""; return cells.map((c) => { const p = plan.by.get(c.name.toUpperCase()); if (!p) return ""; if (item === "code" && Number.isFinite(p.code) && p.code !== c.code) return `plan has ${codeWord(c.tech)} ${p.code} for ${c.name}`; if (item === "ch" && Number.isFinite(p.ch) && p.ch !== c.carrier) return `plan has ${chWord(c.tech)} ${p.ch} for ${c.name}`; return ""; }).filter(Boolean).join("; "); };
    // 1 same code twice on one site and carrier
    { const g = new Map(); let n = 0, f0 = 0;
      V.cells.forEach((c) => { if (!c.site || !Number.isFinite(c.code) || !Number.isFinite(c.carrier)) return; n++; const k = [c.site, c.tech, c.carrier, c.code].join("|"); if (!g.has(k)) g.set(k, []); g.get(k).push(c); });
      g.forEach((cs) => { if (cs.length < 2) return; f0++; const c = cs[0], w = codeWord(c.tech); add({ sev: "fix", check: "code_site", title: `Same ${w} twice on site ${c.site}`, where: cs.map((x) => x.name).join(", "), detail: `${cs.map((x) => x.name).join(" and ")} both run ${w} ${c.code} on ${chWord(c.tech)} ${c.carrier}: sectors of one site overlap, so users and neighbours cannot tell them apart.`, evidence: planSays(cs, "code"), since: since(cs, (x) => [x.codeName]), action: `Give ${cs[cs.length - 1].name} a free ${w}, then check the code plan around ${c.site}.`, cells: cs, sites: [c.site], vendor: c.vendor }); });
      checks.push({ id: "code_site", name: "Code twice on one site", rule: "Cells of one site on one carrier need distinct codes (PCI: TS 36.211 §6.11, TS 38.211 §7.4.2.1; PSC: TS 25.213)", checked: n, found: f0, sev: "fix" }); }
    // 2 two neighbours of one cell share a code on one carrier
    { const conf = new Map(); let n = 0, f0 = 0;
      V.cells.forEach((c) => {
        const seen = new Map();
        c.nbr.forEach((r) => { const t = r.cell || r.ext; if (!t || !Number.isFinite(t.code) || !Number.isFinite(t.carrier)) return; n++; const k = t.carrier + "|" + t.code; if (!seen.has(k)) seen.set(k, new Map()); seen.get(k).set(r.tname.toUpperCase(), r); });
        seen.forEach((m, k) => { if (m.size < 2) return; const rs = Array.from(m.values()); const names = rs.map((r) => r.tname).sort(); const key = k + "|" + names.join(","); if (!conf.has(key)) conf.set(key, { k, names, rs, srcs: [] }); conf.get(key).srcs.push(c); });
      });
      conf.forEach((x) => { const [ch, code] = x.k.split("|"); const tc = TK.uniq(x.rs.map((r) => r.cell || (r.ext && r.ext.real)).filter(Boolean)); const w = codeWord(x.srcs[0].tech);
        const dup = FD.find((f) => f.check === "code_site" && tc.length > 1 && tc.every((c) => f.cells.includes(c)));   // sister sectors: already reported as the same code twice on one site
        if (dup) { dup.detail += ` ${x.srcs.length} cell(s) list both as neighbours, so handovers between them are ambiguous too.`; return; }
        f0++;
        add({ sev: "fix", check: "code_nbr", title: `${w} ${code} on ${ch} is used by ${x.names.join(" and ")}`, where: x.names.join(", "), detail: `${x.srcs.length} cell(s) list both as neighbours (${x.srcs.slice(0, 6).map((s) => s.name).join(", ")}${x.srcs.length > 6 ? "…" : ""}): a measurement report naming ${w} ${code} cannot tell them apart, so handovers can go to the wrong cell.`, evidence: planSays(tc, "code"), since: since(tc, (y) => [y.codeName]), action: `Re-plan the ${w} of one of them, starting with the cell that changed.`, cells: tc, sites: TK.uniq(tc.map((c) => c.site)), vendor: x.srcs[0].vendor }); });
      checks.push({ id: "code_nbr", name: "Neighbours sharing a code", rule: "A cell's neighbours on one carrier need distinct codes: measurement reports name neighbours by code (TS 36.331, TS 38.331)", checked: n, found: f0, sev: "fix" }); }
    // 3 carrier inside its stated band
    { let n = 0, f0 = 0, nc = 0;
      V.cells.forEach((c) => {
        if (!Number.isFinite(c.bandStated) || !Number.isFinite(c.carrier)) return; const T = TK.cfg.bandTable(c.tech); if (!T || !T[c.bandStated]) { nc++; return; } n++;
        const [lo, hi] = T[c.bandStated]; if (c.carrier >= lo && c.carrier <= hi) return; f0++;
        const inB = TK.cfg.bandsOfT(c.carrier, c.tech); const sis = V.cells.filter((s) => s !== c && s.site === c.site && s.tech === c.tech && s.bandStated === c.bandStated && Number.isFinite(s.carrier)); const sisCh = TK.uniq(sis.map((s) => s.carrier));
        add({ sev: "fix", check: "band", title: `Carrier ${c.carrier} is not in band ${c.bandStated}`, where: c.name, detail: `${c.name} states band ${TK.cfx.bandLabel(c.bandStated, c.tech)}, but ${chWord(c.tech)} ${c.carrier} (${c.carrierName}) is outside ${lo}–${hi}${inB.length ? `; it belongs to ${inB.map((b) => TK.cfx.bandLabel(b, c.tech)).join(" or ")}` : ""} (${TK.cfg.BAND_SRC[c.tech]}).`, evidence: [sisCh.length ? `${sis.map((s) => s.name).join(" and ")} on the same site and band run ${sisCh.join(", ")}` : "", planSays([c], "ch")].filter(Boolean).join("; "), since: since([c], (y) => [y.carrierName]), action: `Correct the carrier of ${c.name}${sisCh.length === 1 ? ` (its sister sectors run ${sisCh[0]})` : ""}, or its band if the band is the error.`, cells: [c], sites: [c.site], vendor: c.vendor });
      });
      checks.push({ id: "band", name: "Carrier outside its band", rule: `Stated band against the downlink channel number (${TK.cfg.BAND_SRC.LTE}; ${TK.cfg.BAND_SRC.NR}; ${TK.cfg.BAND_SRC.UMTS})`, checked: n, found: f0, sev: "fix", note: nc ? `${nc} cell(s) state a band outside the built-in table: not checked` : "" }); }
    // 4 global cell identity unique
    { let n = 0, f0 = 0;
      V.byGid.forEach((cs) => { n += cs.length; const d = TK.uniq(cs.map((c) => (c.site + "|" + c.name).toUpperCase())); if (d.length < 2) return; f0++; add({ sev: "fix", check: "gid", title: `Same global cell identity on ${cs.length} cells`, where: cs.map((c) => c.name).join(", "), detail: `${cs.map((c) => `${c.name} (${c.site})`).join(", ")} share node id ${cs[0].nodeId} and cell id ${cs[0].cid}; the global cell identity must be unique (TS 23.003).`, action: "Give each cell its own cell id under its node, or correct the node id.", cells: cs, sites: TK.uniq(cs.map((c) => c.site)), vendor: cs[0].vendor }); });
      checks.push({ id: "gid", name: "Global cell identity", rule: "Node id with cell id identifies a cell network-wide (ECGI, NCGI: TS 23.003)", checked: n, found: f0, sev: "fix" }); }
    // 5 external definitions against the live cells
    { let f0 = 0;
      V.exts.filter((x) => x.status === "stale").forEach((x) => { f0++; const r = x.real; const users = V.rels.filter((q) => q.ext === x && q.src).map((q) => q.src);
        const dd = x.diffs.map((d) => (d.item === "code" ? `${codeWord(x.tech)} ${d.def} (live ${d.real})` : d.item === "carrier" ? `${chWord(x.tech)} ${d.def} (live ${d.real})` : `TAC ${d.def} (live ${d.real})`)).join(", ");
        add({ sev: "fix", check: "ext", title: `${x.e.vendor} holds an out-of-date definition of ${x.name}`, where: `${x.name} (${r.vendor})`, detail: `The external definition in ${x.e.vendor}'s export says ${dd}; ${r.vendor}'s export holds the live value. ${users.length} ${x.e.vendor} cell(s) hand over to ${x.name} through it${users.length ? ` (${users.slice(0, 5).map((u) => u.name).join(", ")}${users.length > 5 ? "…" : ""})` : ""}.`, evidence: planSays([r], "code"), since: since([r], (y) => [y.codeName, y.carrierName]), action: `Update the definition of ${x.name} in ${x.e.vendor}'s OSS to the live values.`, cells: [r], sites: TK.uniq([r.site].concat(users.map((u) => u.site))), vendor: x.e.vendor, ext: x }); });
      const un = V.exts.filter((x) => x.status === "unverified");
      if (un.length) add({ sev: "info", check: "ext_unverified", title: `${un.length} external definition(s) for cells in no loaded export`, where: un.slice(0, 8).map((x) => `${x.name} (${x.e.vendor})`).join(", "), detail: "Not checked: the cells they describe are not in the files. Load the export that holds them to check their values.", action: "Load the neighbouring OSS export, if it is yours.", cells: [], sites: [] });
      checks.push({ id: "ext", name: "External definitions", rule: "Code, carrier and TAC held for a cell in another OSS must equal the values that cell runs", checked: V.exts.length, found: f0, sev: "fix", note: un.length ? `${un.length} not checkable: the cell is not in the loaded exports` : "" }); }
    // 6 relations pointing at nothing
    { const g = new Map(); let f0 = 0;
      V.rels.forEach((r) => { if (r.kind !== "missing") return; const k = r.e.id + "|" + r.tname.toUpperCase(); if (!g.has(k)) g.set(k, { r, srcs: [] }); if (r.src) g.get(k).srcs.push(r.src); });
      g.forEach(({ r, srcs }) => { f0++; const els = r.elsewhere || []; const tsite = X.isDn(r.raw) ? X.siteOfDn(r.raw) : ""; const invHas = inv && tsite && inv.has(tsite.toUpperCase());
        add(els.length ? { sev: "check", check: "orphan", title: `No definition of ${r.tname} in ${r.e.vendor}'s export`, where: srcs.map((s) => s.name).join(", "), detail: `${srcs.map((s) => s.name).join(", ")} list ${r.tname}, which runs in ${els[0].vendor}'s export, but ${r.e.vendor} holds no external definition for it.`, action: `Create the external definition of ${r.tname} in ${r.e.vendor}'s OSS, or remove the relation.`, cells: srcs, sites: TK.uniq(srcs.map((s) => s.site)), vendor: r.e.vendor }
          : { sev: "check", check: "orphan", title: `Neighbour pointing at a missing cell: ${r.tname}`, where: srcs.map((s) => s.name).join(", "), detail: `${srcs.map((s) => s.name).join(", ")} (${r.e.vendor}) list ${r.tname}, which no loaded export defines${tsite ? ` (on site ${tsite})` : ""}.`, evidence: invHas ? `the inventory still lists ${tsite}, but no export has it` : plan && plan.by.has(r.tname.toUpperCase()) ? `the plan lists ${r.tname}` : "", action: `Remove the relation, or restore ${r.tname} if it should exist.`, cells: srcs, sites: TK.uniq(srcs.map((s) => s.site)), vendor: r.e.vendor }); });
      checks.push({ id: "orphan", name: "Neighbour to a missing cell", rule: "Every relation must point at a cell, or an external definition, held by the same OSS", checked: V.rels.length, found: f0, sev: "check", note: "Covers the loaded exports: load every OSS of the area before reading these as dead relations" }); }
    // 7 plan against the network
    const cross = [];
    if (plan) {
      const onAir = new Map(V.cells.map((c) => [c.name.toUpperCase(), c]));
      const notBuilt = plan.rows.filter((p) => !onAir.has(p.name.toUpperCase())), unplanned = V.cells.filter((c) => !plan.by.has(c.name.toUpperCase()));
      const diffs = [];
      V.cells.forEach((c) => { const p = plan.by.get(c.name.toUpperCase()); if (!p) return; if (Number.isFinite(p.code) && Number.isFinite(c.code) && p.code !== c.code) diffs.push({ c, item: codeWord(c.tech), a: p.code, b: c.code }); if (Number.isFinite(p.ch) && Number.isFinite(c.carrier) && p.ch !== c.carrier) diffs.push({ c, item: chWord(c.tech), a: p.ch, b: c.carrier }); if (Number.isFinite(p.band) && Number.isFinite(c.band) && p.band !== c.band) diffs.push({ c, item: "band", a: p.band, b: c.band }); });
      diffs.forEach((d) => cross.push(["Plan value", d.c.name, `${d.item} ${d.a}`, `${d.item} ${d.b}`, "", "differs"]));
      unplanned.forEach((c) => cross.push(["Cell", c.name, "not in the plan", "on air", "", "unplanned"]));
      notBuilt.forEach((p) => cross.push(["Cell", p.name, "planned", "in no export", "", "not on air"]));
      const dc = TK.uniq(diffs.map((d) => d.c));
      if (diffs.length) add({ sev: "check", check: "plan", title: `Plan differs from the network on ${dc.length} cell(s)`, where: dc.slice(0, 8).map((c) => c.name).join(", "), detail: diffs.slice(0, 6).map((d) => `${d.c.name} ${d.item}: plan ${d.a}, network ${d.b}`).join("; ") + (diffs.length > 6 ? "…" : "") + ".", action: "Update the planning database where the network is right; correct the network where the plan is.", cells: dc, sites: TK.uniq(dc.map((c) => c.site)), mark: [] });
      if (unplanned.length) add({ sev: "check", check: "plan", title: `${unplanned.length} cell(s) on air but not in the plan`, where: unplanned.slice(0, 8).map((c) => c.name).join(", "), detail: "On air in the exports but missing from the planning database: add them before the next study.", action: "Add the cells to the planning database.", cells: unplanned, sites: TK.uniq(unplanned.map((c) => c.site)), mark: [] });
      if (notBuilt.length) add({ sev: "info", check: "plan", title: `${notBuilt.length} planned cell(s) not on air`, where: notBuilt.slice(0, 8).map((p) => p.name).join(", "), detail: "In the plan but in no loaded export: not built yet, renamed, or held by an OSS not loaded.", action: "Confirm the rollout status of these cells.", cells: [], sites: TK.uniq(notBuilt.map((p) => p.site).filter(Boolean)) });
      checks.push({ id: "plan", name: "Plan against network", rule: "Planned cells, codes, carriers and bands against the live exports", checked: plan.rows.length, found: (diffs.length ? 1 : 0) + (unplanned.length ? 1 : 0) + (notBuilt.length ? 1 : 0), sev: "check" });
    }
    // 8 inventory against the network
    if (inv) {
      const on = TK.uniq(V.cells.map((c) => c.site).filter(Boolean));
      const notInv = on.filter((s) => !inv.has(s.toUpperCase())), noCfg = Array.from(inv.values()).filter((s) => !on.some((x) => x.toUpperCase() === s.id.toUpperCase()));
      notInv.forEach((s) => cross.push(["Site", s, "", "on air", "not listed", "not in inventory"]));
      noCfg.forEach((s) => cross.push(["Site", s.id, "", "in no export", s.name || "listed", "no configuration"]));
      if (notInv.length) { const cs = V.cells.filter((c) => notInv.includes(c.site)); add({ sev: "check", check: "inv", title: `${notInv.length} site(s) on air but not in the inventory`, where: notInv.join(", "), detail: `${notInv.join(", ")} carr${notInv.length > 1 ? "y" : "ies"} ${cs.length} cell(s) in the exports but ${notInv.length > 1 ? "are" : "is"} missing from the site inventory.`, since: since(cs.slice(0, 1), () => []), action: "Add the site to the inventory with its address and equipment.", cells: cs, sites: notInv, mark: [] }); }
      if (noCfg.length) { const hint = V.rels.filter((r) => r.kind === "missing" && X.isDn(r.raw) && noCfg.some((s) => s.id.toUpperCase() === X.siteOfDn(r.raw).toUpperCase())); add({ sev: "info", check: "inv", title: `${noCfg.length} inventory site(s) with no configuration`, where: noCfg.slice(0, 8).map((s) => s.id).join(", "), detail: `Listed in the inventory but in no loaded export: dismantled, not built yet, or held by an OSS not loaded${hint.length ? `; ${hint[0].src ? hint[0].src.name : "a cell"} still lists ${hint[0].tname} on it` : ""}.`, action: "Confirm the site status; remove it from the inventory if it is dismantled.", cells: [], sites: noCfg.map((s) => s.id) }); }
      checks.push({ id: "inv", name: "Inventory against network", rule: "Sites carrying cells against the sites in the inventory", checked: inv.size, found: (notInv.length ? 1 : 0) + (noCfg.length ? 1 : 0), sev: "check" });
    }
    // 9 node releases inside one vendor
    { let f0 = 0; L.forEach((e) => { const nr = Object.entries(e.nodeRel); const rs = TK.uniq(nr.map((x) => x[1])); if (rs.length < 2) return; const main = mostCommon(nr.map((x) => x[1])); const odd = nr.filter((x) => x[1] !== main); f0++;
        const up = CH ? CH.rows.filter((r) => r.vendor === e.vendor && TK.cfg.pick({ [r.param]: "x" }, TK.cfx.F.release)) : [];
        add({ sev: "info", check: "release", title: `${odd.length} ${e.vendor} node(s) on another release`, where: odd.map((x) => x[0]).join(", "), detail: `${odd.map((x) => `${x[0]} on ${x[1]}`).join(", ")}; the other ${nr.length - odd.length} run ${main}. Each node is read with its own release.`, since: up.length ? `Upgraded in this load: ${up.map((r) => `${r.site || r.name} ${r.a} → ${r.b}`).join(", ")}` : "", action: "Plan the upgrade, or confirm the mix is intended.", cells: [], sites: odd.map((x) => x[0]) }); });
      checks.push({ id: "release", name: "Node releases", rule: "Release of every node, read from the export", checked: TK.sum(L.map((e) => Object.keys(e.nodeRel).length)), found: f0, sev: "info" }); }
    // 10 exports held
    H.forEach((e) => add({ sev: "check", check: "held", title: `${e.name} held: no release stated`, where: e.name, detail: `${TK.fmt(e.objs.size)} objects not loaded: without its release the export cannot be read against the right object model.`, action: `Confirm the release under "Releases not stated in an export" (${e.name} = its release) and run again.`, cells: [], sites: [] }));
    checks.push({ id: "held", name: "Exports without a release", rule: "Every export is read with the release it states; none is guessed", checked: exps.length - bad.length, found: H.length, sev: "check" });
    FD.sort((a, b) => ["fix", "check", "info"].indexOf(a.sev) - ["fix", "check", "info"].indexOf(b.sev) || ORDER.indexOf(a.check) - ORDER.indexOf(b.check));
    const nFix = FD.filter((f) => f.sev === "fix").length, nChk = FD.filter((f) => f.sev === "check").length, nInfo = FD.length - nFix - nChk;
    ctx.step(4, nFix ? "bad" : nChk ? "warn" : "ok", `${nFix} to fix, ${nChk} to check, ${nInfo} note(s), from ${checks.length} checks`);
    // step 5: workbook built
    ctx.step(5, "run");
    const sites = new Map(); const SS = (id) => { const k = id.toUpperCase(); if (!sites.has(k)) sites.set(k, { id, vendors: new Set(), rel: new Set(), techs: new Set(), cells: [], inv: null, plan: [], lat: NaN, lon: NaN }); return sites.get(k); };
    V.cells.forEach((c) => { if (!c.site) return; const s = SS(c.site); s.vendors.add(c.vendor); s.rel.add(c.release); s.techs.add(c.tech); s.cells.push(c); });
    if (inv) inv.forEach((v) => (SS(v.id).inv = v));
    if (plan) plan.rows.forEach((p) => { if (p.site) SS(p.site).plan.push(p); });
    sites.forEach((s) => { if (s.inv && Number.isFinite(s.inv.lat) && Number.isFinite(s.inv.lon)) { s.lat = s.inv.lat; s.lon = s.inv.lon; } else { const pl = s.plan.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)); if (pl.length) { s.lat = TK.sum(pl.map((p) => p.lat)) / pl.length; s.lon = TK.sum(pl.map((p) => p.lon)) / pl.length; } } });
    const status = `${TK.fmt(objs.length)} objects · ${TK.fmt(V.cells.length)} cells · ${nFix + nChk} consistency finding${nFix + nChk === 1 ? "" : "s"}`;
    const nViews = 9;
    ctx.step(5, "ok", `${nViews + classes.size} tabs: ${nViews} views and ${classes.size} object types${CH ? `; change history: ${TK.fmt(CH.rows.length)} changes` : ""} · ${status}`);
    return { exps, L, H, bad, V, objs, classes, FD, checks, CH, plan, inv, prevL, sites, cross, status, nFix, nChk, nInfo, intro, mapping: V.mapping };
  }

  /* ---------- workbook views (shared by the page and the file) ---------- */
  function views(res) {
    const V = res.V, T = [];
    const cells = V.cells.slice().sort((a, b) => ["fix", "check", "ok"].indexOf(cellCheck(a)) - ["fix", "check", "ok"].indexOf(cellCheck(b)) || (a.name < b.name ? -1 : 1));
    T.push({ name: "Cells", headers: ["Cell", "Site", "Vendor", "Release", "Tech", "Band", "DL carrier", "Code", "TAC", "Tilt", "Max power", "Neighbours", "Check", "Finding"], rows: cells.map((c) => [c.name, c.site, c.vendor, c.release, c.tech, bandTxt(c), Number.isFinite(c.carrier) ? c.carrier : "–", Number.isFinite(c.code) ? c.code : "–", c.tac || "–", Number.isFinite(c.tilt) ? `${TK.fmt(c.tilt, Number.isInteger(c.tilt) ? 0 : 1)}°` : "–", Number.isFinite(c.power) ? `${TK.fmt(c.power, 1)} dBm` : "–", c.nbr.length, cellCheck(c), TK.uniq(c.flags.map((f) => SHORT[f.check] || f.check)).join(", ")]), check: 12 });
    const sites = Array.from(res.sites.values()).sort((a, b) => (a.id < b.id ? -1 : 1));
    T.push({ name: "Sites", headers: ["Site", "Vendor", "Release", "Technologies", "Cells", "Inventory name", "Address", "Planned cells", "Check"], rows: sites.map((s) => { const ck = s.cells.some((c) => cellCheck(c) === "fix") ? "fix" : s.cells.some((c) => cellCheck(c) === "check") || (res.inv && s.cells.length && !s.inv) ? "check" : !s.cells.length ? "note" : "ok"; return [s.id, Array.from(s.vendors).join(", ") || "–", Array.from(s.rel).join(", ") || "–", Array.from(s.techs).join(", ") || "–", s.cells.length, s.inv ? s.inv.name || s.inv.id : res.inv ? "not listed" : "–", s.inv ? s.inv.addr : "", s.plan.length, ck]; }), check: 8 });
    T.push({ name: "Relations", headers: ["Source cell", "Vendor", "Target", "Resolved as", "Target vendor", "Target code", "Target carrier"], rows: V.rels.map((r) => { const t = r.cell || r.ext; return [r.src ? r.src.name : "?", r.e.vendor, r.tname, r.kind === "internal" ? "cell in the same export" : r.kind === "external" ? "external definition" : "missing", r.cell ? r.cell.vendor : r.ext && r.ext.real ? r.ext.real.vendor : "–", t && Number.isFinite(t.code) ? t.code : "–", t && Number.isFinite(t.carrier) ? t.carrier : "–"]; }).sort((a, b) => (a[3] === "missing" ? -1 : 0) - (b[3] === "missing" ? -1 : 0)), check: 3 });
    T.push({ name: "External definitions", headers: ["Held by", "Cell", "Code held", "Code live", "Carrier held", "Carrier live", "TAC held", "TAC live", "Live in", "Status"], rows: V.exts.slice().sort((a, b) => ["stale", "unverified", "ok"].indexOf(a.status) - ["stale", "unverified", "ok"].indexOf(b.status) || (a.name < b.name ? -1 : 1)).map((x) => [x.e.vendor, x.name, Number.isFinite(x.code) ? x.code : "–", x.real && Number.isFinite(x.real.code) ? x.real.code : "–", Number.isFinite(x.carrier) ? x.carrier : "–", x.real && Number.isFinite(x.real.carrier) ? x.real.carrier : "–", x.tac || "–", x.real ? x.real.tac || "–" : "–", x.real ? `${x.real.vendor} (${x.how})` : "not loaded", x.status === "stale" ? "out of date" : x.status === "unverified" ? "not checkable" : "ok"]), check: 9 });
    T.push({ name: "Cross-check", headers: ["Item", "Object", "Plan", "Network", "Inventory", "Result"], rows: res.cross });
    T.push({ name: "Findings", headers: ["#", "Severity", "Check", "Where", "Detail", "Evidence", "Since", "Action"], rows: res.FD.map((f, i) => [i + 1, SEVTXT[f.sev], f.title, f.where || "", f.detail, f.evidence || "", f.since || "", f.action || ""]), check: 1 });
    T.push({ name: "Load log", headers: ["File", "Entry", "Format", "Vendor", "Release", "Release from", "Exported", "Exported (UTC)", "Objects", "Values", "Status"], rows: res.exps.map((e) => [e.file, e.entry || "", e.style || "", e.vendor, e.release || "–", e.relSrc || "–", e.meta.exported || "", TK.fmtTime(e.exportedMs), e.objs ? e.objs.size : 0, e.recs.length, e.loaded ? "loaded" : e.held ? "held: " + e.why : "not read: " + e.why]) });
    T.push({ name: "Mapping", headers: ["Vendor", "Release", "Column", "Parameter used", "Object type", "Objects"], rows: res.mapping.slice().sort((a, b) => (a.vendor + a.item < b.vendor + b.item ? -1 : 1)).map((m) => [m.vendor, m.release, m.item, m.name, m.cls, m.n]) });
    T.push({ name: "Summary", headers: ["Item", "Value"], rows: [["Status", res.status], ["Exports loaded", res.L.map((e) => `${e.name} (${e.vendor}, ${e.release})`).join("; ")], ["Exports held", res.H.map((e) => e.name).join(", ") || "none"], ["Objects", res.objs.length], ["Object types", res.classes.size], ["Cells", res.V.cells.length], ["Neighbour relations", res.V.rels.length], ["External definitions", res.V.exts.length], ["Findings to fix", res.nFix], ["Findings to check", res.nChk], ["Notes", res.nInfo], ["Change history", res.CH ? `${res.CH.rows.length} changes, ${Object.entries(res.CH.span).map(([v, s]) => `${v}: ${TK.fmtTime(s.from)} to ${TK.fmtTime(s.to)}`).join("; ")}` : "no previous load"], ["Generated", TK.fmtTime(Date.now())], ["Made with", "SAANO Config Workbook"]] });
    return T;
  }

  /* ---------- visuals ---------- */
  function workbookCard(res) {
    const T = views(res).filter((t) => t.name !== "Summary"); let cur = 0;
    const strip = TK.h("div", { style: { display: "flex", flexWrap: "wrap", gap: "6px", margin: "2px 0 10px" } }), body = TK.h("div");
    const bar = TK.h("div", { style: { marginTop: "8px", padding: "7px 10px", borderRadius: "8px", background: "var(--soft)", fontFamily: "var(--font-mono)", fontSize: "12.5px" } }, res.status);
    const draw = () => {
      strip.innerHTML = ""; T.forEach((t, i) => strip.appendChild(TK.h("button.btn.small" + (i === cur ? ".primary" : ""), { "aria-pressed": i === cur ? "true" : "false", style: i === cur ? { background: "var(--soft)", borderColor: "var(--teal)", color: "var(--teal)" } : {}, onclick: () => { cur = i; draw(); } }, `${t.name} · ${TK.fmt(t.rows.length)}`)));
      const t = T[cur]; body.innerHTML = ""; const ids = new Set(t.headers.map((h, i) => (/carrier|code/i.test(h) ? i : -1))), plain = t.rows.map((r) => r.map((v, i) => (ids.has(i) ? String(v) : v)));   // channel numbers and codes are names, not amounts: no thousands comma
      const rows = t.check !== undefined ? plain.map((r) => r.map((v, i) => (i === t.check ? pillOf(v === "missing" || v === "out of date" ? "fix" : v === "not checkable" ? "note" : v) : v))) : plain;
      body.appendChild(TK.ui.table(t.headers, rows, { max: 14, rowClass: t.check !== undefined ? (r) => (r[t.check] && r[t.check].tone === "red" ? "flag" : r[t.check] && r[t.check].tone === "amber" ? "warnrow" : "") : null }));
    };
    draw();
    const box = cardT("Network workbook · as it loaded", null, { src: `${T.length} views here; the file adds ${res.classes.size} object-type tabs` });
    box.append(strip, body, bar); return box;
  }
  function vendorColor(res) { const vs = TK.uniq(res.L.map((e) => e.vendor)); return (v) => VCOL[vs.indexOf(v)] || "var(--muted)"; }
  function mapSvg(res) {
    const col = vendorColor(res), pts = [], lines = [], labels = [];
    const sites = Array.from(res.sites.values()).filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon));
    if (!sites.length) return "";
    res.V.rels.forEach((r) => { if (r.kind !== "external" || !r.ext.real || !r.src) return; const a = res.sites.get((r.src.site || "").toUpperCase()), b = res.sites.get((r.ext.real.site || "").toUpperCase()); if (!a || !b || !Number.isFinite(a.lat) || !Number.isFinite(b.lat)) return; lines.push({ a: [a.lat, a.lon], b: [b.lat, b.lon], color: r.ext.status === "stale" ? "var(--red)" : "var(--muted)", w: r.ext.status === "stale" ? 2.6 : 0.8, dash: r.ext.status !== "stale", stale: r.ext.status === "stale" }); });
    lines.sort((a, b) => (a.stale ? 1 : 0) - (b.stale ? 1 : 0));
    const num = numbered(res);
    num.forEach((x) => { const s = res.sites.get(x.site.toUpperCase()); if (!s || !Number.isFinite(s.lat)) return; pts.push({ lat: s.lat, lon: s.lon, r: 11, color: x.f.sev === "fix" ? "var(--red)" : x.f.sev === "check" ? "var(--amber)" : "var(--teal)", op: 0.35 }); labels.push({ lat: s.lat, lon: s.lon, text: String(x.n), dy: x.n % 2 ? -13 : 21, color: x.f.sev === "fix" ? "var(--red)" : "var(--amber)" }); });
    const S2 = sites.map((s) => ({ lat: s.lat, lon: s.lon, color: s.cells.length ? col(Array.from(s.vendors)[0]) : "var(--muted)", r: s.cells.length ? 3.4 : 2.6 }));
    const legend = TK.uniq(res.L.map((e) => e.vendor)).map((v) => ({ label: v, color: col(v) })).concat([{ label: "finding", color: "var(--red)" }]);
    return TK.viz.map({ sites: S2, points: pts, lines, labels, legend, h: 440 });
  }
  /* one number per site with findings, in finding order */
  function numbered(res) {
    const out = [], seen = new Set();
    res.FD.forEach((f) => { if (f.sev === "info" || !f.sites || !f.sites.length) return; const s = f.sites[0]; if (!s || seen.has(s.toUpperCase())) return; const st = res.sites.get(s.toUpperCase()); if (!st || !Number.isFinite(st.lat)) return; seen.add(s.toUpperCase()); out.push({ n: out.length + 1, site: s, f }); });
    return out.slice(0, 9);
  }
  function checkBars(res) { return TK.viz.bars(res.checks.map((c) => ({ label: c.name, sub: c.found ? `${c.found} found · ${TK.fmt(c.checked)} checked` : `${TK.fmt(c.checked)} checked · none found`, value: c.found, text: String(c.found), color: c.found ? (c.sev === "fix" ? "var(--red)" : c.sev === "check" ? "var(--amber)" : "var(--teal)") : "var(--green)" })), { lw: 290, vw: 40, max: Math.max(2, ...res.checks.map((c) => c.found)) }); }
  function borderSvg(res) {
    const xs = res.V.exts.slice().sort((a, b) => ["stale", "unverified", "ok"].indexOf(a.status) - ["stale", "unverified", "ok"].indexOf(b.status) || (a.name < b.name ? -1 : 1));
    const show = xs.filter((x) => x.status !== "ok").concat(xs.filter((x) => x.status === "ok").slice(0, 3)).slice(0, 9);
    const w = 760, rh = 34, top = 30, h = top + show.length * rh + 6;
    let s = `<text x="0" y="18" class="vs">Held by</text><text x="150" y="18" class="vs">Cell</text><text x="250" y="18" class="vs">Definition says</text><text x="440" y="18" class="vs">Live cell runs</text><text x="640" y="18" class="vs">Status</text>`;
    const val = (t) => (t ? `${codeWord(t.tech)} ${Number.isFinite(t.code) ? t.code : "–"} · ${Number.isFinite(t.carrier) ? t.carrier : "–"}` : "not loaded");
    show.forEach((x, i) => { const y = top + i * rh, c = x.status === "stale" ? "var(--red)" : x.status === "unverified" ? "var(--amber)" : "var(--green)"; s += `<rect x="0" y="${y}" width="${w}" height="${rh - 4}" rx="6" fill="var(--soft)"/><rect x="0" y="${y}" width="5" height="${rh - 4}" rx="2" fill="${c}"/><text x="12" y="${y + 20}" class="vs">${TK.esc(TK.viz.clip(x.e.vendor, 20))}</text><text x="150" y="${y + 20}" class="vl">${TK.esc(x.name)}</text><text x="250" y="${y + 20}" class="vl">${TK.esc(val(x))}</text><text x="440" y="${y + 20}" class="vl" fill="${x.status === "stale" ? "var(--red)" : "var(--ink)"}">${TK.esc(x.real ? val(x.real) : "not loaded")}</text><text x="640" y="${y + 20}" class="vl" fill="${c}">${x.status === "stale" ? "out of date" : x.status === "unverified" ? "not checkable" : "matches"}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function changeBars(res) {
    const by = new Map(); res.CH.rows.forEach((r) => { const k = r.param === "(object)" ? (r.kind === "added" ? "objects created" : "objects removed") : r.param; if (!by.has(k)) by.set(k, { n: 0, cls: new Set(), names: [] }); const b = by.get(k); b.n++; b.cls.add(r.cls); if (b.names.length < 4) b.names.push(r.name); });
    const items = Array.from(by.entries()).sort((a, b) => b[1].n - a[1].n).slice(0, 9).map(([k, b]) => ({ label: k, sub: res.intro.has(k) ? `raised a finding · ${b.names.slice(0, 3).join(", ")}` : `${Array.from(b.cls).join(", ")} · ${b.names.slice(0, 2).join(", ")}`, value: b.n, text: TK.fmt(b.n), color: res.intro.has(k) ? "var(--red)" : "var(--teal)" }));
    return TK.viz.bars(items, { lw: 290, vw: 60 });
  }
  function classBars(res) { return TK.viz.bars(Array.from(res.classes.values()).sort((a, b) => b.n - a.n).slice(0, 10).map((c) => ({ label: c.cls, sub: `${Array.from(c.vendors).join(", ")} · ${c.kind === "cell" ? "cells" : c.kind === "relation" ? "neighbour relations" : c.kind === "external" ? "external definitions" : c.kind === "node" ? "nodes" : "other objects"}`, value: c.n, text: TK.fmt(c.n), color: c.kind === "cell" ? "var(--navy)" : c.kind === "relation" ? "var(--teal)" : c.kind === "external" ? "var(--amber)" : "var(--muted)" })), { lw: 300, vw: 70 }); }

  function render(res, el) {
    const techs = TK.uniq(res.V.cells.map((c) => c.tech).filter(Boolean)).map((t) => `${TK.fmt(res.V.cells.filter((c) => c.tech === t).length)} ${t}`).join(" · ");
    const chg = res.CH ? { k: "Changes since last load", v: TK.fmt(res.CH.rows.length), d: Object.entries(res.CH.span).map(([v, s]) => `${v} since ${TK.fmtTime(s.from, { dateOnly: true })}`).join("; "), state: res.intro.size ? "warn" : "info" } : { k: "Exports held", v: String(res.H.length), d: res.H.length ? "no release stated" : "every export states its release", state: res.H.length ? "warn" : "good" };
    el.append(TK.ui.tiles([
      { k: "Objects loaded", v: TK.fmt(res.objs.length), d: `${res.L.length} export(s) · ${res.classes.size} object types`, state: "info" },
      { k: "Cells", v: TK.fmt(res.V.cells.length), d: techs || "no cells found", state: "info" },
      { k: "Consistency findings", v: String(res.nFix + res.nChk), d: `${res.nFix} to fix · ${res.nChk} to check${res.nInfo ? ` · ${res.nInfo} notes` : ""}`, state: res.nFix ? "bad" : res.nChk ? "warn" : "good" },
      chg,
    ]));
    el.appendChild(workbookCard(res));
    el.appendChild(cardT("Findings, ranked", TK.ui.findings(res.FD.slice(0, 10).map((f) => ({ t: f.title, x: f.detail + (f.evidence ? ` Evidence: ${f.evidence}.` : ""), ref: [f.since, f.action ? "Action: " + f.action : ""].filter(Boolean).join(" · "), tone: TONE[f.sev] }))), { src: res.FD.length > 10 ? `top 10 of ${res.FD.length}; every finding is in the files` : `${res.FD.length} finding(s)` }));
    const ms = mapSvg(res);
    if (ms) { const num = numbered(res); el.appendChild(cardT("Sites by vendor, findings numbered", ms, { svg: ms, png: "Network_Map_Findings", src: "coordinates from the inventory, else the plan · red lines: handovers through out-of-date definitions", note: num.map((x) => `${x.n}: ${x.site}, ${SHORT[x.f.check] || x.f.title}`).join("; ") + "." })); }
    const cb = checkBars(res); el.appendChild(cardT("Findings per check", cb, { svg: cb, png: "Findings_Per_Check", src: "green: checked, nothing found" }));
    if (res.V.exts.length) { const bs = borderSvg(res); el.appendChild(cardT("Vendor border · definitions against the live cells", bs, { svg: bs, png: "Vendor_Border_Definitions", src: `${res.V.exts.length} external definitions · ${res.V.exts.filter((x) => x.status === "stale").length} out of date` })); }
    if (res.CH && res.CH.rows.length) { const ch = changeBars(res); el.appendChild(cardT("What changed since the previous load", ch, { svg: ch, png: "Changes_Since_Last_Load", src: "red: a change that raised a finding", note: res.CH.notCompared.length ? `Not compared, no previous load: ${res.CH.notCompared.join(", ")}.` : "" })); }
    const cl = classBars(res); el.appendChild(cardT("Objects by type", cl, { svg: cl, png: "Objects_By_Type", src: "each type becomes its own tab, parameters as exported" }));
    el.appendChild(cardT("How the common columns were mapped", TK.ui.table(["Vendor", "Release", "Column", "Parameter used", "Object type", "Objects"], res.mapping.slice().sort((a, b) => (a.vendor + a.item < b.vendor + b.item ? -1 : 1)).map((m) => [m.vendor, m.release, m.item, m.name, m.cls, m.n]), { max: 30 }), { note: "Matched by name for each vendor and release; review before relying on a column. Parameter names stay exactly as exported in the object-type tabs." }));
  }

  /* ---------- deliverables ---------- */
  function book(res) {
    const T = views(res); const order = ["Summary", "Load log", "Findings", "Cells", "Sites", "Relations", "External definitions", "Cross-check", "Mapping"];
    const sheets = order.map((n) => { const t = T.find((x) => x.name === n); return { name: t.name, headers: t.headers, rows: t.rows.map((r) => r.map(cv)), flagCol: t.check }; });
    const used = new Set(sheets.map((s) => s.name.toLowerCase()));
    Array.from(res.classes.values()).sort((a, b) => b.n - a.n).forEach((c) => {
      const params = [], seen = new Set(); c.objs.forEach((ob) => Object.keys(ob.p).forEach((k) => { if (!seen.has(k)) { seen.add(k); params.push(k); } }));
      let nm = String(c.cls).replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Objects"; let i = 2; while (used.has(nm.toLowerCase())) { nm = nm.slice(0, 28) + " " + i++; } used.add(nm.toLowerCase());
      sheets.push({ name: nm, headers: ["Object", "Name", "Site", "Vendor", "Release", "Class"].concat(params), rows: c.objs.map((ob) => [ob.obj, TK.cfx.short(ob.obj), ob.site, ob.e.vendor, ob.e.nodeRel[ob.site] || ob.e.release, ob.cls].concat(params.map((k) => cv(ob.p[k])))) });
    });
    return xlsxT(sheets, { title: "Network workbook" });
  }
  function findingsXlsx(res) {
    const T = views(res); const f = T.find((x) => x.name === "Findings");
    return xlsxT([{ name: "Findings", headers: f.headers, rows: f.rows.map((r) => r.map(cv)), flagCol: 1 }, { name: "Checks run", headers: ["Check", "Rule and source", "Checked", "Found", "Note"], rows: res.checks.map((c) => [c.name, c.rule, c.checked, c.found, c.note || ""]) }, { name: "Exports", headers: T.find((x) => x.name === "Load log").headers, rows: T.find((x) => x.name === "Load log").rows.map((r) => r.map(cv)) }], { title: "Consistency findings" });
  }
  async function findingsPdf(res) {
    const blocks = [{ tiles: [{ k: "Objects loaded", v: TK.fmt(res.objs.length), d: `${res.L.length} export(s)` }, { k: "Cells", v: TK.fmt(res.V.cells.length) }, { k: "To fix", v: String(res.nFix) }, { k: "To check", v: String(res.nChk) }] }];
    blocks.push({ p: `Exports loaded: ${res.L.map((e) => `${e.name} (${e.vendor}, release ${e.release}${Number.isFinite(e.exportedMs) ? `, exported ${TK.fmtTime(e.exportedMs)}` : ""})`).join("; ")}.${res.H.length ? ` Held, no release stated: ${res.H.map((e) => e.name).join(", ")}.` : ""}` });
    blocks.push({ svg: checkBars(res), caption: "Findings per check" });
    const ms = mapSvg(res); if (ms) blocks.push({ svg: ms, caption: "Sites by vendor; numbers: findings below; red lines: handovers through out-of-date definitions" });
    blocks.push({ h: "Findings, ranked" });
    const num = numbered(res);
    res.FD.forEach((f, i) => { const m = num.find((x) => x.f === f); blocks.push({ h: `${i + 1}. ${f.title}${m ? ` (map ${m.n})` : ""}`, level: 2 }, { kv: [["Severity", SEVTXT[f.sev]], ["Where", f.where || "–"], ["What", f.detail]].concat(f.evidence ? [["Evidence", f.evidence]] : [], f.since ? [["Since", f.since]] : [], [["Action", f.action || "–"]]) }); });
    if (res.V.exts.some((x) => x.status === "stale")) blocks.push({ svg: borderSvg(res), caption: "External definitions held against the live cells" });
    if (res.CH && res.CH.rows.length) blocks.push({ h: "Changes since the previous load" }, { svg: changeBars(res), caption: "Changes per parameter; red: a change that raised a finding" });
    blocks.push({ h: "Checks run" }, { table: { headers: ["Check", "Rule and source", "Checked", "Found"], rows: res.checks.map((c) => [c.name, c.rule + (c.note ? ` (${c.note})` : ""), TK.fmt(c.checked), String(c.found)]) } });
    return docT({ title: "Consistency findings", subtitle: res.status, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }
  function changesCsv(res) {
    if (!res.CH) throw new Error("The change history needs a previous load: add the earlier exports, or this workbook next time, under Previous load.");
    return csvT(["vendor", "object", "name", "site", "class", "parameter", "previous", "current", "change", "previous_export_utc", "current_export_utc"], res.CH.rows.map((r) => { const s = res.CH.span[r.vendor] || {}; return [r.vendor, r.obj, r.name, r.site, r.cls, r.param, r.a, r.b, r.kind, TK.fmtTime(s.from), TK.fmtTime(s.to)]; }));
  }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "CF-01", name: "Config Workbook", cat: "Configuration & Parameters", kit: "RAN · RF · Core Toolkit", value: "Reads the configuration exports of all your vendors, puts every object in one workbook and lists the clashes: repeated cell codes, carriers outside their band, out-of-date border definitions and neighbours that no longer exist.",
    intro: "Load the bulk configuration export of each management system. The planning database, the site inventory and an earlier load are optional and add three more checks: what differs from the plan, what is missing from the inventory, and what changed since last time.",
    seeHint: "The workbook as it loaded, the findings it raised, and what changed since the previous load",
    inputs: [
      { id: "cm", name: "Bulk configuration exports", get: "OSS bulk CM export · ENM · U2020/MAE · NetAct · UME", fmt: "XML or CSV with all managed objects, one file for each system. A zip of several files is accepted.", accept: ".xml,.csv,.txt,.zip,.xlsx" },
      { id: "plan", name: "Planning database export", get: "Planning tool export (Atoll, Planet, Asset)", fmt: "CSV or XML: site, cell, band, downlink channel, code, latitude, longitude", accept: ".csv,.xlsx,.xml,.txt", optional: true },
      { id: "inv", name: "Site inventory", get: "Asset or inventory system", fmt: "CSV: site id, name, address, coordinates, equipment", accept: ".csv,.xlsx,.xml,.txt", optional: true },
      { id: "prev", name: "Previous load", get: "The same exports from an earlier date, or the workbook this tool saved last time", fmt: "XML, CSV or Excel. It is used for the change history.", accept: ".xml,.csv,.txt,.zip,.xlsx", optional: true },
      { id: "rel", name: "Releases not stated in an export", get: "Your OSS, or the node software version", fmt: "Write file name = release, or file name = vendor / release. Separate several with a semicolon.", field: { type: "text", value: "", placeholder: "umts_cells_export.csv = U-19.2" } },
    ],
    steps: ["Integrity check", "Vendor and release found", "Parsed per object model", "Cross-checked", "Consistency rules", "Workbook built"],
    miss: "An export that does not state its software release is held out of the workbook until you type the release. Without a plan, an inventory or an earlier load, only the checks that need them are left out.",
    sample, run: runTidy, render: renderTidy,
    who: "For configuration, planning and optimisation engineers who look after more than one vendor.",
    limits: ["It reads the values that the exports hold. It does not connect to a management system and does not change anything in the network.", "A neighbour is called missing when no loaded export holds the cell. Load every system that covers the area before you delete a relation.", "Bands outside the built-in table are counted as not checked, and GSM carriers are not checked against a band.", "Columns are matched by parameter name. Look at the mapping table before you rely on a column from an export this page has not seen before."],
    sources: [["3GPP TS 36.101", "https://www.3gpp.org/dynareport/36101.htm", "LTE channel numbers of each band"], ["3GPP TS 38.101-1", "https://www.3gpp.org/dynareport/38101-1.htm", "NR channel numbers of each band"], ["3GPP TS 25.101", "https://www.3gpp.org/dynareport/25101.htm", "UMTS channel numbers of each band"], ["3GPP TS 36.211", "https://www.3gpp.org/dynareport/36211.htm", "the physical cell identity"], ["3GPP TS 23.003", "https://www.3gpp.org/dynareport/23003.htm", "the cell identity that must be unique in the network"], ["3GPP TS 32.615", "https://www.3gpp.org/dynareport/32615.htm", "the bulk configuration XML format"]],
    facts: (r) => { const of = (k) => r.FD.filter((f) => f.check === k), names = (a) => TK.uniq(a).sort().join(", "), plan = (k) => r.cross.filter((x) => x[5] === k).map((x) => x[1]); return { objects: r.objs.length, cells: r.V.cells.length, relations: r.V.rels.length, same_code_sites: names(of("code_site").flatMap((f) => f.sites)), shared_code_neighbours: names(of("code_nbr").map((f) => f.where.split(", ").sort().join("+"))), out_of_band: names(of("band").flatMap((f) => f.cells.map((c) => c.name))), stale_definitions: names(of("ext").map((f) => f.ext.name)), dead_targets: names(r.V.rels.filter((x) => x.kind === "missing").map((x) => x.tname)), to_fix: r.nFix, plan_differs: TK.uniq(plan("differs")).length, unplanned: plan("unplanned").length, planned_not_on_air: plan("not on air").length, not_in_inventory: names(plan("not in inventory")), inventory_only: names(plan("no configuration")), changes: r.CH ? r.CH.rows.length : 0 }; },
    verdict: (r) => { const fx = r.FD.filter((f) => f.sev === "fix"), dead = TK.uniq(r.V.rels.filter((x) => x.kind === "missing").map((x) => x.tname)).length, held = r.H.length ? ` ${r.H.length === 1 ? "One export is" : r.H.length + " exports are"} held because no release is stated.` : ""; const pd = TK.uniq(r.cross.filter((x) => x[5] === "differs").map((x) => x[1])).length, base = `${TK.fmt(r.V.cells.length)} cells from ${r.L.length} export${r.L.length === 1 ? "" : "s"}`; if (!r.nFix && !r.nChk) return `${base} were read and no clash was found.${held}`; const l = [["code_site", "a code used twice on one site"], ["code_nbr", "neighbours that share a code"], ["band", "a carrier outside its band"], ["gid", "a repeated cell identity"], ["ext", "a definition out of date at the vendor border"]].map(([k, t]) => [fx.filter((f) => f.check === k).length, t]).filter((x) => x[0]).map(([n, t]) => `${t} (${n})`); return `${base} hold <b>${r.nFix} clash${r.nFix === 1 ? "" : "es"} to correct</b>${l.length ? `: ${l.join(", ")}` : ""}.${dead ? ` ${dead === 1 ? "One neighbour target does" : dead + " neighbour targets do"} not exist in the loaded exports.` : ""}${pd ? ` The plan differs from the network on ${pd} cell${pd === 1 ? "" : "s"}.` : ""}${held}`; },
    deliver: [
      { name: "Network_Workbook", fmt: ["xlsx"], desc: "Every object and parameter, one tab for each object type, with tabs for sites, cells, neighbour relations and findings.", make: async (res) => book(res) },
      { name: "Consistency_Findings", fmt: ["xlsx", "pdf"], desc: "Each clash with the cells involved, the rule behind it, when it appeared and what to correct.", make: async (res, f) => (f === "pdf" ? findingsPdf(res) : findingsXlsx(res)) },
      { name: "Change_History", fmt: ["csv"], desc: "Every value that differs from the previous load, object by object, with the old and the new value.", make: async (res) => changesCsv(res) },
    ],
    money: { terms: [{ id: "a", label: "Reconciliation days saved per year" }, { id: "b", label: "Daily engineering cost" }, { id: "c", label: "Faults prevented" }, { id: "d", label: "Cost per fault" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Annual value", note: "Use your own day rate and your own cost of a fault. The workbook keeps a list of every finding it raised." },
    tech: [
      "Before a planning study or an audit, when the exports of two or three vendors have to be read together.",
      "After a night of changes, to see which new value created a clash and what the plan says it should be.",
      "At a vendor border, to find the cells whose external definition was not updated after a change of code or carrier.",
      "Object and parameter names stay as exported. The mapping table shows which parameter filled each common column, so a wrong match can be seen.",
    ],
  });
})();
