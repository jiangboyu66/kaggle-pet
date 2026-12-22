# Video (under three minutes)

## What is ready

`scripts/make-walkthrough.mjs` films the product as it runs and writes `walkthrough.mp4`: 2 minutes 54 seconds, 1920×1080, no sound, with the words below shown as captions under the picture. Run it with `npm run film -- <folder>` (it needs Chrome and ffmpeg).

Everything the product shows in the film is real: a browser opens the pages in `site/`, clicks, types and pays through the sandbox, and each picture is a screenshot of that browser. The film adds only its own frame: the caption band, the pointer, the outline of a phone, the bubble around the message the app wrote, two charts copied from the notebook, the cost table read from `docs/writeup.md`, and the closing card. The pages are served from a local copy of the files behind the live demo, so the appeal link in the film starts with `127.0.0.1`. The closing card says so.

The film script checks what it is about to say. It stops with an error if the new donor is not on the list to ask, is not asked for RM 50, was not last seen 14 months ago, or if the app does not choose DuitNow QR for that gift.

## Two ways to use it

**A. With your voice (better).** Play `walkthrough.mp4` in any editor that can record a voice-over, read each line when its caption appears, export at 1080p and check the length is still under 3:00. The pace is about 125 words a minute.

**B. As it is.** The captions carry the whole story, so the silent file can be uploaded unchanged.

Either way: upload to YouTube as Public or Unlisted, then open the link in a private window and on a phone before attaching it to the write-up.

## Words, with the time each caption is on screen

| Time | Scene | Words to say |
|---|---|---|
| 0:00–0:05 | 1 · The problem | The hosts say most rescuers pay vet bills from their own pocket. |
| 0:05–0:11 | 1 · The problem | Every rescue group has people who gave once and were never asked again. |
| 0:11–0:16 | 1 · The problem | Second Gift picks which past donors to ask, and how much. |
| 0:16–0:22 | 1 · The problem | They pay for one checked vet bill. The money goes to the clinic. |
| 0:22–0:29 | 2 · A bill is added and checked | A rescuer adds a vet bill: animal, clinic, invoice number, amount. |
| 0:29–0:36 | 2 · A bill is added and checked | It takes no gifts until a second person has checked the invoice with the clinic. |
| 0:36–0:41 | 2 · A bill is added and checked | Now the bill is open, and it shows who checked it. |
| 0:41–0:46 | 3 · Who to ask | The fundraiser loads the group’s gift log: donor, date, amount. |
| 0:46–0:53 | 3 · Who to ask | A small model in the browser orders past donors by what one ask should bring in. |
| 0:53–1:00 | 3 · Who to ask | Here is a donor it has never seen: three gifts, the last fourteen months ago. |
| 1:00–1:06 | 3 · Who to ask | Ask, for fifty ringgit, by DuitNow QR. |
| 1:06–1:10 | 3 · Who to ask | Recent givers and people who opted out are set aside. |
| 1:10–1:16 | 4 · The appeal | The app writes the appeal: a signed personal link and a short message. |
| 1:16–1:22 | 4 · The appeal | The group sends it with its own tool. The app sends nothing. |
| 1:22–1:29 | 5 · The donor | On a phone, the donor sees one animal, one checked bill, and what is still missing. |
| 1:29–1:36 | 5 · The donor | They pick an amount and pay. It is a sandbox: no real money moves. |
| 1:36–1:41 | 5 · The donor | The receipt follows the gift, and there is a card to keep. |
| 1:41–1:47 | 6 · The ledger | Every step is a new line in a ledger that is never edited. |
| 1:47–1:54 | 6 · The ledger | The payout goes to the clinic, never to a person, never above the bill. |
| 1:54–1:58 | 7 · Does the model help? | Does the model help? We tested on real donations. |
| 1:58–2:03 | 7 · Does the model help? | Ninety-six thousand lapsed donors of a US charity, unseen in training. |
| 2:03–2:13 | 7 · Does the model help? | Asking the likeliest givers was no better than random. Our model beat the best hand rule by about ten percent. |
| 2:13–2:21 | 8 · A second charity | On a second charity the model alone raised more than a third less than a one-line rule. |
| 2:21–2:30 | 8 · A second charity | So the app ranks by model and rule together: ahead of the rule in six of eight comparisons, behind in none. |
| 2:30–2:35 | 8 · A second charity | One later cut went against it. The write-up shows it. |
| 2:35–2:40 | 9 · Cost and limits | Hosting and inference cost nothing: static files and a forty-two-number model. |
| 2:40–2:44 | 9 · Cost and limits | The real costs are payment fees and paid messages. |
| 2:44–2:50 | 9 · Cost and limits | Limits: American test data, simulated payments, and no Malaysian donor asked yet. |

358 words, 2:53 in all. Times are from the run of 22 December 2026 and move by a second or two when the film is made again; `narration.md` and `walkthrough.srt` next to the film hold the exact ones.

## Where each spoken claim comes from

- "most rescuers pay vet bills from their own pocket": the hosts' welcome post in the competition forum, in our words. It is not a quotation and no interview stands behind it.
- "three gifts, the last fourteen months ago": the values the "Add a donor by hand" form starts with (gifts 30, 22 and 14 months back).
- "fifty ringgit, by DuitNow QR": what the app shows for that donor. The amount is the donor's last gift (a rule, not the model). DuitNow QR costs RM 0.75 on RM 50 with the demo's provider prices, against RM 1.25 by FPX; sources in `docs/unit-economics.md`.
- "Ninety-six thousand lapsed donors": the 96,367 donors the KDD Cup 1998 organisers held out (notebook, section 1).
- "no better than random": ranking by the chance of a gift alone raised $754 per 1,000 asks (95% interval $710 to $797) against $790 ($760 to $819) for random choice, at the top 20% (section 4).
- "about ten percent": $1,236 against $1,126 for the best of four hand rules, a difference of $109 with a 95% interval of $55 to $164 (section 4).
- "more than a third less": on the second charity the model alone raised 37% less than the hand rule at the top 10% of the whole file, and 40% less on the half shown in the chart ($2,120 against $3,547) (section 7).
- "six of eight comparisons, behind in none": two charities, four list sizes. Model and rule together were ahead of the rule in six (in two of them only just: the 95% interval excludes zero, the 99% interval does not), level in two and behind in none (section 7, 2,000 bootstrap draws).
- "One later cut went against it": among the second charity's donors 4 to 27 months after their last gift, the two together raised $155 less than the rule at the top 20% (95% interval −$316 to −$7). We made this cut after seeing the first results; the write-up reports it.
- "forty-two-number model": `site/model/model.json` holds 42 coefficients.
- "Hosting and inference cost nothing": static files on a free plan and a model that runs in the visitor's browser; measured sizes in `docs/unit-economics.md`.
- "payment fees and paid messages": 1.2% to 1.5% for DuitNow QR, a flat RM 1.25 to RM 2.50 for FPX, RM 0.35 for a WhatsApp message; sources in `docs/unit-economics.md`.

## What the film leaves out

To stay under three minutes it does not show uploading a CSV, preparing a month of appeals in one file, the optional RM 2 for the platform, a donor opting out, a bill being turned down, or the reviewers' tests (a repeated payment callback, an edited ledger line, a changed link). All of these are in the live demo and in `tests/e2e/flow.mjs`.

## If you record your own instead

- Use a private window at 1280×720 and click **Reset the demo** in the footer first.
- Follow the nine scenes above in the same order; the film script is the list of clicks.
- Show no real person's data. The demo file is synthetic and says so.
- If a click does something this page does not describe, stop and say so: the words and the product must match.
