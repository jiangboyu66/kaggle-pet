# Video (under three minutes)

## What is ready

`scripts/make-walkthrough.mjs` films the product as it runs and writes `walkthrough.mp4`: 2 minutes 48 seconds, 1920×1080, no sound, with the words below shown as captions under the picture. Run it with `npm run film -- <folder>` (it needs Chrome and ffmpeg). With `BASE=<address of the public demo>` it films the public demo, after checking that the demo serves exactly the files in `site/`.

The film of 2 January 2027 was shot that way at 04:57 Malaysia time, after the changes of the acceptance report were published (the words are those of the film of 24 December; the pages are the new ones), against https://jiangboyu66.github.io/kaggle-pet/, so the address bar and the appeal link in the picture are the public ones. The demo was in server mode: the link in the picture was signed by the deployed server, the simulated bank ran there, and the ledger lines were read from its database.

Everything the product shows in the film is real: a browser opens the pages, clicks, types and pays through the simulated checkout, and each picture is a screenshot of that browser. The film adds only its own frame: the caption band, the pointer, the outline of a phone, the bubble around the message the app wrote, one chart copied from the notebook, the cost table read from `docs/writeup.md`, and the closing card with one of the site's photographs.

**The film opens on its result.** Its first ten seconds are two pictures of the receipt (RM 50 given, RM 0.75 provider fee, RM 49.25 for the bill, marked as a demo), taken at the moment the film reaches that receipt, at 1:11, and shown first with the opening words. Nothing else is out of order: from 0:10 on, each picture follows the one before it as it happened. Nothing is prepared before the camera starts; the gift goes to Milo, one of the four bills the demo opens with. All photographs in the film are public-domain stock pictures (`docs/third-party.md`).

The film has six parts: the result, with who has the problem and who pays; a new input that changes the list; one bill, one link and one payment, recorded once; what the order in use raised against the best hand rule on real donations, with the intervals; cost; limits and where to try it. An evaluation the project owner supplied on 24 December 2026 asked for this order. The earlier film showed the problem first and reached the simulated gift at 1:15.

## What the script checks while it films

It stops with an error, and makes no film, if any of these is not true on the page:

- the opening list asks 25 people;
- the donor typed in by hand is asked, for RM 50, with a last gift 14 months ago;
- the page names who is now asked and who left the list, with the reason;
- the people who said no, or never said yes, are named in a group of their own;
- the page says what the hand rule alone would do with the same donors, and the two lists differ;
- the appeal says which amount is suggested and that anything above the bill is held for the same rescuer's next checked bill;
- the receipt shows a provider fee of RM 0.75 and RM 49.25 for the bill;
- after two clicks on "Give" and two clicks on "payment succeeded", the ledger holds exactly one "pledged" line and one "paid" line;
- in the model file the pages use, the order in use is clearly ahead of the hand rule on the first charity, not clearly ahead on the second, and the model alone is behind there. The dollar figures in the captions of part 4 are read from that file;
- the cost table in the write-up has its two "Net" rows, and the write-up carries the load of 1,000 active donors that the last cost caption quotes.

## Two ways to use it

**A. With your voice (better).** Play `walkthrough.mp4` in any editor that can record a voice-over, read each line when its caption appears, export at 1080p and check the length is still under 3:00. The pace is about 130 words a minute.

**B. As it is.** The captions carry the whole story, so the silent file can be uploaded unchanged.

Either way: upload to YouTube as Public or Unlisted, then open the link in a private window and on a phone before attaching it to the write-up.

## Words, with the time each caption is on screen

| Time | Scene | Words to say |
|---|---|---|
| 0:00–0:10 | 1 · The result first | Simulated payment: a past donor gives RM 50 to one checked vet bill. The provider keeps 75 sen; RM 49.25 reaches the bill. |
| 0:10–0:20 | 1 · The result first | The hosts say most rescuers pay vet bills from their own pocket. Second Gift asks the right past donors to pay one. |
| 0:20–0:27 | 2 · A new input changes the list | A small model in the browser orders past donors by what one ask should bring in. |
| 0:27–0:32 | 2 · A new input changes the list | A donor it has never seen: three gifts, the last fourteen months ago. |
| 0:32–0:39 | 2 · A new input changes the list | She is asked, for fifty ringgit. The page says who left the list, and why. |
| 0:39–0:44 | 2 · A new input changes the list | People who said no, or never said yes, are not asked. |
| 0:44–0:50 | 2 · A new input changes the list | Beside it: what the one-line hand rule would do with the same donors. |
| 0:50–0:56 | 3 · One bill, one link, one payment | The server signs her personal link. The group sends the message itself. |
| 0:56–1:04 | 3 · One bill, one link, one payment | On her phone: one bill, checked with the clinic by a second person, and what is still owed. |
| 1:04–1:11 | 3 · One bill, one link, one payment | She gives fifty ringgit. Payments are simulated, and two clicks on pay still make one payment. |
| 1:11–1:16 | 3 · One bill, one link, one payment | The receipt: the provider’s fee, and what reaches the bill. |
| 1:16–1:22 | 3 · One bill, one link, one payment | One pledge, one payment: new lines in the server’s ledger. Nothing is edited. |
| 1:22–1:28 | 3 · One bill, one link, one payment | The payout goes to the clinic, never to a person or above the bill. |
| 1:28–1:35 | 4 · More than a simple rule? | Does this order raise more than a simple rule? Real giving, same budget: ask the top fifth. |
| 1:35–1:47 | 4 · More than a simple rule? | On 96,367 unseen donors of one US charity, the app’s order raised 74 dollars more per 1,000 asks than the best hand rule. Interval: 35 to 118. |
| 1:47–1:56 | 4 · More than a simple rule? | On a second charity: 85 more, but the interval runs from minus 57 to plus 205. Not clearly ahead. |
| 1:56–2:06 | 4 · More than a simple rule? | The model alone lost there, by 542 dollars. So the app ranks by model and rule together, a choice made after seeing both files. |
| 2:06–2:13 | 5 · Cost | Cost, per 1,000 past donors with 200 asked once. These are scenarios, not results. |
| 2:13–2:24 | 5 · Cost | Mid case: 106 ringgit left after fees. Sent by WhatsApp, 36, and a loss if some would have given anyway. At the floor the project fails. |
| 2:24–2:33 | 5 · Cost | Hosting and inference cost nothing. A thousand active donors a month use a seventh of one day’s free allowance. |
| 2:33–2:43 | 6 · Limits | Limits: American letters from 1997 and 2005, simulated payments, no Malaysian donor asked yet. And no file shows what the ask itself caused. |

365 words, 2:48 in all. The closing card stays for five seconds. Times are from the run of 2 January 2027 and move by a second or two when the film is made again; `narration.md` and `walkthrough.srt` next to the film hold the exact ones.

## Where each spoken claim comes from

- "a past donor gives RM 50 … The provider keeps 75 sen; RM 49.25 reaches the bill": the receipt in the picture, from the gift made later in the same film. RM 0.75 is 1.5% of RM 50 by DuitNow QR at the demo's provider prices; sources in `docs/unit-economics.md`.
- "most rescuers pay vet bills from their own pocket": the hosts' welcome post in the competition forum, read on 22 December 2026, in our words. It is not a quotation and no interview stands behind it.
- "by what one ask should bring in": the model's chance of a gift times its size, shown on each card as "expected per ask".
- "three gifts, the last fourteen months ago": the values the "Add a donor by hand" form starts with (gifts 30, 22 and 14 months back).
- "She is asked, for fifty ringgit": what the app shows for that donor. The amount is her last gift (a rule, not the model), and never more than the bill still needs.
- "who left the list, and why": the note "What that changed" on the page. Adding her moved one person off a list of 25.
- "People who said no, or never said yes": the made-up file has 3 donors who said no to being contacted and 5 with no clear yes.
- "the one-line hand rule": "largest past gift first", the best of the four hand rules in the notebook. On the demo file it would ask 21 of the same 25 people.
- "The server signs her personal link": in server mode the page has no key to sign with; the link comes back from the server (`server/src/app.js`, `createAppeals`).
- "The group sends the message itself": the demo writes the link and the message and sends nothing.
- "checked with the clinic by a second person": the line on the donor's page. The app refuses a checker with the rescuer's name; in the demo one visitor plays both people, and a browser cannot prove they are two. A real deployment needs accounts (`docs/handover.md`). The film no longer shows the check being made; the browser test does (`tests/e2e/flow.mjs`, step 14).
- "what is still owed": a bill is the invoice less anything already paid on it, and the donor's page shows what the bill still needs.
- "two clicks on pay still make one payment": the film double-clicks both buttons; the ledger then holds one pledge and one payment.
- "new lines in the server's ledger. Nothing is edited": the lines in the picture were read from the server's database a moment before; every step is a new line carrying a fingerprint of the line before.
- "never to a person or above the bill": the ledger refuses a payout larger than what was assigned to the bill, a payout names the bill's clinic, and a gift beyond the bill is carried over to the same rescuer's next checked bill.
- "Real giving, same budget: ask the top fifth": both tests score every ranking on the same donors with the same number of asks, the top 20% of the file (notebook, sections 4 and 7).
- "96,367 unseen donors … 74 dollars more … Interval: 35 to 118": the donors the KDD Cup 1998 organisers held out. The order the app uses raised $1,200 per 1,000 asks against $1,126 for "largest ever gift first"; the 95% interval of the difference is from 2,000 paired bootstrap draws (section 7).
- "On a second charity: 85 more … minus 57 to plus 205": half B of the Karlan and List file, 25,175 donors, with the 7-feature version of the model: $2,812 against $2,727. The interval includes zero.
- "The model alone lost there, by 542 dollars": $2,185 against $2,727 on the same half (95% interval −$850 to −$225).
- "a choice made after seeing both files": the notebook's table of what was fixed before we looked (section 11). In one cut of the second file made afterwards, donors 4 to 27 months after their last gift, the order in use is $155 behind the rule (−$316 to −$7); the write-up reports it, the film does not have room for it.
- "per 1,000 past donors with 200 asked once. These are scenarios": the cost table of the write-up, worked out by one function that the notebook and the app share (`docs/unit-economics.md`).
- "106 ringgit left after fees. Sent by WhatsApp, 36": the Mid column: RM 108 raised, less 1.5% fee and 0.5% refunds; less 200 messages at RM 0.35, a price we could not confirm on the provider's own page.
- "a loss if some would have given anyway": if 0.8 in 100 of the people asked would have given that month without the ask, the WhatsApp case brings in RM 11.20 less than it costs. The 0.8 is an assumption.
- "At the floor the project fails": the Floor column: RM 3 net per 1,000 eligible donors a month, and RM 67 lost if the asks go out as paid WhatsApp messages.
- "Hosting and inference cost nothing": static files and one small server, both on free plans that charge nothing past their limits, and a model that runs in the visitor's browser (`site/model/model.json`, 18 KB).
- "A thousand active donors a month use a seventh of one day's free allowance": 1,000 donors who each open their link once, 120 of them giving, make about 14,500 requests to the server, counted from per-visit measurements against a local copy; Cloudflare's free plan allows 100,000 a day. The staff's own use comes on top (`docs/unit-economics.md`).
- "American letters from 1997 and 2005": the two test files are US direct-mail appeals of those years.
- "no file shows what the ask itself caused": in both files everyone was asked, so neither can say what would have been given without the ask.

## What the film leaves out

To stay under three minutes it does not show uploading a CSV, preparing a month of appeals in one file, the optional RM 2 for the platform, a donor choosing "Not this time" or "Don't ask me again", a bill being turned down, a failed payment, a refund, the limits on a link that is used again and again, an edited ledger line or a changed link. All of these are in the live demo. The browser test `tests/e2e/flow.mjs` goes through each of them except the failed payment and the refund. Both are tested in `tests/ledger.test.mjs` and `tests/server.test.mjs`, and the failed payment also in the browser test of the server mode, `tests/e2e/server-flow.mjs`. The tests against scripted bots are in `scripts/abuse-sim.mjs`, and the “How it works” page of the demo runs them in the visitor’s browser.

It does not show the server stopping. With the server away the pages say "Not connected", show nothing as recorded, and offer the browser-only demo as a choice; `tests/e2e/server-flow.mjs` goes through that (steps 10 and 10b). Nor does it show a scripted bot: the "How it works" page runs those in the visitor's browser.

It no longer shows a bill being checked by a second person, a change to the number of people who can be asked, or the two reviewers' tests on the receipt (a repeated confirmation counted once, a made-up one refused). All three are in the demo and in the browser tests. Nor does it show what the page does with "nobody answered" or with an answer it cannot use, the record of consent for a file that does not carry it, or a bill that is already paid in part; these were added after the evaluation of 24 December and are in `tests/e2e/flow.mjs`, steps 4b, 4c, 13 and 14.

## If you record your own instead

- Use a private window at 1280×720 and click **Reset the demo** in the footer first.
- Follow the six parts above in the same order; the film script is the list of clicks. To open on the result as the film does, record the whole flow first and put the ten seconds of the receipt at the front when you edit.
- Show no real person's data. The demo file is synthetic and says so.
- If a click does something this page does not describe, stop and say so: the words and the product must match.
