// One question at a time, with a line of steps above it. The questions stand in the page (data-q, and data-step for the
// step they belong to); this file moves between them. Choosing an answer with a click goes on to the next question by
// itself; from the keyboard, where an arrow key already chooses, the person moves on when they want to.
import { h, fill } from '../app.js';
import { calm } from './parts.js';

export function quiz(root) {
  const questions = [...root.querySelectorAll('[data-q]')], line = root.querySelector('.steps'), pictures = [...root.querySelectorAll('.quiz-art img')];
  const [back, next] = ['.back', '.next'].map((c) => root.querySelector('.quiz-foot ' + c));
  const steps = [...new Set(questions.map((q) => q.dataset.step))];
  let at = 0, seen = 0, timer = 0;

  function draw() {
    const step = steps.indexOf(questions[at].dataset.step), mine = questions.filter((q) => q.dataset.step === steps[step]);
    for (const [i, li] of [...line.children].entries()) {
      const parts = questions.filter((q) => q.dataset.step === steps[i]);
      li.className = i === step ? 'now' : i < step || parts.every((q) => questions.indexOf(q) <= seen) ? 'done' : '';
      li.firstChild.toggleAttribute('aria-current', false);
      if (i === step) li.firstChild.setAttribute('aria-current', 'step');
      // The line to the next step fills in parts, one for each question of this step.
      li.style.setProperty('--part', i < step ? '100%' : i === step ? `${Math.round((100 * (mine.indexOf(questions[at]) + 1)) / (mine.length + 1))}%` : '0%');
    }
    for (const img of pictures) img.classList.toggle('on', img.dataset.for === steps[step]);
    back.disabled = at === 0;
    next.disabled = at === questions.length - 1;
  }
  /** Shows one question. `focus` puts the keyboard and a screen reader on it. */
  function go(id, { focus = false } = {}) {
    clearTimeout(timer);
    const to = typeof id === 'number' ? id : questions.findIndex((q) => q.dataset.q === id);
    if (to < 0 || to >= questions.length) return;
    const way = to < at ? ' back' : '';
    for (const [i, q] of questions.entries()) { q.hidden = i !== to; q.classList.remove('on', 'back'); }
    if (to !== at) questions[to].className += ' on' + way;
    at = to;
    seen = Math.max(seen, at);
    draw();
    if (focus) questions[at].querySelector('h3').focus({ preventScroll: true });
  }
  fill(line, steps.map((name, i) => h('li', {}, h('button', { type: 'button', onclick: () => go(questions.findIndex((q) => q.dataset.step === name), { focus: true }) }, h('i', { 'aria-hidden': 'true' }, i + 1), h('span', {}, name)))));
  for (const q of questions) q.querySelector('h3').tabIndex = -1;
  back.onclick = () => go(at - 1, { focus: true });
  next.onclick = () => go(at + 1, { focus: true });
  // A click with the mouse or a finger on an answer: a moment to see it chosen, then the next question.
  root.addEventListener('click', (e) => {
    if (e.target.matches('.answer input') && e.detail > 0 && at < questions.length - 1) { const from = at; clearTimeout(timer); timer = setTimeout(() => { if (at === from) go(at + 1); }, calm() ? 0 : 320); }
  });
  go(0);
  return { go, now: () => questions[at].dataset.q };
}

/** Answers as wide pills. `list` holds [value, words, a few more words]; `pick` is called with the value chosen. */
export function answers(box, name, list, value, pick) {
  fill(box, list.map(([v, words, more, img]) => h('label', { class: 'answer' },
    h('input', { type: 'radio', name, value: v, checked: String(v) === String(value), onchange: () => pick(v) }),
    h('span', {}, img, h('b', {}, words), more ? h('small', {}, more) : null))));
}
/** Shows which answer holds after the value was changed somewhere else, for example typed into a field. */
export const tick = (box, value) => { for (const i of box.querySelectorAll('input')) i.checked = i.value === String(value); };
