/* Small page behaviours: copy BibTeX, highlight the current section in the nav, the video on a server without range requests. */
(function () {
'use strict';

/* ---- copy BibTeX ---- */
const btn = document.getElementById('copy-bibtex'), code = document.getElementById('bibtex');
if (btn && code) btn.addEventListener('click', async () => {
  const idle = btn.textContent;
  try { await navigator.clipboard.writeText(code.textContent.trim()); btn.textContent = 'Copied'; }
  catch (e) { const r = document.createRange(); r.selectNodeContents(code); const s = getSelection(); s.removeAllRanges(); s.addRange(r); btn.textContent = 'Press Ctrl+C'; }
  setTimeout(() => { btn.textContent = idle; }, 1600);
});

/* ---- video: seek on any server ----
   A browser seeks in a video with range requests. A server that has none (python3 -m http.server)
   leaves the position bar dead in Chrome. Before the first use the server is asked for one byte:
   if it answers with the whole file, the video is played from memory instead. */
document.querySelectorAll('video[data-video]').forEach(video => {
  let asked = false;
  const prepare = async () => {
    if (asked) return; asked = true;
    try {
      const r = await fetch(video.currentSrc || video.src, { headers: { Range: 'bytes=0-0' } });
      if (r.status === 206 || !r.ok) { if (r.body) r.body.cancel(); return; }
      const url = URL.createObjectURL(await r.blob()), t = video.currentTime, playing = !video.paused;
      video.src = url;
      if (t) video.currentTime = t;
      if (playing) video.play().catch(() => {});
    } catch (e) { /* the video stays on its file */ }
  };
  ['pointerenter', 'touchstart', 'focus', 'play'].forEach(ev => video.addEventListener(ev, prepare, { passive: true }));
});

/* ---- nav: mark the section in view ---- */
const links = [...document.querySelectorAll('.site-nav nav a[href^="#"]')];
const targets = links.map(a => document.getElementById(a.getAttribute('href').slice(1))).filter(Boolean);
if ('IntersectionObserver' in window && targets.length) {
  const io = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) links.forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + e.target.id));
  }, { rootMargin: '-35% 0px -60% 0px' });
  targets.forEach(t => io.observe(t));
}
})();
