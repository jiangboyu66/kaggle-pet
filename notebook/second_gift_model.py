# ---
# jupyter:
#   jupytext:
#     formats: py:percent,ipynb
#   kernelspec:
#     display_name: Python 3
#     language: python
#     name: python3
# ---

# %% [markdown]
# # Second Gift: who should a rescue group ask again?
#
# This notebook builds and validates the model behind **Second Gift**, our entry for *PetFinder.my - AI Fur Good*.
# The app takes the gift log a rescue group already has (donor, date, amount), decides which past donors are worth
# a message this month, and sends the money to a named vet bill.
#
# **What the model predicts.** For a past donor, the money we expect to receive if we ask them once now:
# `P(gives) x expected gift size`.
#
# **What is known at decision time.** Only the donor's own gift history up to today. No demographics, no census
# data, no photo, no text.
#
# **Who is hurt when it is wrong.** If the model ranks a generous donor too low, a vet bill stays unpaid for longer.
# If it ranks an unlikely donor too high, the group spends a paid message and some goodwill for nothing. Nobody is
# denied a service by this model.
#
# **Data.** No donation labels exist in the PetFinder.my starter data, so we validate on real donations from two
# public sources:
#
# 1. **KDD Cup 1998**: 191,779 lapsed donors of a US national veterans' organisation, one renewal mailing, with
#    whether each person gave and how much. https://kdd.ics.uci.edu/databases/kddcup98/kddcup98.html
# 2. **Karlan and List (2007)**: a randomised experiment on 50,083 past donors testing matching grants.
#    Harvard Dataverse doi:10.7910/DVN/27853, CC0.
#
# Both are American and old. Section 10 says what that does and does not let us claim.
#
# The notebook runs top to bottom in a few minutes on a CPU. It needs internet access to download the two files,
# or the files attached as a Kaggle dataset.

# %%
import glob, hashlib, io, json, os, sys, urllib.request, warnings, zipfile
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg") if not hasattr(sys, "ps1") and "ipykernel" not in sys.modules else None
import matplotlib.pyplot as plt
import lightgbm as lgb
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.model_selection import KFold
from sklearn.metrics import roc_auc_score, brier_score_loss
from sklearn.preprocessing import StandardScaler

warnings.filterwarnings("ignore")
SEED = 7
rng = np.random.default_rng(SEED)
OUT = os.environ.get("SECOND_GIFT_OUT", "/kaggle/working" if os.path.isdir("/kaggle/working") else "out")
DATA = os.environ.get("SECOND_GIFT_DATA", "/kaggle/input" if os.path.isdir("/kaggle/input") else "data")
os.makedirs(OUT, exist_ok=True)
FAST = os.environ.get("SECOND_GIFT_FAST") == "1"   # fewer bootstrap draws, for quick local checks only
N_BOOT = 100 if FAST else 500
pd.set_option("display.width", 200)

# %% [markdown]
# ## 1. Load the data
#
# The cell looks for the files under the data folder and downloads them from the original hosts if they are
# missing. We do not redistribute either dataset.

# %%
KDD_URL = "https://kdd.ics.uci.edu/databases/kddcup98/epsilon_mirror/"
KARLAN_NAMES = ("karlan_list_2007.dta", "AERtables1-5.dta")


def find(name):
    hits = [p for p in glob.glob(os.path.join(DATA, "**", "*"), recursive=True) if os.path.basename(p).lower() == name.lower()]
    return hits[0] if hits else None


def kdd_file(name, zipped=None):
    path = find(name)
    if path:
        return path
    os.makedirs(os.path.join(OUT, "data"), exist_ok=True)
    target = os.path.join(OUT, "data", name)
    if not os.path.exists(target):
        src = zipped or name
        print("downloading", src)
        raw = urllib.request.urlopen(KDD_URL + src, timeout=300).read()
        if zipped:
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                raw = z.read(z.namelist()[0])
        with open(target, "wb") as f:
            f.write(raw)
    return target


learn = pd.read_csv(kdd_file("cup98LRN.txt", "cup98lrn.zip"), low_memory=False)
hold = pd.read_csv(kdd_file("cup98VAL.txt", "cup98val.zip"), low_memory=False)
hold = hold.merge(pd.read_csv(kdd_file("valtargt.txt")), on="CONTROLN", validate="1:1")
print("learning set", learn.shape, "| holdout", hold.shape)
print("response rate: learning %.4f, holdout %.4f" % (learn.TARGET_B.mean(), hold.TARGET_B.mean()))
print("mean gift among givers: learning $%.2f, holdout $%.2f" % (learn.TARGET_D[learn.TARGET_B == 1].mean(), hold.TARGET_D[hold.TARGET_B == 1].mean()))

# %% [markdown]
# The organisers of the 1998 cup split the donors into a learning set and a validation set and kept the validation
# answers back. We use that split as it is: every model is fitted on the learning set only, and every number in
# sections 4 to 7 comes from the 96,367 holdout donors. Model choices were made with 5-fold cross-validation inside
# the learning set (section 3).

# %% [markdown]
# ## 2. Features a shelter can compute
#
# We restrict the model to 20 numbers that follow from a plain gift log. The same function runs in the browser.
# `REF` is the month of the mailing; in the app it is today's month.

# %%
REF = 97 * 12 + 6  # June 1997, the mailing month
FEATURES = [
    "recency_m", "tenure_m", "n_gifts", "total", "avg", "last", "max", "min", "last_vs_avg",
    "n_12_18", "amt_12_18", "n_18_24", "amt_18_24", "n_24_36", "amt_24_36",
    "n_same_season", "gifts_per_year", "last_vs_max", "gap_m", "recency_vs_gap",
]
BASE9 = FEATURES[:9]
WINDOWS = [(12, 18), (18, 24), (24, 36)]


def yymm(series):
    v = pd.to_numeric(series, errors="coerce")
    return (v // 100) * 12 + v % 100


def derived(x):
    """Ratios shared by the KDD loader and the gift-log builder. `x` holds the raw aggregates."""
    x["last_vs_avg"] = x["last"] / np.maximum(x["avg"], 0.5)
    x["gifts_per_year"] = x["n_gifts"] / (np.maximum(x["tenure_m"], 1) / 12)
    x["last_vs_max"] = x["last"] / np.maximum(x["max"], 0.5)
    x["gap_m"] = (x["tenure_m"] - x["recency_m"]) / np.maximum(x["n_gifts"] - 1, 1)
    x["recency_vs_gap"] = x["recency_m"] / np.maximum(x["gap_m"], 1)
    return x


def kdd_features(d):
    x = pd.DataFrame(index=d.index)
    x["recency_m"] = REF - yymm(d.LASTDATE).clip(upper=REF)
    x["tenure_m"] = REF - yymm(d.FISTDATE)
    x["n_gifts"], x["total"], x["avg"] = d.NGIFTALL, d.RAMNTALL, d.AVGGIFT
    x["last"], x["max"], x["min"] = d.LASTGIFT, d.MAXRAMNT, d.MINRAMNT
    # Gifts made in reply to the 22 earlier mailings, with their dates.
    when = np.stack([yymm(d[f"RDATE_{k}"]).values for k in range(3, 25)], 1)
    amount = np.stack([pd.to_numeric(d[f"RAMNT_{k}"], errors="coerce").values for k in range(3, 25)], 1)
    ago = REF - when
    known = (ago > 0) & ~np.isnan(amount)  # drops the few receipts dated on or after the mailing (leakage)
    for lo, hi in WINDOWS:
        m = known & (ago > lo) & (ago <= hi)
        x[f"n_{lo}_{hi}"] = m.sum(1)
        x[f"amt_{lo}_{hi}"] = np.where(m, amount, 0).sum(1)
    x["n_same_season"] = (known & np.isin(when % 12, [(REF + k) % 12 for k in (-1, 0, 1)])).sum(1)
    return derived(x).astype(float)[FEATURES]


def features_from_gift_log(gifts, today_month):
    """The product's feature builder. `gifts` is a list of (month_index, amount); month_index = year*12 + month.

    Mirrors site/js/features.js. Gifts dated in or after `today_month` are ignored.
    """
    g = sorted((m, a) for m, a in gifts if m < today_month and a > 0)
    if not g:
        return None
    months = np.array([m for m, _ in g], float)
    amounts = np.array([a for _, a in g], float)
    ago = today_month - months
    x = {
        "recency_m": ago.min(), "tenure_m": ago.max(), "n_gifts": float(len(g)), "total": amounts.sum(),
        "avg": amounts.mean(), "last": amounts[-1], "max": amounts.max(), "min": amounts.min(),
    }
    for lo, hi in WINDOWS:
        m = (ago > lo) & (ago <= hi)
        x[f"n_{lo}_{hi}"] = float(m.sum())
        x[f"amt_{lo}_{hi}"] = float(amounts[m].sum())
    season = [(today_month + k) % 12 for k in (-1, 0, 1)]
    x["n_same_season"] = float((np.isin(months % 12, season) & (ago <= 45)).sum())
    return {k: float(derived(x)[k]) for k in FEATURES}


Xl, Xh = kdd_features(learn), kdd_features(hold)
yb, yd = learn.TARGET_B.values.astype(int), learn.TARGET_D.values.astype(float)
hb, hd = hold.TARGET_B.values.astype(int), hold.TARGET_D.values.astype(float)
print(Xl.describe().T[["mean", "min", "50%", "max"]].round(2))

# %% [markdown]
# ## 3. The model, and the alternatives we compare it with
#
# The app's model has two small parts:
#
# * a logistic regression for the chance of a gift, and
# * a ridge regression for the log of the gift size, fitted on people who gave.
#
# Expected gift = chance x size. Inputs are clipped to the range seen in training, passed through `log(1 + x)` and
# standardised. The whole model is 2 x 21 coefficients, so it ships as a small JSON file and runs in the browser.
#
# We compare it with, in order of complexity: random choice; four rules a fundraiser could apply by hand; a
# classifier that predicts only *whether* someone gives; the two-part model on 9 summary features; the two-part
# model on all 20; gradient boosting on the same 20; and gradient boosting on all 470 columns of the original file,
# most of which (US census tract statistics, mail-order interests) no Malaysian shelter has. The last one is a
# ceiling, not a candidate.

# %%
class TwoPart:
    """Logistic P(give) x ridge E[log gift | gave], on clipped log1p features."""

    def __init__(self, cols, c=0.1, alpha=1.0):
        self.cols, self.c, self.alpha = list(cols), c, alpha

    def _z(self, X, scaler):
        v = np.log1p(np.clip(X[self.cols].values, self.lo, self.hi))
        return scaler.transform(v)

    def fit(self, X, gave, gift):
        v = X[self.cols].values
        self.lo, self.hi = np.maximum(np.percentile(v, 0.5, 0), 0), np.percentile(v, 99.5, 0)
        logv = np.log1p(np.clip(v, self.lo, self.hi))
        self.sp = StandardScaler().fit(logv)
        self.p = LogisticRegression(C=self.c, max_iter=2000).fit(self.sp.transform(logv), gave)
        r = gave == 1
        self.sa = StandardScaler().fit(logv[r])
        self.a = Ridge(alpha=self.alpha).fit(self.sa.transform(logv[r]), np.log1p(gift[r]))
        self.sigma2 = float(np.var(np.log1p(gift[r]) - self.a.predict(self.sa.transform(logv[r]))))
        return self

    def chance(self, X):
        return self.p.predict_proba(self._z(X, self.sp))[:, 1]

    def size(self, X):
        return np.expm1(self.a.predict(self._z(X, self.sa)) + self.sigma2 / 2)

    def expected(self, X):
        return self.chance(X) * self.size(X)


GB = dict(learning_rate=0.03, num_leaves=15, min_child_samples=200, subsample=0.8, subsample_freq=1,
          colsample_bytree=0.7, reg_lambda=10, verbose=-1, n_jobs=4)


def boosted(Xa, ya, Xb, seeds=3, trees=150):
    return np.mean([lgb.LGBMRegressor(n_estimators=trees, objective="tweedie", random_state=s, **GB).fit(Xa, ya).predict(Xb)
                    for s in range(seeds)], 0)


def per_1000(score, gift, share):
    """Dollars raised per 1,000 asks if we ask only the top `share` of people by `score`."""
    k = max(int(len(gift) * share), 1)
    return gift[np.argpartition(-score, k - 1)[:k]].mean() * 1000


def rfm(X):
    return sum(pd.qcut(s.rank(method="first"), 5, labels=False) for s in (-X.recency_m, X.n_gifts, X["last"])).values.astype(float)


RULES = {
    "Rule: most recent donors first": lambda X: -X.recency_m.values + X.n_gifts.values / 1000,
    "Rule: RFM score": rfm,
    "Rule: largest last gift first": lambda X: X["last"].values,
    "Rule: largest ever gift first": lambda X: X["max"].values,
}

# %% [markdown]
# ### Choosing between model variants without touching the holdout
#
# Five-fold cross-validation inside the learning set. The figure is dollars per 1,000 asks when asking the top 20%.

# %%
cv_rows = []
for fold, (a, b) in enumerate(KFold(5, shuffle=True, random_state=SEED).split(Xl)):
    Xa, Xb = Xl.iloc[a], Xl.iloc[b]
    scores = {
        "Two-part, 9 features": TwoPart(BASE9).fit(Xa, yb[a], yd[a]).expected(Xb),
        "Two-part, 20 features": TwoPart(FEATURES).fit(Xa, yb[a], yd[a]).expected(Xb),
        "Boosting, 20 features": boosted(Xa, yd[a], Xb, seeds=1),
        "Rule: largest ever gift first": Xb["max"].values + rng.random(len(b)) * 1e-9,
    }
    cv_rows.append({k: per_1000(v, yd[b], 0.2) for k, v in scores.items()})
cv = pd.DataFrame(cv_rows)
print(cv.round(0).to_string())
print("\nmean over folds:\n", cv.mean().round(0).to_string())
print("\nTwo-part 20 minus boosting 20, per fold:", (cv["Two-part, 20 features"] - cv["Boosting, 20 features"]).round(0).tolist())

# %% [markdown]
# The 20-feature two-part model and gradient boosting on the same features are within fold-to-fold noise of each
# other. We keep the simpler one: it is a few dozen numbers, it can be read, and it can be refitted in a browser.

# %% [markdown]
# ## 4. Holdout results: money raised per 1,000 asks
#
# AUC is the wrong headline for this problem. A fundraiser has a limited number of asks, so the question is how
# much money a given number of asks brings in. Intervals are 95% bootstrap intervals over holdout donors.

# %%
model = TwoPart(FEATURES).fit(Xl, yb, yd)
model9 = TwoPart(BASE9).fit(Xl, yb, yd)

full_cols = [c for c in learn.columns if c not in ("TARGET_B", "TARGET_D", "CONTROLN") and not c.startswith("RDATE")]
both = pd.concat([learn[full_cols], hold[full_cols]])
for c in both.select_dtypes(exclude="number"):
    both[c] = both[c].astype("category").cat.codes
full_l, full_h = both.iloc[: len(learn)], both.iloc[len(learn):]

n = len(hd)
tie = rng.random(n) * 1e-9
S = {"Random": rng.random(n)}
S.update({name: f(Xh) + tie for name, f in RULES.items()})
S["Classifier only: P(gives)"] = model.chance(Xh)
S["Two-part, 9 features"] = model9.expected(Xh)
S["Two-part, 20 features (ours)"] = model.expected(Xh)
S["Boosting, 20 features"] = boosted(Xl, yd, Xh)
S["Boosting, all 470 columns (not portable)"] = boosted(full_l, yd, full_h)
OURS, BEST_RULE = "Two-part, 20 features (ours)", "Rule: largest ever gift first"

draws = [rng.integers(0, n, n) for _ in range(N_BOOT)]
rows = []
for share in (0.1, 0.2, 0.3, 0.5):
    boot = {m: np.array([per_1000(s[i], hd[i], share) for i in draws]) for m, s in S.items()}
    for m, s in S.items():
        gap = boot[OURS] - boot[m]
        rows.append(dict(share=share, method=m, dollars=per_1000(s, hd, share), lo=np.percentile(boot[m], 2.5),
                         hi=np.percentile(boot[m], 97.5), ours_minus=per_1000(S[OURS], hd, share) - per_1000(s, hd, share),
                         gap_lo=np.percentile(gap, 2.5), gap_hi=np.percentile(gap, 97.5)))
res = pd.DataFrame(rows)
for share in (0.1, 0.2, 0.3, 0.5):
    print(f"\nAsking the top {share:.0%}: dollars per 1,000 asks")
    print(res[res.share == share].drop(columns="share").round(0).to_string(index=False))

# %%
t20 = res[res.share == 0.2].set_index("method")
order = list(t20.index)
fig, ax = plt.subplots(figsize=(9, 4.6))
colors = ["#888" if m != OURS else "#c2410c" for m in order]
ax.barh(order, t20.dollars, xerr=[t20.dollars - t20.lo, t20.hi - t20.dollars], color=colors, capsize=3)
ax.invert_yaxis()
ax.set_xlabel("US dollars raised per 1,000 asks (holdout, asking the top 20%)")
ax.set_title("Ranking by chance alone raises no more than random choice")
plt.tight_layout()
plt.savefig(os.path.join(OUT, "value_per_1000_asks.png"), dpi=150)
plt.show()

# %% [markdown]
# **Reading the table.**
#
# * The classifier that predicts only whether someone gives raises **no more than random choice** at any budget.
#   People who give often give little; ranking by likelihood fills the list with small donors. This is the most
#   common way to build this product, and it wastes the model.
# * The best hand rule is "largest ever gift first". Our model beats it at every budget, and the interval for the
#   difference excludes zero. The gain over that rule is about a tenth at the top 10% to 20%, which is modest, and
#   shrinks to about 3% when half the file is asked.
# * Gradient boosting on the same 20 features is not better beyond noise, so we removed it from the product.
# * Boosting on all 470 columns is better, but it leans on data a shelter does not have. We report it as the
#   ceiling and do not use it.

# %% [markdown]
# ### Net of what an ask costs
#
# Asks are not free: a WhatsApp marketing message is charged per delivery, and every extra email costs some
# subscribers. The 1998 mailing cost $0.68 a piece. With a cost per ask, the decision is "ask if the expected gift
# is above the cost", which needs calibrated predictions and not just a ranking.

# %%
COST = 0.68
net_rows = {"Ask everyone": (hd - COST).sum()}
for m in ("Two-part, 9 features", OURS, "Boosting, all 470 columns (not portable)"):
    net_rows[m + ": ask if expected gift > cost"] = (hd - COST)[S[m] > COST].sum()
print(pd.Series(net_rows).round(0).to_string())
print("share of donors our model asks: %.1f%%" % (100 * (S[OURS] > COST).mean()))

# %% [markdown]
# ## 5. Calibration and discrimination

# %%
p_hat, e_hat = model.chance(Xh), model.expected(Xh)
print("P(gives): AUC %.3f | Brier %.5f (always predicting the base rate: %.5f)" % (
    roc_auc_score(hb, p_hat), brier_score_loss(hb, p_hat), brier_score_loss(hb, np.full(n, yb.mean()))))
dec = pd.qcut(e_hat, 10, labels=False, duplicates="drop")
cal = pd.DataFrame({"decile": dec, "predicted_gift": e_hat, "actual_gift": hd, "predicted_rate": p_hat, "actual_rate": hb}).groupby("decile").mean()
print(cal.round(3).to_string())
fig, ax = plt.subplots(figsize=(4.6, 4.6))
ax.plot(cal.predicted_gift, cal.actual_gift, "o-", color="#c2410c")
ax.plot([0.3, 1.8], [0.3, 1.8], "--", color="#888")
ax.set_xlabel("predicted dollars per ask")
ax.set_ylabel("actual dollars per ask")
ax.set_title("Calibration by decile (holdout)")
plt.tight_layout()
plt.savefig(os.path.join(OUT, "calibration.png"), dpi=150)
plt.show()

# %% [markdown]
# The AUC is low. Nobody can tell well who will answer one letter. The predictions are still usable for the
# decision because expected dollars are calibrated across deciles.

# %% [markdown]
# ## 6. Where the model is wrong
#
# Predicted against actual dollars per ask inside groups a fundraiser would recognise. A ratio far from 1 means the
# model misjudges that group.

# %%
def by_group(label, bins, names):
    g = pd.cut(Xh[label], bins=bins, labels=names, include_lowest=True)
    t = pd.DataFrame({"group": g, "predicted": e_hat, "actual": hd, "gave": hb}).groupby("group", observed=True).agg(
        donors=("actual", "size"), predicted=("predicted", "mean"), actual=("actual", "mean"), response=("gave", "mean"))
    se = pd.DataFrame({"group": g, "actual": hd}).groupby("group", observed=True).actual.sem()
    t["actual_95"] = (1.96 * se).round(3)
    t["pred_over_actual"] = t.predicted / t.actual
    return t.round(3)


groups = {
    "Last gift size": by_group("last", [0, 5, 10, 15, 25, 1e6], ["up to $5", "$5-10", "$10-15", "$15-25", "over $25"]),
    "Number of past gifts": by_group("n_gifts", [0, 2, 5, 10, 20, 1e6], ["1-2", "3-5", "6-10", "11-20", "over 20"]),
    "Months since last gift": by_group("recency_m", [0, 12, 16, 20, 30], ["up to 12", "13-16", "17-20", "over 20"]),
}
for title, t in groups.items():
    print("\n" + title)
    print(t.to_string())

# %% [markdown]
# **What this shows.** The model is close for the large middle groups and least reliable at the edges: very large
# past gifts (few people, big swings) and donors outside the 13-to-24-month lapsed window this file was built from.
# The app therefore shows a warning for donors whose last gift is under 4 or over 27 months ago, which is outside
# anything tested here, and never asks someone who gave in the last 3 months (a rule, not a model result).

# %% [markdown]
# ## 7. How much history does a group need before it can refit the model?
#
# The app can refit the same model on a group's own outcomes. This shows how the holdout value changes with the
# number of asked donors used for training.

# %%
curve = []
for size in (500, 1000, 2000, 5000, 20000, len(Xl)):
    vals = []
    for rep in range(1 if size == len(Xl) else 6):
        i = rng.choice(len(Xl), size, replace=False)
        if yb[i].sum() < 10:
            continue
        vals.append(per_1000(TwoPart(FEATURES, alpha=5).fit(Xl.iloc[i], yb[i], yd[i]).expected(Xh), hd, 0.2))
    curve.append(dict(asked_donors=size, mean=np.mean(vals), worst=np.min(vals), best=np.max(vals)))
curve = pd.DataFrame(curve)
print(curve.round(0).to_string(index=False))
print("best hand rule for comparison: %.0f" % per_1000(S[BEST_RULE], hd, 0.2))

# %% [markdown]
# With 2,000 asked donors or fewer, a refit is unstable and on average does **not** beat the best hand rule. From
# about 5,000 it does. The app therefore keeps the shipped model until a group has 5,000 asks with known outcomes,
# and its built-in check (`modelBeatsRule` in `site/js/core/rules.js`) switches to the hand rule whenever the
# model's advantage on the group's own results is not clearly above zero. Refitting inside the app is not built yet.

# %% [markdown]
# ## 8. Matching grants: a rule, not a model
#
# A sponsor's matching money is limited, so we asked whether a model could aim it at the donors it would sway most.
# Karlan and List randomised a match offer across 50,083 past donors, which lets us measure this directly.

# %%
def karlan_frame():
    for name in KARLAN_NAMES:
        p = find(name)
        if p:
            return pd.read_stata(p)
    try:
        url = "https://raw.githubusercontent.com/embeddedlayers/replication-karlan-list-2007/HEAD/data/karlan_list_2007.dta"
        raw = urllib.request.urlopen(url, timeout=120).read()  # unchanged copy of the CC0 Dataverse file
        assert hashlib.sha256(raw).hexdigest() == "7d13b9c4394c567a663c9eed27e1212204b65fe284f64edc772d7f61bdb330b5"
        return pd.read_stata(io.BytesIO(raw))
    except Exception as err:  # the section is skipped, the rest of the notebook is unaffected
        print("Karlan-List file not available:", err)
        return None


kl = karlan_frame()
karlan_summary = None
if kl is not None:
    t, gave, amt = kl.treatment.values.astype(int), kl.gave.values.astype(float), kl.amount.values.astype(float)
    print(kl.groupby("ratio", observed=True)[["gave", "amount"]].agg(["mean", "count"]).round(4))
    diff = gave[t == 1].mean() - gave[t == 0].mean()
    se = np.sqrt(gave[t == 1].var() / (t == 1).sum() + gave[t == 0].var() / (t == 0).sum())
    print("\nmatch offer raises the response rate by %.2f points (95%% CI %.2f to %.2f)" % (100 * diff, 100 * (diff - 1.96 * se), 100 * (diff + 1.96 * se)))

    cols = ["freq", "hpa", "mrm2", "years", "female", "couple", "dormant"]
    X = kl[cols].astype(float)
    X = np.log1p(X.fillna(X.median()).clip(lower=0)).values
    uplift = np.zeros(len(kl))
    for rep in range(5):
        for a, b in KFold(5, shuffle=True, random_state=rep).split(X):
            fit = lambda arm: LogisticRegression(C=0.05, max_iter=500).fit(StandardScaler().fit(X[a]).transform(X[a][t[a] == arm]), gave[a][t[a] == arm])
            sc = StandardScaler().fit(X[a])
            uplift[b] += (fit(1).predict_proba(sc.transform(X[b]))[:, 1] - fit(0).predict_proba(sc.transform(X[b]))[:, 1]) / 5
    effect = lambda mask, tt=t, yy=gave: yy[mask & (tt == 1)].mean() - yy[mask & (tt == 0)].mean()
    top = np.zeros(len(kl), bool)
    top[np.argsort(-uplift)[: len(kl) // 4]] = True
    boots = []
    for _ in range(N_BOOT):
        i = rng.integers(0, len(kl), len(kl))
        boots.append(effect(top[i], t[i], gave[i]) - effect(~top[i], t[i], gave[i]))
    lo, hi = np.percentile(boots, [2.5, 97.5])
    print("effect of the match among the 25%% the uplift model picks: %.2f points; among the rest: %.2f points" % (100 * effect(top), 100 * effect(~top)))
    print("difference: 95%% CI %.2f to %.2f points" % (100 * lo, 100 * hi))
    karlan_summary = dict(match_effect_points=round(100 * diff, 2), targeted_minus_rest_ci=[round(100 * lo, 2), round(100 * hi, 2)])

# %% [markdown]
# The experiment's main result holds: a match offer raises the response rate, and a 3:1 match does no better than
# 1:1. But the uplift model cannot find the people for whom the match matters more: the interval for "picked
# versus the rest" spans zero. So the app does **not** target matching with a model. It offers a simple switch,
# "show a 1:1 match on every appeal while the pot lasts", and labels it as a rule supported by this experiment.
#
# The same paper randomised the suggested amount (the donor's highest past gift, 1.25x or 1.5x) and found no
# significant effect. The KDD file has no randomised amounts either. We therefore do not claim a validated
# "how much to ask" model. The app suggests amounts around the donor's last gift, which is what donors in the
# holdout most often repeated:

# %%
givers = hb == 1
ratio = pd.Series(hd[givers] / np.maximum(Xh["last"].values[givers], 1))
print("gift divided by the donor's previous gift, among holdout givers:")
print(ratio.quantile([0.1, 0.25, 0.5, 0.75, 0.9]).round(2).to_string())
print("share giving exactly their previous amount: %.0f%%" % (100 * (ratio.sub(1).abs() < 1e-9).mean()))

# %% [markdown]
# ## 9. Export the model the app uses
#
# The JSON written here is the file the live demo loads. The fixtures let the JavaScript tests check that the
# browser gives the same numbers as this notebook.

# %%
def coef_block(est, scaler):
    return dict(coef=[float(c) for c in np.ravel(est.coef_)], intercept=float(np.ravel(est.intercept_)[0]),
                mean=[float(v) for v in scaler.mean_], scale=[float(v) for v in scaler.scale_])


share20 = res[res.share == 0.2].set_index("method")
export = dict(
    name="second-gift two-part model",
    version="1.0.0",
    trained_on="KDD Cup 1998 learning set, 95,412 lapsed donors of a US national veterans' organisation",
    features=FEATURES,
    clip_lo=[float(v) for v in model.lo], clip_hi=[float(v) for v in model.hi],
    chance=coef_block(model.p, model.sp),
    size=dict(coef_block(model.a, model.sa), sigma2=model.sigma2),
    reference_typical_gift=float(Xl["avg"].median()),
    tested_recency_months=[4, 27],
    validation=dict(
        holdout_donors=int(n), bootstrap_draws=N_BOOT,
        per_1000_asks_top20={m: dict(dollars=round(float(r.dollars)), lo=round(float(r.lo)), hi=round(float(r.hi))) for m, r in share20.iterrows()},
        ours_minus_best_rule_top20=dict(dollars=round(float(share20.loc[BEST_RULE, "ours_minus"])), lo=round(float(share20.loc[BEST_RULE, "gap_lo"])), hi=round(float(share20.loc[BEST_RULE, "gap_hi"]))),
        auc=round(float(roc_auc_score(hb, p_hat)), 3),
        karlan_list=karlan_summary,
    ),
)
with open(os.path.join(OUT, "model.json"), "w") as f:
    json.dump(export, f, indent=1)

# Fixtures 1: feature vectors -> outputs (first 200 holdout donors plus edge cases).
edge = pd.DataFrame([dict.fromkeys(FEATURES, 0.0), dict.fromkeys(FEATURES, 1e9)])
fx = pd.concat([Xh.iloc[:200], edge], ignore_index=True)
model_fixtures = [dict(features=[float(v) for v in row], chance=float(c), size=float(s), expected=float(e))
                  for row, c, s, e in zip(fx.values, model.chance(fx), model.size(fx), model.expected(fx))]
with open(os.path.join(OUT, "model_fixtures.json"), "w") as f:
    json.dump(model_fixtures, f)

# Fixtures 2: synthetic gift logs -> features. Synthetic logs test the plumbing only; they are not evidence.
log_rng = np.random.default_rng(11)
today = 2027 * 12 + 1
log_fixtures = []
for _ in range(200):
    k = int(log_rng.integers(1, 15))
    gifts = [(int(today - log_rng.integers(-2, 80)), float(log_rng.choice([5, 10, 20, 30, 50, 100, 250]))) for _ in range(k)]
    feats = features_from_gift_log(gifts, today)
    log_fixtures.append(dict(today_month=today, gifts=[list(g) for g in gifts], features=None if feats is None else [feats[c] for c in FEATURES]))
with open(os.path.join(OUT, "feature_fixtures.json"), "w") as f:
    json.dump(log_fixtures, f)

print("model.json sha256:", hashlib.sha256(open(os.path.join(OUT, "model.json"), "rb").read()).hexdigest())
print(json.dumps(export["validation"], indent=1))

# %% [markdown]
# ## 10. Limits
#
# * **Place and time.** The donors are American and the mailing was paper, in 1997. Malaysian donors giving by
#   DuitNow QR in 2027 may behave differently. What we expect to carry over is the structure (rank by expected
#   money, not by likelihood), not the coefficients. The app can compare the model with the hand rule on a group's
#   own results and falls back to the rule if the model does not clearly win there.
# * **Currency.** The app rescales amounts so that a group's typical gift lines up with the typical gift in the
#   training data. That is an assumption, not a result.
# * **Population.** Everyone in the file last gave 13 to 24 months before the mailing, with a few exceptions. The
#   model has not been tested on recent or long-gone donors.
# * **One appeal.** We see the response to a single mailing. We cannot say when to ask or how often.
# * **Amounts and matching.** Not modelled, for the reasons in section 8.
# * **No field test.** Nothing here has been tried with PetFinder.my donors. Every payment in the demo is simulated.
