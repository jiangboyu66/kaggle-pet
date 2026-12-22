# Deployment and handover

Written for someone who does not write code. Part A gets the demo online. Part B is what must happen before real donors and real money. Part C lists questions for local professionals; we give no legal advice.

## A. Put the demo online (15 minutes)

You need a free GitHub account.

1. Open https://github.com/jiangboyu66/kaggle-pet and click **Fork**. You now have your own copy.
2. In your copy, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to "Deploy from a branch", choose the branch **gh-pages** and the folder **/ (root)**, and click **Save**.
4. Wait about a minute. The page shows the address of your site, in the form `https://YOUR-NAME.github.io/kaggle-pet/`.
5. Open that address. Click **Load demo donor file**. If you see a ranked list, it works.

Nothing else is needed. There is no server, no database and no bill. The site does not sleep or expire.

**To use your own gift log:** export three columns from your records, named `donor_id`, `date` (YYYY-MM-DD is safest; day-first dates such as 31/12/2025 are also read) and `amount`, save as CSV, and click **Upload CSV**. The file is read inside your browser and is not sent anywhere.

**To change the wording or the demo animals:** edit the files in `site/` (for example `site/js/demo.js`), then ask a developer to run `bash scripts/publish-pages.sh`, which copies `site/` to the `gh-pages` branch.

**If something breaks:** click **Reset the demo** at the bottom of any page. It clears the data kept in that browser.

## B. Before real donors and real money

The demo is safe to show because it moves no money and stores nothing outside the visitor's browser. A real deployment needs these changes, in this order. Each needs a developer.

1. **Choose who collects.** One registered organisation must be the merchant with the payment provider. Second Gift does not hold funds.
2. **Open a payment provider account** in that organisation's name and get its test keys.
3. **Run the ledger on a server.** Move the modules in `site/js/core/` behind a small server (for example a Cloudflare Worker with a database). The ledger needs a store with two operations, `read` and `append`. Keep the signing key on the server only. The demo's key is public and must never be reused.
4. **Write the provider adapter.** Implement the two methods described at the top of `site/js/core/payments.js` for the chosen gateway, verify its callback signature, and run the existing ledger tests against it.
5. **Move off GitHub Pages.** GitHub's terms say Pages is not for sites that handle sensitive transactions. Use a host that allows it.
6. **Send appeals through a channel donors agreed to.** The demo creates links but sends nothing.
7. **Keep the review queue staffed.** Someone must look at flagged gifts and record payouts to clinics.
8. **Measure before trusting the numbers.** The share of donors who answer differs a lot between organisations. As soon as 100 asks have a result, the main page offers to set “Gifts per 100 asks” from your own results; use it. The ranking check on the same page needs 10,000 asks with outcomes before it gives a verdict. One shelter will not reach that; a platform holding many groups' records can. Until then keep the default order (model and hand rule together) or switch “Rank by” to the hand rule. If you can spare them, send a few asks to people chosen at random from outside the top of the list: that is what lets anyone measure whether a ranking works.
9. **Set up monitoring**: an uptime check on the site and the server, and a spending alert on any paid messaging account.

## C. Questions for local professionals

We are not lawyers or accountants. Please put these to people who are, in Malaysia, before going live.

- **Fundraising permission.** Does the collecting organisation need a licence or permit to solicit donations from the public online, and does it differ by state?
- **Personal data (PDPA).** Did past donors consent to be contacted again for fundraising? What notice and opt-out must each message carry? May gift histories be processed by a model, and where may the data be stored?
- **Messaging rules.** What opt-in does WhatsApp or SMS marketing require, and what do the telecom and platform rules say about unsolicited appeals?
- **Tax receipts.** Is the organisation approved to issue tax-deductible receipts, and what must a receipt contain? The demo's receipt is not a tax receipt.
- **Payments.** What identity checks does the payment provider require for a nonprofit? Are there reporting thresholds for large or repeated donations?
- **Paying clinics.** Can donations be paid directly to a veterinary clinic on a rescuer's behalf, and what records must the organisation keep?
- **Refunds and complaints.** What is the organisation's refund policy, and who handles disputes?
- **Animal images and stories.** Who owns the photos and text used in appeals, and is the rescuer's consent recorded?

## Who to contact

The repository's issue tracker: https://github.com/jiangboyu66/kaggle-pet/issues
