# Second Gift

**Tells an animal-rescue organisation which past donors to ask again, and sends each gift to a vet bill that someone has checked.**

Entry for the Kaggle hackathon [PetFinder.my - AI Fur Good](https://www.kaggle.com/competitions/petfinder-ai-fur-good).

- **Live demo:** https://jiangboyu66.github.io/kaggle-pet/
- **Notebook (analysis and model):** [`notebook/second_gift_model.ipynb`](notebook/second_gift_model.ipynb)
- **Write-up:** [`docs/writeup.md`](docs/writeup.md)
- **Server (optional):** [`server/`](server/README.md)
- **Tests on GitHub's machines:** [![Tests](https://github.com/jiangboyu66/kaggle-pet/actions/workflows/tests.yml/badge.svg)](https://github.com/jiangboyu66/kaggle-pet/actions/workflows/tests.yml) on every push; a [scheduled watch](.github/workflows/monitor.yml) on the public demo and its server

**Independent demo · Simulated payments · No money moves.** The donors are synthetic, and the bills, the rescuers and the clinics are fictional; the photographs are public-domain stock pictures. The bills page also lists 40 real animals: 12 from the starter data PetFinder.my gave this competition, with their photographs (credit: PetFinder.my), and 28 from Taiwan's public shelter records (open data). A bill started for one of them is made up and says so. Sources: [`docs/third-party.md`](docs/third-party.md). This project is not affiliated with or operated by PetFinder.my. It is an evaluation prototype: no rescue group has used it and no Malaysian donor has been asked.

[![The first page: the question the product answers, the month's figures, and a side column with the pages and the vet bills](docs/media/screenshot-1-first-page.jpg)](https://jiangboyu66.github.io/kaggle-pet/)

## What it does

1. **A rescuer adds a vet bill:** the animal, the clinic, the invoice number and the amount. It takes no gifts until a second person has checked it.
2. **A fundraiser loads the gift log** the organisation already has: donor, date, amount. Column names in English or Malay are recognised. The page opens on a made-up campaign, so there is something to try at once. Four short steps, one question at a time, set how the list is built; every change says who is now asked, who no longer is and why, and what the hand rule alone would do. The people to ask are shown as cards or as a table.
3. **A small model, running in the browser,** estimates the money one ask would bring in from each past donor (chance of a gift × size of the gift). The list is ordered by that estimate and by the hand rule “largest past gift first” together.
4. **Fixed rules set people aside:** anyone who gave in the last 90 days, has been silent for over three years, opted out, did not agree to be contacted, or would not repay a paid message. Other fixed rules suggest an amount around the donor’s last gift and the payment method with the lowest fee.
5. **The app writes the appeals:** a signed personal link and a short message per donor, one at a time or the whole month as a CSV for the organisation’s own sending tool.
6. **The donor pays** through a simulated checkout, can add RM 2 for the platform, can say “not this time” or “don’t ask me again”, and can follow the gift afterwards.
7. **An append-only ledger records each step:** promised, paid, assigned to the bill, paid out to the clinic, kept for the rescuer's next bill, refunded. The page shows it gift by gift or line by line. A clinic is never paid more than its bill, and a gift that arrives after its bill was covered is kept whole for the same rescuer's next checked bill.

## Two modes

Two lines in [`site/config.js`](site/config.js) decide where the ledger lives: the address of the public site and the address of the server. Pages served from that site use the server; a copy served from anywhere else does not. The footer of every page says which mode it is in.

- **Server mode** (the public demo, since 23 December 2026). The server in [`server/`](server/README.md), one Cloudflare Worker with a D1 database, signs the links, records a gift only from a payment event it has verified, records each payment once, and counts the limits where a page cannot clear them. A gift made on a phone shows on the fundraiser's computer within seconds. Optionally a checkout goes through Billplz's sandbox.
- **Browser-only mode** (any copy that is not the public site: your own machine, a fork). The ledger, the signing key and the simulated bank are in the visitor's browser. Nothing can go down and nothing costs anything, but a page that holds the key could forge anything, so the safeguards are a demonstration.
- **If the server gives no answer**, the pages say "Not connected" and show nothing as recorded. From that note a visitor can choose the browser-only demo for the next 12 hours; every page then says which demo it is, and one click goes back.

The server is deployed on Cloudflare's free plan, at `https://second-gift.second-gift.workers.dev`, and answers the public site only. It is tested three ways: unit tests against an in-memory database; a real browser on two devices against Cloudflare's local runtime; and, on 23 and 24 December 2026, the same two-device browser test through the public pages against the deployed server (every step passes: twenty-one runs out of twenty-one on 1.0.2, four out of four on 1.0.3, two out of two on 1.0.4 and, on 1 January 2027, again on 1.0.5; the test's newest step, finding a link again after its answer was lost, needs 1.0.4, so the last two runs on 1.0.3 skipped it and said so). **The server in this repository is version 1.0.5**, deployed by the owner on 1 January 2027; the live one names its own version at [`/api/health`](https://second-gift.second-gift.workers.dev/api/health), and the scheduled watch warns when the two differ. Since 1.0.3 the server also keeps what was paid on an invoice before the bill was added; the two-device test enters such a bill and reads the figure back after a reload. Since 1.0.4 the database itself refuses a second link for one donor within 30 days, every link in a batch gets its own answer, a repeated request makes nothing twice, a page that lost the answer finds its links again, a gift its bill turns out not to need is set aside whole, and a gift the clinic was paid from is not refunded by a click. `scripts/check-server.mjs` tries these rules on the running server: all 32 of its checks passed there, three runs out of three. Run against the code of 1.0.3 on Cloudflare's local runtime, the same script fails seven of them and says to deploy again; `tests/check-server.test.mjs` runs it against this repository's own server code. `scripts/monitor.mjs` says which version is live. Its Billplz adapter has **not been run against Billplz's real sandbox**.

## Does the model work?

**The main result is about the order the app uses by default**: the average of each donor’s position under the model and under the best hand rule, largest ever gift first. With the top 20% asked, it raised $74 more per 1,000 asks than the hand rule on the first charity (95% interval $35 to $118) and $85 more on the second (−$57 to +$205, which does not exclude zero). We chose this order after seeing both files, and neither file can show how much would have been given without the ask.

**Test 1: the same charity, unseen donors.** 191,779 lapsed donors of a US national veterans’ organisation (KDD Cup 1998), fitted on 95,412 and scored on the other 96,367. US dollars raised per 1,000 asks when asking the top 20%, with 95% bootstrap intervals:

| Method | $ per 1,000 asks |
|---|---|
| Random | 790 [760, 819] |
| Classifier only: who is most likely to give | 754 [710, 797] |
| Rule: RFM score | 1,058 [963, 1,157] |
| Rule: largest ever gift first (best hand rule) | 1,126 [1,018, 1,247] |
| Second Gift model, alone | 1,236 [1,120, 1,353] |
| **The app’s default order: model and best hand rule together** | **1,200** (74 above the best hand rule; 35 to 118) |
| Gradient boosting, same 20 inputs | 1,248 [1,132, 1,359] |
| Gradient boosting, all 470 columns (not available to a shelter) | 1,342 [1,231, 1,446] |

Alone, the model raises $109 more per 1,000 asks than the best hand rule (95% interval $55 to $164), about 10%, and more than the default order does. Test 2 is why the app does not use it alone. Ranking by likelihood alone is no better than random here, because people who give often give little. A larger model was not better on the same inputs, so we did not ship it.

A check from outside: the 1998 competition this file comes from scored its 21 entries by the money kept after a $0.68 letter, on the same 96,367 donors. The best entry kept $14,712 and mailing everyone kept $10,560 ([organisers’ table](https://www.kdnuggets.com/news/98/n19.html)). Scored the same way, this model keeps $14,675 (95% interval $12,204 to $17,494). We had hindsight and the entrants had 481 fields; the comparison only shows that the numbers are the right size.

**Test 2: a different charity.** 50,083 past donors of a US civil-liberties nonprofit (Karlan and List, 2007), never used for fitting. Difference to the hand rule in US dollars per 1,000 asks, with 95% intervals:

![Model alone and model with the hand rule, compared with the hand rule, on both charities](docs/media/second_organisation.png)

On the whole of the second charity’s file (50,083 donors) the model alone raised 37% less than the one-line hand rule when the top 10% were asked, and 17% less at the top 20%; on the test half alone (25,175 donors, the column in the write-up's table), 40% and 20% less. So the app does not rank by the model alone. Its default order averages each donor’s position under the model and under the hand rule. Across both charities and four list sizes that blend was ahead of the hand rule in six of eight comparisons (two of them only just), level in two and behind in none.

**Every list size.** The four list sizes were our choice, so the notebook also walks both test sets from the top 2% to the top 98% in steps of 2%. The blend was never clearly behind the hand rule on either. The model alone was, at every size from 6% to 20% of the second charity's file. At the top of that file the blend cannot be told from the hand rule.

**A few large gifts.** Gifts have a long tail, so the notebook also counts every gift in the test data at no more than $100, $50 and $25 and compares again at the top 20%. On the first charity the lead over the hand rule does not shrink: $109 per 1,000 asks as given, $151 with gifts counted at no more than $25. On the second charity the tail is where the model alone loses: $542 behind as given, level once gifts are counted at no more than $50. The blend is level with the hand rule as given and ahead at caps of $50 and $25. We added this look after the main results; it is a check on them, not a new test.

![Model alone and model with the hand rule, compared with the hand rule, at every list size](docs/media/every_list_size.png)

Three cautions. We chose to blend after seeing both files, so this was not a blind test; the notebook's last section lists, for each result, what had already been seen when the test was chosen. In one cut of the second file made afterwards, donors 4 to 27 months after their last gift, the blend was behind the hand rule at the top 20%, only just ($155 per 1,000 asks, interval $7 to $316). And on the donors of the second charity the app would actually ask, those whose last gift was 3 to 36 months old, the $85 lead becomes $62 behind (−$217 to +$93): neither better nor worse. The whole of the $85 came from donors outside that window. A re-test of our results asked for this cut, and it was right to. The hand rule is one click away in the app.

**What “the hand rule” means here.** Largest ever gift first, with equal gifts sharing the places: what a group can do in a spreadsheet, with nothing from the model. Until 24 December 2026 the app's own switch took, among equal gifts, the donor the model rated higher; the same re-test caught that. The switch now takes the more recent giver, and gives the same list with the model loaded and without it. The notebook reports the three readings apart.

**The pages' own code on real gift histories.** For 19,879 held-out donors of the first charity the file lists every gift. We ran the app's own `planAsks()` on them (`scripts/replay-gift-logs.mjs`, 24 December 2026; 3,974 asks). With the rescaling a page applies, the default order raised $807 per 1,000 asks and the plain hand rule $776: $31 more, with an interval from −$37 to +$97, so not a clear lead. Without rescaling the figures are $795 and $776, the same as the notebook's Python copy to the dollar. Seven in ten of these donors have exactly the same gift history as somebody else, and 396 such equals sit where the list ends, so a single list of whole people depends on how the donors happen to be numbered ($817 with our numbering); the figures above let equals share the places.

**What these files cannot show.** Everyone in both files was asked, so nothing here says how much money the ask itself brought in. The notebook sizes the pilot that would: one eligible donor in five held back at random, everyone else on either list asked, analysed by assignment. About 2,200 eligible donors are enough to see whether asking adds money if none of it would have come anyway, and about 7,900 if a quarter would have. Showing that the app's order beats the hand rule takes about 74,000 donors, which no single shelter has. The pilot's measure is extra net money per 1,000 eligible donors. A reviewer proposed four separate groups instead (nobody asked, a random fifth, the hand rule's fifth, the app's fifth); the notebook sizes that design beside ours: it needs about three times as many donors for the first question (7,200 against 2,200 if none of the money would have come anyway) and about fifty times as many for the second (3.8 million against 74,000). Until a group has such a measurement, the first page counts every gift from the people asked and says so; a group can type how many of 100 such donors give with no ask, and the page then shows what its asks add without them and warns where that is a loss.

**No third file yet.** What a third organisation's file will be scored by is fixed in the notebook (section 11). We looked for one on 24 December 2026 and found none that is public, clearly licensed and lists donors one by one.

**The app’s own code path.** The app never sees the summary fields the model was fitted on. It builds them from a gift log. For the 19,879 held-out donors whose every gift is listed in the file, the app’s code path reproduces all 20 inputs for 99.8% of them and raises the same money as the training path.

The notebook also has the cost-per-ask analysis, calibration, errors by group, a simulation of how many asks a group needs before it can check the app on its own results, and negative results on targeting matching grants and on suggested amounts.

Limits: both test charities are American and the appeals were letters, in 1997 and 2005; nothing has been tested with Malaysian donors and no rescue group has used the app; the second charity’s file allowed only a smaller version of the model to be tested there; the model predicts who gives when asked, not how much the ask caused; suggested amounts, timing and payment routing are rules, not validated models.

## Run it

Needs Node 22.13 or newer. The site has no build step.

```sh
npm install        # only needed for the browser tests and the film
npm test           # 194 unit tests: notebook-to-JavaScript parity, the list of real animals against its source, the ledger, the rules, the server against an in-memory database, the pages' module lists, the watch, the server's self-check
npm run serve      # http://localhost:8080, browser-only mode
npm run e2e        # a real browser drives the whole flow in browser-only mode
npm run e2e:server # the same against the server in Cloudflare's local runtime, fundraiser and donor on separate devices (needs `npm install` in server/)
                   # with API=<server> SITE=<site>, it drives a deployed pair instead
npm run check-server -- <server address>  # 32 checks of a running server, in a demo space it starts and deletes again
node scripts/abuse-sim.mjs      # bots and simulated donors against the abuse checks
node scripts/measure-server.mjs # requests and database rows one donor visit costs the server (needs `npm install` in server/)
node scripts/measure-phone.mjs  # how long the donor's page takes in Chrome with a slowed processor and a held-back network
node scripts/monitor.mjs        # is the public demo up, is it this code, does its server answer, how much of the day's allowance is used
node scripts/make-media.mjs     # rebuilds the cover from the model file (and screenshots from a test run)
npm run film -- out             # films the product as it runs: out/walkthrough.mp4 with captions (needs ffmpeg)
```

To deploy the server and switch the site to server mode, follow [`server/README.md`](server/README.md).

To rebuild the model, install the library versions that built the shipped file (`pip install -r notebook/requirements.txt`, Python 3.13) and run the notebook; it downloads the two public datasets it names and takes three to eight minutes. Its last check compares the file the live demo serves with the one it has just written and answers three things apart: the same file, the same predictions, the same lists and money. With other library versions the coefficients can differ in the seventh digit; the check then says so. To repeat the replay above, run the notebook with `SECOND_GIFT_DUMP_LOGS=1` and then `npm run replay -- <out>/kdd_gift_logs_private.json`; that file holds donors' gift histories and must not be published. It writes `model.json`, `scenarios.json` (the cost scenarios of the write-up) and four fixture files. Copy the first two to `site/model/` and the fixtures to `tests/fixtures/`, then run `npm test`. Two full runs give byte-identical files.

## Layout

| Path | What it is |
|---|---|
| `site/` | The static site. `index.html` (who to ask), `give.html` (donor), `ledger.html` (bills, checking and ledger), `about.html` |
| `site/js/core/` | Logic with no page code: features, scoring, rules, signed links, payment interface, ledger, abuse checks, CSV reader |
| `site/model/model.json` | The model, exactly as exported by the notebook |
| `site/css/`, `site/fonts/`, `site/img/` | The look: two hand-written stylesheets (`style.css` for every page, `desk.css` for the organisation's three) with twenty-three Lucide icons inside them (ISC), two fonts (Literata for headings, Inter for text, both SIL Open Font License, 39 KB together), fourteen public-domain photographs (CC0) and seven drawn animals for bills without a photograph (Fluent Emoji, MIT), all served from the site itself. No library, no font service. `docs/third-party.md` names each source and its licence |
| `site/config.js` | Where the ledger lives: the public site's address and the server's. Any other copy of the pages runs in browser-only mode |
| `server/` | The optional server: a Cloudflare Worker and D1 database that sign links, verify payment events and keep the ledger. It imports `site/js/core/` |
| `notebook/` | The analysis. `.py` is the source (jupytext); `.ipynb` is the executed copy |
| `tests/` | Unit tests, parity fixtures and the two browser tests |
| `.github/workflows/` | What GitHub runs: the unit tests and the browser-only flow on every push, and `scripts/monitor.mjs` on a schedule (set to every hour; GitHub keeps only some of the slots) |
| `scripts/` | Publishing, the abuse simulation, the server check and measurement, the watch on the public demo, and the scripts that make the cover, the screenshots and the walkthrough film from the running product |
| `docs/` | Write-up, architecture decisions, unit economics, third-party data and licences, handover notes, video script and a note on where AI tools were used |
| `PROJECT.md` | Working log of decisions and open questions (in Chinese) |

## Data and licences

- Code: MIT. Documentation: CC BY 4.0. Neither covers the 12 photographs in `site/img/animals/` or the details in `site/js/starter-pets.js`: they come from PetFinder.my's starter data and are shown here for this demo only, with the organisers' permission in the competition's FAQ. Sources, licences, file fingerprints and package versions: [`docs/third-party.md`](docs/third-party.md).
- No dataset is stored in this repository beyond the few animal records the bills page shows.
- KDD Cup 1998 data: https://kdd.ics.uci.edu/databases/kddcup98/kddcup98.html. Licence: CC BY 4.0, as stated on https://archive.ics.uci.edu/dataset/129/kdd+cup+1998+data. The older page's usage notes ask users to notify the listed contacts about results and not to name the sponsoring charity in teaching material.
- Karlan and List (2007) replication data: Harvard Dataverse, doi:10.7910/DVN/27853, CC0 1.0.
- The PetFinder.my competition data is not used by the model and is not redistributed here.
