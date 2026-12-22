# Where AI tools were used

This entry was built by one person working with an AI coding assistant. The record below says which parts the assistant did and which parts a person did or still has to do. It was last updated on 22 December 2026.

## The tool

Claude (Anthropic), model Claude Fable 5.2, used through Claude Code in a cloud session with access to this repository. Two further sessions of the same tool, which had not taken part in the build, were used as mock judges.

## What the assistant did

| Part | What it did |
|---|---|
| Rules and field | Read the competition pages and the hosts' forum post, read public entries on GitHub, and drew up and screened fourteen candidate ideas. |
| Data | Downloaded the two public data sets (KDD Cup 1998; Karlan and List 2007), read their terms, and wrote the loading code. |
| Analysis and model | Wrote and ran every experiment in `analysis/gate1/` and `notebook/`: baselines, the two-part model, bootstrap intervals, the test on a second organisation, the negative results, and all charts. |
| Product | Wrote all code in `site/`: the ranking, the rules, the appeal links, the sandbox payment provider, the ledger, the safeguards and the three pages. |
| Tests | Wrote the unit tests, the fixed cases that hold the JavaScript to the notebook, the browser test in `tests/e2e/`, and the abuse simulation. |
| Words | Drafted the write-up, README, architecture notes, unit economics, handover notes, the video script and the owner's checklist. |
| Pictures and film | Wrote the scripts that make the cover, the screenshots and the walkthrough film from the running product. No image was produced by an image-generation model. |
| Review | Two mock-judge sessions scored the entry against the published rubric from the demo, write-up and notebook alone. Their findings were then fixed by the assistant. |

## What a person did, or has to do

- Chose the direction (lapsed-donor reactivation) from the options the assistant put forward, created the repository and made it public.
- Still to do, and only a person can: run the notebook on Kaggle, record or narrate the video, submit the write-up, send the data-use notice for KDD Cup 1998, find five people to try the product, and talk to rescuers, shelters or donors. None of the last two has happened yet, and no document here claims otherwise.
- Still to do: read the assistant's text and code before submission. So far they have been checked by automated tests and by the mock judges, not line by line by a person.

## What does not use AI

- **The product at run time.** There is no language model, no image model and no paid API in the product. The model is a logistic regression and a ridge regression with 42 coefficients, fitted with scikit-learn and run in the visitor's browser.
- **The demo's people and animals.** Donors come from a seeded random generator in `site/js/demo.js`. Animals, rescuers and clinics are fixed fictional entries in the demo data. Animal pictures are emoji drawn by the browser.
- **The numbers.** Every figure in the write-up comes from the notebook run committed in this repository, not from the assistant's memory. Where a figure comes from a web page, `docs/unit-economics.md` names the page.

## How the assistant's work was checked

- 83 unit tests and a 20-step browser test pass on the committed code.
- The notebook was run from start to finish twice; both runs gave the same output and the same model file, byte for byte.
- The second mock judge recomputed the main results from the raw data and got the same numbers.
- A film script that asserts what it shows: `scripts/make-walkthrough.mjs` stops if the product does not show what the captions say.
