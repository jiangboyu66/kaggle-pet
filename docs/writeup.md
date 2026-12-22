# Second Gift: ask the right past donors, pay a checked vet bill

**Demo:** https://jiangboyu66.github.io/kaggle-pet/ · **Code:** https://github.com/jiangboyu66/kaggle-pet

## The problem

The hosts tell us that most rescuers pay vet bills out of their own pocket, that some owe their clinic money, that a lone donate button rarely works, and that donor fatigue is real. They also say PetFinder.my keeps its donation records and re-contacts past donors. Asking every past donor costs messages and goodwill. Asking the wrong ones raises almost nothing.

## What we built

1. **A rescuer adds a vet bill:** animal, clinic, invoice number, amount. It takes no gifts until a second person has checked the invoice with the clinic.
2. **The fundraiser loads the gift log** the organisation already has (donor, date, amount). The app orders past donors by what one ask should bring in, and sets aside anyone who gave in the last 90 days, opted out, never agreed to be contacted, or would not repay a paid message.
3. **The app writes the appeals:** a signed personal link and a short message per donor, singly or as a month's file for the organisation's own sending tool.
4. **The donor sees** one animal, one checked bill and what is still missing, with amounts around their last gift and the cheapest payment method for that amount.
5. **The ledger follows the money:** promised, paid, assigned, paid out to the clinic, or refunded. The donor's page shows the same steps and the rescuer's updates.

Judges can enter a donor, upload a CSV, add and check a bill, and pay in the sandbox.

## Who pays, and how the money arrives

**Past donors pay.** The appeal offers one animal, a checked bill, an amount like their last gift and proof of where the money went. Whether that persuades Malaysian donors is untested.

**Path.** Donor → payment provider → the collecting organisation's own merchant account (PetFinder.my or a registered shelter) → the clinic named on the bill. Rescuers receive no cash; their clinic bill is paid. The collecting organisation holds the money, including any surplus above a bill, which the ledger keeps for that rescuer's next bill. The software only keeps the record.

**PetFinder.my itself** receives an optional RM 2 a donor can add, ledgered apart from every bill; uptake is unknown. It is also the natural first user, since the hosts say it holds the gift records. Rescuers without records take part by adding bills.

## What is simulated

Payments (a sandbox; no money moves). Sending (messages are written, not sent). Donors (synthetic); animals, rescuers and clinics (fictional). The bill checker's identity (a browser cannot prove who is typing). Storage (the ledger lives in the visitor's browser). There are no sponsors.

## The model and its validation

The starter data has no donations, so we used real giving from two public sources.

**Model.** Logistic regression for the chance of a gift, times ridge regression for its size, on 20 numbers computed from a gift log. 42 coefficients; it runs in the browser.

**Measure.** Money raised per 1,000 asks when only the top of the list is asked, with 95% bootstrap intervals. AUC is 0.61 and is the wrong headline.

**Test 1: same charity, unseen donors.** KDD Cup 1998, lapsed donors of a US veterans' organisation: fitted on 95,412, scored on the 96,367 the organisers held out. Top 20% asked:

| Method | USD per 1,000 asks |
|---|---|
| Random | 790 [760, 819] |
| Most likely to give (classifier only) | 754 [710, 797] |
| Best of four hand rules: largest ever gift first | 1,126 [1,018, 1,247] |
| **Our model** | **1,236 [1,120, 1,353]** |

The model beats the best hand rule by $109 (interval $55 to $164). Likelihood alone is no better than random. Gradient boosting on the same inputs (1,248) is within noise, so we removed it.

*Outside check.* The 1998 competition scored 21 entries on these donors by money kept after a $0.68 letter. The best kept $14,712; our model keeps $14,675 (interval $12,204 to $17,494); mailing everyone, $10,560. We had hindsight and they had 481 fields: this only shows our numbers are the right size.

**Test 2: a different charity.** Karlan and List (2007): 50,083 donors of a US civil-liberties nonprofit, never used for fitting. Its file has four history fields, so this tests a 7-input version. On the whole file the model alone raised 37% less than the hand rule at the top 10%, and 17% less at the top 20%. So the app ranks by the average of each donor's position under the model and under the hand rule. On the half not used to set that weight (brackets: difference to the rule, with interval):

| Asked | Hand rule | Model alone | Model and rule together |
|---|---|---|---|
| Top 10% | 3,547 | 2,120 | 3,830 (+282; −210 to +726) |
| Top 20% | 2,727 | 2,185 | 2,812 (+85; −57 to +205) |
| Top 50% | 1,321 | 1,530 | 1,454 (+133; +89 to +180) |

Across both charities and four list sizes, the blend was ahead of the rule in six of eight comparisons (two only just), level in two, behind in none. This was not a blind test: we chose to blend after seeing both files. In one cut made later, donors 4 to 27 months after their last gift, the blend was behind the rule at the top 20% (−$155; −$316 to −$7). The hand rule stays one click away.

**What a group can check itself.** The response level did not transfer: the model expected 7.3% of the second charity's donors to give; 2.1% did. So the app shows expected money as a range and offers to set "gifts per 100 asks" from the group's own results after 100 finished appeals. Telling rankings apart is far harder: with 10,000 asks our check catches a useless ranking 54% of the time and confirms a good one 22% of the time. One shelter cannot do this, and the app says so.

**Same code, both sides.** The app builds the model's inputs from a gift log. For the 19,879 held-out donors whose every gift is listed, that code path reproduces all 20 inputs for 99.8% and raises the same money ($1 to $9 apart per 1,000 asks). Tests hold the JavaScript to the notebook on 602 fixed cases; the notebook's last cell re-scores the holdout with the published model file.

**Negative results.** A model to aim matching grants did not beat chance (−0.70 to +0.91 points), and suggesting 25% or 50% more than a donor's highest gift changed nothing detectable. We ship neither. The model predicts who gives when asked, not how much the ask caused: both files asked everyone.

## Safeguards

A bill needs a second person's check; one invoice once; payouts only to the bill's clinic, never above the bill, never while the ledger's hash chain fails. Links and payment callbacks are signed, and a repeated callback counts once. Limits per device, link and donor; large or instant gifts wait for a person and count only after review.

Scripted bots: link replay and many-device attacks were 98% to 99% blocked, card testing 97%; slow bots with large amounts all went to review; none of 2,276 simulated honest pledges was stopped. A patient bot paying ordinary amounts passes, and no human has tested it yet. The demo's signing key sits in the browser, so this protects money only once the same code runs on a server.

## Cost and funds per 1,000 donors asked in a month

An active user here is a past donor who receives one ask.

| | Low | Mid | High |
|---|---|---|---|
| Share who give | 0.3% (assumed) | 1.8% (Karlan–List control) | 5.1% (KDD Cup 1998) |
| Average gift (assumed) | RM 20 | RM 30 | RM 50 |
| Net after 1.5% QR fee, 0.5% refunds | RM 59 | RM 529 | RM 2,499 |
| Hosting and inference (measured) | RM 0 | RM 0 | RM 0 |
| If sent by WhatsApp (RM 0.35 each) | −RM 291 | RM 179 | RM 2,149 |

Hosting and inference cost nothing: static files (a donor visit is 38 KB compressed), the model in the browser, no paid API. A production server for the key and the ledger is not deployed; Cloudflare's published plans put it at US$0 to US$5 (RM 21) a month. A flat FPX fee of RM 1.25 to RM 2.50 takes 6% to 12.5% of a RM 20 gift; DuitNow QR takes 1.2% to 1.5%, so the app routes each amount to the cheaper method. At the whole-list email benchmark (0.05% give), 1,000 asks raise about RM 15: if past donors answer no better, this project fails. Sources: `docs/unit-economics.md`.

## Limits

- Both charities are American; the appeals were letters, in 1997 and 2005. No Malaysian donors, no user interviews, no pilot. The first thing to measure is the response rate, from 100 asks.
- The 20-input model was tested on donors 4 to 27 months after their last gift; the app warns outside that range. Amounts are rescaled to the training data's typical gift, an assumption.
- Contacting past donors and collecting donations fall under Malaysian law; local advice comes first.
