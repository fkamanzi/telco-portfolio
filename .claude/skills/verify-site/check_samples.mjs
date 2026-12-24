// Runs the built-in sample of every tool in tools/checks.json and compares its finding with the one on record.
//   node check_samples.mjs PATH_TO_SITE_CHECKOUT [tool-slug ...]
// Needs the jsdom package. Install it outside the repository and point NODE_PATH at its node_modules folder.
// Exit code 0 when every finding matches, 1 when one does not, 2 when the check could not run.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { webcrypto } from "node:crypto";

let JSDOM, VirtualConsole;
try {
  ({ JSDOM, VirtualConsole } = createRequire(import.meta.url)("jsdom"));
} catch {
  console.log("NOT CHECKED: jsdom is not installed. Install it outside the repository and set NODE_PATH.");
  process.exit(2);
}
const [root, ...only] = process.argv.slice(2);
if (!root) { console.log("Give the path of a checkout of the site branch."); process.exit(2); }
const { tools } = JSON.parse(readFileSync(join(resolve(root), "tools/checks.json"), "utf8"));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const flat = (text) => text.replace(/\s+/g, " ").trim();
let failed = 0, ran = 0;

for (const tool of tools) {
  if (only.length && !only.includes(tool.slug)) continue;
  for (const path of tool.paths) {
    ran++;
    const sent = [], errors = [];
    const quiet = new VirtualConsole();
    quiet.on("jsdomError", (e) => { if (!/Not implemented|Could not load/.test(e.message)) errors.push(e.message); });
    // The catalogue tools share /tools/kit/kit.js and keep their own code in tool.js: put both into the page, as jsdom loads no files.
    const folder = join(resolve(root), "tools", path, "..");
    const html = readFileSync(join(resolve(root), "tools", path), "utf8").replace(/<script src="(\/tools\/kit\/[\w.-]+\.js|tool\.js)" defer><\/script>/g,
      (tag, src) => "<script>" + readFileSync(src[0] === "/" ? join(resolve(root), src) : join(folder, src), "utf8").replace(/<\/script/gi, "<\\/script") + "</script>");
    const dom = new JSDOM(html, {
      url: "https://saano-io.pages.dev/tools/" + path.replace(/index\.html$/, ""),
      runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: quiet,
      beforeParse(w) {
        const block = (name) => (...a) => { sent.push(name + " " + a[0]); return new Promise(() => {}); };
        w.fetch = block("fetch"); w.navigator.sendBeacon = (u) => { sent.push("beacon " + u); return true; };
        w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {} });
        w.IntersectionObserver = w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
        w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {};
        Object.defineProperty(w, "crypto", { value: webcrypto }); w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
        for (const name of ["DecompressionStream", "CompressionStream", "Response", "Blob", "ReadableStream", "Uint8Array", "ArrayBuffer"]) w[name] = globalThis[name];
      },
    });
    const doc = dom.window.document;
    let got = "";
    try {
      await wait(50);
      doc.querySelector("#sample").click();
      for (let i = 0; i < 900 && !got; i++) { await wait(50); got = flat(doc.querySelector(".verdict p:last-child")?.textContent || ""); }
    } catch (e) { errors.push(e.message); }
    const right = got.startsWith(flat(tool.expect));
    if (!right || errors.length || sent.length) failed++;
    console.log(`${right && !errors.length && !sent.length ? "ok  " : "FAIL"} ${path}`);
    if (!right) console.log(`       expected: ${tool.expect}\n       got:      ${got.slice(0, 160) || "(nothing)"}`);
    for (const e of errors.slice(0, 3)) console.log("       page error:", e.slice(0, 200));
    for (const s of sent) console.log("       tried to send:", s);
    dom.window.close();
  }
}
if (!ran) { console.log("NOT CHECKED: no tool in tools/checks.json has that name."); process.exit(2); }
console.log(`\nRESULT: ${failed ? "FAILED" : "PASSED"} (${ran} sample runs, ${failed} wrong)`);
process.exit(failed ? 1 : 0);
