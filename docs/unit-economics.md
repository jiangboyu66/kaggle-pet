# Unit economics

Per 1,000 monthly active users. We count as an **active user every past donor the system works for in the month: the 1,000 eligible donors at the top of the funnel**, each counted once, whether or not they end up being asked. Eligible is what the app's own rules let through: on record as having agreed to be contacted, last gift between 90 days and three years ago, not asked in the last 30 days, and not opted out. (The model was tested on last gifts 4 to 27 months old. The app marks anyone it asks outside that range.) The fundraisers, rescuers and bill checkers who use the other pages are a handful per organisation.

Every number carries a tag:

- **[measured]** we ran it, and the script or notebook section is named;
- **[sourced]** read from the page named, on the date given;
- **[assumed]** no evidence yet. These are the numbers to replace first.

The document has two parts that must not be mixed. **Part A is a replay**: what happened when real past donors of two US charities were asked, in US dollars. **Part B is a set of scenarios in ringgit**, built on assumptions, because nobody has run this with Malaysian donors. US dollar prices are converted at RM 4.18 to the dollar [sourced: Bank Negara Malaysia rates at 17:00 on 18 December 2026, as published by Business Today on 19 December 2026].

## The funnel

| Stage | Who | What decides it |
|---|---|---|
| 1. Eligible | 1,000 past donors who may be contacted this month | The organisation's own records and the rules above |
| 2. Selected and asked | The top of the list, as many as the organisation can send | The app's order (model and hand rule together) and the "how many can you ask" setting |
| 3. Saw the appeal | Those who open their personal link | The message and the channel. The server counts openings; the app does not predict them |
| 4. Paid | Those who complete a gift | The donor |

## Part A. Replay on real donations (US dollars)

[measured: notebook, section 7, "The top fifth, stage by stage". Test donors only.] Both mailings were letters, so stage 3 cannot be seen: everyone asked received a letter.

| Per 1,000 donors on file, 200 asked | Gave | Share of asked who gave | Average gift | Raised |
|---|---|---|---|---|
| **First charity (1997), 96,367 donors the model had not seen** | | | | |
| 200 chosen at random | 10.1 | 5.1% | $15.61 | $158 |
| 200 by the hand rule (largest past gift first) | 7.6 | 3.8% | $29.66 | $225 |
| 200 by the app's order | 8.6 | 4.3% | $27.84 | **$240** |
| **Second charity (2005), 25,175 donors, a smaller model fitted on the first charity only** | | | | |
| 200 chosen at random | 4.0 | 2.0% | $45.09 | $179 |
| 200 by the hand rule | 6.2 | 3.1% | $88.05 | $545 |
| 200 by the app's order | 7.1 | 3.6% | $78.66 | **$562** |

What this says and does not say:

- Choosing whom to ask raised 1.5 times (first charity) and 3.1 times (second) what the same number of asks raised at random. Most of that comes from the hand rule, which any spreadsheet can apply.
- The app's order raised $15 more than the hand rule per 1,000 donors on file on the first charity (7%; per 1,000 asks $74, 95% interval 35 to 118) and $17 more on the second (3%; per 1,000 asks $85, interval −57 to +205, not clear of zero). Over every list size from 2% to 98% of either file it was never clearly behind the hand rule. The model alone was clearly behind at 6% to 20% of the second charity's file, which is why the app does not use it alone.
- At the first charity's cost of $0.68 a letter [sourced: KDD Cup 1998 documentation], 200 letters cost $136. Net: $22 at random, $89 by the hand rule, $104 by the app's order.
- These are letters to American donors in 1997 and 2005. They show that ranking past donors by expected money works on real gifts. They do not show what a Malaysian donor does with a link in 2027.

## Part B. Scenarios in ringgit

One appeal in the month. 200 of the 1,000 eligible donors are asked [assumed: the organisation can send personal messages to one in five. The app takes any number].

| | Floor | Low | Mid | High |
|---|---|---|---|---|
| 1. Eligible | 1,000 | 1,000 | 1,000 | 1,000 |
| 2. Selected and asked | 200 | 200 | 200 | 200 |
| 3. Open the link, share of asked | 0.48% [sourced: whole-list fundraising email click-through, M+R Benchmarks 2025, US, 2024 data] | 2.5% [assumed] | 15% [assumed] | 42.5% [assumed] |
| 3. Open the link | 0.96 | 5 | 30 | 85 |
| 4. Give, share of those who open | 12% [sourced: donation page completion rate, same study] | 12% | 12% | 12% |
| 4. Gifts | 0.12 | 0.6 | 3.6 | 10.2 |
| Gifts as a share of asked | 0.06% | 0.3% | 1.8% | 5.1% |
| Average gift [assumed] | RM 30 | RM 20 | RM 30 | RM 50 |
| Gross raised | RM 3.46 | RM 12 | RM 108 | RM 510 |
| Payment fees, DuitNow QR at 1.5% [sourced: Billplz] | RM 0.05 | RM 0.18 | RM 1.62 | RM 7.65 |
| Refunds, 0.5% of gross [assumed] | RM 0.02 | RM 0.06 | RM 0.54 | RM 2.55 |
| **Net raised** | **RM 3.39** | **RM 11.76** | **RM 105.84** | **RM 499.80** |
| Hosting and inference | RM 0 | RM 0 | RM 0 | RM 0 |
| Sending 200 emails [sourced: Amazon SES] | RM 0.08 | RM 0.08 | RM 0.08 | RM 0.08 |
| **Net after sending by email** | **RM 3.31** | **RM 11.68** | **RM 105.76** | **RM 499.72** |
| Sending 200 WhatsApp messages at RM 0.35 [sourced, second-hand] | RM 70 | RM 70 | RM 70 | RM 70 |
| Net after sending by WhatsApp | **loss of RM 67** | **loss of RM 58** | RM 36 | RM 430 |

How the cases were built. The opening rates for Low, Mid and High are assumptions, chosen so that gifts per ask come out at 0.3% [assumed], 1.8% [sourced: control group of the second charity's mailing] and 5.1% [sourced: the first charity's mailing]. The Floor is a general fundraising email to a whole list, which is not what this product sends; it marks where the project stops being worth running. None of these sources is Malaysian.

The same table per 1,000 donors **asked** is five times every money line: Mid nets RM 529 and High RM 2,499 before sending costs.

### Three figures that must not be confused

| Figure | Where | What it is |
|---|---|---|
| A replay of history, in US dollars | Part A, the notebook, "How it works" | [measured] What a ranking raised in two real past campaigns. Everyone in those files was asked. |
| "Expected from these asks", in ringgit | The page "Who to ask" | [computed from the model] The model's estimates for the people on that list. With no figure from the organisation it is a **scenario range** between the response levels of the two test charities, not a confidence interval. With the organisation's own "gifts per 100 asks" it is one figure. The line under it says what is left after payment fees and messages; refunds are not counted there. |
| The scenarios of this part, in ringgit | This document, the write-up, "How it works" | [assumed] A funnel for 1,000 eligible donors with assumed shares. Refunds are counted at 0.5%. |

They are about different people, amounts and deductions. None is a measurement of donors in Malaysia.

### One sum, in two places

The table is one function: `scenario()` in `site/js/core/rules.js`, and the same in section 12 of the notebook. The notebook writes its cases and results to `scenarios.json`; "How it works" draws its cost table from that file with the app's own function, and a test (`tests/scenario.test.mjs`) holds the two to within one sen. Worked through for the Mid case: 200 asked × 15% open × 12% give × RM 30 = RM 108.00 raised; less 1.5% fees and 0.5% refunds, RM 105.84; less 200 WhatsApp messages at RM 0.35, RM 35.84.

### Money the ask itself brought in

The table counts every gift from a person who was asked. Some of those people would have given that month anyway, and neither test file can say how many, because everyone in them was asked. What that does to the sums [reasoned; the share is an assumption]:

- A paid message at RM 0.35 pays for itself only when more than 0.35 ÷ (30 × 0.98) = 1.19 in 100 people give a RM 30 gift **because** they were asked.
- In the Mid case 1.8 in 100 give. If 0.8 in 100 would have given anyway, 200 WhatsApp messages bring in 200 × (1.8% − 0.8%) × RM 30 × 0.98 − RM 70 = **a loss of RM 11.20**, where the table shows RM 35.84. By email the same case brings in RM 58.72.
- In the Floor and Low cases fewer than 0.8 in 100 give at all. All of that giving then counts as giving that would have happened anyway, and the asking brought in only its own cost: a loss of RM 70 by WhatsApp, of 8 sen by email.
- Only an organisation that leaves a random part of its file un-asked can measure this. The notebook sizes that pilot (section 8), and the handover says how to run it. Its measure is the one this section can only assume: **extra net money per 1,000 eligible donors**, which is the money per donor from people on the list who were asked, less the money per donor from people on the list who were held back, times the share of donors on the list, times 1,000, less fees, refunds and messages.
- The app does not assume a share. On the first page a group can type "gifts per 100 with no ask" [the person's own figure]. The page then shows what the asks add without those gifts, after fees and messages, for the people on this month's list, and says so in red where that is nothing or a loss. For each person the gifts taken out are never more than the gifts expected from them. Beside it, for a paid route, is the answer rate at which an ask pays for its message. For people who are all alike this is the sum above with no refunds, and a test holds the two together (`tests/rules.test.mjs`). With the field empty, the page says that gifts which would have come anyway are in its figures.
- Since 24 December 2026 the same figure also decides who gets a paid message [a rule of the app, tested in `tests/rules.test.mjs` and in the browser test]. Once a group has typed it, a person is left out of a paid channel when the gift their message is expected to add, after the provider's fee, is smaller than the message's price: `max(0, chance − share) × gift × (1 − fee) − price`. Before, a paid message was judged by everything it was expected to bring in, which let it be "worth sending" to people whose gifts would mostly have come anyway. With the demo's donors and WhatsApp at RM 0.35: at 0.8 in 100 nobody is left out, at 8 in 100 most people are, and at 60 in 100 the list is empty and the page says that this is the answer, not an error, and offers email. With the field empty the old judgment still applies, and the page says what it counts.

### Per 1,000 people who actually open a page

"1,000 active users" can be read two ways. The table above takes it as 1,000 past donors an organisation may contact, of whom 200 are asked and, in the Mid case, 30 open the link. Read as 1,000 people who really open a page in a month, the load on the free plans is this [computed from the per-visit measurements below; the visit counts are assumptions]:

| Who | In a month | Requests to the server | Database rows read | Rows written | Static files |
|---|---|---|---|---|---|
| Donors who open their link once; 12 in 100 give | 1,000 visits, 120 gifts | 880 × 14 + 120 × 18 = 14,480 | 880 × 62 + 120 × 144 = 71,840 | 880 × 4 + 120 × 30 = 7,120 | 118 MB |
| One fundraiser and one bill checker | 8 working sessions | under 400 for what they do, and at most 720 an hour while a page is open and in use (it asks for news every 5 seconds, every 20 seconds after three quiet minutes, and stops after fifteen) | | about 1,400 | under 10 MB |
| **Whole month** | | **about 15,000, and up to about 21,000 if every working session keeps a page in use for an hour** | **about 72,000 from donors** | **about 8,500** | **about 130 MB** |
| Free allowance, **each day** | | 100,000 | 5,000,000 | 100,000 | 100 GB a month |

So a whole month of 1,000 active donors uses about a fifth of what the free plan allows in a single day. Hosting and inference stay at RM 0, and would until several thousand donors opened their links on the same day. Those 120 gifts at RM 30 are RM 3,528 after fees and refunds; reaching 1,000 openers takes about 6,700 asks at the Mid opening rate, which by WhatsApp would cost RM 2,333 and by email RM 2.67. The per-visit figures count the browser's permission requests; the fundraiser's line is reasoned from one whole test run (48 calls, 177 rows written) and is not a measurement of a working month.

Part A's finding is not built into Part B. If the top fifth of a Malaysian file answered as the US files did, the app's 200 would raise 1.5 to 3 times what 200 random donors raise. We do not add that to the table, because it is the thing a pilot has to show.

**What the platform itself receives.** A donor can add RM 2 to a gift for the platform. We have no evidence on how many would. If one donor in ten adds it, the Mid case brings the platform RM 0.72 per 1,000 eligible donors before fees. We do not present it as a business model.

## Costs

| Item | Cost per 1,000 eligible donors a month | Basis |
|---|---|---|
| Hosting, static site | RM 0 | [measured, 30 December 2026, on the public demo with its fifth look, empty cache, counted by the browser] A donor's visit is 133 KB in 22 requests: 93 KB before the page can be used, then the photograph of the bill, 40 KB for the bill that was measured (16 to 50 KB in the demo). The organisation's first page is 497 KB when it is opened on a phone and 579 KB on a desktop, most of it photographs. Before any new look the files of a donor's visit added up to 55 KB compressed; the heading font, a larger stylesheet and the photograph are the difference. In the High case 85 donors open the page: about 11 MB. [sourced] GitHub Pages: a published site of up to 1 GB and a soft limit of 100 GB of traffic a month (docs.github.com, GitHub Pages limits, read 2026-12-22). |
| Hosting, server | RM 0 on the free plan | [measured: `scripts/measure-server.mjs`, the server's own code against a local D1 database] A donor who opens the link, reads for a minute and leaves makes 13 requests, reads about 62 database rows and writes 4 (60.4 on average with the code of version 1.0.5, measured on 30 December 2026; 61.6 with 1.0.4). A donor who gives makes 15 requests, reads 144 rows and writes 30. In the High case that is about 1,100 requests and 600 rows written in the month. [reasoned, not measured] A browser also asks the server's permission before the first cross-site call of each kind (a "preflight"), and Cloudflare counts those requests too: one more for the donor who reads, three more for the donor who gives, so about 1,200 requests in the High case. [sourced] Cloudflare's free plan allows 100,000 requests, 5 million rows read and 100,000 rows written **per day** (developers.cloudflare.com, Workers and D1 pricing, read 2026-12-22). |
| Inference | RM 0 | [measured] The model runs in the fundraiser's browser. Ranking 5,000 donors took 0.12 s and 50,000 took 1.1 s in Node 22 on a small cloud machine; a phone will be slower. There is no inference server and no API. |
| Paid APIs | RM 0 | None are used. There is no LLM or hosted model, so there is no API-versus-self-hosting break-even to compute. |
| Sending by email | RM 0.08 for 200 messages | [sourced] Amazon SES, USD 0.10 per 1,000 emails (aws.amazon.com/ses/pricing, read 2026-12-21). |
| Sending by WhatsApp | RM 70 for 200 messages | [sourced, second-hand] Meta marketing template to Malaysia: RM 0.3467 per delivered message from 2026-10-01, as reproduced from Meta's MYR rate card by a reseller (chatmaxima.com, read 2026-12-22). Meta's own pricing page confirms per-message pricing and billing in MYR, but we could not read its per-country figures. The app and this document round up to RM 0.35. |
| Payment fees | 1.5% of gifts by DuitNow QR | [sourced] Billplz free plan: FPX RM 1.25 a payment, DuitNow QR and e-wallets 1.5%, cards 1.8% (main.billplz.com/pricing, read 2026-12-22). The page shows DuitNow QR in its “Wallet” group with the e-wallets, and a note under the card, wallet and instalment groups says these need a separate application and that approval times vary. HitPay: DuitNow QR 1.2%, FPX RM 2.50, domestic cards 1.2% + RM 1, no monthly fee (hitpayapp.com/my/pricing, "rates checked 1 Dec 2026"). The app picks the cheaper method for each amount. |
| People | not counted | The host said labour need not be costed. People are still needed: one to check each bill against its invoice, and one to look at gifts held for review. |

**What happens at the limits.**

- *Server.* On Cloudflare's free plan nothing is charged when a day's allowance is used up. Requests fail until 00:00 UTC, which is 08:00 in Malaysia [sourced: same pages]. The site then shows "Not connected" and shows nothing as recorded. The server also stops itself at 70,000 rows written in a day, before Cloudflare would. At the measured usage, with the browser's permission requests added, the free plan carries about 7,100 donor visits a day when one visitor in 50 gives (requests run out first) and about 2,300 a day if every visitor gave (rows written run out first). One network address may write 6,000 rows a day, about 200 gifts, so that no single address can use up the day for everyone. The paid plan is US$5 a month, RM 21 [sourced, same page]. A campaign would need it only if several thousand donors opened their links on the same day.
- *Static site.* GitHub says it may stop serving a site that goes over its limits, or write to the owner first, and that a rate-limited request gets an HTTP 429 answer [sourced: same page]. At 133 KB a visit, 100 GB is about 750,000 donor visits a month.
- *Processor time.* The free plan allows 10 ms of processor time per request [sourced]. Checking every fingerprint of a full demo ledger (600 lines) took about 3 ms in Node on our machine [measured locally; **not measured on Cloudflare**], and a demo space cannot grow past 600 lines. On the deployed server no request in our tests failed for this reason, but those ledgers held a few dozen lines.
- *A visitor while the server is away.* The page says "Not connected" and offers the browser-only demo as a choice, so a day without the server costs a visitor the shared ledger, not the demo.

**On the deployed server** (free plan, deployed 23 December 2026: version 1.0.0 in the morning and 1.0.2 from about 15:44 Malaysia time; then 1.0.3 and 1.0.4 on 24 December, the last from about 16:09; 1.0.5 since 1 January 2027. The per-visit figures above were measured locally, most recently with the code of 1.0.5).

- [measured] One whole run of the two-device browser test through the public pages: a fundraiser's session (a demo space started, appeals made, a bill added and checked, a payout recorded), two gifts, the reviewers' tests, the limits on one link, and the steps with the connection cut. The pages made 47 or 48 calls that the server answered. By the server's own count each run wrote 149 database rows on version 1.0.0 and 177 on version 1.0.2, which also counts each address's use of the day. On 1.0.0, five such runs passed every step; a sixth, the fourth within one hour, was stopped by the server's own limit on failed payments, which 1.0.0 counted per network address across every demo space. On 1.0.2, which counts it inside one space, five runs within seven minutes from the same addresses all passed, and so did four more runs later that day, each after a change to the pages. `scripts/check-server.mjs` passed 20 of 20 checks on 1.0.2 (16 of 20 on 1.0.0). On 1.0.4 the two-device run, which has gained steps since, made 53 answered calls and wrote 186 rows, twice out of twice; `scripts/check-server.mjs`, which now has 32 checks, passed all of them three times out of three and wrote 161 rows a run.
- [measured] In that run each gift showed on the other device before the test's limit of 9 seconds; the pages ask the server for news every 5 seconds.
- [not measured] The requests and rows Cloudflare itself counted, and processor time per request. Only the account's dashboard shows them, and we have not seen it. Latency from Malaysia: the test ran from a cloud machine elsewhere.
- There is no bill: the free plan charges nothing, and past a limit it refuses requests instead.

**One plan choice with a break-even.** Billplz's Standard plan costs RM 999 a year and lowers FPX from RM 1.25 to RM 0.75 a payment; DuitNow QR is 1.5% on both [sourced]. It pays for itself above 1,998 FPX payments a year. On the free plan FPX is the cheaper method for gifts above RM 83; below that the app routes to DuitNow QR.

**Opening an account, refunds and payouts at Billplz** (the provider the server's adapter is written for; pages read 22 December 2026 through a tool that fetches a stored copy, dated 21 December).

- *Cost of starting.* The Basic plan is free, and the page says it has no hidden fees, no trial period and no contract [sourced: main.billplz.com/pricing]. The page names no set-up fee and no minimum. It does not say who may apply or which documents are needed.
- *What works from the first day.* Billplz's own guide to collecting donations says FPX works from the start, that cards and wallets need a separate application, and that its activation guide lists the documents, including those for societies registered with the Registrar of Societies [sourced: main.billplz.com/blog/zakat-religious-collection-malaysia]. We have not read the activation guide. The pricing page does not say whether the note covers DuitNow QR itself or only the e-wallets beside it, so an organisation should plan to start with FPX alone and ask.
- *What FPX alone costs.* If every gift goes by FPX at RM 1.25, the four cases of Part B net RM 3.29, RM 11.19, RM 102.96 and RM 494.70 [computed from the table above], against RM 3.39, RM 11.76, RM 105.84 and RM 499.80 with DuitNow QR. The difference is small at these gift sizes and large for a RM 10 gift, where RM 1.25 is 12.5%.
- *Refunds.* Billplz does not refund automatically. The organisation sends the money back to the payer's bank account as a separate transfer, through Billplz's Payment Order API or by writing to its support, and a payment order cannot be reversed once it is sent. The guide covers FPX payments and says to contact support for card and e-wallet payments [sourced: support.billplz.com/guide/issue-a-refund]. Neither page names a fee for a refund or says that the fee on the original payment comes back, so the tables count the fee on a refunded gift as lost.
- *Payouts to the organisation.* FPX collections are paid out the next business day, wallet payments the next day and card payments after three business days [sourced: pricing page]. No payout fee is named.

All of this is what the pages said on those dates. An organisation should confirm it with the provider before relying on it. The demo's simulated bank charges the same fees and settles at once.

## At three sizes

Mid case, one appeal in the month, one donor in five asked.

| Eligible donors | 5,000 | 50,000 | 500,000 |
|---|---|---|---|
| Asked | 1,000 | 10,000 | 100,000 |
| Net raised, Mid case | RM 529 | RM 5,292 | RM 52,920 |
| WhatsApp cost if used | RM 350 | RM 3,500 | RM 35,000 |
| Donor visits (15% open) | 150 | 1,500 | 15,000 |
| Server requests in the month [measured usage] | about 2,000 | about 20,000 | about 200,000 |
| Fits the free server plan | yes | yes | yes, if the visits are spread over more than two days |
| Ranking the file in the browser [measured, Node] | 0.12 s | 1.1 s | not measured |
| Response-level check (needs 100 asks) | yes | yes | yes |
| Ranking check (needs 10,000 finished appeals) | no | can catch a ranking that does harm about half the time | yes. Confirming a ranking that helps takes about 15,000 asks sent to everyone on either list (notebook, section 8) |

## The two assumptions that decide everything

1. **How many of the people asked give.** Between Floor and High it differs almost a hundredfold. With paid WhatsApp messages at RM 0.35, an average gift of RM 30 needs more than 1.2% of asked donors to give just to cover the messages; a RM 20 average needs more than 1.8%. Below that, use email or do not ask. The app's "Gifts per 100 asks" setting applies this test donor by donor, and after 100 asks it offers to set that number from the organisation's own results.
2. **The average gift.** At RM 10 by FPX the fee alone is 12.5% to 25%. The app routes small gifts to DuitNow QR and will not suggest less than RM 10.

**Where the project stops making sense.** If past donors answer like a general mailing list (the Floor), 1,000 eligible donors bring in about RM 3.40 a month and no ranking can rescue that. If asking brings in no money that would not have come anyway, the ranking only moves gifts around. The pilot in the notebook (section 8) is sized to measure both first: about 2,200 eligible donors if nothing would have come unasked, about 7,900 if a quarter would have.

## What we have not measured

No Malaysian response rate, no Malaysian gift size, no real payment, no real message delivery, no opening rate of any kind, and no server bill. The demo's synthetic donors say nothing about any of these.
