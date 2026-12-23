# Video (under three minutes)

## What is ready

`scripts/make-walkthrough.mjs` films the product as it runs and writes `walkthrough.mp4`: 2 minutes 50 seconds, 1920×1080, no sound, with the words below shown as captions under the picture. Run it with `npm run film -- <folder>` (it needs Chrome and ffmpeg). With `BASE=<address of the public demo>` it films the public demo, after checking that the demo serves exactly the files in `site/`.

The film of 24 December 2026 was shot that way, against https://jiangboyu66.github.io/kaggle-pet/, so the address bar and the appeal link in the picture are the public ones. It was shot again each time the pages got a new look, the last time at 02:21 Malaysia time on 24 December with the fourth one. The words stayed the same but for one line: the comparison with the hand rule now stands below the names of the people who are left out, so the caption says "Below them" and comes after them. The demo was in server mode: the link in the picture was signed by the deployed server, the simulated bank that confirms the payment runs there, and the ledger lines shown are the ones the server holds. The script reads the mode from the pages and uses the captions that are true for it; filmed against a copy in browser-only mode, four captions differ.

Everything the product shows in the film is real: a browser opens the pages, clicks, types and pays through the simulated checkout, and each picture is a screenshot of that browser. The film adds only its own frame: the caption band, the pointer, the outline of a phone, the bubble around the message the app wrote, two charts copied from the notebook, the cost table read from `docs/writeup.md`, and the closing card with one of the site's photographs.

Before the camera starts, the script puts one vet bill on file through the product's own form (Comel, a cat, RM 260 at a made-up clinic). The film opens on the first page, then goes to that bill, which is waiting to be checked. It has no photograph on purpose: a photograph somebody adds stays in their own browser, so a donor on another device would see the drawing of a cat, and the film should not promise more. The gift in part 3 goes to Milo, one of the four bills the demo starts with, which has a photograph. All photographs in the film are public-domain stock pictures (`docs/third-party.md`); the closing card says so.

The film has five parts, in the order the judges' first pass needs: the problem and who pays, a new input that changes the decision, a simulated payment recorded once, the tests with the ranges where the model loses, and cost and limits.

## What the script checks while it films

It stops with an error, and makes no film, if any of these is not true on the page:

- the opening list asks 25 people;
- the donor typed in by hand is asked, for RM 50, with a last gift 14 months ago;
- the page names who is now asked and who left the list, with the reason;
- the people who said no, or never said yes, are named in a group of their own;
- the page says what the hand rule alone would do with the same donors, and the two lists differ;
- after the change from 25 asks to 15, ten people leave the list and the new donor is still asked;
- the receipt shows a provider fee of RM 0.75 and RM 49.25 for the bill;
- after two clicks on "Give" and two clicks on "payment succeeded", the ledger holds exactly one "pledged" line and one "paid" line;
- the cost table in the write-up still has its hosting row.

## Two ways to use it

**A. With your voice (better).** Play `walkthrough.mp4` in any editor that can record a voice-over, read each line when its caption appears, export at 1080p and check the length is still under 3:00. The pace is about 130 words a minute.

**B. As it is.** The captions carry the whole story, so the silent file can be uploaded unchanged.

Either way: upload to YouTube as Public or Unlisted, then open the link in a private window and on a phone before attaching it to the write-up.

## Words, with the time each caption is on screen

| Time | Scene | Words to say |
|---|---|---|
| 0:00–0:05 | 1 · The problem, and who pays | The hosts say most rescuers pay vet bills from their own pocket. |
| 0:05–0:10 | 1 · The problem, and who pays | Second Gift asks the right past donors to pay one vet bill. |
| 0:10–0:16 | 1 · The problem, and who pays | A second person checks each bill with the clinic before it can take gifts. |
| 0:16–0:21 | 1 · The problem, and who pays | The money goes to the clinic, never to a person. |
| 0:22–0:31 | 2 · A new input changes the decision | From a gift log, a small model in the browser orders past donors by what one ask should bring in. |
| 0:31–0:37 | 2 · A new input changes the decision | Here is a donor it has never seen: three gifts, the last fourteen months ago. |
| 0:37–0:44 | 2 · A new input changes the decision | She is asked, for fifty ringgit. The page says who left the list, and why. |
| 0:44–0:49 | 2 · A new input changes the decision | People who said no, or never said yes, are set aside. |
| 0:49–0:55 | 2 · A new input changes the decision | Below them: what the one-line hand rule would do with the same donors. |
| 0:55–1:01 | 2 · A new input changes the decision | Change how many people you can ask, and it says who is no longer asked. |
| 1:01–1:09 | 3 · A simulated payment, recorded once | The server signs her personal link; the app writes a short message. The group sends it itself. |
| 1:09–1:15 | 3 · A simulated payment, recorded once | On her phone: one animal, one checked bill, and what is still missing. |
| 1:15–1:19 | 3 · A simulated payment, recorded once | She gives fifty ringgit. Payments are simulated: no money moves. |
| 1:19–1:23 | 3 · A simulated payment, recorded once | Two clicks on pay still make one payment. |
| 1:23–1:28 | 3 · A simulated payment, recorded once | The receipt shows the provider’s fee and what reaches the bill. |
| 1:28–1:33 | 3 · A simulated payment, recorded once | The server counts a repeated confirmation once and refuses a made-up one. |
| 1:33–1:39 | 3 · A simulated payment, recorded once | Every step is a new line in the server’s ledger. Nothing is edited. |
| 1:39–1:44 | 3 · A simulated payment, recorded once | The payout goes to the clinic, never above the bill. |
| 1:44–1:53 | 4 · Does the model help? | Does the model help? On ninety-six thousand unseen donors of a US charity, asking the likeliest givers was no better than random. |
| 1:53–1:59 | 4 · Does the model help? | Our model raised about ten percent more than the best hand rule. |
| 1:59–2:08 | 4 · Does the model help? | On a second charity the model alone lost to that rule at the top of the list, by more than a third. |
| 2:08–2:16 | 4 · Does the model help? | So the app ranks by model and rule together: never clearly behind the rule at any list size, |
| 2:16–2:25 | 4 · Does the model help? | and not clearly ahead of it at the top of the second list. One later cut went against it. |
| 2:25–2:32 | 5 · Cost and limits | Hosting and inference cost nothing: static files, a free-plan server, a model in the browser. |
| 2:32–2:39 | 5 · Cost and limits | The real costs are payment fees and paid messages. In the floor case the project fails. |
| 2:39–2:44 | 5 · Cost and limits | Limits: American test data, simulated payments, and no Malaysian donor asked yet. |

367 words, 2:50 in all. Times are from the run of 24 December 2026 and move by a second or two when the film is made again; `narration.md` and `walkthrough.srt` next to the film hold the exact ones.

## Where each spoken claim comes from

- "most rescuers pay vet bills from their own pocket": the hosts' welcome post in the competition forum, read on 22 December 2026, in our words. It is not a quotation and no interview stands behind it.
- "A second person checks each bill": the app refuses a checker with the rescuer’s name. In the demo you play both people, and a browser cannot prove they are two; a real deployment needs accounts (see `docs/handover.md`).
- "three gifts, the last fourteen months ago": the values the "Add a donor by hand" form starts with (gifts 30, 22 and 14 months back).
- "She is asked, for fifty ringgit": what the app shows for that donor. The amount is her last gift (a rule, not the model).
- "who left the list, and why": the note "What that changed" on the page. Adding her moved one person off a list of 25.
- "the one-line hand rule": "largest past gift first", the best of the four hand rules in the notebook. On the demo file it would ask 21 of the same 25 people.
- "People who said no, or never said yes": the made-up file has 3 donors who said no to being contacted and 5 with no clear yes.
- "Two clicks on pay still make one payment": the film double-clicks both buttons; the ledger then holds one pledge and one payment.
- "the provider's fee and what reaches the bill": RM 0.75 on RM 50 by DuitNow QR at the demo's provider prices, RM 49.25 for the bill; sources in `docs/unit-economics.md`.
- "The server signs her personal link": in server mode the page has no key to sign with; the link comes back from the server (`server/src/app.js`, `createAppeals`).
- "The server counts a repeated confirmation once and refuses a made-up one": the two reviewers' tests on the receipt, run in the film against the deployed server. The repeat is absorbed by a unique key in the database; the made-up one fails the signature check, because the key never leaves the server (`docs/architecture.md`, 21 and 22).
- "a new line in the server's ledger": the lines in the picture were read from the server's database a moment before.
- "Nothing is edited": every step is a new line carrying a fingerprint of the line before; "Verify the chain" recomputes them.
- "never above the bill": the ledger refuses a payout larger than what was assigned to the bill, and a gift beyond the bill is carried over.
- "ninety-six thousand unseen donors": the 96,367 donors the KDD Cup 1998 organisers held out (notebook, section 1).
- "no better than random": ranking by the chance of a gift alone raised $754 per 1,000 asks (95% interval $710 to $797) against $790 ($760 to $819) for random choice, at the top 20% (section 4).
- "about ten percent": $1,236 against $1,126 for the best of four hand rules, a difference of $109 with a 95% interval of $55 to $164 (section 4).
- "by more than a third": on the second charity the model alone raised 37% less than the hand rule at the top 10% of the whole file, and 40% less on the half shown in the chart ($2,120 against $3,547) (section 7).
- "never clearly behind the rule at any list size": on both files, at every size from 2% to 98% of the list, the 95% interval for model and rule together against the rule never lies wholly below zero (section 7).
- "not clearly ahead of it at the top of the second list": at the top 10% and 20% of the second charity's half B the differences are +$282 (−$210 to +$726) and +$85 (−$57 to +$205); both intervals include zero.
- "One later cut went against it": among the second charity's donors 4 to 27 months after their last gift, the two together raised $155 less than the rule at the top 20% (95% interval −$316 to −$7). We made this cut after seeing the first results; the write-up reports it.
- "Hosting and inference cost nothing": static files and one small server, both on free plans that charge nothing past their limits, and a model that runs in the visitor's browser (`site/model/model.json`, 18 KB); measured sizes and request counts in `docs/unit-economics.md`.
- "payment fees and paid messages": 1.2% to 1.5% for DuitNow QR, a flat RM 1.25 to RM 2.50 for FPX, RM 0.35 for a WhatsApp message; sources in `docs/unit-economics.md`.
- "In the floor case the project fails": the Floor column of the cost table: RM 3 net per 1,000 eligible donors a month, and RM 67 lost if the asks go out as paid WhatsApp messages.

## What the film leaves out

To stay under three minutes it does not show uploading a CSV, preparing a month of appeals in one file, the optional RM 2 for the platform, a donor choosing "Not this time" or "Don't ask me again", a bill being turned down, a failed payment, a refund, the limits on a link that is used again and again, an edited ledger line or a changed link. All of these are in the live demo. The browser test `tests/e2e/flow.mjs` goes through each of them except the failed payment and the refund. Both are tested in `tests/ledger.test.mjs` and `tests/server.test.mjs`, and the failed payment also in the browser test of the server mode, `tests/e2e/server-flow.mjs`. The tests against scripted bots are in `scripts/abuse-sim.mjs`, and the “How it works” page of the demo runs them in the visitor’s browser.

It does not show the server stopping. With the server away the pages say "Not connected", show nothing as recorded, and offer the browser-only demo as a choice; `tests/e2e/server-flow.mjs` goes through that (steps 10 and 10b). Nor does it show a scripted bot: the "How it works" page runs those in the visitor's browser.

## If you record your own instead

- Use a private window at 1280×720 and click **Reset the demo** in the footer first.
- Add one vet bill on "Bills and ledger" before you start, then follow the five scenes above in the same order; the film script is the list of clicks.
- Show no real person's data. The demo file is synthetic and says so.
- If a click does something this page does not describe, stop and say so: the words and the product must match.
