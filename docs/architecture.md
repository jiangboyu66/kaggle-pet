# Architecture decisions

Each decision says what we chose, what we did not, and when to switch. Documentation in this folder is CC BY 4.0.

## 1. Static site, model in the browser

**Chose:** plain HTML, CSS and ES modules served as static files, with the model evaluated in the page. The model file is 18 KB of JSON: 42 coefficients, the limits of each input, and the validation figures the pages show. Ranking 50,000 donors takes 1.1 s in Node on the build machine.
**Did not choose:** an inference API (a server to pay for, keep awake and secure) or an ONNX runtime (hundreds of kilobytes to run 42 coefficients).
**Switch when:** the model stops being a pair of linear models, or scoring must happen where the gift log lives because a group will not load it into a browser.

## 2. No build step

**Chose:** hand-written ES modules with JSDoc comments, loaded directly by the browser. The only dependency is `playwright-core`, used by one test.
**Did not choose:** React, a bundler or TypeScript compilation. They would add a build pipeline that someone has to keep working for a four-page site.
**Switch when:** the interface grows past a handful of views or a second developer joins. The `core/` modules have no page code and can move into a typed project unchanged.

## 3. Two small linear models, not gradient boosting

**Chose:** logistic regression for the chance of a gift and ridge regression for its size, on 20 inputs derived from the gift log.
**Did not choose:** gradient boosting on the same inputs (no gain beyond noise in cross-validation or on the holdout) or on all 470 columns (better, but built on US census fields a shelter does not have).
**Switch when:** a group's own data shows a tree model beating the linear one with an interval clear of zero.

## 4. Rules where there is no evidence

**Chose:** fixed, labelled rules for the suggested amount, the payment method, and who is never asked: anyone who gave in the last 90 days, anyone silent for over three years, anyone who opted out or whose file says they did not agree to be contacted, and anyone asked in the last 30 days.
**Did not choose:** models for amount, timing or matching. Neither dataset randomises timing; in the one experiment that randomised the suggested amount, asking for 25% or 50% more changed neither response nor revenue detectably (notebook, section 9); our uplift model for matching did not beat chance.
**Switch when:** the ledger has enough randomised asks to test an amount or timing policy.

## 5. Who holds the money

**Chose:** the collecting organisation (PetFinder.my or a registered shelter) is the merchant with the payment provider. Donor money goes from the donor to the provider to the organisation's own account. The software never holds funds; it records what happened and what should be paid to which clinic. The collecting organisation holds the money, including any surplus when gifts exceed a bill; the ledger shows that surplus against the rescuer for their next bill. "Paid out" is written when the organisation confirms it paid the clinic, only to the clinic named on the bill and never above the bill.
**Did not choose:** collecting into a platform account and paying out (a regulated activity), or paying individual rescuers directly (harder to verify, and open to impersonation).
**Switch when:** a provider offers split settlement straight to clinics at acceptable cost. The ledger already records the payee per payout.

## 6. Replaceable payment layer

**Chose:** one small interface: `createPayment()` returns a checkout, and the provider later sends a signed event that `verifyEvent()` checks. `SandboxProvider` implements it without moving money.
**Did not choose:** calling a provider SDK from page code, or a real provider's test mode (needs an account and keys the judges' browsers must never see).
**Switch when:** going live. Write a provider class for the chosen gateway with the same two methods and run it on a server; the ledger does not change.

## 7. Append-only, hash-chained ledger

**Chose:** every step is a new entry carrying the hash of the previous one. States are pledged, paid, allocated, disbursed, refunded, failed, with a fixed table of allowed moves. A callback is applied only after its signature is verified, and an event ID is applied once. Anything that does not fit (payment without a pledge, wrong amount, refund after payout) becomes a review entry instead of changing a balance. Bills, their checks, rescuer updates and opt-outs are entries on the same chain. No payout is recorded while the chain fails its own check, and a gift held for review does not count towards a bill until a person has looked.
**Did not choose:** a mutable "donations" table with a status column. It cannot show its own history.
**Switch when:** never for the model; the storage behind it should change (see 8).

## 8. Where the ledger lives

**Chose for the demo:** the browser's localStorage. The demo cannot go down during judging, costs nothing and needs no account. The price is that each visitor has their own ledger and the signing key is public, which the demo states.
**Did not choose for the demo:** a free hosted database. Free tiers sleep, expire or need an operator.
**Switch when:** real money is involved. The ledger takes any store with `read()` and `append()`. A production deployment runs the same `core/` modules on a server (for example a Cloudflare Worker with a database), keeps the signing key there, and serialises writes in the database. In the demo, writes from two tabs of one browser are serialised with the Web Locks API; without it two tabs could write the same sequence number and break the chain, which a test demonstrates.

## 9. Hosting

**Chose for the demo:** GitHub Pages, published from the `gh-pages` branch by `scripts/publish-pages.sh`. It does not sleep or expire.
**Did not choose:** platforms with sleeping free tiers.
**Switch when:** going live. GitHub's own terms say Pages is not for sites that handle sensitive transactions or run as an online business, so a real deployment belongs on a host that allows it.

## 10. Signed appeal links

**Chose:** each link carries its donor, bill, suggested amounts and expiry, signed with HMAC-SHA256. An edited link is refused.
**Did not choose:** opaque IDs looked up on a server (no server in the demo), or unsigned query parameters.
**Switch when:** there is a server; then store appeals server-side and keep links short.

## 11. Abuse checks

**Chose:** per-device and per-link rate limits, one ask per donor per 30 days, a block after repeated failed payments, and a review queue for very large, instant (under 0.8 s on the page) or out-of-range pledges. A checkout left open for 30 minutes is closed and no longer counts against its link.
**Did not choose:** a CAPTCHA (a third-party script and a cost to honest donors) or a learned fraud model (no labelled fraud to train or test on).
**Switch when:** real traffic shows patient bots with ordinary amounts, which these rules cannot tell from people. Then add a challenge at checkout and rely on the provider's own fraud screening.

## 12. One model file, checked on both sides

**Chose:** the notebook writes `model.json` plus four fixture files. The JavaScript tests score 202 fixed feature vectors, rebuild features for 200 gift logs, score 200 whole donors from gift logs in another currency (very large gifts included), and recompute the blended ranking and the ranking check on four samples of real outcomes, and require the same numbers as Python to nine significant digits. They run in Node on the same ES modules the browser loads. The notebook also runs the app's code path on 19,879 real donors whose every gift is listed, and finds the same inputs for 99.8% of them. The settings the notebook chose (blend weight, the prior and minimum asks of the two self-checks) are in `model.json`, and a test fails if the app's constants differ. The notebook's last cell fetches the model file the live demo serves (or, where that address cannot be reached, the same file from the published branch) and re-scores the 96,367 holdout donors with it. A test refuses a model file made by a quick notebook run.
**Did not choose:** re-implementing the model by hand in the app.
**Switch when:** never; any new model must ship with its fixtures.

## 13. Rank by the model and a hand rule together

**Chose:** the default order is the average of two positions: the donor's position in the file by the model's expected gift and by the hand rule "largest past gift first", with weight 0.5 chosen in the notebook on development data. The model's estimates still set the amounts shown and decide who is not worth a paid message. "Model only" and "hand rule only" are switches.
**Did not choose:** ranking by the model alone. On unseen donors of the charity it was fitted on it was the best ranking we tried. On the whole file of a second charity it raised 37% less than the hand rule when the top 10% were asked and 17% less at the top 20%. Over both charities and four list sizes the blend was ahead of the rule in six of eight comparisons (two only just), level in two and behind in none. In one cut of the second file made afterwards it was behind at the top 20%, only just, so the hand rule stays a switch.
**Switch when:** a group with 10,000 or more asks sees the app's ranking check say the hand rule is ahead (use the rule), or has enough results to refit the model on its own donors (about 20,000 asks in the notebook's refit test; refitting is not built).

## 14. Two checks on a group's own results, sized by simulation

**Chose:** (a) a response-level estimate, gifts received over gifts the model expected, pulled towards 1 by a prior of half a gift and offered as a setting from 100 asks; (b) a ranking check that compares the top fifth under the ranking in use with the top fifth under the hand rule, paired, with a 95% interval, and stays silent below 10,000 finished appeals. Both thresholds come from simulations in the notebook on real outcomes. An appeal counts as finished when it was paid, when its link expired, or when the donor opted out.
**Did not choose:** switching rankings automatically, or showing a verdict on a few hundred asks. With 5,000 asks the ranking check confirms a truly better ranking about one time in six, and with 10,000 about one time in five; showing its interval earlier would read as "the model does not work" when the honest answer is "cannot tell yet". At 10,000 it catches a useless ranking about half the time, which is why it starts there.
**Switch when:** the app runs on a platform-sized file. Then the ranking check has the asks it needs. It learns almost nothing when only the top of the list was asked, so a small random share of asks outside the top would be needed too (not built).

## 15. Bills live on the ledger and need a second person

**Chose:** a vet bill is an entry on the ledger, added by a rescuer with the clinic's name, the invoice number and the amount. It takes gifts only after someone with a different name has ticked three checks (invoice seen, clinic confirmed, amount matches). One clinic invoice can be used once, and a rescuer can have three unpaid bills at most. A bill's photo stays in the browser that added it.
**Did not choose:** a fixed list of bills in the code (nothing for a rescuer to do), reading invoices with a vision model (a paid API, and a forged invoice reads as well as a real one), or automatic approval.
**Switch when:** there are accounts. Then the checker is a signed-in staff member and the rule "not the same person" is enforced by identity. In the demo it compares typed names, which a browser cannot verify, and the page says so.

## 16. A gift larger than the model has seen counts as the largest it has seen

**Chose:** before computing the inputs, each gift is capped at the largest "largest gift" the model was fitted on (the 99.5th percentile, $100 in the training currency). Without the cap one very large gift pushed "total given" far beyond the other amount inputs, a combination the training data never contains, and the predicted gift size fell as the gift grew. The notebook's `score_donor` does the same and a fixture file holds the two together.
**Did not choose:** clipping each input separately only (what the fitted model does, and what produced the fall), or refitting with a different transform this late.
**Switch when:** the model is refitted on data with large gifts in it.

## 17. The organisation sends the messages, not the app

**Chose:** the app writes each donor's link and a short message, and offers the month's set as a CSV. The organisation sends them with the email or WhatsApp tool it already has.
**Did not choose:** sending from the app. That needs a provider account, sender verification, opt-in records and a spend cap, all of which belong to the organisation and none of which a static demo can hold.
**Switch when:** there is a server. Then a sending provider can be called from it, with a hard monthly cap and the opt-out list applied before every send.

## 18. The platform's share is an optional tip

**Chose:** the donor page offers RM 2 for the platform as a box the donor can tick. It is not ticked for them. The page shows what reaches the platform after the provider's fee, and the ledger keeps tips apart from every bill.
**Did not choose:** a percentage taken from each gift (it would make "your gift goes to this bill" untrue), or a sponsor paying per gift (we have no evidence a sponsor would).
**Switch when:** the organisation decides otherwise. How many donors tick the box is not known.

