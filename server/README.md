# Second Gift: the server

The site in `site/` works without a server: in **browser-only mode** the ledger, the signing key and the simulated bank
all live in the visitor's browser. That is enough to try the product, and it is honest about it in the footer of every
page, but a page that holds the key can forge anything.

This folder is the other half. In **server mode**:

- the server signs every appeal link, and the pages hold no key;
- a gift is recorded only from a payment event the server has verified (signature, signing time within five minutes,
  currency, collecting account, amount), and the same event delivered twice is counted once;
- the ledger is kept in a database, append-only, with unique constraints so that one payment cannot be recorded twice
  even by simultaneous requests;
- the limits (per link, per network address) are counted on the server, where a page cannot clear them;
- the fundraiser's pages and the donor's page follow the same ledger from different devices.

It is one Cloudflare Worker and one D1 database, with no runtime dependencies. It imports the same ledger, payment and
rule code the browser uses (`../site/js/core/`), so there is one implementation of each rule.

**Everything is still a demo.** The default bank is simulated. Optionally, gifts can go through Billplz's *sandbox*
(test money, no real bank). No real money moves, and the server refuses to talk to any Billplz host other than the
sandbox one.

## What it does not do

- **No sign-in.** Each visitor gets a "demo space" of their own, and whoever holds that space's key in their browser
  is its fundraiser, its bill checker and its payer at once. That is right for a public demo and wrong for real money.
  A real deployment needs staff accounts and roles.
- **Limits are per network address, within a space.** In a real deployment, with one space, people behind one shared
  address share a counter, and a script that changes address with each request gets past the counters that are not
  per link. A real deployment should add the payment provider's own fraud screening. In the demo every visitor has a
  space, so people on one Wi-Fi do not use up each other's tries.
- **It sends no messages.** The site writes the appeal text; the organisation sends it with the tool it already uses.

## Deploy it (about 10 minutes, free plan)

You need a Cloudflare account (free) and Node.js 22 or newer. Creating the account and accepting Cloudflare's terms
is yours to do; nothing in this repository does it for you.

```bash
cd server
npm install
npx wrangler login      # opens a browser window to sign in to Cloudflare
npx wrangler deploy     # creates the Worker and its database, and prints the server's address
```

`wrangler.jsonc` carries the id of the public demo's database, which lives in its owner's Cloudflare account. **To
deploy to an account of your own, delete the `database_id` line first.** The first deploy then creates a D1 database
for the `DB` binding and writes its id into `wrangler.jsonc`. Keep that change: commit it, so that later deploys use
the same database. The id is an identifier, not a secret.
If your account has no `workers.dev` subdomain yet, Wrangler asks you to choose one: type one name only (lower-case
letters, digits, hyphens), not an address.

Run these commands inside `server/`. Started anywhere else, `wrangler deploy` finds no configuration and offers to
set the folder up as a new project: it asks what to name your Worker and which framework you use. If you see those
questions, cancel with Ctrl+C and change into `server/` first. According to Cloudflare's documentation it changes no
file before you confirm.

Then give the server its signing secret: any random text of 32 characters or more. Generate one and paste it when
asked. It is stored by Cloudflare, encrypted, and never appears in this repository.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npx wrangler secret put SIGNING_SECRET
```

Until the secret is set, the server answers "The server is not set up yet: its signing secret is missing." and
records nothing.

## Check it

From the repository's root folder, with the address `wrangler deploy` printed. That address has three parts: the
Worker's name, the `workers.dev` subdomain of your Cloudflare account, and `workers.dev`. Use the whole line;
`https://second-gift.workers.dev` on its own is nobody's server. If the line has scrolled away, run
`npx wrangler deploy` again (it does not create a second database), or look in Cloudflare's dashboard under
Workers & Pages, the Worker, Settings, Domains & Routes.

```bash
npm run check-server -- https://second-gift.YOUR-SUBDOMAIN.workers.dev
```

This starts one demo space, walks a gift through it (a link edited by hand, a made-up payment confirmation, six
simultaneous "pay" clicks, a payout), then tries the rules that came with version 1.0.4 (no refund by a click once
the clinic was paid, one link when two requests for one donor arrive together, the same link when a request is sent
again, a gift above its bill set aside whole), checks every answer, and deletes the space again. All 32 lines should
say `ok`. A run writes about 160 database rows. A server that is a version behind fails the newer checks, and the
script then says to deploy again.

## Connect the site

1. In `site/config.js`, set `SITE` to your site's origin (for example `https://your-name.github.io`) and `SERVER` to
   the server's address (`https://second-gift.YOUR-SUBDOMAIN.workers.dev`). Pages served from that origin use the
   server. A copy of the pages served from anywhere else, such as `npm run serve` on your own machine, runs in
   browser-only mode, because the server would not answer it.
2. If the site is not at `https://jiangboyu66.github.io/kaggle-pet`, change `SITE_URL` and `ALLOWED_ORIGINS` in
   `wrangler.jsonc` to where it is, and run `npx wrangler deploy` again. Only the origins listed there may call the
   server from a browser.
3. Publish the site again (`bash scripts/publish-pages.sh`). The footer of every page now says "Server mode".

To go back, set `SERVER` to `''` and publish again. Nothing else changes.

## Billplz sandbox (optional)

With three more secrets the fundraiser can choose "Billplz sandbox" on the "Bills and ledger" page, and a donor's
checkout then goes through Billplz's test environment instead of the simulated bank.

1. Open a **sandbox** account at <https://www.billplz-sandbox.com>. Sandbox and production are separate accounts;
   this server only ever calls the sandbox.
2. Create a collection there and note its id.
3. From the sandbox account's settings page, copy the API secret key and the X Signature key.
4. Set them on the server:

```bash
npx wrangler secret put BILLPLZ_API_KEY
npx wrangler secret put BILLPLZ_COLLECTION_ID
npx wrangler secret put BILLPLZ_X_SIGNATURE_KEY
```

`npm run check-server` then lists `billplz-sandbox` among the providers. Nothing has to be configured on Billplz's
side for callbacks: the server gives each bill its own callback and return address.

How a Billplz payment is recorded: the callback and the browser's return are treated as hints only. On either, the
server fetches the bill from Billplz with its own key and records what Billplz says about it (paid or not, how much,
to which collection). The fee shown for such a gift is an estimate from Billplz's published price list and is marked
as one, because the bill itself does not carry the fee.

**Not yet verified:** this adapter passes Billplz's three published signature examples and is tested against a
stand-in that follows the published API, but it has not been run against Billplz's real sandbox. Do one test gift
after setting the keys, before showing it to anyone.

## Limits, and what happens at them

| Limit | Value | At the limit |
|---|---|---|
| Ledger lines per demo space | 600 | The space says it is full; start a new demo |
| New demo spaces per network address per day | 30 | "Too many demo spaces were started from this network today." The site offers the browser-only demo |
| New demo spaces per day, all visitors | 400 | "Try again tomorrow, or use the browser-only demo." |
| Database rows written per day, all visitors | 70,000 | The server says it has reached today's limit and records nothing until 00:00 UTC |
| Database rows written per day from one network address | 6,000 (about 200 gifts) | "Your network has used its share of this demo's free database allowance for today." Other addresses carry on |
| Pledges from one network address in one space | 5 in 10 minutes | "Too many attempts from this device. Try again in a few minutes." |
| Failed payments from one network address in one space | 4 in an hour | "Too many failed payments from this device." |
| Idle time before a demo space is deleted | 30 days | Its links stop working |
| Appeal links | valid 30 days, 3 payment tries per link per day | The donor's page says so |

The daily ceiling sits below Cloudflare's free allowance for D1 (100,000 rows written a day, 5 million read) and
Workers (100,000 requests a day). On the free plan Cloudflare does not charge when an allowance is used up: requests
fail until the next day (00:00 UTC, 08:00 in Malaysia). The site then shows "Not connected" and nothing as recorded,
and offers the visitor the browser-only demo as a choice.
The free plan needs no payment method, so there is no bill to cap. If you move to a paid plan, set a spending alert
first.

## About the workers.dev address

Two things Cloudflare's documentation says about addresses under `workers.dev` (the page "workers.dev" in the Workers
documentation, read 22 December 2026):

- **A program that does not say who it is can be turned away.** Cloudflare's Browser Integrity Check runs on every
  request to a `workers.dev` address and cannot be switched off there. A program that announces itself with a
  library's default name can get "error 1010" before its request reaches this server, and the refusal does not show
  in the server's logs. Browsers are not affected. `check-server` sends a name of its own for this reason; an uptime
  checker or any other tool that calls the server should do the same. **Not tested:** whether the callback that
  Billplz's sandbox sends passes this check. If it did not, a gift would still be recorded when the donor's browser
  comes back from Billplz (see "How a Billplz payment is recorded" above), and would be missed only if the donor
  closed the page before coming back.
- **It is meant for small projects.** The documentation describes `workers.dev` as for personal or hobby projects that
  are not business-critical, and recommends a route or a custom domain for production. That fits a competition demo.
  An organisation that uses this for real should put the server on a domain it owns, where it also controls that
  check.

## Develop and test

```bash
npm test                # from the repository root: unit tests, including the server against an in-memory database
npx wrangler dev        # from server/: the server on http://127.0.0.1:8787 in Cloudflare's local runtime
npm run e2e:server      # from the root: a real browser drives the site against that local runtime, two devices
```

For `wrangler dev`, put local values in `server/.dev.vars` (ignored by Git):

```
SIGNING_SECRET=<any 32+ characters, for local use only>
ALLOWED_ORIGINS=http://127.0.0.1:8080
SITE_URL=http://127.0.0.1:8080
```

## API in one table

| Who | Call | What it does |
|---|---|---|
| Anyone | `GET /api/health` | Is the server set up, which providers it offers, today's usage |
| Fundraiser's browser | `POST /api/spaces` | Starts a demo space; returns its key once |
| | `GET /api/spaces/:id/entries` | The ledger's lines |
| | `POST /api/spaces/:id/commands` | Bills, checks, payouts, refunds, choice of provider |
| | `POST /api/spaces/:id/appeals` | Signs appeal links |
| | `POST /api/spaces/:id/delete` | Removes the space |
| Donor's page (authorised by the signed link) | `POST /api/donor/open`, `/pledge`, `/settle`, `/answer` | See the bill, start a checkout, tell the simulated bank the outcome, say "not this time" or "don't ask me again" |
| Payment provider | `POST /api/webhooks/simulated`, `/api/webhooks/billplz` | A signed payment event |

Secrets never go into the repository, the site, a log line or an error message. The server stores a hash of each
demo space's key and a hash of the caller's network address, not the values themselves.
