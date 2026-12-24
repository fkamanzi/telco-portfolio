/* LC-03 Empty Field Reader */
(function () {
  const pl = (n, a, b) => `${TK.fmt(n)} ${n === 1 ? a : b || a + "s"}`;
  const F = [["empty", "empty", "var(--muted)"], ["default", "filler value", "var(--amber)"], ["form", "wrong length or characters", "var(--red)"], ["date", "impossible date", "var(--purple)"], ["value", "value not allowed", "var(--navy)"], ["copy", "copied from another field", "var(--blue)"], ["shared", "same value on too many lines", "color-mix(in srgb, var(--red) 55%, var(--surface))"]];
  const FN = Object.fromEntries(F.map((f) => [f[0], f[1]]));
  /* sample: 1,200 lines of a made-up register */
  function sample() {
    const r = TK.rng(7303), L = ["line,full_name,id_type,id_number,birth_date,sex,home_address,contact_person_phone,photo_reference,shop"], p = (n, w) => String(n).padStart(w, "0"), dup = ["9198870001234567", "9197580007654321"];
    for (let i = 0; i < 1200; i++) {
      const sh = "Shop " + "ABCDEFGHJK"[Math.floor(r() * r() * 10)], sloppy = sh === "Shop F" ? 4 : sh === "Shop C" ? 1.8 : 1, q = (x) => r() < x * sloppy, line = "25078800" + p(1000 + i, 4), yr = r.int(1950, 2007), id = "9" + yr + r.int(7, 8) + p(r.int(0, 9999999), 7) + p(r.int(0, 999), 3);
      L.push([line, q(0.01) ? "" : q(0.012) ? "TEST TEST" : `Holder ${p(i, 4)}`, r() < 0.93 ? "national id" : r() < 0.7 ? "passport" : "card", q(0.02) ? "" : q(0.02) ? "0000000000000000" : q(0.03) ? id.slice(0, r.int(4, 10)) : q(0.022) ? r.pick(dup) : id, q(0.03) ? "1900-01-01" : q(0.012) ? `${yr}-02-31` : q(0.012) ? `20${r.int(27, 39)}-05-1${r.int(0, 9)}` : q(0.02) ? "" : `${yr}-${p(r.int(1, 12), 2)}-${p(r.int(1, 28), 2)}`, q(0.02) ? "" : q(0.01) ? "X" : r() < 0.5 ? "F" : "M", q(0.16) ? "" : q(0.05) ? "N/A" : `Sector ${r.int(1, 40)} Cell ${r.int(1, 9)}`, q(0.26) ? "" : q(0.13) ? line : q(0.03) ? "0788" : "25078800" + p(r.int(5000, 9999), 4), q(0.07) ? "" : q(0.02) ? "none" : "IMG" + p(i, 6), sh].join(","));
    }
    const R = ["field,rule,value,needed_for", "full_name,not empty,,Know the holder", "id_type,one of,national id|passport,Know the holder", "id_number,length,8-16,Know the holder", "id_number,most lines per value,5,Know the holder", "birth_date,date,1920-01-01..2010-12-31,Know the holder|Age check", "sex,one of,F|M,Statistics return", "home_address,not empty,,Reach the holder", "contact_person_phone,digits,12,Reach the holder", "contact_person_phone,different from,line,Reach the holder", "photo_reference,not empty,,Photo on file"];
    return { register: [{ name: "subscriber_register_extract.csv", data: L.join("\n") }], rules: [{ name: "field_rules.csv", data: R.join("\n") }] };
  }
  const shape = (v) => String(v).replace(/\d/g, "9").replace(/[A-Za-z]/g, "A").slice(0, 24);
  /* a real calendar day, or null */
  function day(v) { if (typeof v === "number") return v > 1000 && v < 80000 ? Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000 : null; let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(v), y, mo, d; if (m) [y, mo, d] = [+m[1], +m[2], +m[3]]; else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v))) [y, mo, d] = [+m[3], +m[2], +m[1]]; else return null; const t = Date.UTC(y, mo - 1, d), x = new Date(t); return x.getUTCMonth() === mo - 1 && x.getUTCDate() === d && x.getUTCFullYear() === y ? t : null; }
  const range = (v) => { const m = /^\s*(\d+)\s*(?:-|to|\.\.)\s*(\d+)\s*$/i.exec(v) || (/^\s*\d+\s*$/.test(v) ? [0, v, v] : null); return m ? [Number(m[1]), Number(m[2])] : null; };
  async function run(ctx) {
    const o = ctx.opts; ctx.step(0, "run"); if (!ctx.files.register.length) ctx.fail("A register extract is needed.", [{ what: "Subscriber register", how: "One row per line with the fields you are obliged to keep. A sample of a few thousand lines is enough to start." }]);
    const t = await ctx.files.register[0].table(); if (!t.rows.length) ctx.fail(`${ctx.files.register[0].name} holds no rows.`, [{ what: "Subscriber register", how: "CSV or Excel with a header row." }]);
    const key = Math.max(0, t.idx([/^line$|msisdn|phone.?number|subscriber.*(number|no)/i])), src = o.source ? t.idx([o.source]) : -1, norm = (s) => String(s).trim().toLowerCase().replace(/[\s_-]+/g, " "), col = (n) => t.headers.findIndex((h) => norm(h) === norm(n));
    const rules = [], fl = t.headers.map((h, i) => ({ h, i, rules: [], need: new Set() })), get = (n) => String(n || "").trim();
    for (const f of ctx.files.rules || []) {
      const q = await f.table(), a = q.idx([/^field|column/i]), b = q.idx([/^rule|check|kind/i]), c = q.idx([/^value|limit|param/i]), d = q.idx([/need|oblig|used|purpose/i]); if (a < 0 || b < 0) ctx.fail(`${f.name} has no field or rule column.`, [{ what: "Field rules", how: "Columns: field, rule, value, needed_for." }]);
      q.rows.forEach((x, n) => {
        const i = col(x[a]), k = norm(x[b]), v = c < 0 ? "" : get(x[c]); if (i < 0) ctx.fail(`Rule ${n + 1} names the field "${x[a]}", which the register does not have.`, [{ what: "Field names", how: `The register has: ${t.headers.join(", ")}.` }]);
        let p = null; const stop = (how) => ctx.fail(`Rule ${n + 1} (${x[a]}, ${x[b]}) cannot be read.`, [{ what: "Value", how }]);
        if (/^not empty|required|mandatory/.test(k)) p = { k: "must" }; else if (/^length/.test(k)) { p = { k: "length", r: range(v) }; if (!p.r) stop("A length such as 16, or a span such as 8-16."); } else if (/^digit/.test(k)) { p = { k: "digits", r: range(v) }; if (!p.r) stop("A number of digits such as 12, or a span such as 9-12."); }
        else if (/^date/.test(k)) { const s = v.split(/\.\.| to /).map((z) => day(z.trim())); if (s.length !== 2 || s.includes(null)) stop("Two dates, for example 1920-01-01..2010-12-31."); p = { k: "date", r: s }; } else if (/^one of|allowed/.test(k)) { p = { k: "oneof", r: new Set(v.split("|").map(norm)) }; if (!v) stop("The allowed values with | between them."); }
        else if (/lines per value|unique|shared/.test(k)) { p = { k: "shared", r: Number(v || 1) }; if (!(p.r >= 1)) stop("The most lines that may hold the same value, for example 5."); } else if (/^different/.test(k)) { p = { k: "differ", r: col(v) }; if (p.r < 0) stop("The name of the field it must differ from."); } else stop("Use one of: not empty, length, digits, date, one of, most lines per value, different from.");
        fl[i].rules.push(p); if (d >= 0) get(x[d]).split("|").map((z) => z.trim()).filter(Boolean).forEach((z) => fl[i].need.add(z)); rules.push(p);
      });
    }
    ctx.step(0, "ok", `${pl(t.rows.length, "line")} with ${t.headers.length} fields`); ctx.step(1, rules.length ? "ok" : "warn", rules.length ? `${rules.length} rules read` : "No rule file: only empty and filler values were looked for");
    const filler = new Set(String(o.filler).split(",").map(norm).filter(Boolean)), fs = fl.filter((f) => f.i !== key && f.i !== src); if (!fs.length) ctx.fail("The register has only the line number.", [{ what: "Fields", how: "Add the columns to check." }]);
    const verd = t.rows.map(() => ({}));
    fs.forEach((f) => {
      const n = new Map(), cap = f.rules.find((r) => r.k === "shared"); if (cap) t.rows.forEach((x) => { const v = norm(x[f.i]); if (v) n.set(v, (n.get(v) || 0) + 1); });
      f.c = Object.fromEntries(F.map((z) => [z[0], 0])); f.ex = new Map(); f.shared = []; f.used = t.rows.length;
      t.rows.forEach((x, ri) => {
        const raw = x[f.i], s = typeof raw === "string" ? raw.trim() : raw === null || raw === undefined ? "" : raw, u = String(s); let k = "";
        if (u === "") k = "empty"; else if (filler.has(norm(u)) || /^(.)\1{3,}$/.test(u)) k = "default";
        else for (const r of f.rules) {
          if (r.k === "length" && (u.length < r.r[0] || u.length > r.r[1])) k = "form"; else if (r.k === "digits" && (!/^\d+$/.test(u) || u.length < r.r[0] || u.length > r.r[1])) k = "form"; else if (r.k === "date") { const d = day(s); if (d === null || d < r.r[0] || d > r.r[1]) k = "date"; } else if (r.k === "oneof" && !r.r.has(norm(u))) k = "value"; else if (r.k === "differ" && norm(x[r.r]) === norm(u)) k = "copy"; else if (r.k === "shared" && n.get(norm(u)) > r.r) k = "shared";
          if (k) break;
        }
        if (k) { f.c[k]++; f.used--; verd[ri][f.h] = k; if (k !== "empty") { const e = FN[k] + "\u0001" + (k === "default" ? u : k === "shared" ? TK.mask.value(u, "id") : shape(u)); f.ex.set(e, (f.ex.get(e) || 0) + 1); } }
      });
      f.share = f.used / t.rows.length; f.filled = 1 - f.c.empty / t.rows.length;
    });
    const N = t.rows.length, ob = []; fs.forEach((f) => f.need.forEach((z) => { let q = ob.find((y) => y.z === z); if (!q) ob.push((q = { z, f: [] })); q.f.push(f); }));
    ob.forEach((q) => { const hs = q.f.map((f) => f.h); q.ok = verd.filter((v) => hs.every((h) => !v[h])).length; const only = q.f.map((f) => ({ h: f.h, n: verd.filter((v) => v[f.h] && hs.every((h) => h === f.h || !v[h])).length })); q.only = TK.sortBy(only, (y) => y.n, true)[0]; }); ob.sort((a, b) => a.ok - b.ok || (a.z < b.z ? -1 : 1));
    const clean = verd.filter((v) => !Object.keys(v).length).length; ctx.step(2, clean < N ? "warn" : "ok", `${TK.fmt(clean)} lines pass every rule`);
    const shops = []; if (src >= 0) { TK.groupBy(t.rows.map((x, i) => i), (i) => String(t.rows[i][src]).trim() || "not stated").forEach((l, k) => shops.push({ k, n: l.length, bad: l.filter((i) => Object.keys(verd[i]).length).length, per: TK.sum(l.map((i) => Object.keys(verd[i]).length)) / l.length })); shops.sort((a, b) => b.per - a.per || (a.k < b.k ? -1 : 1)); }
    ctx.step(3, ob.length ? (ob[0].ok < N ? "warn" : "ok") : "warn", ob.length ? `${ob.length} duties checked` : "No duty named in the rules");
    fs.sort((a, b) => a.share - b.share); return { N, fs, ob, clean, shops, verd, ids: t.rows.map((x) => TK.mask.value(String(x[key]), "msisdn")), ruled: rules.length, srcName: src >= 0 ? t.headers[src] : "" };
  }
  /* own picture: the register drawn as a form, each box filled as far as the lines hold something usable */
  function form(res, on) {
    const w = 940, L = 210, bw = 500, rh = 40, T = 48, used = F.filter(([k]) => res.fs.some((f) => f.c[k])), rows = res.fs.slice(0, 16); let s = "", lx = 0, ly = 16;
    [["", "usable", "var(--teal)"]].concat(used).forEach(([, t, c]) => { const q = TK.viz.tw(t, 12) + 40; if (lx + q > w) { lx = 0; ly += 20; } s += `<rect x="${lx}" y="${ly - 10}" width="12" height="12" fill="${c}"/><text x="${lx + 18}" y="${ly}" class="vs">${t}</text>`; lx += q; });
    const T2 = T + ly - 16; s += `<text x="${L + bw + 12}" y="${T2 - 8}" class="vs">usable</text><text x="${L + bw + 90}" y="${T2 - 8}" class="vs">needed for</text>`;
    rows.forEach((f, i) => { const y = T2 + i * rh; let x = L; s += `<g data-f="${i}" style="cursor:pointer"><rect x="0" y="${y}" width="${w}" height="${rh}" fill="${on === i ? "var(--soft)" : "transparent"}"/><text x="${L - 12}" y="${y + 25}" text-anchor="end" class="vl">${TK.esc(TK.viz.fit(f.h.replace(/_/g, " "), 13, true, L - 20))}</text>`;
      [["", f.used, "var(--teal)"]].concat(F.map(([k, , c]) => [k, f.c[k], c])).forEach(([k, n, c]) => { if (!n) return; const q = (bw * n) / res.N; s += `<rect x="${x.toFixed(1)}" y="${y + 8}" width="${Math.max(1, q - 1).toFixed(1)}" height="${rh - 16}" fill="${c}"${k === "empty" ? ' opacity=".35"' : ""}><title>${TK.esc(`${k ? FN[k] : "usable"}: ${n}`)}</title></rect>`; x += q; });
      s += `<rect x="${L - 1}" y="${y + 7}" width="${bw + 2}" height="${rh - 14}" fill="none" stroke="var(--ink)" stroke-width="1.2"/><text x="${L + bw + 12}" y="${y + 25}" class="vv">${TK.pct(f.share, 1)}</text><text x="${L + bw + 90}" y="${y + 25}" class="vs">${TK.esc(TK.viz.fit(Array.from(f.need).join(", ") || "no rule", 12, false, w - L - bw - 92))}</text></g>`; });
    return TK.viz.svg(w, T2 + rows.length * rh + 6, s);
  }
  TK.tool({
    code: "LC-03", name: "Empty Field Reader", cat: "Lifecycle and subscriber data",
    value: "Reads a subscriber register field by field and separates what is filled from what is usable: blanks, filler words, impossible dates, wrong lengths, copied numbers and one identity on many lines.",
    who: "For registration, compliance and data quality teams.",
    intro: "Load an extract of the register and, if you have one, a small rule file that says what each field must hold and which of your duties needs it.",
    inputs: [
      { id: "register", name: "Subscriber register", get: "CRM or registration database", fmt: "CSV or Excel, one row per line, any columns, with a header row", accept: ".csv,.xlsx,.txt", multiple: false },
      { id: "rules", name: "Field rules", optional: true, get: "your compliance team; save the sample files to get one to edit", fmt: "field, rule, value, needed_for. Rules: not empty, length, digits, date, one of, most lines per value, different from. Several duties go in one cell with | between.", accept: ".csv,.xlsx,.txt" },
      { id: "filler", name: "Filler values", fmt: "Words that stand for nothing, with commas between. Four or more of the same character are caught as well.", field: { value: "n/a, none, test, test test, unknown, xxx, 1900-01-01, -", type: "text", sample: true } },
      { id: "source", name: "Column to compare by", fmt: "Name of the column that says who registered the line. Leave it empty to skip this.", field: { value: "shop", type: "text", sample: true } },
    ],
    steps: ["Read the register", "Read the rules", "Judge every cell", "Work out which duties hold"], useTz: false,
    miss: "Without a rule file only empty and filler values are found, and no duty is judged. A rule that names an unknown field stops the run.",
    limits: ["It judges form, not truth: a well-formed identity number can still belong to somebody else. Only the issuing register can confirm it.", "Each cell counts once, under the first fault found.", "The duties are yours: the tool holds no country's registration law."],
    sources: ["The rules come from your own file. The one in the sample is an illustration and quotes no law."],
    seo: "Check a subscriber register for blanks, filler words, impossible dates, wrong lengths and one ID on many lines, and see which of your duties fail.",
    sample, run,
    facts: (r) => ({ lines: r.N, clean: r.clean, worst_field: r.fs[0].h, usable_order: r.fs.map((f) => `${f.h}:${f.used}`).join("|"), empty: TK.sum(r.fs.map((f) => f.c.empty)), filler: TK.sum(r.fs.map((f) => f.c.default)), dates: TK.sum(r.fs.map((f) => f.c.date)), wrong_form: TK.sum(r.fs.map((f) => f.c.form)), copied: TK.sum(r.fs.map((f) => f.c.copy)), shared: TK.sum(r.fs.map((f) => f.c.shared)), duties: r.ob.map((q) => `${q.z}:${q.ok}`).join("|"), worst_shop: r.shops[0] ? r.shops[0].k : "" }),
    verdict: (r) => { const f = r.fs[0], q = r.ob[0]; return r.clean === r.N ? `All ${TK.fmt(r.N)} lines pass every rule in every field.` : `The weakest field is <b>${f.h.replace(/_/g, " ")}</b>: ${TK.pct(f.filled, 0)} of lines have something in it, but only <b>${TK.pct(f.share, 0)}</b> hold a usable value.${q && q.ok < r.N ? ` "${q.z}" cannot be met for <b>${TK.fmt(r.N - q.ok)}</b> of ${TK.fmt(r.N)} lines.` : ""} ${pl(r.clean, "line passes", "lines pass")} every rule.`; },
    render(res, el) {
      const all = (k) => TK.sum(res.fs.map((f) => f.c[k])), q = res.ob[0];
      el.append(TK.ui.tiles([{ k: "Lines that pass every rule", v: TK.pct(res.clean / res.N, 0), d: `${TK.fmt(res.clean)} of ${TK.fmt(res.N)}`, state: res.clean === res.N ? "good" : "warn" }, { k: "Weakest field", v: res.fs[0].h.replace(/_/g, " "), d: `${TK.pct(res.fs[0].share)} usable`, state: res.fs[0].share < 1 ? "bad" : "good" }, { k: "Filled but not usable", v: TK.fmt(TK.sum(F.slice(1).map(([k]) => all(k)))), d: "cells a fill rate would count as good", state: "warn" }, { k: "Weakest duty", v: q ? TK.pct(q.ok / res.N, 0) : "not set", d: q ? q.z : "name duties in the rule file", state: q && q.ok < res.N ? "bad" : "info" }]));
      const c = form(res, 0), card = TK.ui.card("The register as a form", c, { svg: c, png: "register_form", src: "each box is all lines; press a field for its faults" }), box = TK.h("div"); card.append(box);
      const show = (i) => { const f = res.fs[i]; card.querySelector(".vizbox").innerHTML = form(res, i); bind(); box.innerHTML = ""; box.append(TK.h("p.note", TK.h("b", f.h.replace(/_/g, " ")), `: ${F.filter(([k]) => f.c[k]).map(([k, t]) => `${t} ${TK.fmt(f.c[k])}`).join(", ") || "no fault found"}.`)); if (f.ex.size) box.append(TK.ui.table(["Fault", "What the cell looks like", "Lines"], TK.sortBy(Array.from(f.ex), (e) => e[1], true).slice(0, 8).map(([e, n]) => e.split("\u0001").concat(n)))); }, bind = () => card.querySelectorAll("[data-f]").forEach((g) => g.addEventListener("click", () => show(Number(g.dataset.f))));
      show(0); card.append(TK.h("p.note", "Cell contents are shown as a pattern: 9 for a digit, A for a letter. Shared values are masked.")); el.append(card);
      if (res.ob.length) el.append(TK.ui.card("Which duties the register can carry", TK.ui.table(["Duty", "Fields it needs", "Lines that meet it", "Share", "Field that alone breaks the most lines"], res.ob.map((x) => [x.z, x.f.map((f) => f.h.replace(/_/g, " ")).join(", "), x.ok, TK.pct(x.ok / res.N), x.only.n ? `${x.only.h.replace(/_/g, " ")} (${TK.fmt(x.only.n)})` : "none"])), { note: "The last column shows where one correction brings lines back at once, because nothing else on those lines is wrong for that duty." }));
      if (res.shops.length) el.append(TK.ui.card(`Who registered them, by ${res.srcName}`, TK.ui.table([res.srcName, "Lines", "With a fault", "Share", "Faults per line"], res.shops.map((x) => [x.k, x.n, x.bad, TK.pct(x.bad / x.n, 0), TK.fmt(x.per, 2)]), { max: 15 })));
    },
    deliver: [
      { name: "Lines_to_correct", fmt: ["csv", "xlsx"], desc: "Every line with a fault: its row in your file and the fault per field, worst lines first. No personal value is copied.", make: (res, fmt) => { const hs = res.fs.map((f) => f.h), h = ["row_in_register", "masked_line", "faults"].concat(hs), r = TK.sortBy(res.verd.map((v, i) => [i + 2, res.ids[i], Object.keys(v).length].concat(hs.map((k) => (v[k] ? FN[v[k]] : "")))).filter((x) => x[2]), (x) => x[2], true); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Lines", headers: h, rows: r }, { name: "Fields", headers: ["field", "usable"].concat(F.map((x) => x[1])), rows: res.fs.map((f) => [f.h, f.used].concat(F.map(([k]) => f.c[k]))) }]); } },
      { name: "Register_quality_report", fmt: ["pdf", "docx"], desc: "The form picture, the duties that cannot be met and the comparison of registration points.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Subscriber register quality", subtitle: `${TK.fmt(res.clean)} of ${TK.fmt(res.N)} lines pass every rule`, meta: TK.reportMeta(ctx), blocks: [{ h: "Field by field" }, { svg: form(res), caption: "Share of lines with a usable value, and what is wrong with the rest" }].concat(res.ob.length ? [{ h: "Duties" }, { table: { headers: ["Duty", "Lines that meet it", "Share"], rows: res.ob.map((x) => [x.z, x.ok, TK.pct(x.ok / res.N)]) } }] : [], res.shops.length ? [{ h: `By ${res.srcName}` }, { table: { headers: [res.srcName, "Lines", "Faults per line"], rows: res.shops.slice(0, 30).map((x) => [x.k, x.n, TK.fmt(x.per, 2)]) } }] : []) }, fmt) },
    ],
    money: { terms: [{ id: "n", label: "Lines with a fault", auto: (r) => r.N - r.clean }, { id: "c", label: "Cost to correct one line", unit: "RWF", ph: "e.g. 350" }], ops: ["×"], expr: "n*c", result: "Cost to bring them in order", unit: "RWF" },
    tech: ["Before a registration audit, to know which duty fails and by how many lines", "To write the entry check that stops filler values at the counter", "To see which registration points need training and which need a visit"],
  });
})();
