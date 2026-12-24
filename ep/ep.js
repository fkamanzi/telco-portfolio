/* Play: the visitor's own press puts the YouTube player in place of the picture. Before that, nothing is asked of YouTube. */
document.addEventListener("click", function (e) {
  var a = e.target.closest ? e.target.closest("a[data-ep]") : null;
  if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  var card = a.closest(".ep"), f = document.createElement("iframe"), box = document.createElement("div"), y = document.createElement("a");
  f.src = "https://www.youtube-nocookie.com/embed/" + a.getAttribute("data-ep") + "?autoplay=1&playsinline=1&rel=0";
  f.title = a.getAttribute("data-title"); f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.allowFullscreen = true;
  f.referrerPolicy = "strict-origin-when-cross-origin";
  y.className = "ep-s"; y.href = a.href; y.target = "_blank"; y.rel = "noopener"; y.textContent = "Open it on YouTube"; y.style.marginLeft = "16px";
  card.querySelector(".ep-w").appendChild(y);
  box.className = "ep-v"; box.appendChild(f);
  card.classList.add("on"); a.replaceWith(box); f.focus({ preventScroll: true });
});
