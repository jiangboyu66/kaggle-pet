# Architecture decisions

Each decision says what we chose, what we did not, and when to switch. Documentation in this folder is CC BY 4.0.

The site runs in one of two modes, set in `site/config.js`. In **browser-only mode** everything happens in the visitor's browser. In **server mode** the server in `server/` signs the links, checks payment events and keeps the ledger. Decisions 1 to 18 hold in both modes unless they say otherwise; 19 to 23 are about the server. Since 23 December 2026 the public demo is in server mode. A copy of the pages served from anywhere else runs in browser-only mode, because the server answers the public site only.

## 1. Static site, model in the browser

**Chose:** plain HTML, CSS and ES modules served as static files, with the model evaluated in the page. The model file is 18 KB of JSON: 42 coefficients, the limits of each input, and the validation figures the pages show. Ranking 50,000 donors takes 1.1 s in Node on the build machine.
**Did not choose:** an inference API (a server to pay for, keep awake and secure) or an ONNX runtime (hundreds of kilobytes to run 42 coefficients).
**Switch when:** the model stops being a pair of linear models, or scoring must happen where the gift log lives because a group will not load it into a browser.

## 2. No build step

**Chose:** hand-written ES modules with JSDoc comments, loaded directly by the browser. The only dependency is `playwright-core`, used by one test.
**Did not choose:** React, a bundler or TypeScript compilation. They would add a build pipeline that someone has to keep working for a four-page site.
**Switch when:** the interface grows past a handful of views or a second developer joins. The `core/` modules have no page code and can move into a typed project unchanged.
**What it costs on a slow phone, and what we did about it.** Nothing bundles the modules, so the browser found them one link of the import chain at a time: four round trips before the donor's page could be used. We measured it in desktop Chrome with the processor slowed down and the network held back (`scripts/measure-phone.mjs`; an emulation, not a real phone). Served from this checkout, the donor's page was usable after 3.5 seconds with a processor 4× slower on 1,500 kbit/s and 560 ms a request, and after 11.7 seconds with a processor 6× slower on 400 kbit/s and 2,000 ms a request, and it was blank until then. Each page now names every module it needs in its head (`<link rel="modulepreload">`), so they are fetched together, and the donor's page carries one line of text of its own. The same two conditions now give 3.0 and 9.7 seconds, with the first text after 1.4 and 4.9. On the public demo in server mode, where the files are compressed and one call goes to the server, the figures on 23 December 2026 were 3.0 and 7.7 seconds, first text after 1.4 and 4.6; a gift under the slower condition showed its receipt 2.4 seconds after the tap on pay. `tests/pages.test.mjs` fails when a module is added to the code and not to a page's list. No real phone has been tried.
**What a new look cost there, and what we did about it** (23 December 2026, section 25). The pages were restyled three times that day. The first time, with a heading font and a larger stylesheet, the same measurement on the public demo first got worse: first text after 1.6 and 5.5 seconds, usable after 3.0 and 8.2. Three changes followed. The donor's page now carries the few styles its opening line needs and asks for the stylesheet after that line, in the body, so the line is painted when the page's own file has arrived (the script still waits for the stylesheet, so nothing else is drawn unstyled). The heading font is asked for last, after the code. The placeholder no longer fades in. Measured again on the public demo: first text after 0.7 and 2.1 seconds, usable after 3.0 and 8.1, a receipt 2.4 seconds after the tap on pay. The second look that evening kept those three changes. Its stylesheet is larger because the icons are written into it, its font is smaller, and the donor's page shows one drawing. Measured on the public demo at 19:21 Malaysia time: first text after 0.7 and 2.1 seconds, usable after 3.0 and 8.1, 77 KB in 18 requests, a receipt 2.4 seconds after the tap on pay. The third look, late that evening, shows a photograph of the animal instead of a drawing. The donor's page asks for it only after everything a gift needs, and it keeps the phone's own font for its text, so the second font is loaded by the other three pages only. Measured on the public demo at 23:20: first text after 0.7 and 2.2 seconds, usable after 3.0 and 8.3, 83 KB in 18 requests by then, a receipt 2.5 seconds after the tap on pay; the photograph follows, 50 KB for the bill that was measured, 133 KB in all. So the first words come sooner than before any new look, and on the slowest setting the Give button comes 0.6 seconds later than it did with no font and no picture. Two attempts on the way were wrong and are worth knowing. Not asking for the font at all left it on its way when the page was already usable, so the heading would have changed face in front of the donor. And the first version of the page's own styles used an id selector that outranked the stylesheet, which turned the greeting grey; a picture compared with the previous run showed it, and a unit test and a browser test now hold it.

## 3. Two small linear models, not gradient boosting

**Chose:** logistic regression for the chance of a gift and ridge regression for its size, on 20 inputs derived from the gift log.
**Did not choose:** gradient boosting on the same inputs (no gain beyond noise in cross-validation or on the holdout) or on all 470 columns (better, but built on US census fields a shelter does not have).
**Switch when:** a group's own data shows a tree model beating the linear one with an interval clear of zero.

## 4. Rules where there is no evidence

**Chose:** fixed, labelled rules for the suggested amount, the payment method, and who is never asked: anyone who gave in the last 90 days, anyone silent for over three years, anyone who opted out or whose file says they did not agree to be contacted, and anyone asked in the last 30 days.
**Did not choose:** models for amount, timing or matching. Neither dataset randomises timing; in the one experiment that randomised the suggested amount, asking for 25% or 50% more changed neither response nor revenue detectably (notebook, section 9); our uplift model for matching did not beat chance.
**Switch when:** the ledger has enough randomised asks to test an amount or timing policy.

## 5. Who holds the money

**Chose:** the collecting organisation (PetFinder.my or a registered shelter) is the merchant with the payment provider. Donor money goes from the donor to the provider to the organisation's own account. The software never holds funds; it records what happened and what should be paid to which clinic. The collecting organisation holds the money, including any surplus when gifts exceed a bill; the ledger shows that surplus against the rescuer for their next bill. "Paid out" is written when the organisation confirms it paid the clinic, only to the clinic named on the bill and never above the bill.
**Did not choose:** collecting into a platform account and paying out (a regulated activity), or paying individual rescuers directly (harder to verify, and open to impersonation).
**Switch when:** a provider offers split settlement straight to clinics at acceptable cost. The ledger already records the payee per payout.

## 6. Replaceable payment layer

**Chose:** one small interface: `createPayment()` returns a checkout, and the provider later sends a signed event that `verifyEvent()` checks. There are three implementations and none of them moves money. `SandboxProvider` runs in the page in browser-only mode. On the server the same class is the simulated bank, with its key kept as a secret. `server/src/billplz.js` is an adapter for Billplz's sandbox, and it refuses every Billplz host except the sandbox one.
**Did not choose:** calling a provider's SDK from page code (its keys would be in the page), or a second gateway (one adapter is enough to show that the interface holds).
**Switch when:** going live. Point the adapter at the provider's production host, under the collecting organisation's own account, on a deployment that has sign-in (see 20). The ledger does not change.
**Not yet verified:** the Billplz adapter passes Billplz's three published signature examples, and its tests run against a stand-in that follows the published API. It has not been run against Billplz's real sandbox.

## 7. Append-only, hash-chained ledger

**Chose:** every step is a new entry carrying the hash of the previous one. States are pledged, paid, allocated, disbursed, refunded, failed, with a fixed table of allowed moves. A callback is applied only after its signature is verified, and an event ID is applied once. Anything that does not fit (payment without a pledge, wrong amount, refund after payout) becomes a review entry instead of changing a balance. Bills, their checks, rescuer updates and opt-outs are entries on the same chain. No payout is recorded while the chain fails its own check, and a gift held for review does not count towards a bill until a person has looked.
**Did not choose:** a mutable "donations" table with a status column. It cannot show its own history.
**Switch when:** never for the model; the storage behind it should change (see 8).

## 8. Where the ledger lives

**Chose:** two places. `site/config.js` names the public site and the server: pages served from that site keep their ledger on the server, and any other copy of the pages keeps it in the browser.

- *Browser-only mode* (no server is named, or the pages are not served from the site that the server answers): the browser's localStorage. It cannot go down during judging, costs nothing and needs no account. The price is that each visitor has a ledger of their own and the signing key is in the page. The footer of every page says so. Writes from two tabs of one browser are serialised with the Web Locks API; without it two tabs could write the same sequence number and break the chain, which a test demonstrates.
- *Server mode* (the public demo): a D1 database behind the server in `server/`. The server runs the same `core/` modules, the key never reaches a page, and a gift made on a phone shows on the fundraiser's computer within seconds.

**When the server gives no answer:** the pages say "Not connected" and show nothing as recorded. The same note offers the visitor a way on: the browser-only demo, in a ledger of its own in that browser. It is a button and never happens by itself; it ends after 12 hours; the top and the footer of every page say which demo this is; one click goes back; and nothing done there reaches the server's ledger (`tests/e2e/server-flow.mjs`, step 10b). The same offer is made when the server has no room for one more demo space that day.
**Did not choose:** making the server the only mode. If the server were unreachable, or its free allowance used up for the day, a judge would find a dead demo. We also did not let server mode fall back to the browser by itself: a fallback that looks like success is worse than an error, because the visitor would take a ledger in their browser for the server's.
**Switch when:** real money is involved. Then server mode with sign-in is the minimum (see 20), and browser-only mode, with the offer of it, should be removed.

## 9. Hosting

**Chose for the demo:** GitHub Pages, published from the `gh-pages` branch by `scripts/publish-pages.sh`. It does not sleep or expire.
**Did not choose:** platforms with sleeping free tiers.
**Switch when:** going live. GitHub's own terms say Pages is not for sites that handle sensitive transactions or run as an online business, so a real deployment belongs on a host that allows it.

## 10. Signed appeal links

**Chose:** each link carries its donor, bill, suggested amounts and expiry, signed with HMAC-SHA256. An edited link is refused. In browser-only mode the page signs with a demo key that anyone can read. In server mode the server signs with a key derived from its secret, and the link is the donor's only credential: the donor's page needs nothing else to show the bill and start a checkout.
**Did not choose:** opaque IDs looked up on a server (they would not work in browser-only mode, and one link format serves both), or unsigned query parameters.
**Switch when:** links must be short enough to type. Then keep the appeal under a short ID on the server, which already stores one row per appeal.

## 11. Abuse checks

**Chose:** per-device and per-link rate limits, one ask per donor per 30 days, a block after repeated failed payments, and a review queue for very large, instant (under 0.8 s on the page) or out-of-range pledges. A checkout left open for 30 minutes is closed and no longer counts against its link. In server mode the same rules are counted in the database, per link and per network address within a space (the address is stored as a keyed hash, not as itself). A real deployment has one space, so there this is simply the address; in the demo, where every visitor has a space, people who share an address do not use up each other's tries. The time a donor spent on the page is the time the server saw since the link was first opened, never more than the page claims. So a page can neither clear a counter nor say it waited. The server also limits what one visitor can cost everyone else: 30 demo spaces per address a day, 600 ledger lines per space, 6,000 database rows written per address a day, and 70,000 rows written per day in total.
**Did not choose:** a CAPTCHA (a third-party script and a cost to honest donors) or a learned fraud model (no labelled fraud to train or test on).
**Switch when:** real traffic shows patient bots with ordinary amounts, which these rules cannot tell from people. Then add a challenge at checkout and rely on the provider's own fraud screening. Limits per network address also treat everyone behind one shared address as one visitor, and a script that changes address with each request gets past them; the limits per link still hold against it.
**What the first deployment taught:** version 1.0.0 counted these limits per address across all spaces. Running our own browser test four times in an hour from one small pool of addresses was enough to be refused for "too many failed payments". Five people trying the demo on one Wi-Fi would have blocked each other the same way, so version 1.0.2 counts within a space and adds the daily share per address. Checked on the deployed server once the owner had put 1.0.2 there: five runs of the same test within seven minutes, from the same addresses, all passed.

## 12. One model file, checked on both sides

**Chose:** the notebook writes `model.json` plus four fixture files. The JavaScript tests score 202 fixed feature vectors, rebuild features for 200 gift logs, score 200 whole donors from gift logs in another currency (very large gifts included), and recompute the blended ranking and the ranking check on four samples of real outcomes, and require the same numbers as Python to nine significant digits. They run in Node on the same ES modules the browser loads. The notebook also runs the app's code path on 19,879 real donors whose every gift is listed, and finds the same inputs for 99.8% of them. The settings the notebook chose (blend weight, the prior and minimum asks of the two self-checks) are in `model.json`, and a test fails if the app's constants differ. The notebook's last cell fetches the model file the live demo serves (or, where that address cannot be reached, the same file from the published branch) and re-scores the 96,367 holdout donors with it. A test refuses a model file made by a quick notebook run.
**Did not choose:** re-implementing the model by hand in the app.
**Switch when:** never; any new model must ship with its fixtures.

## 13. Rank by the model and a hand rule together

**Chose:** the default order is the average of two positions: the donor's position in the file by the model's expected gift and by the hand rule "largest past gift first", with weight 0.5 chosen in the notebook on development data. The model's estimates still set the amounts shown and decide who is not worth a paid message. "Model only" and "hand rule only" are switches.
**Did not choose:** ranking by the model alone. On unseen donors of the charity it was fitted on it was the best ranking we tried. On the whole file of a second charity it raised 37% less than the hand rule when the top 10% were asked and 17% less at the top 20%. Over both charities and four list sizes the blend was ahead of the rule in six of eight comparisons (two only just), level in two and behind in none. In one cut of the second file made afterwards it was behind at the top 20%, only just, so the hand rule stays a switch.
**Switch when:** a group with 10,000 or more asks sees the app's ranking check say the hand rule is ahead (use the rule), or has enough results to refit the model on its own donors (about 20,000 asks in the notebook's refit test; refitting is not built).

## 14. Two checks on a group's own results, sized by simulation

**Chose:** (a) a response-level estimate, gifts received over gifts the model expected, pulled towards 1 by a prior of half a gift and offered as a setting from 100 asks; (b) a ranking check that compares the top fifth under the ranking in use with the top fifth under the hand rule, paired, with a 95% interval, and stays silent below 10,000 finished appeals. Both thresholds come from simulations in the notebook on real outcomes. An appeal counts as finished when it was paid, when its link expired, or when the donor opted out.
**Did not choose:** switching rankings automatically, or showing a verdict on a few hundred asks. With 5,000 asks the ranking check confirms a truly better ranking about one time in six, and with 10,000 about one time in five; showing its interval earlier would read as "the model does not work" when the honest answer is "cannot tell yet". At 10,000 it catches a useless ranking about half the time, which is why it starts there.
**Switch when:** the app runs on a platform-sized file. Then the ranking check has the asks it needs. It learns almost nothing when only the top of the list was asked, so a small random share of asks outside the top would be needed too (not built).

## 15. Bills live on the ledger and need a second person

**Chose:** a vet bill is an entry on the ledger, added by a rescuer with the clinic's name, the invoice number and the amount. It takes gifts only after someone with a different name has ticked three checks (invoice seen, clinic confirmed, amount matches). One clinic invoice can be used once, and a rescuer can have three unpaid bills at most. A bill's photo stays in the browser that added it.
**Did not choose:** a fixed list of bills in the code (nothing for a rescuer to do), reading invoices with a vision model (a paid API, and a forged invoice reads as well as a real one), or automatic approval.
**Switch when:** there are accounts. Then the checker is a signed-in staff member and the rule "not the same person" is enforced by identity. In the demo it compares typed names, which a browser cannot verify, and the page says so.

## 16. A gift larger than the model has seen counts as the largest it has seen

**Chose:** before computing the inputs, each gift is capped at the largest "largest gift" the model was fitted on (the 99.5th percentile, $100 in the training currency). Without the cap one very large gift pushed "total given" far beyond the other amount inputs, a combination the training data never contains, and the predicted gift size fell as the gift grew. The notebook's `score_donor` does the same and a fixture file holds the two together.
**Did not choose:** clipping each input separately only (what the fitted model does, and what produced the fall), or refitting with a different transform this late.
**Switch when:** the model is refitted on data with large gifts in it.

## 17. The organisation sends the messages, not the app

**Chose:** the app writes each donor's link and a short message, and offers the month's set as a CSV. The organisation sends them with the email or WhatsApp tool it already has.
**Did not choose:** sending from the app. That needs a provider account, sender verification, opt-in records and a spend cap, all of which belong to the organisation and none of which a static demo can hold.
**Switch when:** there is a server. Then a sending provider can be called from it, with a hard monthly cap and the opt-out list applied before every send.

## 18. The platform's share is an optional tip

**Chose:** the donor page offers RM 2 for the platform as a box the donor can tick. It is not ticked for them. The page shows what reaches the platform after the provider's fee, and the ledger keeps tips apart from every bill.
**Did not choose:** a percentage taken from each gift (it would make "your gift goes to this bill" untrue), or a sponsor paying per gift (we have no evidence a sponsor would).
**Switch when:** the organisation decides otherwise. How many donors tick the box is not known.

## 19. The server is one Worker and one database

**Chose:** a Cloudflare Worker (`server/src/`, about 740 lines, no runtime dependencies) with a D1 database. It imports the ledger, payment, link and abuse modules from `site/js/core/` by relative path, so each rule exists once. The database's tables are created on first use, so there is no migration step for whoever deploys it. The one secret is `SIGNING_SECRET`; the keys for links, payment events and address hashes are derived from it. Without the secret the server answers that it is not set up and records nothing.
**Did not choose:** a long-running server or a container (a process to keep awake, patch and pay for), or a hosted database called straight from the page (its key would be in the page, which is the problem the server exists to solve).
**Switch when:** the ledger outgrows one small database, or the organisation already runs its own servers. The server's code talks to the database through one class (`server/src/db.js`) and to the platform through `fetch` and `crypto`, so it can move.
**Free plan limits** (developers.cloudflare.com, read 22 December 2026): 100,000 requests a day and 10 ms of processor time per request for Workers; 5 million rows read and 100,000 rows written a day for D1. Past a limit, requests fail until 00:00 UTC and nothing is charged. The server stops itself at 70,000 rows written, with a message that says when it starts again. Measured use per donor visit is in `docs/unit-economics.md`.
**Its address:** a `workers.dev` address is free and needs no domain, which is why the demo uses one. Cloudflare's documentation says such addresses are meant for small projects and that its check for bots cannot be adjusted on them; what follows from that is in `server/README.md` ("About the workers.dev address"). **Switch when** real money moves: a domain the organisation owns.
**Deployed** on 23 December 2026 by the project's owner, on the free plan, at `https://second-gift.second-gift.workers.dev`; the public demo uses it. **Verified there** the same day: the health check (database reachable, secret set); the two-device browser test through the public pages, every step, before and after the public site named the server in its own `config.js`; and `scripts/check-server.mjs`, 16 of its 20 checks on version 1.0.0. The four that failed had one cause: the server judged how long a donor had been on the page by network address, and the machine running the check changes address with every connection, so its gifts were held for review. Version 1.0.1 judges it per link and has a test for it. Version 1.0.2 adds what section 11 describes. The owner deployed 1.0.2 on 23 December 2026 at about 15:44 Malaysia time. On it `scripts/check-server.mjs` passed 20 of 20 checks, and the two-device browser test through the public pages passed five times within seven minutes and four more times later that day, once after each change to the public pages.
**Not yet verified:** processor time and the counts Cloudflare bills by (only the account's dashboard shows them); latency from Malaysia; rolling back a version and restoring the database; the Billplz adapter against Billplz's real sandbox.

## 20. Demo spaces instead of sign-in

**Chose:** each visitor's browser starts a "space" on the server: a ledger of its own. The server returns the space's key once and stores only its hash. Whoever holds that key is the space's fundraiser, bill checker and payer at once. Donor pages hold no key; the signed link is their pass, and a donor's page sees the bill's totals and its own gifts, never who else gave. Spaces unused for 30 days are deleted.
**Did not choose:** accounts and roles. A public demo that makes judges register first is a worse demo, and the competition prefers one that needs no login. We also did not share one ledger between all visitors: one person's test would change what the next person sees.
**Switch when:** real money is involved. A real deployment needs staff accounts, with adding a bill, checking a bill, recording a payout and releasing a held gift as separate permissions. "A bill is checked by someone other than the person who added it" is then enforced by identity. Today it compares typed names in both modes, and the page says so.

## 21. One payment is recorded once, by the database

**Chose:** three layers, each of which would be enough on its own for the ordinary case.

1. *The same request again gets the first answer.* A pledge carries an ID made by the donor's page. A second click, or a retry after a lost answer, finds the payment that ID already opened and returns it. It uses up none of the link's tries.
2. *The ledger refuses a repeated event.* A provider event has an ID, and the ledger applies an ID once.
3. *The database refuses the line.* A ledger line must carry the next number of its space (primary key), one provider event can produce one line, and one pledge can have one "paid" line and one payment at the provider (unique indexes). Every write to a ledger is one transaction: all of its lines are stored or none.

Two requests that arrive together both read the ledger, both compute their lines, and one of them is refused by the database. That one starts again on the new state, up to six times, and then answers "The ledger is busy. Nothing was recorded." A test sends six payment confirmations at once: one is applied, five are answered as duplicates, and the ledger holds one "paid" line. Another test writes straight to the database, past the code, and each of the five unique rules refuses the second line.
**Did not choose:** locks held in the Worker's memory (two requests may run in different places) or a queue (another moving part).
**Switch when:** one ledger takes more than a few writes a second. Then give each ledger a single writer, for example a Durable Object.

## 22. What a payment event must show before it is recorded

**Chose:** an event is signed over its time and body. Before anything is written the server checks, in this order: the signature; that the signing time is within five minutes; whether this event ID has been seen (then nothing changes); that the event names a pledge on this ledger; the currency (MYR); the collecting account; the amount against the pledge; and that the step is allowed from the pledge's present state. An event that passes the signature but fails a later check is kept as a "review" line for a person and moves no money. That includes an event that arrives out of order, and a refund of part of a payment, which is never applied automatically. A page cannot confirm its own payment: in the simulated bank the page only says which outcome to simulate, and the server signs it. With Billplz's sandbox, the callback and the donor's return are treated as hints. On either, the server fetches the bill from Billplz with its own key and records what Billplz says about it.
**Did not choose:** trusting the browser's return from checkout (anyone can open that address), or trusting a callback's contents without fetching the bill.
**Switch when:** never for the checks. A provider that offers signed webhooks with a replay window can be recorded from directly.

## 23. Pages ask the server for news; the server does not push

**Chose:** in server mode a page asks for ledger lines after the last one it has, every 5 seconds for 3 minutes after the visitor last did something, then every 20 seconds, and it stops after 15 minutes or when the tab is hidden. When nothing has changed the answer is empty; ten minutes on the ledger page cost 57 requests and 143 database rows read (`scripts/measure-server.mjs`).
**Did not choose:** WebSockets or server-sent events. They need a connection held open per visitor and a second code path, for a demo that a handful of people use at once.
**Switch when:** staff keep the ledger page open all day. Then polling should become a push channel or a manual refresh.

## 24. The repository watches its own demo

**Chose:** one script, `scripts/monitor.mjs`, that reads the public site and the server's `/api/health` and nothing else, run every hour by GitHub Actions from this repository. It fails when a visitor would notice: the site or a file of it does not load, the model online is not the file the notebook exported, the server does not answer pages from the site, cannot reach its database or has no signing secret, or the day's free allowance is used up. It warns at 80% of the allowance and when the server online is an older version than the repository. The same workflow folder runs the unit tests and the browser-only flow on every push, on a machine that is not ours.
**Did not choose:** an outside uptime service. It is one more account for the owner to open and keep for four months, and it can tell that a page answers but not that the model behind it is the right file. Nor a job that calls the server to keep it warm: a Worker does not sleep, so there is nothing to keep warm.
**Switch when:** real donors depend on it. Then an hour is too long, the alarm must reach a person by phone, and the watcher must not live on the same service as the site. GitHub also pauses a schedule after 60 days without a commit (`docs/handover.md`, part D).
**What the first run on GitHub's machine taught:** the browser test failed there within seconds. Its system font is wider than ours, and the list of donors scrolled sideways on a wide screen. The headings of that list may now break onto a second line, two other tables give way on a phone, and the test passes in both fonts.
**On `main` since 23 December 2026** (15:39 Malaysia time, when the owner approved it). The run that the merge started passed on GitHub's machine (run 51278208995 under Actions). Until `main` also has the pages as published, the hourly run reports "the site online is not the same as `site/` here" as a warning, not a failure: only a missing file or a different model file fails it.

## 25. How it looks

**Chose:** one hand-written stylesheet, with photographs doing most of the work. The first page opens on two large photographs under a solid deep-green header, each with a very large heading and one yellow button; below them is a row of photo cards, one per bill, that scrolls sideways. Pages are a warm light grey with white cards, the main button of each step is deep green, and the footer is dark. Headings are set in Bitter ExtraBold (a 12 KB subset) and the text of the organisation's pages in Inter (22 KB), both served from the site itself under the SIL Open Font License. The donor's page keeps the phone's own font for its text. The eleven photographs are public domain (CC0) and were cut and saved as WebP files of 16 to 86 KB. A bill that somebody adds without a photograph is shown with a drawing of its kind of animal. The mark is a bow, our own drawing, kept as an SVG in the stylesheet and used for the header, the tab icon, the thank-you card, the cover and the film's closing card. Motion is a short entrance on the three desk pages, a slight zoom of a card's photograph under the pointer and a slow pulse on placeholders; it is off for readers who ask for reduced motion. The colours, the radius, the fonts, the icons and the mark are variables at the top of `site/css/style.css`.
**How it got here:** this is the third look of 23 December 2026. The first was paper-coloured, with ink buttons and serif headings; the owner found it plain. The second took its palette from PawPath, an open-source shelter product, and showed drawn animals. The owner then pointed to a pet food maker's "Find a pet" page. What makes that page work is large real photographs, very large headings and rows of photo cards, so the third look is built on those three. Nothing from that page is used: not its name, logo, photographs, typeface, wording or brand colours. The second look's palette is gone too.
**Why photographs now, and why these:** we had ruled them out because the rules keep the competition's photographs out of anything a visitor can download, and the demo's animals are made up. Public-domain photographs solve the first point, also for the thank-you card a donor can save. For the second, the foot of every page says that the photographs are public domain and the names, illnesses and bills beside them are fictional. `docs/third-party.md` lists each photograph with its page, photographer and checksum. A photograph that a rescuer adds stays in the browser that added it and never goes into the card.
**Words on photographs:** the shade behind them starts just above the words, whatever their height. A browser test reads the pixels behind every line of text at five window sizes and fails when the weakest one falls below 3:1 for the headings or 4.5:1 for the text. On a phone and in a low window the picture is placed so that the animal's eyes stay clear of the words.
**The list of donors** opens on 30 rows, best first, with a line that says how many are not shown and why, and a button that shows everyone. A donor with an appeal stays in view wherever they rank.
**Did not choose:** a component library or a CSS framework (a dependency and a build step for four pages). A font service or an icon font (a request to a third party from every donor's phone). A ready-made template (those we found are applications with their own framework; the pages and every browser test would have to be written again). An entrance movement on the donor's page (its first words should simply be there).
**Switch when:** the organisation has a brand and photographs of its own, or a designer joins: change the variables and the files in `site/img/photos/`. Drop the heading font if the slowest phones matter more than the look: every heading falls back to the phone's own font.
**What it costs, measured** on the public demo at 23:20 Malaysia time with an empty cache: 133 KB for a donor's visit, of which 50 KB is the photograph of the bill; for the organisation, 390 KB for the first page on a phone and 473 KB on a desktop, most of it photographs, 294 KB for the bills and 161 KB for "How it works". The speed on a slow phone is in section 2. Text colours were computed against their backgrounds and are 4.5:1 or better.
**Checked:** the browser tests pass in two system fonts of different widths, with their checks that no table scrolls sideways and that every photograph loads; pages were looked at in widths from 390 to 1,920 pixels, and the words on the photographs were measured from 360 to 2,560; the cover, the eight screenshots and the film were made again from the pages as published. **Not checked:** a real phone, Safari, Firefox, and a Windows machine.
