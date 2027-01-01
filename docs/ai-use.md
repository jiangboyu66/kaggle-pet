# Where AI tools were used

This entry was built by one person working with an AI coding assistant. The record below says which parts the assistant did, which parts a person did or still has to do, and what a person has and has not reviewed. Last updated on 24 December 2026.

## The tool

Claude (Anthropic), model Claude Fable 5.2, used through Claude Code in a cloud session with access to this repository.

## What the assistant did

| Part | What it did |
|---|---|
| Rules and field | Read the competition's overview, rules, data and discussion pages in a rendering browser, read public entries on GitHub, and drew up and screened fourteen candidate ideas. |
| Data | Downloaded the two public data sets (KDD Cup 1998; Karlan and List 2007), read their terms, checked the files' fingerprints and wrote the loading code. |
| Analysis and model | Wrote and ran every experiment in `analysis/gate1/` and `notebook/`: baselines, the two-part model, bootstrap intervals, the test on a second organisation, every list size, the pilot design, the negative results, and all charts. |
| Product | Wrote all code in `site/`: the ranking, the rules, the appeal links, the simulated payment provider, the ledger, the safeguards and the pages. |
| Server | Wrote all code in `server/`: the Cloudflare Worker, the database layer and the adapter for Billplz's sandbox. Ran it in Cloudflare's local runtime. It did not deploy it and holds no account or key. |
| Tests | Wrote the unit tests, the fixed cases that hold the JavaScript to the notebook, the two browser tests in `tests/e2e/`, the abuse simulation and the server measurement. |
| Words | Drafted the write-up, README, architecture notes, unit economics, third-party record, handover notes, the video script and the owner's checklist. |
| Pictures and film | Wrote the scripts that make the cover, the screenshots and the walkthrough film from the running product. No image was produced by an image-generation model. |
| Look | Wrote the stylesheets and the page code and drew the mark (a bow, as an SVG). On 23 and 24 December 2026 the owner asked for a new look four times, and on 30 December a fifth time. The first time the owner pointed to an existing interface as the reference for its style; the assistant read it and took its general direction, and no code, image, logo or font file came from it. The owner found the result plain and asked for a look modelled on well-starred open-source projects on GitHub. The assistant searched GitHub, chose PawPath (MIT) as the reference, took its palette and followed its shapes by eye, and chose open parts for the rest. The third look followed the layout of a pet food maker's "Find a pet" page the owner named, and movements the owner had liked in the first reference, written again from scratch. The fourth look keeps its layout and changes how the pages work and how their lists look. The owner named two websites to learn from: the assistant opened the pet food maker's breed finder and went through it to the end, and knows the other, an animal rescue's home page, only from a picture the owner sent and the text of the page, because that site asks visitors to prove that they are human. It took ways of behaving from both (one question at a time, results as cards, round signs with figures that count up, a wide menu) and no file, code, picture or wording. The assistant searched the WordPress Photo Directory, looked through about 240 small previews, chose fifteen public-domain photographs (fourteen are in use), checked the licence on each one's page and cut them; nothing about the animals in them was changed or generated. The fifth and current look went back to the owner's own interface that had been the first reference: the assistant read its layout, type and movement and wrote a frame, a side column and quieter panels of its own; no code, font, logo or picture came from it. The fonts are Literata and Inter (SIL Open Font License), twenty-three icons are from Lucide (ISC) and seven drawings from Fluent Emoji (MIT). Sources, licences and checksums are in `docs/third-party.md`. |
| Review | Three review sessions (see below). Their findings were then fixed by the assistant. |

## The three reviews were not independent

Three times during the build, the assistant started a separate session of the same tool, gave it only the demo, the write-up, the notebook and the video material, and asked it to score the entry against the published rubric. Those sessions had not seen the code being written, and the second one recomputed the main results from the raw data and got the same numbers. But the build session chose what they were given and wrote their instructions, and they are the same model as the builder. We therefore call them **development-session reviews**. They are not blind reviews, and their scores (62.5, 63.75 and 71.25 out of 100) are self-assessments, not official scores.

An independent review has **not** been done. The prompt for one, to be run by the project owner in a fresh session that has nothing to do with this build, is in `docs/zh/independent-review-prompt.md`.

## What a person did

- Wrote the task brief and, later, a 48-hour execution brief that the work was checked against.
- Chose the direction (asking lapsed donors for a second gift) from the options the assistant put forward.
- Created the repository, made it public, merged pull request 1 on GitHub on 22 December 2026, and approved each later merge into `main` (they are listed in `PROJECT.md`), the third of them together with switching on the hourly watch.
- Deployed the server to their own Cloudflare account on 23 December 2026, set its signing secret, and deployed its update (version 1.0.2) the same day. The assistant holds no account and no key.
- Asked for a new look four times on 23 and 24 December 2026. First named an interface it should take after, with the condition that its logo is not reused. Then, finding the result plain, asked for a redesign modelled on well-starred open-source projects on GitHub. Then named a page to follow. Then said that the lists were still not good enough to look at, and named two websites whose ways of working should be studied.
- Decided to add a server and a payment provider's sandbox.
- Supplied, on 24 December 2026, a written evaluation of the fourth version: scores against the published rubric, tests of the live demo with their results, and an ordered list of improvements. The assistant does not know how that document was produced and treats it as the owner's. It found each fault the evaluation names in the code before changing anything; the changes that followed are in `PROJECT.md`. A second part of the same evaluation arrived the same morning, naming six weaknesses and an order of work; from it came the optional "gifts per 100 with no ask" figure on the first page, the sizes for a four-group pilot in the notebook, and a short, unsuccessful search for a third donor file. The evaluation is not an independent blind review of the kind described above, and its scores are not quoted as one.
- Allowed the cloud session to reach the data sources and the public demo.

## What only a person can do, and has not been done yet

- Open a Billplz sandbox account and connect it (optional; the adapter has only been run against Billplz's published examples).
- Make the notebook public on Kaggle. (The assistant ran it there privately on 1 January 2027, in the owner's signed-in browser, at the owner's request to carry on.)
- Record a voice for the film, or upload it as it is, and submit the write-up.
- Send the data-use notice for KDD Cup 1998.
- Find five people to try the product, and talk to rescuers, shelters or donors. **Neither has happened.** No document here claims otherwise.

## What a person has reviewed

- **Decided by the owner:** the direction, adding the server and the sandbox, and the merge into `main`, each after a summary from the assistant.
- **No record of review by a person:** the code, the notebook and the text of the write-up, line by line. They have been checked by the automated tests and the development-session reviews listed here. The owner should read the write-up and walk through the demo before submitting; the checklist in `docs/zh/todo-for-owner.md` starts with that. This section is to be updated with what the owner read and changed.

## What does not use AI

- **The product at run time.** There is no language model, no image model and no paid API in the product or the server. The model is a logistic regression and a ridge regression with 42 coefficients, fitted with scikit-learn and run in the visitor's browser.
- **The demo's people and animals.** Donors come from a seeded random generator in `site/js/demo.js`. The four animals the demo starts with, and all rescuers and clinics, are fixed fictional entries in the demo data. The 40 animals in the row "Real animals" are real. Twelve come from the competition's starter data: at the owner's request, the assistant ran a short script in a private notebook of the owner's Kaggle account, looked at the photographs, chose twelve without people's faces or open wounds, cropped them, and wrote a two-sentence English summary of each record. For the other 28, the records are Taiwan's open data, the choice and the English translations of the shelters' notes were made by the assistant, and the Chinese original stands beside each one. The translations have not been checked by a second person. All other photographs are public-domain stock pictures of real animals that have nothing to do with these stories; a bill without a photograph shows a drawing from an open-source emoji set. Both are kept in the site (`docs/third-party.md`), and none was made by an image model.
- **The numbers.** Every figure in the write-up comes from the notebook run committed in this repository or from a script named next to it, not from the assistant's memory. Where a figure comes from a web page, `docs/unit-economics.md` names the page and the date it was read.

## How the assistant's work was checked

- 194 unit tests pass on the committed code, and two browser tests drive the whole flow: one in browser-only mode, one against the server with the fundraiser and the donor on separate devices. The second runs in Cloudflare's local runtime and, since 23 December 2026, also through the public pages against the deployed server.
- Since 23 December 2026 the unit tests and the browser-only flow also run on GitHub's machines on every push (`.github/workflows/tests.yml`), where the assistant cannot touch the result. The first browser run there failed and found a real fault: tables that scrolled sideways under a wider system font.
- The notebook was run from start to finish; the model file, the cost cases and the four fixture files it wrote are byte for byte the ones the site and the tests use. The last full run was on 24 December 2026, after the changes a re-test asked for; its last check found the live demo serving the very file that run wrote.
- A re-test report the owner sent on 24 December 2026 had re-run the notebook and the app's ranking code. It found faults the assistant's own tests had not: money above a bill that could not be carried to the next bill, a race that could make two links for one donor, a "hand rule" switch that used the model to order equal gifts, and a result that changes sign on the donors the app would actually ask. Each was reproduced, fixed and given a test, and the less favourable result is now in the notebook, the pages and the write-up. The assistant does not know how that report was made, so it is not counted as an independent review.
- A check the assistant had scheduled for itself found, on 24 December 2026, that the watch had raised a second false alarm: the site had just been published and its merge was still waiting. The assistant repaired the watch and the publishing script, added six tests, and confirmed the repair on GitHub's machine (Actions, Monitor, run 51501807824). A temporary branch it made for that check, `watch-check`, is still in the repository: the assistant's environment does not let it delete a branch.
- After the owner deployed server 1.0.4 on 24 December 2026, the assistant ran the self-check, the two-device test and the watch against it. The self-check passed, but its 20 checks touched none of the rules 1.0.4 had added, so the assistant added twelve that do, confirmed that seven of them fail against the code of 1.0.3, ran all 32 on the deployed server three times, and gave the script tests of its own.
- On 30 December 2026 the owner asked for the code to be reviewed again. The assistant read the server and the rules line by line and tried each suspicion before changing anything. It walked the ledger through about a million random steps and checked every one: no sen was lost or paid twice. It found and fixed four faults its earlier tests had missed: a clean-up on the server that could have used up a busy day's free allowance, a checkout that could stay stuck, the same donor counted twice when an e-mail or phone number was written differently in a CSV, and a donor's name in the narrow list that moved away from the pointer. Each has a test now. This was the assistant checking its own work, not an independent review.
- A film script that asserts what it shows: `scripts/make-walkthrough.mjs` stops if the product does not show what the captions say.
- Not checked anywhere but on the build machine: the Billplz adapter against Billplz's sandbox. On Cloudflare the server was checked from outside only; nobody on the project but the owner can see its dashboard.
