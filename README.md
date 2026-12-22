# Second Gift

**Tells a rescue group which past donors to ask again, how much to ask for, and sends the money to a named vet bill.**

Entry for the Kaggle hackathon [PetFinder.my - AI Fur Good](https://www.kaggle.com/competitions/petfinder-ai-fur-good).

- **Live demo:** https://jiangboyu66.github.io/kaggle-pet/
- **Notebook (analysis and model):** [`notebook/second_gift_model.ipynb`](notebook/second_gift_model.ipynb)
- **Write-up draft:** [`docs/writeup.md`](docs/writeup.md)

Every payment in the demo is simulated. No real money moves. The donors are synthetic, and the animals, rescuers and clinics are fictional. This project is not affiliated with or operated by PetFinder.my.

## What it does

1. A fundraiser loads the gift log the group already has: donor, date, amount.
2. A small model, running in the browser, estimates the money one ask would bring in from each past donor (chance of a gift × size of the gift).
3. The list is ordered by that estimate and by the hand rule "largest past gift first" together. Anyone whose expected gift would not cover a paid message is skipped.
4. Fixed rules suggest an amount (around the donor's last gift) and the payment method with the lowest fee.
5. The fundraiser creates a signed personal link to one vet bill.
6. The donor pays through a sandbox checkout and can follow the gift afterwards.
7. The gift is written to an append-only ledger: pledged, paid, allocated, disbursed. The rescuer sees the bill go down. A clinic is never paid more than its bill.

## Does the model work?

**Test 1: the same charity, unseen donors.** 191,779 lapsed donors of a US national veterans' organisation (KDD Cup 1998), fitted on 95,412 and scored on the other 96,367. US dollars raised per 1,000 asks when asking the top 20%, with 95% bootstrap intervals:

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

**Test 2: a different charity.** 50,083 past donors of a US civil-liberties nonprofit (Karlan and List, 2007), never used for fitting. Difference to the hand rule in US dollars per 1,000 asks, with 95% intervals:

![Model alone and model with the hand rule, compared with the hand rule, on both charities](docs/media/second_organisation.png)

The model alone raised 20% to 40% less than the one-line hand rule when the top 10% or 20% of the second charity's donors were asked. So the app does not rank by the model alone. Its default order averages each donor's position under the model and under the hand rule. That blend was never clearly worse than the hand rule on either charity, and clearly better in six of eight comparisons.

The notebook also has the cost-per-ask analysis, calibration, errors by group, a simulation of how many asks a group needs before it can check the app on its own results, and a negative result on targeting matching grants.

Limits: both test charities are American and the appeals were letters, in 1997 and 2005; nothing has been tested with Malaysian donors; the second charity's file allowed only a smaller version of the model to be tested there; suggested amounts, timing and payment routing are rules, not validated models.

## Run it

Needs Node 20 or newer. The site has no build step.

```sh
npm install        # only needed for the browser test
npm test           # 58 unit tests, including notebook-to-browser parity
npm run serve      # http://localhost:8080
npm run e2e        # drives the whole flow in Chrome
node scripts/abuse-sim.mjs   # bots and simulated donors against the abuse checks
node scripts/make-media.mjs  # rebuilds the cover from the model file (and screenshots from a test run)
```

To rebuild the model, run the notebook; it downloads the two public datasets it names. It writes `model.json` and three fixture files. Copy `model.json` to `site/model/` and the fixtures to `tests/fixtures/`, then run `npm test`. Two full runs give byte-identical files.

## Layout

| Path | What it is |
|---|---|
| `site/` | The static site. `index.html` (who to ask), `give.html` (donor), `ledger.html` (ledger and rescuer), `about.html` |
| `site/js/core/` | Logic with no page code: features, scoring, rules, signed links, payment interface, ledger, abuse checks, CSV reader |
| `site/model/model.json` | The model, exactly as exported by the notebook |
| `notebook/` | The analysis. `.py` is the source (jupytext); `.ipynb` is the executed copy |
| `tests/` | Unit tests, parity fixtures and the browser test |
| `docs/` | Architecture decisions, unit economics, handover notes, write-up and video script |
| `PROJECT.md` | Working log of decisions and open questions (in Chinese) |

## Data and licences

- Code: MIT. Documentation: CC BY 4.0.
- No dataset is stored in this repository.
- KDD Cup 1998 data: https://kdd.ics.uci.edu/databases/kddcup98/kddcup98.html. Its usage notes ask users to notify the listed contacts about results and not to name the sponsoring charity in teaching material.
- Karlan and List (2007) replication data: Harvard Dataverse, doi:10.7910/DVN/27853, CC0 1.0.
- The PetFinder.my competition data is not used by the model and is not redistributed here.
