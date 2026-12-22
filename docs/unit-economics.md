# Unit economics

Per 1,000 active users per month. Here an **active user is a past donor who receives one ask in the month**. They are the people the system serves in numbers; the fundraisers, rescuers and bill checkers who use the other pages are a handful per organisation. Amounts are in Malaysian ringgit (RM) unless marked. Every number is tagged:

- **[measured]** we ran it;
- **[sourced]** read from the page named, on the date given;
- **[assumed]** no evidence yet. These are the numbers to replace first.

US dollar prices are converted at RM 4.18 to the dollar [sourced: Bank Negara Malaysia rates at 17:00 on 18 December 2026, as published by Business Today on 19 December 2026].

## Costs

| Item | Cost per 1,000 asked donors | Basis |
|---|---|---|
| Hosting | RM 0 | [measured] The donor page with everything it loads is 105 KB (38 KB compressed); the fundraiser page with the model is 150 KB (52 KB compressed). 1,000 donor visits are about 38 MB. [sourced] GitHub Pages allows a soft 100 GB a month (docs.github.com, Pages limits). |
| Inference | RM 0 | [measured] The model runs in the browser. Ranking 5,000 donors took 0.12 s and 50,000 took 1.1 s in Node 22 on a small cloud machine; a phone will be slower. No server, no API. |
| Paid APIs | RM 0 | None are used. There is no LLM or hosted model, so there is no API-versus-self-hosting break-even to compute. |
| Sending by email | RM 0.42 | [sourced] Amazon SES, USD 0.10 per 1,000 emails (aws.amazon.com/ses/pricing, 2026-12-21). |
| Sending by WhatsApp | RM 350 | [sourced, second-hand] Meta marketing template to Malaysia: RM 0.3467 per delivered message from 2026-10-01, as reproduced from Meta's MYR rate card by a reseller (chatmaxima.com, read 2026-12-22). Meta's own pricing page (developers.facebook.com/docs/whatsapp/pricing) confirms per-message pricing and billing in MYR, but we could not read its per-country figures. The app and this document round up to RM 0.35. |
| Payment fees | 1.2% to 1.5% of gifts by DuitNow QR | [sourced] Billplz free plan: DuitNow QR and e-wallets 1.5%, FPX RM 1.25 per payment, cards 1.8% (main.billplz.com/pricing, read 2026-12-22). HitPay: DuitNow QR 1.2%, FPX RM 2.50, domestic cards 1.2% + RM 1, no monthly fee (hitpayapp.com/my/pricing, "rates checked 1 Dec 2026"). A flat FPX fee is 6% to 12.5% of a RM 20 gift. The app picks the cheaper method for each amount. |
| A production back end | US$0 to US$5 a month (RM 0 to RM 21), whatever the number of donors up to the plan's limits | [sourced] Cloudflare Workers free plan: 100,000 requests a day; D1 database free plan: 5 GB, 100,000 rows written a day. Paid plan: US$5 a month with 10 million requests (developers.cloudflare.com/workers/platform/pricing, updated 2026-12-21). [assumed] About 5 requests per donor visit. **Not deployed and not measured**: this is a published price, not our bill. |
| People | not counted | The host said labour need not be costed. People are still needed: one to check each bill against its invoice, and one to look at gifts held for review. |

## Funds raised: three cases

The response rates are file averages, as if donors were asked at random. What ranking adds is in the next section.

| | Floor | Low | Mid | High |
|---|---|---|---|---|
| Share of asked donors who give | 0.05% [sourced: M+R Benchmarks 2026, fundraising email to a whole list, US] | 0.3% [assumed] | 1.8% [sourced: control group, Karlan and List 2007, US mail to past donors] | 5.1% [sourced: KDD Cup 1998, US mail to lapsed donors] |
| Average gift | RM 30 [assumed] | RM 20 [assumed] | RM 30 [assumed] | RM 50 [assumed] |
| Gifts | 0.5 | 3 | 18 | 51 |
| Gross raised | RM 15 | RM 60 | RM 540 | RM 2,550 |
| Payment fees (DuitNow QR at 1.5%) | RM 0.23 | RM 0.90 | RM 8.10 | RM 38.25 |
| Refunds (0.5%) [assumed] | RM 0.08 | RM 0.30 | RM 2.70 | RM 12.75 |
| **Net raised** | **RM 15** | **RM 59** | **RM 529** | **RM 2,499** |
| Hosting and inference | RM 0 | RM 0 | RM 0 | RM 0 |
| Net after sending by email (RM 0.42) | RM 14 | RM 58 | RM 528 | RM 2,498 |
| Net after sending by WhatsApp (RM 350) | **loss of RM 335** | **loss of RM 291** | RM 179 | RM 2,149 |

The floor is not a forecast for past donors. It is what a general mailing list does, and it marks the point where this project stops being worth running.

**What the platform itself receives.** A donor can add RM 2 to a gift for the platform. We have no evidence on how many would. The arithmetic: for every 10 donors in 100 who add it, the platform receives RM 0.20 per gift before fees, which in the mid case is RM 3.60 per 1,000 donors asked. It is a small sum and we do not present it as a business model.

For scale, US nonprofits raised USD 54 per 1,000 fundraising emails in 2025, with a 0.05% response rate, across whole mailing lists (M+R Benchmarks 2026, email section). In the two past-donor mailings we have data for, past donors answered 36 to 100 times as often as that, which is why the mid and high cases use them. None of these sources is Malaysian.

## What the app's choices add

All [measured] on real US donations in the notebook; none of it is Malaysian.

**Choosing whom to ask when asks are limited.** Asking the top 20% of a file by the app's ranking (model and hand rule together) raised per ask:

- on unseen donors of the first charity, 1.5 times the file average (USD 1,200 against 790 per 1,000 asks) and 7% more than the best hand rule (USD 74 more, 95% interval 35 to 118);
- on the second charity, about 3 times the file average (USD 2,812 against 916) and 3% more than the best hand rule, a difference that is not clear at that list size (USD 85, interval −57 to +205) and becomes clear when 30% or more are asked. In one cut of that file made afterwards (donors 4 to 27 months after their last gift) the app's ranking raised 5% less than the hand rule at the top 20%, only just outside noise.

The model alone did better on the first charity (10% over the rule) and much worse on the second (37% below the rule when the top 10% of the whole file were asked, 17% below at the top 20%), which is why the app does not use it alone.

**Not sending a paid message that will not pay for itself.** At the 1998 mailing's cost of USD 0.68 a letter, 5.8% of a typical gift, asking only donors whose expected gift exceeded the cost netted 39% more than asking everyone, and 15% more than the hand rule with its best cut-off (95% interval 8% to 24%). A cheap message is different: at 1% to 2% of a typical gift (RM 0.35 against a typical gift of RM 25 to RM 35 is 1.0% to 1.4%), everyone is worth a message as long as about 5 in 100 answer, and the cut-off starts to matter below about 2 in 100.

**If asks are free and unlimited, ask everyone.** No ranking adds money then.

## At three sizes

Same mid-case assumptions (1.8% give, RM 30 average), one ask per donor in the month.

| Donors asked in the month | 500 | 5,000 | 50,000 |
|---|---|---|---|
| Net raised, mid case | RM 265 | RM 2,646 | RM 26,460 |
| WhatsApp cost if used | RM 175 | RM 1,750 | RM 17,500 |
| Data served if every donor opens the page [measured page size] | 19 MB | 190 MB | 1.9 GB |
| Ranking time in the browser [measured, Node] | 0.02 s | 0.12 s | 1.1 s |
| Production back end [sourced plan limits, assumed 5 requests per visit] | free plan | free plan | free plan if spread over the month; US$5 plan if all sent in one day |
| Response-level check (needs 100 asks) | yes | yes | yes |
| Ranking check (needs 10,000 finished appeals) | no | no | can catch a ranking that does harm about half the time; confirming one that helps takes about 50,000 asks made regardless of list position |

The demo keeps its ledger in the browser, which holds a few megabytes. That is enough to try the flow and not enough to run a campaign; a real deployment keeps the ledger in a database.

## The two assumptions that decide everything

1. **Response rate.** With paid WhatsApp messages at RM 0.35, an average gift of RM 30 needs more than 1.2% of asked donors to give just to cover the messages; a RM 20 average needs more than 1.8%. Below that, use email or do not ask. The app's "Gifts per 100 asks" setting applies exactly this test donor by donor, and after 100 asks it offers to set that number from the group's own results.
2. **Average gift.** At RM 10 by FPX the fee alone is 12.5% to 25%. The app routes small gifts to DuitNow QR, and it will not suggest less than RM 10.

The project stops making sense if the real response rate of past donors is near the whole-list email benchmark (0.05%): 1,000 asks would then raise about RM 15, and no ranking can rescue that. This is the first number to measure in a pilot.

## What we have not measured

No Malaysian response rate, no Malaysian gift sizes, no real payment, no real message delivery. The demo's synthetic donors say nothing about any of these.
