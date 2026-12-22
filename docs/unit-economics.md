# Unit economics

Per 1,000 active users per month. Here an **active user is a past donor who receives one ask in the month**. Amounts are in Malaysian ringgit (RM). Every number is tagged:

- **[measured]** we ran it;
- **[sourced]** read from the page named, on the date given;
- **[assumed]** no evidence yet. These are the numbers to replace first.

We could not open a reliable exchange-rate source, so nothing below is converted between currencies.

## Costs

| Item | Cost per 1,000 asked donors | Basis |
|---|---|---|
| Hosting | RM 0 | [measured] The donor page is 55 KB (19 KB compressed); the fundraiser page with the model is 72 KB (25 KB compressed). 1,000 donor visits are about 20 MB. [sourced] GitHub Pages allows a soft 100 GB a month (docs.github.com, Pages limits). |
| Inference | RM 0 | [measured] The model runs in the browser: 50,000 donors scored and ranked in 0.8 s. No server, no API. |
| Paid APIs | RM 0 | None are used. There is no LLM or hosted model, so there is no API-versus-self-hosting break-even to compute. |
| Sending by email | under RM 1 | [sourced] Amazon SES, USD 0.10 per 1,000 emails (aws.amazon.com/ses/pricing, 2026-12-21). |
| Sending by WhatsApp | RM 347 | [sourced, second-hand] Meta marketing template to Malaysia, RM 0.3467 per message from 2026-10-01, as reported by a reseller (respond.io). Not confirmed on Meta's own rate card. |
| Payment fees | 1.2% to 1.5% of gifts by DuitNow QR | [sourced] HitPay 1.2%, Billplz 1.5% (provider pricing pages, 2026-12-21). FPX is a flat RM 1.25 (Billplz free plan) to RM 2.50 (HitPay) per payment, which is 6% to 12.5% of a RM 20 gift. The app picks the cheaper method for each amount. |
| A production back end | RM 0 at this scale | [sourced, second-hand] Cloudflare Workers free plan: 100,000 requests a day. About 5 requests per donor visit is 5,000 a month. Not deployed; not measured. |
| People | not counted | The host said labour need not be costed. A person is still needed for the review queue. |

## Funds raised: three cases

| | Low | Mid | High |
|---|---|---|---|
| Share of asked donors who give | 0.3% [assumed] | 1.8% [sourced: control group, Karlan and List 2007, US mail] | 5.1% [sourced: KDD Cup 1998, US mail to lapsed donors] |
| Average gift | RM 20 [assumed] | RM 30 [assumed] | RM 50 [assumed] |
| Gifts | 3 | 18 | 51 |
| Gross raised | RM 60 | RM 540 | RM 2,550 |
| Payment fees (DuitNow QR at 1.5%) | RM 0.90 | RM 8.10 | RM 38.25 |
| Refunds (0.5%) [assumed] | RM 0.30 | RM 2.70 | RM 12.75 |
| **Net raised** | **RM 59** | **RM 529** | **RM 2,499** |
| Hosting and inference | RM 0 | RM 0 | RM 0 |
| Net after sending by email | RM 58 | RM 528 | RM 2,498 |
| Net after sending by WhatsApp | **loss of RM 288** | RM 182 | RM 2,152 |

For scale, US nonprofits raised USD 54 per 1,000 fundraising emails in 2025, with a 0.05% response rate, across whole mailing lists (M+R Benchmarks 2026, email section). Past donors respond far more often than a general list, which is why the mid and high cases use past-donor mailings. None of these sources is Malaysian.

## What the model adds

On the holdout, at the same number of asks, the model raised 11% more than the best hand rule (95% interval about 5% to 16%) and 57% more than random choice [measured, US data]. Applied to the mid case that is roughly RM 50 to RM 60 more per 1,000 asks than the hand rule, and about RM 190 more than asking at random. This assumes the ratio carries over to Malaysia, which is untested.

The model matters most when asks cost money. In the 1998 mailing, at USD 0.68 a letter, asking only donors whose expected gift exceeded the cost made 39% more net revenue than asking everyone (USD 14,636 against USD 10,560) [measured].

## The two assumptions that decide everything

1. **Response rate.** With paid WhatsApp messages at RM 0.3467, an average gift of RM 30 needs more than 1.2% of asked donors to give just to cover the messages; a RM 20 average needs more than 1.8%. Below that, use email or do not ask. The app's "cost per ask" setting applies exactly this test donor by donor.
2. **Average gift.** At RM 10 by FPX the fee alone is 12.5% to 25%. The app routes small gifts to DuitNow QR, and it will not suggest less than RM 10.

The project stops making sense if the real response rate of past donors is near the whole-list email benchmark (0.05%): 1,000 asks would then raise about RM 15, and no ranking can rescue that. This is the first number to measure in a pilot.

## What we have not measured

No Malaysian response rate, no Malaysian gift sizes, no real payment, no real message delivery. The demo's synthetic donors say nothing about any of these.
