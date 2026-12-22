// Where this copy of the site keeps its ledger.
//
//   ''                                             browser-only mode: the ledger is simulated in the visitor's own browser.
//   'https://second-gift.<subdomain>.workers.dev'  server mode: the ledger is kept by the server in server/, which signs
//                                                  the links, checks every payment event and records each payment once.
//
// Set this to the address `npx wrangler deploy` prints for the server, then publish the site again.
export const API_BASE = '';
