// Runs scripted bots and simulated honest donors through the abuse checks and reports what was stopped.
// The simulation itself is site/js/core/abuse-sim.js, so that the "How it works" page can run the same code in a browser.
// Run: node scripts/abuse-sim.mjs
import { runAbuseSim } from '../site/js/core/abuse-sim.js';
export { runAbuseSim };

if (import.meta.url === `file://${process.argv[1]}`) {
  const t = runAbuseSim();
  console.log('group'.padEnd(34), 'attempts  allowed  to review  blocked');
  for (const [who, v] of Object.entries(t)) console.log(who.padEnd(34), String(v.attempts).padStart(8), String(v.allow).padStart(8), String(v.review).padStart(10), String(v.block).padStart(8));
  const h = t['honest donors (simulated)'];
  console.log(`\nhonest donors stopped or sent to review: ${h.review + h.block} of ${h.attempts} (${(100 * (h.review + h.block) / h.attempts).toFixed(2)}%)`);
}
