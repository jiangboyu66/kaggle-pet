# Video script (3 minutes)

Screen recording of the live demo and the notebook, one take per scene, no effects. Narration in English. Target 2:50 so there is slack. Numbers match the notebook run committed in this repository.

Before recording: open https://jiangboyu66.github.io/kaggle-pet/ in a fresh private window at 1280×720, click "Reset the demo" in the footer, and have the notebook open at the bar chart in section 4.

| Time | On screen | Narration |
|---|---|---|
| 0:00–0:18 | The "Who to ask" page, empty. | Most rescuers in Malaysia pay vet bills out of their own pocket. A rescue group already has a list of people who gave once. Asking all of them again costs money and goodwill. Second Gift tells the group who to ask, how much to ask for, and sends the money to one named vet bill. The people who pay are past donors. |
| 0:18–0:40 | Click **Load demo donor file**. The ranked table appears. Point at the Decision, Chance and Expected gift columns. | A fundraiser loads the gift log they already have: donor, date, amount. A small model runs in the browser. For each person it estimates the chance of a gift and its size, and keeps the people whose expected gift is worth a message. These demo donors are synthetic. |
| 0:40–1:05 | Click **Add a donor by hand**. Type a name. Keep the three prefilled gifts (RM 20, RM 20, RM 50). Save. The highlighted row appears. Click the name to open "why". | Here is a donor the system has never seen. Three gifts, the last one fourteen months ago. The app scores them at once, suggests asking for fifty ringgit, the same as their last gift, and picks DuitNow QR because a bank-transfer fee would take more. |
| 1:05–1:20 | Change **How will you reach them** to WhatsApp, then lower the number of asks. The list changes. | Asks are not free. If I switch to paid WhatsApp messages, the app drops people whose expected gift does not cover the message. |
| 1:20–1:50 | Click **Create appeal** on the top donor, choose Milo's bill, **Create link**, **Open as the donor**. On the donor page choose the amount, press **Give**, then **Simulate: payment succeeded**. | The donor gets a signed personal link to one animal and one bill. They choose an amount and pay. This checkout is a sandbox. No real money moves, and every page says so. |
| 1:50–2:10 | Click **Test: deliver the callback again**. Then **See it in the ledger**. Click **Verify the chain**, then **Record payout**. | If the bank sends the same confirmation twice, it is counted once. Every step is a new line in an append-only ledger: pledged, paid, allocated, and paid to the clinic. The rescuer sees the bill go down. |
| 2:10–2:40 | The notebook bar chart (dollars per 1,000 asks). Point at each bar as it is named. | We tested the model on real donations: one hundred and ninety thousand lapsed donors of a US charity, fitted on half, scored on the other half. Ranking by who is most likely to give was no better than random, because people who give often give little. Ranking by expected gift raised fifty-seven percent more than random, and eleven percent more than the best hand rule. A bigger model was not better on the same inputs, so we left it out. |
| 2:40–2:52 | `docs/unit-economics.md` table, or the "How it works" page. | Hosting and inference cost nothing: it is a static site and the model is a five-kilobyte file. The real costs are payment fees and paid messages, and both are in our numbers. |
| 2:52–3:00 | The "Limits" section of the "How it works" page. | Limits: the test data is American and old, payments are simulated, and we have not yet tested this with Malaysian donors. |

## Notes for recording

- Speak slowly. The table above is about 400 words, which fits three minutes at a calm pace.
- If you run over, cut the 1:05–1:20 scene first.
- Do not show any real person's data. The demo file is synthetic and says so.
- Upload to YouTube as Public or Unlisted and check it plays in a private window before attaching it.
