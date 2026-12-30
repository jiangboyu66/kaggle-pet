# Second Gift: ask the right past donors, pay a checked vet bill

**Demo:** https://jiangboyu66.github.io/kaggle-pet/ · **Code:** https://github.com/jiangboyu66/kaggle-pet

Independent demo · Simulated payments · No money moves.

## The problem

The hosts say most rescuers pay vet bills from their own pocket, some owe their clinic money, and donor fatigue is real. PetFinder.my keeps donation records and re-contacts past donors. Asking everyone costs messages and goodwill; asking the wrong ones raises almost nothing.

## What we built

1. **A rescuer adds a vet bill:** what the clinic is still owed. It takes no gifts until a second person has confirmed that amount with the clinic.
2. **The fundraiser's page orders past donors** from a gift log (donor, date, amount) by what one ask should bring in. It sets aside anyone who gave in the last 90 days, opted out, or has no recorded consent. It opens on a made-up campaign; change an answer and it says who joins, who leaves, and why.
3. **The donor gets a signed personal link** showing one animal, one checked bill, amounts around their last gift but never above what the bill still needs, and the cheapest payment method. They can give, skip or opt out.
4. **The ledger follows the money:** promised, paid, assigned, paid out to the clinic, kept for the rescuer's next bill, or refunded, and shows the donor the same steps.

## Who pays, and the money's path

**Past donors pay.** The appeal offers one animal, a checked bill and proof of where the money went.

**Path.** Donor → payment provider → the collecting organisation's own merchant account (PetFinder.my or a registered shelter) → the clinic named on the bill. Rescuers receive no cash; only unpaid balances are raised. Money above a bill waits on the ledger for that rescuer's next checked bill. The software holds no money; it keeps the record.

**PetFinder.my** is the natural first user: it keeps donor records and already contacts past donors (hosts' answer, competition forum). Rescuers without records take part by adding bills. An optional RM 2 platform tip is ledgered apart; we count no income from it.

## What is simulated

Payments (a simulated bank), sending (messages are written, not sent), donors (synthetic), bills, rescuers and clinics (fictional), and the bill checker's identity (a typed name). No sponsors. Visitors can start a practice bill for 40 real animals: 12 from the starter data (photos: PetFinder.my) and 28 from Taiwan's open shelter records.

**The server** (Cloudflare, free plan) signs links, keeps the ledger, and records a gift only from a payment event whose signature, time, amount, currency and payee it has verified, once however often it arrives. The public demo runs on it, tested on two devices. Its Billplz sandbox adapter has not met the real sandbox. If it is away, visitors can use a browser-only copy that protects nothing.

## The model and its validation

The starter data has no donations; we used two public files of real giving, neither Malaysian.

**Model and measure.** Logistic regression for the chance of a gift times ridge regression for its size, on 20 numbers computed from a gift log. The default order averages each donor's position under this model and under the best hand rule, largest ever gift first (equal gifts share places; no model involved). We judge by money per 1,000 asks when only the top 20% are asked (95% bootstrap intervals), not by AUC (0.61).

**Main result.** At a 20% contact budget, the default blended ranking returned $74 more per 1,000 asks than the strongest simple rule in the first campaign (95% interval $35 to $118). In a second charity, with a reduced model, its advantage was an uncertain $85 (−$57 to +$205). We chose the blend after seeing both files; a third file's scoring is fixed in the notebook. Neither campaign measured how much would have been given without contact.

|Top 20% asked, USD per 1,000 asks|Test 1|Test 2|
|---|---|---|
|Random|790|n/a|
|Best hand rule|1,126|2,727|
|Model alone|1,236|2,185|
|**Default: model and rule together**|**1,200**|**2,812**|

Test 1: KDD Cup 1998, lapsed donors of a US veterans' organisation; fitted on 95,412, scored on the 96,367 held out. Test 2: Karlan and List (2007), a US civil-liberties nonprofit; 25,175 donors never used for fitting; its file allows 7 inputs.

**Why not the model alone.** On test 1 it led the rule by $109 ($55 to $164), more than the blend; on test 2 it raised 20% less than the rule at the top 20% and 40% less at the top 10%. So the app blends, and keeps the rule one click away. Likelihood alone (754) is no better than random: frequent givers give little. Gradient boosting was within noise; removed.

**How far it holds.** Across both charities, at every list size from 2% to 98%, the blend was never clearly behind the rule. Three harder looks at the top 20%: second charity, donors 4 to 27 months after their last gift, −$155 (−$316 to −$7); second charity, donors the app would ask (3 to 36 months), −$62 (−$217 to +$93); the pages' own code on 19,879 full gift histories from test 1, +$31 (−$37 to +$97). So: safer than the model alone, not reliably better than the rule.

**What a pilot must show.** The response level did not transfer (7.3% expected on the second charity, 2.1% gave), so money is a scenario range until a group enters its own figure or has 100 finished appeals. The notebook sizes a pilot with a random fifth unasked, measured in extra net money per 1,000 eligible donors: 2,200 donors show whether asking adds money; 74,000 show whether the app's order beats the rule.

**Same model, both sides.** Tests hold the JavaScript to the notebook on 606 fixed cases; library versions are pinned, and the notebook checks the live file's checksum, predictions and lists.

**Negative results.** Aiming matching grants by model did not beat chance; asking above a donor's highest gift changed nothing detectable. Neither ships.

## Safeguards

A bill needs a second person's check; one invoice, once. Payouts go only to the bill's clinic, never above the bill, never while the ledger's hash chain fails. A file without a consent column is preview-only until a named person records the basis. Limits apply per device, link and donor; large, instant or late payments wait for a person. The server enforces them, refuses a made-up payment confirmation, and its database refuses a second line for one payment or a second link for one donor (182 automated tests).

Scripted attacks: link replay blocked 297 of 300, card testing 146 of 150, slow large-amount bots held 100 of 100, honest pledges stopped 0 of 2,276. A patient bot paying ordinary amounts gets through; no human has tried.

## Cost and funds per 1,000 active users a month

An active user is a past donor the organisation may contact that month. Of 1,000, 200 are asked once. Scenarios, not results; notebook and site share the formula.

|Per 1,000 eligible donors|Floor|Mid|High|
|---|---|---|---|
|Open the link, of 200 asked|0.48% (email benchmark)|15% (assumed)|42.5% (assumed)|
|Gifts (12% of openers)|0.12|3.6|10.2|
|Average gift, RM (assumed)|30|30|50|
|Net, RM, after 1.5% QR fee and 0.5% refunds|3|106|500|
|Net, RM, if sent by WhatsApp (RM 70)|−67|36|430|

Mid and High match the two US mailings' response (1.8% and 5.1%). Every gift is counted as raised by the ask; if 0.8 in 100 would have given anyway, Mid by WhatsApp becomes a loss of RM 11. A RM 0.35 message needs 1.2% extra response at RM 30 a gift, so the app defaults to email and, once a group types that share, sends a paid message only where it should add more than it costs.

Hosting and inference are RM 0: static files, the model in the browser, no paid API. Per 1,000 donors who open a link in a month (120 giving), the server answers about 14,500 requests and writes 7,100 database rows (measured per visit, locally); Cloudflare's free plan allows 100,000 of each a day and fails requests past that instead of billing. People are not costed (the hosts allow that).

FPX's flat RM 1.25 to RM 2.50 takes 6% to 12.5% of a RM 20 gift, DuitNow QR 1.2% to 1.5%, so each amount is routed to the cheaper method. At the Floor, 1,000 donors bring RM 3 and this project fails. Sources: `docs/unit-economics.md`.

## Limits

- An evaluation prototype: no Malaysian donor asked, no rescue group using it, no interviews, no pilot.
- Both charities are American; the appeals were letters, in 1997 and 2005.
- The model was tested on donors 4 to 27 months after their last gift; the app warns outside that.
- Contacting past donors and collecting donations fall under Malaysian law; local advice comes first.
