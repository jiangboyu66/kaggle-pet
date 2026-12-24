// When an open page asks the server for news. Kept apart from the page so that a test can drive the clock.

/**
 * The timing of `watch`, apart from the server so that a test can drive it. At most one look runs at a time and at most
 * one is waiting. A page that goes out of view stops asking; when it comes back it asks at once and carries on, however
 * often it was hidden. `env` stands in for the window, the document and the clock in a test.
 */
export function poller(look, { onNews = () => {}, onError = () => {}, env = { win: window, doc: document, now: Date.now, setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t) } } = {}) {
  const { win, doc, now } = env;
  let active = now(), timer = null, busy = false;
  const visible = () => doc.visibilityState === 'visible';
  const due = () => { const idle = now() - active; return idle < 3 * 60_000 ? 5_000 : idle < 15 * 60_000 ? 20_000 : null; };
  // The timer's id is forgotten whenever the timer is stopped: an id left behind would look like a look still to come.
  const stop = () => { if (timer !== null) env.clearTimeout(timer); timer = null; };
  const plan = () => { stop(); const wait = due(); if (wait && visible()) timer = env.setTimeout(tick, wait); };
  const tick = async () => {
    timer = null;
    if (busy) return;
    busy = true;
    try { if (await look()) onNews(); } catch (err) { onError(err); } finally { busy = false; plan(); }
  };
  const wake = () => { active = now(); if (visible() && timer === null && !busy) tick(); };
  for (const name of ['pointerdown', 'keydown', 'focus']) win.addEventListener(name, wake, { passive: true });
  doc.addEventListener('visibilitychange', () => { stop(); if (visible()) wake(); });
  plan();
}
