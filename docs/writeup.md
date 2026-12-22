# Second Gift: ask the right past donors, and send the money to a named vet bill

**Live demo:** https://jiangboyu66.github.io/kaggle-pet/ · **Code:** https://github.com/jiangboyu66/kaggle-pet · **Notebook:** attached

## The problem

PetFinder.my's welcome post says most rescuers pay for food and vet care out of their own pocket, a lone "Donate Now" button rarely sparks giving, and donor fatigue is real. A rescue group's best asset is the list of people who already gave once. Asking all of them again costs money and goodwill. Asking the wrong ones raises almost nothing.

## What we built

Second Gift is a static web app with four pages.

1. **Who to ask.** A fundraiser loads the gift log the group already has: donor, date, amount. A model running in the browser estimates, for each past donor, the money one ask would bring in. The app keeps the people whose expected gift, after payment fees, exceeds the cost of the message, up to the number of asks the group can make.
2. **Appeal link.** For each chosen donor the app creates a signed personal link to one vet bill, with suggested amounts around that donor's last gift and the cheapest payment method for that amount.
3. **Donor page.** The donor sees one animal, one bill, what is still owed, and pays.
4. **Ledger and rescuer view.** Each gift is written to an append-only ledger as pledged, paid, allocated and disbursed. The rescuer sees the bill go down and which clinic was paid.

Judges can test fresh input in three ways: type any donor's gift history by hand, upload their own CSV, or change the number of asks, the sending channel and the provider prices and watch the plan change.

## Who pays, and how the money arrives

**Past donors pay**: people who have already given to PetFinder.my or a shelter. The reason to give again is concrete: one animal, one bill, an amount that matches what they gave before, paid in a few taps.

**Money path.** Donor → payment provider → the collecting organisation's own merchant account (PetFinder.my or a registered shelter) → the clinic that issued the bill. Second Gift never holds funds. It records what was received, which bill it belongs to, and when the organisation paid the clinic. Individual rescuers benefit because their bills are paid directly; they need not handle money or keep donor records.

## What is simulated

- **Payments.** The checkout is a sandbox. No provider is contacted and no money moves. A real gateway can replace it without changing the ledger.
- **People and places.** Demo donors are synthetic. Animals, rescuers and clinics are fictional.
- **Sending.** The demo creates the link but sends no email or WhatsApp message.
- **Storage.** The demo ledger lives in the visitor's browser, so it cannot go down during judging.

There are no sponsors in this system.

## The model and how we validated it

The PetFinder.my starter data contains no donations, so a fundraising model cannot be validated on it. We used two public datasets with real giving.

**Data.** KDD Cup 1998: 191,779 lapsed donors of a US national veterans' organisation, one mailing, with who gave and how much. We fitted on the 95,412-donor learning set and report everything on the 96,367-donor holdout the cup organisers set aside.

**Model.** Logistic regression for the chance of a gift, ridge regression for its size, multiplied. It uses 20 inputs that any gift log yields (recency, counts, amounts, gifts in recent windows). It is 42 coefficients in a 5 KB file.

**Metric.** Money raised per 1,000 asks when the top 20% of donors are asked, with 95% bootstrap intervals. AUC is the wrong headline: ours is only 0.61, yet the decision value is large.

| Method | USD per 1,000 asks |
|---|---|
| Classifier only (most likely to give) | 759 [717, 803] |
| Random | 787 [729, 844] |
| RFM score | 1,075 [974, 1,176] |
| Best hand rule: largest ever gift first | 1,118 [1,008, 1,242] |
| **Second Gift** | **1,238 [1,126, 1,359]** |
| Gradient boosting, same inputs | 1,248 [1,139, 1,363] |
| Gradient boosting, all 470 columns | 1,342 [1,224, 1,449] |

**What this shows.**

- The obvious model, ranking by likelihood, is **no better than random**. People who give often give little.
- Second Gift raises 57% more than random and **$120 more than the best hand rule (interval $60 to $179, about 11%)**. That gain is real but modest, and it shrinks to 3% when half the file is asked.
- Gradient boosting on the same inputs is not better beyond noise, in cross-validation or on the holdout. We removed it. The 470-column version scores higher only by using US census fields no shelter has.
- With a cost per ask (the 1998 mailing cost $0.68), asking only donors whose expected gift exceeds the cost earned 39% more net revenue than asking everyone.

**Honest error analysis.** Predicted and actual dollars agree across deciles (top decile: predicted $1.43, actual $1.56 per ask). It under-predicts two small, noisy groups: donors whose last gift was above $25 (by 13%) and those who gave within 12 months (by 11%). Refitting on 2,000 donors or fewer does not reliably beat the hand rule; about 5,000 are needed. The app therefore includes a self-check that compares model and rule on a group's own results and recommends the rule when the model is not clearly ahead.

**A negative result.** Using the Karlan and List (2007) experiment on 50,083 donors, we tested whether a model could aim matching money at the donors it sways most. A match offer raised response by 0.42 points, but our uplift model's picks did no better than the rest (difference −0.65 to +0.92 points), so we ship no match targeting. That experiment also found no significant effect of the suggested amount, so amounts in the app are a labelled rule, not a model.

**Same model, both sides.** The notebook exports `model.json`; the app's tests require the browser to reproduce the notebook's numbers for 202 fixed donors.

## Safeguards

Appeal links are signed, so an edited link is refused. Payment callbacks need a valid signature, and a repeated callback is counted once. Limits apply per device and per link, a donor is asked at most once in 30 days, and very large or instant pledges wait for a person. Each ledger entry carries the hash of the previous one, so later edits are detectable.

We ran scripted bots against these rules. Replaying one link 300 times, and hitting one link from 200 devices, were about 99% blocked with the rest sent to review; card testing was 97% blocked; slow bots with very large amounts all went to review. Of 2,276 simulated honest pledges, none was stopped. Two caveats: the honest donors were simulated, and a patient bot paying ordinary amounts passes, so live use also needs the payment provider's screening.

## Cost and funds per 1,000 active users a month

An active user is a past donor who receives one ask.

| | Low | Mid | High |
|---|---|---|---|
| Donors who give | 0.3% (assumed) | 1.8% (Karlan–List control group) | 5.1% (KDD Cup 1998) |
| Average gift | RM 20 (assumed) | RM 30 (assumed) | RM 50 (assumed) |
| Net raised after 1.5% QR fee and 0.5% refunds | RM 59 | RM 529 | RM 2,499 |
| Hosting and inference | RM 0 | RM 0 | RM 0 |
| Sending by email | under RM 1 | under RM 1 | under RM 1 |
| Sending by WhatsApp (RM 0.35 each) | loss of RM 288 | RM 182 left | RM 2,152 left |

Hosting and inference are zero because the site is static (the donor page is 19 KB compressed) and the model runs in the browser. No paid API is used. The real costs are payment fees and paid messages. A flat FPX fee of RM 1.25 to RM 2.50 takes 6% to 12.5% of a RM 20 gift, while DuitNow QR takes 1.2% to 1.5%, so the app routes each amount to the cheaper method. With paid WhatsApp, a RM 30 average gift needs over 1.2% of asked donors to give just to cover sending. Sources for every figure are in `docs/unit-economics.md`.

## Limits

- The validation data is American and from 1997. We have not tested with Malaysian donors and ran no user interviews. The response rates and gift sizes above are the first things a pilot must measure.
- The model was tested on donors whose last gift was 4 to 27 months earlier; the app warns outside that range.
- Amounts are rescaled so a group's typical gift matches the training data's. That is an assumption.
- Contacting past donors and collecting donations are subject to Malaysian law on personal data and fundraising. Local advice is needed before real use.
