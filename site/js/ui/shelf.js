// A row of cards that scrolls sideways: by touch, trackpad or keyboard, and with two round buttons under it.

/** Wires the buttons of one row. They are shown only while the row holds more than fits, and are off at its two ends. */
export function shelf(track, nav) {
  const [back, on] = nav.querySelectorAll('button');
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const update = () => {
    const more = track.scrollWidth - track.clientWidth, last = track.lastElementChild;
    // On a wide screen the row runs past the page's margin to the window's edge, so every card may be in view although the row could still move.
    const fits = !last || last.getBoundingClientRect().right - track.getBoundingClientRect().left + track.scrollLeft <= track.clientWidth;
    if (fits) track.scrollLeft = 0;
    track.classList.toggle('fits', fits);
    nav.hidden = fits;
    back.disabled = track.scrollLeft < 8;
    on.disabled = track.scrollLeft > more - 8;
  };
  const step = (way) => {
    const card = track.firstElementChild?.getBoundingClientRect().width ?? 300;
    track.scrollBy({ left: way * Math.max(card, track.clientWidth - card), behavior: calm() ? 'auto' : 'smooth' });
  };
  back.onclick = () => step(-1);
  on.onclick = () => step(1);
  track.addEventListener('scroll', update, { passive: true });
  if (globalThis.ResizeObserver) new ResizeObserver(update).observe(track); else window.addEventListener('resize', update);
  update();
  return update;
}
