/* ==========================================================================
   Baseline comparison: one clip per take, chosen by the take buttons.
   Mounted on [data-compare]; takes in data/compare.js, markup in index.html,
   styles in css/site.css.

   A clip is fetched whole when its take is chosen (0.5 to 1.1 MB) and played
   from memory, so the position bar also works on a server without range
   requests (python3 -m http.server). Until then the still of the take shows.
   On a page opened from the disk (file://) the clip file is played directly.
   The clip plays while it is on screen and loops.
   ========================================================================== */
(function () {
'use strict';
const CFG = window.HAPTWIN_COMPARE;
if (!CFG) return;
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

function mount(root) {
  const $ = n => root.querySelector(`[data-el="${n}"]`);
  const video = $('video'), tabs = $('takes'), play = $('play'), track = $('track'), fill = $('fill'), time = $('time');
  const QS = new URLSearchParams(location.search);
  const takes = CFG.objects.flatMap(o => o.takes);
  const still = matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const st = { id: null, urls: {}, token: 0, want: !still, near: false, visible: false, scrub: false };

  tabs.innerHTML = CFG.objects.map(o => `<div style="flex:${o.takes.length} 1 0"><b>${o.title}</b>` +
    o.takes.map(t => `<button type="button" role="tab" data-id="${t.id}" aria-selected="false">${t.label}</button>`).join('') + '</div>').join('');
  tabs.addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (b && b.dataset.id !== st.id) { st.want = true; select(b.dataset.id); } });

  // ---------- the clip of a take ----------
  const sync = () => { if (!video.src) return; if (st.want && st.visible && !st.scrub) video.play().catch(() => {}); else video.pause(); };
  function select(id) {
    st.id = id; const token = ++st.token;
    tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', b.dataset.id === id));
    video.pause(); video.removeAttribute('src'); video.poster = `${CFG.base}${id}.webp`; video.load();
    show();
    if (st.near) fetchClip(id, token);
  }
  async function fetchClip(id, token) {
    try {
      if (!st.urls[id]) {
        try { const r = await fetch(`${CFG.base}${id}.mp4`); if (!r.ok) throw new Error(`${id}.mp4: ${r.status}`);
          st.urls[id] = URL.createObjectURL(await r.blob()); }
        catch (err) { st.urls[id] = new URL(`${CFG.base}${id}.mp4`, document.baseURI).href; }      // a page opened from the disk: the file itself
      }
      if (token !== st.token || video.src === st.urls[id]) return;
      video.src = st.urls[id];
      sync();
    } catch (err) { console.error(err); }
  }

  // ---------- play, pause, position ----------
  const toggle = () => { st.want = !st.want; sync(); };
  play.addEventListener('click', toggle);
  video.addEventListener('click', toggle);
  const seek = e => { const r = track.getBoundingClientRect(), d = video.duration;
    if (d) { video.currentTime = clamp((e.clientX - r.left) / r.width, 0, 1) * d; show(); } };
  track.addEventListener('pointerdown', e => { st.scrub = true; track.setPointerCapture(e.pointerId); sync(); seek(e); });
  track.addEventListener('pointermove', e => { if (st.scrub) seek(e); });
  const endScrub = () => { if (st.scrub) { st.scrub = false; sync(); } };
  track.addEventListener('pointerup', endScrub); track.addEventListener('pointercancel', endScrub);
  track.addEventListener('keydown', e => {
    if (e.key === ' ') { e.preventDefault(); toggle(); return; }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' || !video.duration) return;
    e.preventDefault(); video.currentTime = clamp(video.currentTime + (e.key === 'ArrowRight' ? 0.5 : -0.5), 0, video.duration); show();
  });
  function show() {
    const d = video.duration || 0, t = video.src ? video.currentTime : 0, f = d ? clamp(t / d, 0, 1) : 0;
    fill.style.width = `${(f * 100).toFixed(2)}%`;
    const label = `${t.toFixed(1)} s`; if (time.textContent !== label) time.textContent = label;
    track.setAttribute('aria-valuenow', Math.round(f * 100));
    play.dataset.playing = video.src && !video.paused ? '1' : '0';
  }
  (function loop() { requestAnimationFrame(loop); if (st.visible && video.src) show(); })();
  video.addEventListener('pause', show); video.addEventListener('play', show);

  // ---------- fetch the clip shortly before the block scrolls in, play it while it is on screen ----------
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && !st.near) { st.near = true; fetchClip(st.id, st.token); } }, { rootMargin: '600px 0px' }).observe(root);
    new IntersectionObserver(es => { st.visible = es[es.length - 1].isIntersecting; sync(); }, { threshold: 0.25 }).observe(video);
  } else { st.near = st.visible = true; }

  root._compare = st;          // state, for the console and the page tests
  select((takes.find(t => t.id === QS.get('take')) || takes[0]).id);
}

const boot = () => document.querySelectorAll('[data-compare]').forEach(mount);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
