# Second Gift

**Tells a rescue group which past donors to ask again, how much to ask for, and sends the money to a named vet bill.**

Entry for the Kaggle hackathon [PetFinder.my - AI Fur Good](https://www.kaggle.com/competitions/petfinder-ai-fur-good).

- **Live demo:** https://jiangboyu66.github.io/kaggle-pet/
- **Notebook (analysis and model):** [`notebook/second_gift_model.ipynb`](notebook/second_gift_model.ipynb)
- **Write-up draft:** [`docs/writeup.md`](docs/writeup.md)

Every payment in the demo is simulated. No real money moves. The donors are synthetic, and the animals, rescuers and clinics are fictional. This project is not affiliated with or operated by PetFinder.my.

## What it does

1. A fundraiser loads the gift log the group already has: donor, date, amount.
2. A small model, running in the browser, estimates the money one ask would bring in from each past donor (chance of a gift × size of the gift) and keeps the people worth a message.
3. Fixed rules suggest an amount (around the donor's last gift) and the payment method with the lowest fee.
4. The fundraiser creates a signed personal link to one vet bill.
5. The donor pays through a sandbox checkout.
6. The gift is written to an append-only ledger: pledged, paid, allocated, disbursed. The rescuer sees the bill go down.

## Does the model work?

Tested on real donations: 191,779 lapsed donors of a US national veterans' organisation (KDD Cup 1998), fitted on 95,412 and scored on the other 96,367. US dollars raised per 1,000 asks when asking the top 20%, with 95% bootstrap intervals:

| Method | $ per 1,000 asks |
|---|---|
| Classifier only: who is most likely to give | 759 [717, 803] |
| Random | 787 [729, 844] |
| Rule: RFM score | 1,075 [974, 1,176] |
| Rule: largest ever gift first (best hand rule) | 1,118 [1,008, 1,242] |
| **Second Gift model** | **1,238 [1,126, 1,359]** |
| Gradient boosting, same 20 inputs | 1,248 [1,139, 1,363] |
| Gradient boosting, all 470 columns (not available to a shelter) | 1,342 [1,224, 1,449] |

The model raises $120 more per 1,000 asks than the best hand rule (95% interval $60 to $179), about 11%. Ranking by likelihood alone is no better than random, because people who give often give little. A larger model was not better on the same inputs, so we did not ship it. The notebook has the full comparison, calibration, errors by group, and a negative result on targeting matching grants.

Limits: the test data is American and from 1997; nothing has been tested with Malaysian donors; suggested amounts, timing and payment routing are rules, not validated models.

## Run it

Needs Node 20 or newer. The site has no build step.

```sh
npm install        # only needed for the browser test
npm test           # 39 unit tests, including notebook-to-browser parity
npm run serve      # http://localhost:8080
npm run e2e        # drives the whole flow in Chrome
node scripts/abuse-sim.mjs   # bots and simulated donors against the abuse checks
```

To rebuild the model, download the two public datasets named in the notebook and run it. It writes `model.json` and the test fixtures. Copy `model.json` to `site/model/` and the fixtures to `tests/fixtures/`, then run `npm test`.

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
