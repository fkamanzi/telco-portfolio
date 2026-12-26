/* Counts visits to this site as daily totals. No names, no cookies, no IP addresses, no visitor number, never a file name or its contents.
   What is counted, and the switch to turn it off: /privacy/ */
(function () {
  "use strict";
  var N = navigator, L = location, me = document.currentScript, KEY = "saano_visits", mode = "";
  try { mode = localStorage.getItem(KEY) || ""; } catch (e) {}
  if (N.globalPrivacyControl === true || N.doNotTrack === "1" || window.doNotTrack === "1") mode = "off";
  var via = "";
  try {
    var q = new URLSearchParams(L.search);
    if (q.has("via")) {
      via = (q.get("via") || "").toLowerCase(); q["delete"]("via"); var rest = q.toString();
      history.replaceState(history.state, "", L.pathname + (rest ? "?" + rest : "") + L.hash);
    }
  } catch (e) {}
  if (mode === "off" || !N.sendBeacon || !/^https?:$/.test(L.protocol)) return;

  var missing = me && me.getAttribute("data-page") === "not-found", sent = {};
  var page = missing ? "/not-found" : L.pathname.replace(/index\.html$/, "");
  function send(o) {
    o.p = page; if (mode === "own") o.own = 1; if (N.webdriver) o.auto = 1;
    try { N.sendBeacon("/visits", new Blob([JSON.stringify(o)], { type: "application/json" })); } catch (e) {}
  }
  function step(w) { if (!sent[w]) { sent[w] = 1; send({ k: "step", w: w }); } }
  function click(w) { if (!sent["c" + w]) { sent["c" + w] = 1; send({ k: "click", w: w }); } }
  function from() {
    try {
      if (!document.referrer) return "";
      var r = new URL(document.referrer);
      if (r.host === L.host) return /^\/t\//.test(r.pathname) ? "trial-link" : "inside";
      return r.hostname;
    } catch (e) { return ""; }
  }
  function start() { send({ k: "open", s: from(), v: missing ? L.pathname : via }); }
  if (document.prerendering) document.addEventListener("prerenderingchange", start, { once: true }); else start();

  /* How far down the page */
  var tall = function () { return document.documentElement.scrollHeight - innerHeight; };
  addEventListener("scroll", function () {
    var t = tall(); if (t < 200) return;
    var y = scrollY / t; if (y > .5) step("half-read"); if (y > .92) step("end-read");
  }, { passive: true });
  var pr = document.getElementById("prices");
  if (pr && window.IntersectionObserver) new IntersectionObserver(function (es, ob) {
    if (es[0].isIntersecting) { ob.disconnect(); step("prices-seen"); }
  }).observe(pr);

  /* Home page: the problem picked, the sector opened and the introduction video started, as plain daily totals */
  document.addEventListener("saano-step", function (e) { if (/^(need|for)-[a-z]{2,8}$|^list-kept$|^(video|tour)-play$/.test(e.detail || "")) step(e.detail); });

  /* Contact and price links */
  function onLink(ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null; if (!a) return;
    var h = a.getAttribute("href") || "";
    if (a.hasAttribute("data-ep") && ev.type === "click" && !(ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey)) { step("video-play"); return; }
    if (/wa\.me\/|api\.whatsapp\.com/.test(h)) click("whatsapp");
    else if (/^mailto:/i.test(h)) click("email");
    else if (/^tel:/i.test(h)) click("call");
    else if (/#prices$/.test(h)) click("prices");
    else if (/github\.com\//.test(h)) click(/\bstar\b/i.test(a.textContent) ? "github-star" : "github");
    else if (/linkedin\.com\/company\/saano/.test(h)) click("linkedin-follow");
    else if (/linkedin\.com\//.test(h)) click("linkedin");
    else if (/youtube\.com\/(@SAANO|channel\/UC08ML4)/.test(h)) click(/sub_confirmation/.test(h) ? "youtube-subscribe" : "youtube-channel");
    else if (/youtube\.com\/|youtu\.be\//.test(h)) click("youtube");
    else if (a.hasAttribute("download") || /\.(pdf|zip|csv|xlsx)$/i.test(h)) click("download");
  }
  document.addEventListener("click", onLink, true);
  document.addEventListener("auxclick", function (e) { if (e.button === 1) onLink(e); }, true);

  /* A fault in the page: only the line number, never the message */
  addEventListener("error", function (e) {
    if (e.filename && e.filename.indexOf(L.origin) === 0) step("script-error-" + (e.lineno | 0));
  });

  /* Tools: sample or own file, and whether a result came out */
  var $ = function (id) { return document.getElementById(id); }, run = "", told = false;
  var box = $("unlock"), rep = $("report"), err = $("err"), gate = $("gate"), runs = $("runs"), main = $("main");
  var classic = !!(box && rep && $("sample")), panel = !classic && !!($("rail") && main);
  if (!classic && !panel) return;
  function code() {
    try {
      var c = JSON.parse(localStorage.getItem("fk_codes") || "null"), s = (c && c.length ? c[0] : c || {}).c;
      var b = s.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); while (b.length % 4) b += "=";
      return /"n":"([A-Za-z0-9]{4,12})"/.exec(atob(b))[1];
    } catch (e) { return ""; }
  }
  function ended(w) {
    if (!run) return; var r = run; run = "";
    step(w + "-" + r);
    if (r === "own" && classic && told && mode !== "own") { var c = code(); if (c) send({ k: "trial", c: c, w: w }); }
  }
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest("button") : null; if (!b) return;
    if (b.id === "sample" || (panel && /^(re)?load (the )?(demo|sample)/i.test(b.textContent.trim()))) { run = "sample"; step("sample"); }
    if (b.id === "pdf" || b.id === "copy") step("saved");
  }, true);
  function own() { run = "own"; step("own-file"); }
  document.addEventListener("change", function (e) { var t = e.target; if (t && t.type === "file" && t.files && t.files.length) own(); }, true);
  document.addEventListener("drop", function (e) { var d = e.dataTransfer; if (d && d.files && d.files.length) own(); }, true);
  if (!window.MutationObserver) return;
  if (panel) {
    new MutationObserver(function () {
      if (run && main.querySelector('[role="tablist"]') && !main.querySelector(".empty")) ended("result");
    }).observe(main, { childList: true, subtree: true });
    return;
  }
  new MutationObserver(function () { if (rep.firstChild) ended("result"); }).observe(rep, { childList: true });
  if (err) new MutationObserver(function () { if (!err.hidden) ended("error"); }).observe(err, { attributes: true, attributeFilter: ["hidden"] });
  if (gate) new MutationObserver(function () { if (!gate.hidden) step("trial-ended"); }).observe(gate, { attributes: true, attributeFilter: ["hidden"] });
  new MutationObserver(function () { if (!box.hidden) step("code-box"); }).observe(box, { attributes: true, attributeFilter: ["hidden"] });

  /* Trial codes: say what is recorded before a code is used. Nothing is recorded for a code until this note has been on screen. */
  function note() {
    var p = document.createElement("p"), b = document.createElement("button"), a = document.createElement("a");
    p.style.cssText = "margin:12px 0;max-width:72ch;font-size:13.5px;line-height:1.5;opacity:.85";
    p.appendChild(document.createTextNode("When you run your own file with a trial code, SAANO records the code, the tool, the hour and whether it gave a result, to fix faults and see which trials are in use. Your file, its name and its contents are never sent. "));
    a.href = "/privacy/#trial"; a.textContent = "Privacy"; a.style.color = "inherit"; p.appendChild(a);
    p.appendChild(document.createTextNode(" · "));
    b.type = "button"; b.textContent = "Don't record on this device";
    b.style.cssText = "font:inherit;color:inherit;background:none;border:0;padding:4px 0;text-decoration:underline;cursor:pointer";
    b.addEventListener("click", function () {
      try { localStorage.setItem(KEY, "off"); } catch (e) {}
      told = false; mode = "off"; send = function () {};
      notes.forEach(function (n) { n.textContent = "Nothing is recorded on this device. Your code works as before."; });
    });
    p.appendChild(b);
    if (window.IntersectionObserver) new IntersectionObserver(function (es) { if (es[0].isIntersecting && mode !== "off") told = true; }, { threshold: .5 }).observe(p);
    return p;
  }
  var n1 = note(), n2 = note(), notes = [n1, n2], form = $("uform");
  if (form) box.insertBefore(n1, form);
  if (runs) {
    runs.parentNode.insertBefore(n2, runs.nextSibling);
    var show = function () { n2.hidden = !/Trial unlocked/.test(runs.textContent); }; show();
    new MutationObserver(show).observe(runs, { childList: true, subtree: true });
  }
})();
