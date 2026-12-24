// The pages' store and the timer that asks the server for news. Both run here without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeStore } from '../site/js/core/store.js';
import { poller } from '../site/js/core/poll.js';

/** A stand-in for localStorage that takes `room` characters and then refuses, as a full browser store does. */
function disk(room) {
  const d = {};
  const used = () => Object.entries(d).reduce((n, [k, v]) => n + k.length + v.length, 0);
  Object.defineProperties(d, {
    getItem: { value: (k) => (Object.hasOwn(d, k) ? d[k] : null) },
    setItem: { value: (k, v) => { if (used() - (Object.hasOwn(d, k) ? k.length + d[k].length : 0) + k.length + v.length > room) throw new Error('QuotaExceededError'); d[k] = v; } },
    removeItem: { value: (k) => { delete d[k]; } },
  });
  return d;
}

test('a list too large for the browser is kept in memory, and nothing else is lost with it', () => {
  const d = disk(400), store = makeStore(d, 'sg:');
  assert.equal(store.set('settings', { budget: 25 }), true);
  assert.equal(store.set('appeals', [{ appealId: 'ap_1' }]), true);
  assert.equal(store.set('donors', [{ id: 'old' }]), true);
  // The new list does not fit.
  const big = Array.from({ length: 60 }, (_, i) => ({ id: 'donor-' + i }));
  assert.equal(store.set('donors', big), false);
  assert.deepEqual(store.get('donors'), big, 'the page goes on with the list it was given');
  assert.deepEqual(store.get('settings'), { budget: 25 }, 'settings saved before are still read');
  assert.deepEqual(store.get('appeals'), [{ appealId: 'ap_1' }], 'so are the links');
  assert.equal(d.getItem('sg:donors'), null, 'the older list is not left behind to come back after a reload');
  assert.deepEqual(store.unsaved(), ['donors']);
  assert.equal(store.persistent(), true, 'the browser does keep things: only this one value is too large');
  // Small values still go to the browser, and a list that fits again is saved again.
  assert.equal(store.set('settings', { budget: 30 }), true);
  assert.equal(store.set('donors', [{ id: 'a' }]), true);
  assert.deepEqual(store.unsaved(), []);
  assert.equal(JSON.parse(d.getItem('sg:donors'))[0].id, 'a');
  store.remove('donors');
  assert.equal(store.get('donors', 'none'), 'none');
});

test('with no storage at all everything lives in memory, and the store says so', () => {
  const store = makeStore(null, 'sg:');
  assert.equal(store.persistent(), false);
  assert.equal(store.set('settings', { budget: 5 }), false);
  assert.deepEqual(store.get('settings'), { budget: 5 });
  store.clearAll();
  assert.equal(store.get('settings'), undefined);
});

/** A window, a document and a clock that a test moves by hand. */
function fakeEnv() {
  const listeners = { win: {}, doc: {} }, timers = new Map();
  let clock = 1_000_000, nextId = 1;
  const on = (where) => ({ addEventListener: (name, f) => { (listeners[where][name] ??= []).push(f); } });
  const env = {
    win: on('win'), doc: { ...on('doc'), visibilityState: 'visible' }, now: () => clock,
    setTimeout: (f, ms) => { const id = nextId++; timers.set(id, { f, at: clock + ms }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
  };
  return {
    env, timers,
    fire: (where, name) => { for (const f of listeners[where][name] ?? []) f(); },
    show: function (state) { env.doc.visibilityState = state; this.fire('doc', 'visibilitychange'); },
    /** Moves the clock on and runs every timer that falls due, in order. */
    advance: async (ms) => {
      const end = clock + ms;
      for (;;) {
        const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        clock = next[1].at; timers.delete(next[0]); next[1].f();
        await new Promise((r) => setImmediate(r));
      }
      clock = end;
    },
  };
}

test('a page that was hidden asks the server again when it comes back, and keeps asking', async () => {
  const world = fakeEnv();
  let looks = 0, running = 0, most = 0;
  const look = async () => { looks += 1; running += 1; most = Math.max(most, running); await new Promise((r) => setImmediate(r)); running -= 1; return false; };
  poller(look, { env: world.env });
  await world.advance(5_000);
  assert.equal(looks, 1, 'the first look comes after five seconds');
  // The person opens the donor's link in another tab, then comes back: three times over.
  for (let round = 1; round <= 3; round++) {
    world.show('hidden');
    assert.equal(world.timers.size, 0, 'nothing is asked while the page is out of view');
    await world.advance(60_000);
    assert.equal(looks, 2 * round - 1);
    world.show('visible');
    await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
    assert.equal(looks, 2 * round, 'coming back asks at once');
    assert.equal(world.timers.size, 1, 'and exactly one next look is planned');
    await world.advance(5_000);
    assert.equal(looks, 2 * round + 1, 'and the five-second rhythm carries on');
  }
  // Focus and clicks while a look is planned do not add looks of their own.
  for (let i = 0; i < 5; i++) { world.fire('win', 'focus'); world.fire('win', 'pointerdown'); }
  assert.equal(world.timers.size, 1);
  assert.equal(most, 1, 'never two looks at the same time');
});

test('a forgotten tab stops asking, and one touch starts it again', async () => {
  const world = fakeEnv();
  let looks = 0;
  poller(async () => { looks += 1; return false; }, { env: world.env });
  await world.advance(16 * 60_000);
  const after = looks;
  assert.equal(world.timers.size, 0, 'after a quarter of an hour without a touch nothing is planned');
  await world.advance(60 * 60_000);
  assert.equal(looks, after);
  world.fire('win', 'pointerdown');
  await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
  assert.equal(looks, after + 1);
  assert.equal(world.timers.size, 1);
});

test('news and faults reach the page, and a fault does not stop the asking', async () => {
  const world = fakeEnv(), seen = [];
  let n = 0;
  poller(async () => { n += 1; if (n === 2) throw new Error('down'); return n === 1; }, { env: world.env, onNews: () => seen.push('news'), onError: (e) => seen.push(e.message) });
  await world.advance(5_000); await world.advance(5_000); await world.advance(5_000);
  assert.deepEqual(seen, ['news', 'down']);
  assert.equal(n, 3);
});
