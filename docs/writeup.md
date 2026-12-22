# Second Gift: ask the right past donors, and send the money to a named vet bill

**Demo:** https://jiangboyu66.github.io/kaggle-pet/ · **Code:** https://github.com/jiangboyu66/kaggle-pet

## The problem

PetFinder.my's welcome post says most rescuers pay vet bills out of their own pocket, a lone "Donate Now" button rarely sparks giving, and donor fatigue is real. A rescue group's best asset is the list of people who already gave once. Asking all of them costs money and goodwill. Asking the wrong ones raises almost nothing.

## What we built

A static web app, four pages.

1. **Who to ask.** A fundraiser loads the gift log the group already has: donor, date, amount. A model in the browser estimates what one ask would bring in from each donor. The app orders the list, skips anyone whose expected gift would not cover a paid message, and stops at the group's number of asks.
2. **Appeal link.** A signed personal link to one vet bill, with amounts around that donor's last gift and the cheapest payment method for that amount.
3. **Donor page.** One animal, one bill, what is still owed. After paying, the donor can follow the gift until the clinic is paid.
4. **Ledger and rescuer view.** An append-only ledger: pledged, paid, allocated, disbursed, refunded. A clinic is never paid more than its bill.

Judges can test fresh input: type a donor's history, upload a CSV, or change the asks, channel, response level and provider prices.

## Who pays, and how the money arrives

**Past donors pay.** The reason to give again is concrete: one animal, one bill, an amount like their last gift.

**Money path.** Donor → payment provider → the collecting organisation's own merchant account (PetFinder.my or a registered shelter) → the clinic that issued the bill. Second Gift never holds funds. Rescuers benefit because their bills are paid directly.

## What is simulated

Payments (sandbox checkout; no money moves), people and places (synthetic donors; fictional animals, rescuers and clinics), sending (links are created, never sent) and storage (the ledger lives in the visitor's browser). There are no sponsors.

## The model and how we validated it

The starter data contains no donations, so we validated on real giving from two organisations.

**Model.** Logistic regression for the chance of a gift, times ridge regression for its size, on 20 inputs any gift log yields. 42 coefficients, a 9 KB file.

**Metric.** Money raised per 1,000 asks when only the top of the list is asked, with 95% bootstrap intervals. Donors tied at the cut-off count in proportion, so a rule's score does not depend on file order. AUC is the wrong headline: ours is 0.61.

**Test 1: the same charity, unseen donors.** KDD Cup 1998: 191,779 lapsed donors of a US veterans' organisation. Fitted on 95,412, scored on the 96,367 the organisers held out. Asking the top 20%:

| Method | USD per 1,000 asks |
|---|---|
| Random | 790 [760, 819] |
| Classifier only (most likely to give) | 754 [710, 797] |
| Best hand rule: largest ever gift first | 1,126 [1,018, 1,247] |
| **Our model** | **1,236 [1,120, 1,353]** |
| Gradient boosting, same inputs | 1,248 [1,132, 1,359] |

The model beats the best hand rule by $109 (interval $55 to $164, about 10%). Ranking by likelihood alone is no better than random. Boosting is within noise; we removed it.

**Test 2: a different charity.** Karlan and List (2007): 50,083 donors of a US civil-liberties nonprofit, never used for fitting. Its file has four history fields, so this tests a 7-input version of the model. Brackets: difference to the hand rule and its interval.

| Asked | Hand rule | Model alone | Model and rule together |
|---|---|---|---|
| Top 10% | 3,547 | 2,120 (−1,427; −2,168 to −797) | 3,830 (+282; −190 to +728) |
| Top 20% | 2,727 | 2,185 (−542; −840 to −218) | 2,812 (+85; −50 to +207) |
| Top 50% | 1,321 | 1,530 (+209; +145 to +275) | 1,454 (+133; +91 to +188) |

**The model alone would have cost this charity 20% to 40% at the top of its list.** Its largest donors answer most often; in the first charity they answer least. So the app ranks by the average of each donor's position under the model and under the hand rule; the weight (0.5) was chosen on development data. Across both charities and four list sizes, this blend was never clearly worse than the hand rule and clearly better in six of eight comparisons. On the first charity it keeps two thirds of the model's gain (+$74, interval $32 to $118).

**Checks on a group's own results.** The response level did not transfer either: the model expected 7.3% of the second charity's donors to give; 2.1% did. So the fundraiser sets "gifts per 100 asks", and the app estimates it from their results (on average within a factor of two from 100 asks, in simulation). Telling two rankings apart is far harder: our check catches a useless ranking 25% of the time with 5,000 asks, 54% with 10,000, 87% with 20,000. One shelter cannot do this, and the app says so; a platform-sized file can.

**When ranking matters.** With free, unlimited asks, ask everyone. At the 1998 mailing's $0.68 a letter, asking only donors whose expected gift exceeded the cost netted 39% more than asking everyone, and 15% more (interval 8% to 24%) than the hand rule given its best cut-off.

**Error analysis.** Predicted and actual dollars agree across deciles (top decile: predicted $1.43, actual $1.54). The model under-predicts donors whose last gift exceeded $25 (by 13%) and those who gave within 12 months (by 11%).

**Negative results.** An uplift model could not find whom a matching grant sways most (targeted minus rest: −0.70 to +0.91 points), and suggesting 25% or 50% more than a donor's highest gift changed neither response nor revenue detectably. We ship neither; amounts are a labelled rule.

**Same model, both sides.** The notebook exports `model.json`. Tests require the browser to reproduce the notebook on 202 fixed donors, and the notebook's last cell re-scores the holdout with the file the live demo serves.

## Safeguards

Signed appeal links; signed, idempotent payment callbacks; limits per device and per link; one ask per donor in 30 days; large or instant pledges wait for a person; a hash-chained ledger; payouts capped at the bill.

Scripted bots (`scripts/abuse-sim.mjs`, also a test): replaying one link 300 times and hitting one link from 200 devices were about 99% blocked, card testing 97%, and slow bots with large amounts all went to review. None of 2,276 simulated honest pledges was stopped. Caveats: the honest donors were simulated; a patient bot paying ordinary amounts passes; and the demo runs entirely in the browser, signing key included, so these checks protect money only once the same code runs on a server.

## Cost and funds per 1,000 active users a month

An active user is a past donor who receives one ask.

| | Low | Mid | High |
|---|---|---|---|
| Donors who give | 0.3% (assumed) | 1.8% (Karlan–List control) | 5.1% (KDD Cup 1998) |
| Average gift | RM 20 (assumed) | RM 30 (assumed) | RM 50 (assumed) |
| Net after 1.5% QR fee, 0.5% refunds | RM 59 | RM 529 | RM 2,499 |
| Hosting and inference | RM 0 | RM 0 | RM 0 |
| Sent by WhatsApp (RM 0.35 each) | loss of RM 291 | RM 179 left | RM 2,149 left |

Hosting and inference cost nothing: a static site, the model in the browser, no paid API. A production server for the key and the ledger fits Cloudflare Workers' free plan (100,000 requests a day) or its US$5-a-month plan. Email sending costs under RM 1. The real costs are payment fees and paid messages. A flat FPX fee of RM 1.25 to RM 2.50 takes 6% to 12.5% of a RM 20 gift; DuitNow QR takes 1.2% to 1.5%, so the app routes each amount to the cheaper method. With WhatsApp, a RM 30 average gift needs over 1.2% of asked donors to give just to cover sending; the app skips donors who would not. Sources: `docs/unit-economics.md`.

## Limits

- Both charities are American; the appeals were letters, in 1997 and 2005. We tested no Malaysian donors and ran no user interviews. A pilot must first measure response rate and gift size.
- The blend's form was chosen after seeing both files; only its weight was chosen blind. A third organisation would be the real test.
- The 20-input model was tested on donors whose last gift was 4 to 27 months earlier; the app warns outside that range.
- Amounts are rescaled to the training data's typical gift: an assumption.
- Contacting past donors and collecting donations fall under Malaysian law. Local advice is needed first.
