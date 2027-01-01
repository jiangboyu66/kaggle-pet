# Deployment and handover

Written for someone who does not write code. Part A gets the demo online. Part B adds the server. Part C is what must happen before real donors and real money. Part D is what to watch. Part E lists questions for local professionals; we give no legal advice. Part F is how to update, how to go back to an earlier version, and what to do when something fails.

Everything here is a demo: simulated payments, made-up donors, no money moves. It has not been used by a rescue group.

## A. Put the demo online (15 minutes)

You need a free GitHub account.

1. Open https://github.com/jiangboyu66/kaggle-pet and click **Fork**. On the page that follows, make sure the box **Copy the main branch only** is not ticked, so that the branch called `gh-pages` comes along. You now have your own copy.
2. In your copy, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to "Deploy from a branch", choose the branch **gh-pages** and the folder **/ (root)**, and click **Save**.
4. Wait about a minute. The page shows the address of your site, in the form `https://YOUR-NAME.github.io/kaggle-pet/`.
5. Open that address. A list of made-up donors appears, with the people to ask this month at the top. If you see it, it works.

Nothing else is needed for this mode. There is no server, no database and no bill, and the site does not sleep or expire. The footer of every page says "Browser-only mode": everything is kept in the visitor's own browser, so a gift made on one phone is seen only on that phone.

**To try your own gift log:** export three columns from your records: who gave, when (YYYY-MM-DD is safest; day-first dates such as 31/12/2025 are also read) and how much. Save as CSV and click **Upload CSV**. The page first shows what it read: the first rows, which column it took for what, how many people said no, and every line it could not use. Nothing changes until you click to use the file. **Download a small sample CSV** gives you a file to copy from. Common column names in English and Malay are recognised; if the app cannot tell the columns apart it shows the first rows and asks you to pick. A column that says whether the donor agreed to be contacted is respected: only people marked "yes" are asked, and an empty or unclear cell counts as not agreed. A "no" counts from every line that names the donor, also when the amount on that line is empty, zero or unreadable. A line with more cells than the file has columns (an amount such as 1,234 without quotation marks does this) is not read at all, and everybody it names is set aside until the line is corrected. A date that gives only a month counts as the last day of that month. If the file has no such column, nobody from it is asked: the list can be looked at, and appeals can be made only after a named person records on the page that everyone in the file agreed, and how they know. The app cannot check that statement; it writes it into every message file made from the list, and taking it back also takes back the links nobody has used. When a later file says "no" for somebody who already has a link, the link is taken back and the page warns against sending from the message file downloaded earlier. The file is read inside your browser and is not sent anywhere. **On the public demo, use made-up or anonymised rows, not real donors.**

**To add a vet bill:** open **Bills and ledger**, click **Add a vet bill**, and fill in the animal, the clinic, the invoice number, the amount, and anything already paid on that invoice. A bill is what the clinic is still owed: an invoice paid in full cannot be added, and nobody is paid back for what they have already paid a clinic. Then a different person opens the same page, compares the entry with the invoice, confirms it with the clinic, ticks the three boxes and signs with their name. Only then can an appeal point at the bill.

**To prepare a month of appeals:** on **Who to ask**, set how many people you can ask, then click **Prepare appeals for all … people to ask** and **Download … messages to send (CSV)**. The file has one row per donor with their link and a short message. Send it with the email or WhatsApp tool you already use. The app sends nothing itself, so it cannot know what went out: when the messages are sent, click **Mark these … as sent** (or **I have sent it** in one donor's window). A link that was never marked as sent is not counted as "no gift" when the page works out your own response. Somebody who gave, skipped or opted out keeps their place for 30 days, so the list does not fill up behind them, and their window only shows what happened.

**What leaves your browser when you make a link:** the donor's number, the name in the greeting, the amount and month of their last gift, the bill, the suggested amounts, and which price list applies. The page says so before the link is made. If your file tells people apart by e-mail, telephone or name, that stays in your browser and a random number goes out in its place.

**To change the wording or the demo animals:** edit the files in `site/` (for example `site/js/demo.js`), then ask a developer to commit the change and run `bash scripts/publish-pages.sh`, which puts `site/` as it stands in that commit on the `gh-pages` branch.

**If something breaks:** click **Reset the demo** at the bottom of any page. It clears the data kept in that browser (in server mode it also deletes that browser's demo space on the server).

## B. Add the server (15 minutes, free plan)

With the server, the links are signed by a key no page can read, a gift is recorded only when the server has checked the payment event, and the fundraiser sees on their computer what a donor did on a phone.

You need a free Cloudflare account and a computer with Node.js 22 or newer. Creating the account and accepting Cloudflare's terms is for you to do. The exact commands are in [`server/README.md`](../server/README.md); in outline:

1. In a terminal, in the folder `server/`, run `npm install`, then `npx wrangler login` (a browser window opens for you to sign in), then `npx wrangler deploy`. The last command creates the server and its database and prints the server's address. Keep the whole line: it has the Worker's name, then your account's `workers.dev` subdomain, then `workers.dev`.
2. Give the server its secret: a random text of 32 characters or more, which you paste when `npx wrangler secret put SIGNING_SECRET` asks for it. Do not write it down in the repository, in a chat or in an email. If it is lost, set a new one: links made before then stop working, and a payment in progress at that moment is not recorded. The ledgers already stored are untouched.
3. From the repository's main folder run `npm run check-server -- <the server's address>`. Every line should say `ok`.
4. In `site/config.js`, put the site's origin in `SITE` and the server's address in `SERVER`, publish the site again (`bash scripts/publish-pages.sh`), and check that the footer of every page now says "Server mode". Pages served from that origin use the server; a copy of the pages opened from anywhere else runs in browser-only mode.

To go back, set `SERVER` to `''` in `site/config.js` and publish again.

**State on 23 December 2026:** these four steps are done for the public demo. The server is at `https://second-gift.second-gift.workers.dev`, in the owner's Cloudflare account, and the public site uses it.

**Optional: Billplz's sandbox.** With a Billplz *sandbox* account (separate from a real Billplz account) and three more secrets, a donor's checkout goes through Billplz's test environment. Steps are in `server/README.md`. This adapter has not yet been run against the real sandbox: make one test gift before showing it to anyone.

**What the free plan allows** (Cloudflare's price list, read 22 December 2026): 100,000 requests a day and 100,000 database rows written a day. When a day's allowance is used up nothing is charged: the server stops answering until 08:00 Malaysia time and the site shows "Not connected". The free plan needs no payment card. If you move to a paid plan, set a spending alert first.

## C. Before real donors and real money

Each of these needs a developer, and some need a lawyer or an accountant first (Part E).

1. **Choose who collects.** One registered organisation must be the merchant with the payment provider. The software does not hold funds; that organisation does, including any surplus when gifts exceed a bill. Decide in writing what happens to a surplus if the rescuer has no next bill.
2. **Give people accounts.** The demo has no sign-in. Whoever opens the page is the fundraiser, the bill checker and the payer at once, and "a bill is checked by someone else" compares typed names. A real deployment needs staff accounts, with adding a bill, checking a bill, recording a payout and releasing a held gift as separate permissions.
3. **Open a real payment provider account** in the collecting organisation's name. Point the server's adapter at the provider's production address, make test payments in the provider's test mode first, and run the existing tests against it. At Billplz, bank transfer (FPX) works from the first day, while cards and the wallet group, where its price list shows DuitNow QR, need a separate application: apply early, because small gifts are cheapest by QR. A refund there is a separate transfer the organisation sends back to the donor, and it cannot be reversed (sources in `docs/unit-economics.md`).
4. **Turn off browser-only mode**, with the offer of it that the "Not connected" note makes when the server gives no answer (`site/js/app.js`), and remove the "demo space" idea: one organisation, one ledger, backed up.
5. **Move the site off GitHub Pages.** GitHub's terms say Pages is not for sites that handle sensitive transactions or run as an online business.
6. **Send appeals through a channel donors agreed to.** The demo writes the links and messages but sends nothing. Keep the opt-out list with the gift log: a donor who clicks “Don’t ask me again” must stay off every later list.
7. **Keep two jobs staffed.** Someone must check each new bill against its invoice and with the clinic. Someone must look at gifts held for review and record payouts to clinics. Neither job is automated, on purpose.
8. **Measure before trusting the numbers.** The share of donors who answer differs a lot between organisations: on the second test charity the model expected 7.3 in 100 to give and 2.1 did. As soon as 100 asks have a result, the main page offers to set “Gifts per 100 asks” from your own results; use it. You can also type the figure, with the number of asks it comes from; a small number of asks moves the estimate only part of the way, and "0" is taken as an answer (nobody gave), not as an empty box. With a paid channel such as WhatsApp, a low figure can leave nobody worth a message, and the page then says so and offers email. An answer the page cannot use (a negative number, more than 100, more people than are on the list) pauses every appeal until it is corrected. If you can, leave one eligible donor in five unasked, chosen at random, for the first campaign: that is the only way to learn whether asking brings in money that would not have come anyway. The notebook (section 8) says how many donors that takes, what to write down before the first message, and that the measure is extra net money per 1,000 eligible donors. The app does not make that draw for you: make it yourself (for example every fifth donor after sorting the file by a random number), save the list before anything is sent, and compare the two groups from your own records 30 days later. Until you have that measurement, the main page counts every gift from the people asked. The field “Gifts per 100 with no ask” lets you try a figure: the page then shows what the asks add without those gifts, and says so in red where the asks add nothing or cost more than they add. Treat a figure you typed as an assumption. The ranking check on the main page needs 10,000 finished appeals before it gives a verdict; one shelter will not reach that, and a platform holding many groups' records can. Until then keep the default order (model and hand rule together) or switch “Rank by” to the hand rule.
9. **Put the server on a domain the organisation owns.** Cloudflare's documentation describes a `workers.dev` address as meant for personal or hobby projects, and on it Cloudflare's check for bots cannot be adjusted: a payment provider's callback or a monitoring tool that does not name itself can be turned away before it reaches the server (`server/README.md`, "About the workers.dev address").

## D. What to watch

The repository carries its own watch. `scripts/monitor.mjs` reads the public site and the server's `/api/health` and nothing else, and GitHub runs it every hour (`.github/workflows/monitor.yml`). One run checks that the site answers, that every file of the site loads, that the model online is a model of the repository, that the server answers pages from the site, reaches its database and has its signing secret, and how much of the day's free allowance is used. A failed run shows red under the repository's **Actions** tab, with a table that says which check failed.

| What | Why | How | State on 24 December 2026, 16:40 Malaysia time |
|---|---|---|---|
| The site answers | Judges and donors must be able to open it | The hourly watch | **On `main` since 23 December 2026, 15:39 Malaysia time**, when the owner approved it. The run that the merge itself started passed on GitHub's machine (run 51278208995 under Actions): every check, the server answering that machine in 0.5 seconds. **It does not run every hour.** Of the first eleven slots, up to 02:17, GitHub started one, at 23:49 (run 51373542690). **That one run failed, and it was a false alarm:** `main` held an older version of the pages than the public site, and the watch reported three files of that older version as missing although nothing on the site asks for them. The site was up. The watch now checks what the published pages themselves ask for, and calls the rest a difference between two versions, which is a warning (`tests/monitor.test.mjs`). The corrected script has been on `main` since the owner approved the merge on 24 December 2026, 02:35 Malaysia time. **A second run by the clock failed on 24 December 2026, 10:41, again a false alarm.** This round's site had been published half a minute earlier, and `main` did not hold its model file yet, because the merge was waiting for the owner; the site and the server were up. The watch now recognises a published commit (the row "The model online" below, and `docs/architecture.md`, 24). With `main`'s files and the new script it met the same situation on GitHub's machine at 11:36 and passed with one warning (run 51501807824). The script has been on `main` since the owner approved the merge on 24 December 2026, 15:58 Malaysia time. GitHub started no run by the clock between 10:41 and that merge |
| The server answers | In server mode nothing is recorded while it is down | The hourly watch, which says what it is in its `User-Agent`, as a `workers.dev` address requires | The same |
| The model online is the notebook's export | A stale or damaged model file would rank the wrong people | The watch compares the public file with the one in the copy of the repository it runs from, byte for byte. Between a publish and its merge the site is ahead of `main`: the site names its commit in `version.json`, the watch checks every file online against that commit, and then says "two versions" in a warning. In every other case another model is an alarm | The same |
| The day's free allowance | Past it the server stops until 08:00 Malaysia time | The hourly watch warns at 80% and fails at 100%; Cloudflare's dashboard has the billed counts | The same |
| The server runs the code in the repository | A fix that is not deployed protects nobody | The hourly watch warns when the versions differ | **The same since 24 December 2026, about 16:09 Malaysia time**, when the owner deployed 1.0.4 (one link per donor decided by the database, an answer for every link in a batch, a lost answer found again, a gift above its bill set aside whole, no refund by a click after a payout). The watch at 16:21 had no warning. `scripts/check-server.mjs` tries those rules on the running server: 32 of 32 checks, three runs out of three; the two-device browser test through the public pages passed twice with no step skipped. From 10:30 to 16:09 that day the repository was a version ahead of the server, and the watch said so in a warning. Version 1.0.5 (less reading by the clean-up, plain words when the day's allowance is used up, no checkout that stays stuck) was ready on 30 December; the owner deployed it on 1 January 2027 by noon. That day all 32 checks of the self-check, the two-device test through the public pages and all 11 checks of the watch passed, with no warning |
| Spending | No paid service is used, so there is nothing to cap today | If a paid plan or a paid message service is added: a hard monthly limit and an alert, set in that service's own billing page, before the first message | Not needed yet |
| Gifts held for review, bills waiting for a check | They need a person | The "Bills and ledger" page lists both | Manual |
| Payments that arrived after their checkout had closed | The donor gets no receipt and the money is not counted until a person has looked: the app cannot know whether the provider kept or returned it | The same page, under review, with the provider's event beside it. Settle it in the payment provider's own dashboard | Manual. In the demo nothing can be settled, because no money moves |
| Gifts kept for a rescuer's next bill | A gift that arrives after its bill was covered is not sent to the clinic and is not refunded by a click. It waits, whole, for that rescuer's next checked bill | The "Kept for a next bill" tab on the same page; when a next bill is checked the page offers to use the money for it | Manual. How long such money may wait, and what happens if no next bill comes, is a question for section E |

Six things the owner should know about the watch:

1. **Who hears about a failure.** GitHub emails the person who created the workflow file or last changed its schedule, if that person's notification settings allow it (GitHub, Settings, Notifications, Actions). Whether it arrives can be told from the failed runs of 23 December 2026, 23:49, and 24 December, 10:41 Malaysia time: if the owner got an email about either, failures reach them. If not, they do not, and the Actions tab has to be opened once a week during the judging period.
2. **It can stop by itself.** GitHub pauses a schedule in a public repository after 60 days without a commit, and writes to the owner first. Any commit, or the "Enable workflow" button under Actions, starts it again. This is from GitHub's documentation as the assistant knows it; the page was not opened during this project.
3. **It is not exact.** GitHub starts scheduled runs late or drops them when it is busy; of the first eleven slots it kept one. Count on a check a few times a day, not on one an hour. One lost connection is retried once before it counts as a failure.
4. **To run it by hand:** `node scripts/monitor.mjs` in a clone of the repository, on any system (it compares with the commit that is checked out, so the line endings that Git for Windows puts in the folder do not matter), or the "Run workflow" button under Actions, Monitor.
5. **To have failures sent to the owner.** Every commit to the workflow file is recorded under the assistant's name, not the owner's account, and GitHub ties a schedule, and its emails, to the person who last changed it. If no email came, the owner can open `.github/workflows/monitor.yml` on github.com, press the pencil, change the minute in the `cron` line (for example 17 to 23) and commit to `main` under their own account. Whether this is enough has not been tried.
6. **A warning that the site and this copy are two versions** is what the time between publishing a change and merging it looks like from `main`. It names the commit that is online and ends with the merge. If no merge is waiting, somebody published from a branch that was never merged: publish again from `main`, or merge that branch.

## E. Questions for local professionals

We are not lawyers or accountants. Please put these to people who are, in Malaysia, before going live.

- **Fundraising permission.** Does the collecting organisation need a licence or permit to solicit donations from the public online, and does it differ by state?
- **Personal data (PDPA).** Did past donors consent to be contacted again for fundraising? What notice and opt-out must each message carry? May gift histories be processed by a model? May the ledger and the appeals be stored on servers outside Malaysia, as a Cloudflare database would be?
- **Messaging rules.** What opt-in does WhatsApp or SMS marketing require, does a fundraising appeal count as marketing, and what do the telecom and platform rules say about unsolicited appeals?
- **Tax receipts.** Is the organisation approved to issue tax-deductible receipts, and what must a receipt contain? The demo's receipt is not a tax receipt.
- **Payments.** What identity checks does the payment provider require for a nonprofit? Are there reporting thresholds for large or repeated donations?
- **Paying clinics.** Can donations be paid directly to a veterinary clinic on a rescuer's behalf, and what records must the organisation keep?
- **Money left over.** When gifts exceed a bill, may the organisation hold the surplus for the same rescuer's next bill, and what must donors be told beforehand? How long may it wait, and what happens to it if no next bill comes?
- **The optional RM 2 for the platform.** How must it be described to donors, and is it a donation or a fee for tax and receipt purposes?
- **Refunds and complaints.** What is the organisation's refund policy, and who handles disputes? The app refuses a refund by a click once a gift has been paid out to a clinic or kept for a next bill, and it gives no receipt for a payment that arrived after its checkout closed: who decides such cases, and how is the money returned?
- **E-invoices.** Do donations need e-invoices, and from what turnover? Billplz's own guide for collecting donations says a payment receipt is not an e-invoice and tells organisations to check with a tax adviser.
- **Animal images and stories.** Who owns the photos and text used in appeals, and is the rescuer's consent recorded?
- **Holding back a random group.** Is it acceptable to the organisation, and to its donors, that some donors are deliberately not asked in a first campaign so that the effect of asking can be measured?

## F. Updating, going back and recovering

The steps for the server come from Cloudflare's documentation (read 22 December 2026). The owner deployed the server with them on 23 December 2026. **Going back to an earlier version of the server and restoring its database have not been carried out.** The steps for the site are the ones used to publish the demo.

**Update the site.** Change the files in `site/`, commit the change, then run `bash scripts/publish-pages.sh` from the repository's main folder. The script runs the tests first and publishes nothing if one fails, or while `site/` holds a change that is not committed: what is online is always a commit of the repository, and the script writes which one to `version.json` beside the site, where the watch reads it. The new version is usually online within a few minutes. Publishing does not touch what visitors have stored in their own browsers.

**Go back to an earlier version of the site.** Undo the change in the repository (a developer runs `git revert` on the commit that made it), then run `bash scripts/publish-pages.sh` again.

**Update the server.** In the folder `server/`, run `npx wrangler deploy`. Then, from the main folder, run `npm run check-server -- <the server's address>`. Every line should say `ok`. The script tries the newest rules too, so a server that is a version behind the repository fails its last checks, and the script then says to deploy again.

**Go back to an earlier version of the server.** In Cloudflare's dashboard open **Workers & Pages**, choose the Worker `second-gift`, open **Deployments**, click the three dots beside the earlier version and choose **Rollback**. From a terminal, `npx wrangler rollback` in `server/` does the same. A rollback changes the code. Cloudflare says the resources connected to the Worker, such as the database, are not changed, and that only the 100 most recent versions can be chosen. Its page does not say what happens to a secret that was set after the earlier version, so run the check command afterwards: its second line says whether the signing secret is set.

**Put the database back.** Cloudflare keeps the database's history without being asked. On the free plan the database can be put back to any minute of the last 7 days (30 days on the paid plan), at no charge:

```
npx wrangler d1 time-travel restore second-gift --timestamp=<the time to return to>
```

This overwrites the database. Every ledger line written after that minute disappears, although the payments behind those lines happened. With real money, first copy the ledger as it is and compare it with the payment provider's own list of payments; restore only then, and enter what is missing from that list. The command prints a bookmark with which the restore itself can be undone.

**When something fails.**

| What you see | What it means | What to do |
|---|---|---|
| A red note at the top says "Not connected", and pages say nothing was recorded | The server did not answer. The site shows nothing as recorded while that lasts. From that note a visitor can choose the browser-only demo for the next 12 hours | Open `<the server's address>/api/health`. If the day's free allowance is used up, the server answers again at 08:00 Malaysia time. Otherwise look at the Worker's page in Cloudflare's dashboard |
| A yellow note at the top says "Browser-only demo" | Someone using this browser chose it from the "Not connected" note. What it shows is a ledger kept in this browser, not the server's | Click **Try the server again** in that note. The choice also ends by itself after 12 hours |
| "Verify the chain" names an entry that does not match its fingerprint | A stored ledger line was changed after it was written. The app records no payout while this lasts | Record nothing. In the demo, click **Reset the demo**. With real data, put the database back to a time before the change and compare with the provider's list, as above |
| A donor's link says it has been changed, has expired, or cannot be read | The link was altered or cut off, is older than 30 days, or the server's secret was replaced after the link was made | Create a new appeal for that donor. An old link cannot be made valid again |
| The list says the model could not be loaded and that it is ranked by the hand rule | `site/model/model.json` is missing, or is a file the app cannot check | Publish again from a version whose tests pass. The app never shows scores from a file it could not check |
| The site does not open at all | GitHub Pages is not serving it | In the repository, open **Settings → Pages** and check that the source is still the branch `gh-pages`. Then look at GitHub's status page |

## Who to contact

The repository's issue tracker: https://github.com/jiangboyu66/kaggle-pet/issues
