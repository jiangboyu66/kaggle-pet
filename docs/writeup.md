# Second Gift: ask the right past donors, pay a checked vet bill

**Demo:** https://jiangboyu66.github.io/kaggle-pet/ · **Code:** https://github.com/jiangboyu66/kaggle-pet

## The problem

The hosts' welcome post and forum answers say most rescuers pay vet bills out of their own pocket, some owe their clinic money, a lone donate button rarely works, and donor fatigue is real. PetFinder.my keeps its donation records and re-contacts past donors. Asking every past donor costs messages and goodwill; asking the wrong ones raises almost nothing.

## What we built

1. **A rescuer adds a vet bill.** It takes no gifts until a second person has checked the invoice with the clinic.
2. **The fundraiser loads the gift log** (donor, date, amount). The app orders past donors by what one ask should bring in, and sets aside anyone who gave in the last 90 days, opted out, has no recorded consent, or would not repay a paid message.
3. **The app writes the appeals:** a signed link and message per donor, shared among open bills in proportion to need.
4. **The donor sees** one animal, one checked bill, amounts around their last gift and the cheapest payment method.
5. **The ledger follows the money:** promised, paid, assigned, paid out to the clinic, or refunded. The donor's page shows the same steps.

Judges can try every step with fresh inputs.

## Who pays, and how the money arrives

**Past donors pay.** The appeal offers one animal, a checked bill, an amount like their last gift and proof of where the money went. Whether that persuades Malaysian donors is untested.

**Path.** Donor → payment provider → the collecting organisation's own merchant account (PetFinder.my or a registered shelter) → the clinic named on the bill. Rescuers receive no cash; their clinic bill is paid. Money above a bill stays on the ledger until a named person moves it to that rescuer's next checked bill. The software holds no money; it keeps the record.

**PetFinder.my itself** receives an optional RM 2 a donor can add, ledgered apart from every bill; uptake is unknown. It is the natural first user, since it holds the gift records; rescuers without records take part by adding bills.

## What is simulated

Payments (a sandbox; no money moves). Sending (messages are written, not sent). Donors (synthetic); animals, rescuers and clinics (fictional). The bill checker's identity (a typed name). The server: ledger and signing key live in the visitor's browser, so the safeguards protect money only once the same code runs on a server. There are no sponsors.

## The model and its validation

The starter data has no donations, so we used real giving from two public sources.

**Model.** Logistic regression for the chance of a gift, times ridge regression for its size, on 20 numbers computed from a gift log.

**Measure.** Money raised per 1,000 asks when only the top of the list is asked, with 95% bootstrap intervals. AUC (0.61) is the wrong headline.

**Test 1: same charity, unseen donors.** KDD Cup 1998, lapsed donors of a US veterans' organisation: fitted on 95,412, scored on the 96,367 the organisers held out. Top 20% asked:

| Method | USD per 1,000 asks |
|---|---|
| Random | 790 [760, 819] |
| Classifier only | 754 [710, 797] |
| Best hand rule (largest ever gift first) | 1,126 [1,018, 1,247] |
| **Our model** | **1,236 [1,120, 1,353]** |

The model beats the best hand rule by $109 ($55 to $164). Likelihood alone is no better than random. Gradient boosting on the same inputs (1,248) is within noise, so we removed it; on all 470 columns it reaches 1,342, but no gift log has those columns. By the 1998 competition's own score (money kept after a $0.68 letter) it keeps $14,675; the winner kept $14,712. We had hindsight.

On the 19,879 held-out donors whose every gift is listed, the app's code rebuilds the 20 inputs (99.8% identical) and raises the same money ($1 to $9 apart). On these donors alone the model is not clearly ahead of the hand rule.

**Test 2: a different charity.** Karlan and List (2007): 50,083 donors of a US civil-liberties nonprofit, never used for fitting; its four history fields allow a 7-input version. The model alone raised 37% less than the hand rule at the top 10%, and 17% less at the top 20%. So the app ranks by the average of each donor's position under the model and under the rule. On the half not used to set that weight (brackets: difference to the rule):

| Asked | Hand rule | Model alone | Model and rule together |
|---|---|---|---|
| Top 10% | 3,547 | 2,120 | 3,830 (+282; −210 to +726) |
| Top 20% | 2,727 | 2,185 | 2,812 (+85; −57 to +205) |
| Top 50% | 1,321 | 1,530 | 1,454 (+133; +89 to +180) |

Across both charities at four list sizes, the blend was ahead of the rule in six of eight comparisons (two only just), level in two, behind in none. These are two files, not eight tests: half are on the fitting charity, and we chose to blend after seeing both. In a later cut (donors 4 to 27 months after their last gift) the blend was behind the rule at the top 20% (−$155; −$316 to −$7). Our reading: safer than the model alone, not reliably better than the one-line rule, which stays one click away.

**What a group can check itself.** The response level did not transfer: the model expected 7.3% of the second charity's donors to give; 2.1% did. So the app shows expected money as a range and offers to reset it from the group's first 100 finished appeals. Checking the ranking takes far more: at 10,000 asks our check catches a useless ranking 54% of the time.

**Same model, both sides.** Tests hold the JavaScript to the notebook on 606 fixed cases; the notebook re-scores the holdout with the published file.

**Negative results.** A model to aim matching grants did not beat chance, and asking for 25% or 50% above a donor's highest gift changed nothing detectable; we ship neither. The model predicts who gives when asked, not what the ask caused.

## Safeguards

A bill needs a second person's check; one invoice once, and a turned-down invoice returns with a warning. Payouts go only to the bill's clinic, never above the bill, never while the ledger's hash chain fails. Links and payment callbacks are signed; a repeated callback counts once. Limits apply per device, link and donor; large or instant gifts wait for a person.

The "How it works" page runs five scripted attacks through these checks in the visitor's browser: link replay and many-device attacks are 98% to 99% blocked, card testing 97%, slow large-amount bots all go to review, and none of 2,276 simulated ordinary pledges is stopped. A patient bot paying ordinary amounts passes, and no human has tested it.

## Cost and funds per 1,000 donors asked in a month

An active user here is a past donor who receives one ask.

| | Low | Mid | High |
|---|---|---|---|
| Share who give | 0.05% (email benchmark) | 1.8% (Karlan–List) | 5.1% (KDD 1998) |
| Average gift (assumed) | RM 30 | RM 30 | RM 50 |
| Net after 1.5% QR fee, 0.5% refunds | RM 15 | RM 529 | RM 2,499 |
| Hosting and inference (measured, this demo) | RM 0 | RM 0 | RM 0 |
| Net if sent by WhatsApp (RM 0.35 each) | −RM 335 | RM 179 | RM 2,149 |

Hosting and inference cost nothing: static files (38 KB compressed per donor visit), the model in the browser, no paid API. Email adds RM 0.42 per 1,000. A real deployment needs a server for the key and the ledger: not deployed; RM 0 to RM 21 a month on Cloudflare's price list. People are not costed, as the hosts allow: each bill needs a call to the clinic, each held gift a look.

A WhatsApp message pays for itself only above 1.2% response at RM 30 a gift; the app skips donors below that line. A flat FPX fee (RM 1.25 to RM 2.50) takes 6% to 12.5% of a RM 20 gift, DuitNow QR 1.2% to 1.5%, so the app routes each amount to the cheaper method. In the low case, 1,000 asks raise RM 15 and this project fails. Sources: `docs/unit-economics.md`.

## Limits

- Both charities are American; the appeals were letters, in 1997 and 2005. No Malaysian donors, no user interviews, no pilot. The first thing to measure is the response rate, from 100 asks.
- The 20-input model was tested on donors 4 to 27 months after their last gift; the app warns outside that range. Rescaling amounts to the training data's typical gift is an assumption.
- Contacting past donors and collecting donations fall under Malaysian law; local advice comes first.
