# Second Gift: ask the right past donors, pay a checked vet bill

**Demo:** https://jiangboyu66.github.io/kaggle-pet/ · **Code:** https://github.com/jiangboyu66/kaggle-pet

Independent demo · Simulated payments · No money moves.

## The problem

The hosts say most rescuers pay vet bills from their own pocket, some owe their clinic money, and donor fatigue is real. PetFinder.my keeps donation records and re-contacts past donors. Asking every past donor costs messages and goodwill; asking the wrong ones raises almost nothing.

## What we built

1. **A rescuer adds a vet bill.** It takes no gifts until a second person has checked the invoice with the clinic.
2. **The fundraiser's page orders past donors** from a gift log (donor, date, amount) by what one ask should bring in. It sets aside anyone who gave in the last 90 days, opted out, or has no recorded consent. It opens on a made-up campaign: change the number of asks or add a donor, and it says who joins, who leaves, and why.
3. **The donor gets a signed personal link** showing one animal, one checked bill, amounts around their last gift and the cheapest payment method. They can give, skip or opt out.
4. **The ledger follows the money:** promised, paid, assigned, paid out to the clinic, or refunded, and shows the donor the same steps.

## Who pays, and the money's path

**Past donors pay.** The appeal offers one animal, a checked bill and proof of where the money went.

**Path.** Donor → payment provider → the collecting organisation's own merchant account (PetFinder.my or a registered shelter) → the clinic named on the bill. Rescuers receive no cash; their clinic bill is paid. Money above a bill waits on the ledger for that rescuer's next checked bill. The software holds no money; it keeps the record.

**PetFinder.my itself** receives an optional RM 2 a donor can add, ledgered apart from every bill; uptake is unknown. It is the natural first user, since it holds the gift records; rescuers without records take part by adding bills.

## What is simulated

Payments (a simulated bank). Sending (messages are written, not sent). Donors (synthetic); animals, rescuers and clinics (fictional; stock photographs). The bill checker's identity (a typed name; no sign-in). There are no sponsors.

**The server** (`server/`: a Cloudflare Worker and database, free plan) signs links, keeps the ledger, and records a gift only from a payment event whose signature, time, amount, currency and payee it has verified, once however often it arrives. The public demo uses it: on 23 December 2026 a real browser drove the public pages end to end on two devices against the deployed server. Its Billplz sandbox adapter has not met the real sandbox. If the server is away, a visitor can choose a browser-only copy, where a page holding the key could forge anything.

## The model and its validation

The starter data has no donations; we used two public files of real giving.

**Model and measure.** Logistic regression for the chance of a gift times ridge regression for its size, on 20 numbers computed from a gift log. We judge it by money raised per 1,000 asks when only the top of the list is asked (95% bootstrap intervals); AUC (0.61) is the wrong headline.

**Test 1: same charity, unseen donors.** KDD Cup 1998, lapsed donors of a US veterans' organisation: fitted on 95,412, scored on the 96,367 the organisers held out. Top 20% asked:

|Method|USD per 1,000 asks|
|---|---|
|Random|790 [760, 819]|
|Classifier only|754 [710, 797]|
|Best hand rule (largest ever gift first)|1,126 [1,018, 1,247]|
|**Our model**|**1,236 [1,120, 1,353]**|

The model beats the best hand rule by $109 ($55 to $164). It does not rest on a few large gifts: capped at $25 each, the lead is $151. Likelihood alone is no better than random, because frequent givers give little. Gradient boosting on the same inputs (1,248) is within noise; removed.

**Test 2: a different charity.** Karlan and List (2007): 50,083 donors of a US civil-liberties nonprofit, never used for fitting (its file allows a 7-input version). The model alone raised 37% less than the hand rule at the top 10% and 17% less at the top 20%. So the app ranks by the average of each donor's position under model and rule. On the half not used to set that weight (brackets: difference to the rule):

|Asked|Hand rule|Model alone|Model and rule together|
|---|---|---|---|
|Top 10%|3,547|2,120|3,830 (+282; −210 to +726)|
|Top 20%|2,727|2,185|2,812 (+85; −57 to +205)|
|Top 50%|1,321|1,530|1,454 (+133; +89 to +180)|

Across both charities and four list sizes, the blend was ahead of the rule in six of eight comparisons (two only just), level in two, behind in none. At every size from 2% to 98% it was never clearly behind; the model alone was, at 6% to 20% of the second file.

**What was not blind.** The 20 inputs were chosen after a 9-input version had been scored on the holdout, and blending came after the model failed on the second file. A later cut (donors 4 to 27 months after their last gift) put the blend behind the rule at the top 20% (−$155; −$316 to −$7). So: safer than the model alone, not reliably better than the rule, which stays one click away.

**What a pilot must show.** The response level did not transfer (7.3% expected on the second charity, 2.1% gave), so the app shows money as a range and resets it from a group's first 100 finished appeals. Both files asked everyone, so the model predicts who gives when asked, not what asking caused. The notebook sizes a pilot with a random fifth held back, analysed by assignment: 2,200 eligible donors show whether asking adds money (7,900 if a quarter would have come unasked); showing that the app's order beats the rule takes 74,000.

**Same model, both sides.** Tests hold the JavaScript to the notebook on 606 fixed cases; the app's code path reproduces the inputs for 99.8% of 19,879 held-out donors.

**Negative results.** A model to aim matching grants did not beat chance, and asking 25% or 50% above a donor's highest gift changed nothing detectable; we ship neither.

## Safeguards

A bill needs a second person's check; one invoice, once. Payouts go only to the bill's clinic, never above the bill, never while the ledger's hash chain fails. Limits apply per device, link and donor; large or instant gifts wait for a person. The server counts those limits itself, refuses a made-up payment confirmation, and its database refuses a second line for one payment (140 automated tests).

The "How it works" page runs scripted attacks in the visitor's browser. Blocked: link replay 297 of 300, many devices 197 of 200, card testing 146 of 150; slow large-amount bots, 100 of 100 held for review; ordinary simulated pledges stopped, 0 of 2,276. A patient bot paying ordinary amounts gets through, and no human has tried to break it.

## Cost and funds per 1,000 active users a month

An active user is a past donor the organisation may contact that month (consented, last gift 3 to 36 months ago). Of 1,000, 200 are asked once.

|Per 1,000 eligible donors|Floor|Mid|High|
|---|---|---|---|
|Open the link, of 200 asked|0.48% (email benchmark)|15% (assumed)|42.5% (assumed)|
|Gifts (12% of openers)|0.12|3.6|10.2|
|Average gift, RM (assumed)|30|30|50|
|Net, RM, after 1.5% QR fee and 0.5% refunds|3|106|500|
|Hosting and inference, RM|0|0|0|
|Net, RM, if sent by WhatsApp (RM 70)|−67|36|430|

Mid and High give the response of the two US mailings (1.8% and 5.1% of those asked); nothing here is Malaysian. On those donations the app's 200 raised 1.5 to 3 times what 200 random asks did; the table assumes no such gain.

Hosting and inference are RM 0: static files (133 KB per donor visit), the model in the browser, no paid API. The server runs on Cloudflare's free plan, which allows 100,000 requests a day and fails requests past that instead of billing; measured against a local database, the High case needs about 1,100 a month. People are not costed, as the hosts allow: someone checks each bill and each held gift.

A WhatsApp message (RM 0.35) repays itself only above 1.2% response at RM 30 a gift; the app skips donors below that. FPX's flat RM 1.25 to RM 2.50 takes 6% to 12.5% of a RM 20 gift, DuitNow QR 1.2% to 1.5%, so each amount is routed to the cheaper method. At the Floor, 1,000 donors bring RM 3 and this project fails. Sources: `docs/unit-economics.md`.

## Limits

- An evaluation prototype: no Malaysian donor asked, no rescue group using it, no interviews, no pilot.
- Both charities are American; the appeals were letters, in 1997 and 2005.
- The 20-input model was tested on donors 4 to 27 months after their last gift; the app warns outside that range.
- Contacting past donors and collecting donations fall under Malaysian law; local advice comes first.
