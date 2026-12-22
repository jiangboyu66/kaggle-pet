# Second Gift

**Tells an animal-rescue organisation which past donors to ask again, and sends each gift to a vet bill that someone has checked.**

Entry for the Kaggle hackathon [PetFinder.my - AI Fur Good](https://www.kaggle.com/competitions/petfinder-ai-fur-good).

- **Live demo:** https://jiangboyu66.github.io/kaggle-pet/
- **Notebook (analysis and model):** [`notebook/second_gift_model.ipynb`](notebook/second_gift_model.ipynb)
- **Write-up:** [`docs/writeup.md`](docs/writeup.md)

Every payment in the demo is simulated. No real money moves. The donors are synthetic, and the animals, rescuers and clinics are fictional. This project is not affiliated with or operated by PetFinder.my.

## What it does

1. **A rescuer adds a vet bill:** the animal, the clinic, the invoice number and the amount. It takes no gifts until a second person has checked it.
2. **A fundraiser loads the gift log** the organisation already has: donor, date, amount. Column names in English or Malay are recognised.
3. **A small model, running in the browser,** estimates the money one ask would bring in from each past donor (chance of a gift × size of the gift). The list is ordered by that estimate and by the hand rule “largest past gift first” together.
4. **Fixed rules set people aside:** anyone who gave in the last 90 days, has been silent for over three years, opted out, did not agree to be contacted, or would not repay a paid message. Other fixed rules suggest an amount around the donor’s last gift and the payment method with the lowest fee.
5. **The app writes the appeals:** a signed personal link and a short message per donor, one at a time or the whole month as a CSV for the organisation’s own sending tool.
6. **The donor pays** through a sandbox checkout, can add RM 2 for the platform, can say “don’t ask me again”, and can follow the gift afterwards.
7. **An append-only ledger records each step:** promised, paid, assigned to the bill, paid out to the clinic, refunded. A clinic is never paid more than its bill.

## Does the model work?

**Test 1: the same charity, unseen donors.** 191,779 lapsed donors of a US national veterans’ organisation (KDD Cup 1998), fitted on 95,412 and scored on the other 96,367. US dollars raised per 1,000 asks when asking the top 20%, with 95% bootstrap intervals:

| Method | $ per 1,000 asks |
|---|---|
| Random | 790 [760, 819] |
| Classifier only: who is most likely to give | 754 [710, 797] |
| Rule: RFM score | 1,058 [963, 1,157] |
| Rule: largest ever gift first (best hand rule) | 1,126 [1,018, 1,247] |
| **Second Gift model** | **1,236 [1,120, 1,353]** |
| Gradient boosting, same 20 inputs | 1,248 [1,132, 1,359] |
| Gradient boosting, all 470 columns (not available to a shelter) | 1,342 [1,231, 1,446] |

The model raises $109 more per 1,000 asks than the best hand rule (95% interval $55 to $164), about 10%. Ranking by likelihood alone is no better than random here, because people who give often give little. A larger model was not better on the same inputs, so we did not ship it.

A check from outside: the 1998 competition this file comes from scored its 21 entries by the money kept after a $0.68 letter, on the same 96,367 donors. The best entry kept $14,712 and mailing everyone kept $10,560 ([organisers’ table](https://www.kdnuggets.com/news/98/n19.html)). Scored the same way, this model keeps $14,675 (95% interval $12,204 to $17,494). We had hindsight and the entrants had 481 fields; the comparison only shows that the numbers are the right size.

**Test 2: a different charity.** 50,083 past donors of a US civil-liberties nonprofit (Karlan and List, 2007), never used for fitting. Difference to the hand rule in US dollars per 1,000 asks, with 95% intervals:

![Model alone and model with the hand rule, compared with the hand rule, on both charities](docs/media/second_organisation.png)

On the whole of the second charity’s file the model alone raised 37% less than the one-line hand rule when the top 10% were asked, and 17% less at the top 20%. So the app does not rank by the model alone. Its default order averages each donor’s position under the model and under the hand rule. Across both charities and four list sizes that blend was ahead of the hand rule in six of eight comparisons (two of them only just), level in two and behind in none.

Two cautions. We chose to blend after seeing both files, so this was not a blind test. And in one cut of the second file made afterwards, donors 4 to 27 months after their last gift, the blend was behind the hand rule at the top 20%, only just ($155 per 1,000 asks, interval $7 to $316). The hand rule is one click away in the app.

**The app’s own code path.** The app never sees the summary fields the model was fitted on. It builds them from a gift log. For the 19,879 held-out donors whose every gift is listed in the file, the app’s code path reproduces all 20 inputs for 99.8% of them and raises the same money as the training path.

The notebook also has the cost-per-ask analysis, calibration, errors by group, a simulation of how many asks a group needs before it can check the app on its own results, and negative results on targeting matching grants and on suggested amounts.

Limits: both test charities are American and the appeals were letters, in 1997 and 2005; nothing has been tested with Malaysian donors and no rescue group has used the app; the second charity’s file allowed only a smaller version of the model to be tested there; the model predicts who gives when asked, not how much the ask caused; suggested amounts, timing and payment routing are rules, not validated models.

## Run it

Needs Node 20 or newer. The site has no build step.

```sh
npm install        # only needed for the browser test
npm test           # 83 unit tests, including notebook-to-JavaScript parity
npm run serve      # http://localhost:8080
npm run e2e        # drives the whole flow in Chrome, 20 steps
node scripts/abuse-sim.mjs   # bots and simulated donors against the abuse checks
node scripts/make-media.mjs  # rebuilds the cover from the model file (and screenshots from a test run)
npm run film -- out         # films the product as it runs: out/walkthrough.mp4 with captions (needs ffmpeg)
```

To rebuild the model, run the notebook; it downloads the two public datasets it names and takes about five minutes. It writes `model.json` and four fixture files. Copy `model.json` to `site/model/` and the fixtures to `tests/fixtures/`, then run `npm test`. Two full runs give byte-identical files.

## Layout

| Path | What it is |
|---|---|
| `site/` | The static site. `index.html` (who to ask), `give.html` (donor), `ledger.html` (bills, checking and ledger), `about.html` |
| `site/js/core/` | Logic with no page code: features, scoring, rules, signed links, payment interface, ledger, abuse checks, CSV reader |
| `site/model/model.json` | The model, exactly as exported by the notebook |
| `notebook/` | The analysis. `.py` is the source (jupytext); `.ipynb` is the executed copy |
| `tests/` | Unit tests, parity fixtures and the browser test |
| `scripts/` | Publishing, the abuse simulation, and the scripts that make the cover, the screenshots and the walkthrough film from the running product |
| `docs/` | Architecture decisions, unit economics, handover notes, write-up, video script and a note on where AI tools were used |
| `PROJECT.md` | Working log of decisions and open questions (in Chinese) |

## Data and licences

- Code: MIT. Documentation: CC BY 4.0.
- No dataset is stored in this repository.
- KDD Cup 1998 data: https://kdd.ics.uci.edu/databases/kddcup98/kddcup98.html. Its usage notes ask users to notify the listed contacts about results and not to name the sponsoring charity in teaching material.
- Karlan and List (2007) replication data: Harvard Dataverse, doi:10.7910/DVN/27853, CC0 1.0.
- The PetFinder.my competition data is not used by the model and is not redistributed here.
