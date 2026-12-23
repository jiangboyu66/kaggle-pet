// Where this copy of the site keeps its ledger.
//
// The public demo, served from SITE, is in server mode: the server in server/, deployed at SERVER, signs the links,
// checks every payment event and records each payment once. That server answers pages from SITE only. A copy of
// these pages served from anywhere else (your own machine, a fork) therefore runs in browser-only mode, where the
// ledger is simulated in the visitor's own browser. The footer of every page says which mode it is in.
//
// To run a copy of your own in server mode: deploy server/ (see server/README.md), then put your site's origin and
// your server's address here. To put the public demo back in browser-only mode: set SERVER to ''.
const SITE = 'https://jiangboyu66.github.io';
const SERVER = 'https://second-gift.second-gift.workers.dev';

export const API_BASE = SERVER && globalThis.location?.origin === SITE ? SERVER : '';
