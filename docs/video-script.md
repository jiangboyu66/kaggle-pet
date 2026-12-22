# Video script (3 minutes)

Screen recording of the live demo and the notebook, one take per scene, no effects. Narration in English. The table is about 390 words, which leaves slack inside three minutes at a calm pace. Every number in the narration comes from the notebook run committed in this repository.

## Before recording

1. Open https://jiangboyu66.github.io/kaggle-pet/ in a fresh private window at 1280×720 and click **Reset the demo** in the footer.
2. Open the notebook (on Kaggle, after "Save & Run All") in a second tab. You will show two charts: the bar chart in section 4 and the two-panel chart in section 7.
3. Open the write-up, or the "How it works" page, in a third tab for the cost and limits scenes.

## Scenes

| Time | On screen | Narration |
|---|---|---|
| 0:00–0:18 | The "Who to ask" page, empty. | Most rescuers in Malaysia pay vet bills out of their own pocket. Every rescue group has a list of people who gave once and were never asked again. Second Gift tells the group which past donors to ask this month and how much to ask for, and sends the money to one named vet bill. The people who pay are past donors. |
| 0:18–0:36 | Click **Load demo donor file**. The ranked list appears. Point at the Decision, Chance and Expected gift columns. | A fundraiser loads the gift log they already have: donor, date, amount. A small model runs in the browser and estimates what one ask would bring in from each person. These demo donors are synthetic. |
| 0:36–0:58 | Click **Add a donor by hand**. Type a name. Keep the three prefilled gifts. **Save donor**. The highlighted row appears with "Ask". Click the name to open "why", then close it. | Here is a donor the system has never seen: three gifts, the last one fourteen months ago. The app scores them at once: worth asking, for fifty ringgit, the same as their last gift, by DuitNow QR, because a bank-transfer fee would take more. |
| 0:58–1:14 | Set **How many people can you ask?** to 121, **How will you reach them?** to WhatsApp, **Gifts per 100 asks** to 1. Many rows turn to "Skip". Then set the channel back to Email, clear "Gifts per 100 asks" and set the number of asks back to 25. | Asks are not free. With paid WhatsApp messages, and if only one donor in a hundred answers, the app skips everyone whose expected gift would not cover the message. Here that is more than half the list. |
| 1:14–1:42 | On the new donor's row click **Create appeal**, choose Milo's bill, **Create link**, **Open as the donor**. On the donor page choose an amount, press **Give**, then **Simulate: payment succeeded**. The gift tracker shows on the receipt. | The donor gets a signed personal link to one animal and one bill. They choose an amount and pay. This checkout is a sandbox: no real money moves, and every page says so. Afterwards the donor can follow their gift. |
| 1:42–2:00 | Click **Test: deliver the callback again**. Then **See it in the ledger**. Click **Verify the chain**, then **Record payout**. | If the bank sends the same confirmation twice, it is counted once. Every step is a new line in an append-only ledger. The rescuer sees the bill go down, and a clinic is never paid more than its bill. |
| 2:00–2:22 | The notebook's bar chart in section 4 (dollars per 1,000 asks). Point at "Classifier only", "Random", the best rule and "ours". | We tested on real donations. First, a hundred and ninety thousand lapsed donors of a US charity, fitted on half and scored on the other half. Ranking by who is most likely to give was no better than random. Our model beat the best hand rule by about ten percent. |
| 2:22–2:42 | The notebook's two-panel chart in section 7. Point at the orange points falling below the line on the right, then at the blue points. | Then we tried a second charity. There the model alone raised up to forty percent less than a one-line rule. So the app ranks by the model and that rule together, which was never clearly worse than the rule on either charity. |
| 2:42–2:52 | The cost table in the write-up. | Hosting and inference cost nothing: it is a static site and a nine-kilobyte model. The real costs are payment fees and paid messages, and both are in our numbers. |
| 2:52–3:00 | The "Limits" section of the "How it works" page. | Limits: both test charities are American, payments are simulated, and nothing has been tested with Malaysian donors yet. |

## Where each spoken number comes from

- "a hundred and ninety thousand lapsed donors": 191,779 (notebook, section 1).
- "no better than random": classifier only against random choice, interval spans zero at every list size (section 4).
- "about ten percent": $1,236 against $1,126 per 1,000 asks at the top 20%, a difference of $109 with a 95% interval of $55 to $164 (section 4).
- "up to forty percent less": model alone $2,120 against $3,547 for the rule at the top 10% of the second charity; $2,185 against $2,727 at the top 20% (section 7).
- "never clearly worse": the 95% interval of "together minus rule" never lies wholly below zero in the eight tests (section 7).
- "more than half the list": 70 of 121 donors skipped with the demo file as of December 2026. The demo donors are dated relative to today, so check the count on the day you record and change the sentence if it is no longer more than half.
- "nine-kilobyte model": `site/model/model.json` is 8,885 bytes.

## Notes for recording

- Speak slowly. If you run over, cut the 0:58–1:14 scene first.
- Do not show any real person's data. The demo file is synthetic and says so.
- If a click does something this script does not describe, stop and tell me: the script and the demo must match.
- Upload to YouTube as Public or Unlisted and check it plays in a private window before attaching it.
