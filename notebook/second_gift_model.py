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
# **Live demo:** https://jiangboyu66.github.io/kaggle-pet/ (no sign-in; runs the model this notebook writes) ·
# **Source code:** https://github.com/jiangboyu66/kaggle-pet
#
# This notebook builds and validates the model behind **Second Gift**, our entry for *PetFinder.my - AI Fur Good*.
# The app takes the gift log a rescue group already has (donor, date, amount), decides which past donors are worth
# a message this month, and sends the money to a named vet bill.
#
# **What the model predicts.** For a past donor, the money we expect to receive if we ask them once now:
# `P(gives) x expected gift size`.
#
# **Which decisions it changes.** (1) The order of the list, when a group can only ask some of its donors.
# (2) Who is not worth a paid message. (3) The amounts a fundraiser sees next to each name.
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
# 2. **Karlan and List (2007)**: 50,083 past donors of a US civil-liberties nonprofit, one fundraising letter, sent
#    as a randomised experiment on matching grants. Harvard Dataverse doi:10.7910/DVN/27853, CC0.
#
# Both are American and neither is recent. Section 11 says what that does and does not let us claim.
#
# **What we found, in short.**
#
# 1. On unseen donors of the organisation it was fitted on, the model raises more money per ask than every hand
#    rule we tried (section 4). Scored by the rule of the 1998 competition this file comes from, on that
#    competition's own validation donors, it keeps USD 14,675 where the best of the 21 entries kept USD 14,712. We use
#    that as a check on the size of our numbers, not as a result of ours.
# 2. On the second organisation it does **not** beat the best hand rule where it matters most, at the top of the
#    list (section 7). A model that looked good on one charity's data would have cost a second charity money.
# 3. So the app does not rank by the model alone. Its default order is the average of two positions: the donor's
#    position by the model and their position by the hand rule "largest ever gift first". **This default order is
#    our main result.** With the top 20% asked it raised USD 74 more per 1,000 asks than the best hand rule on the
#    first organisation (95% interval USD 35 to 118) and USD 85 more on the second, where the interval runs from
#    USD -57 to +205 and so does not exclude zero. The model alone was USD 109 ahead on the first and USD 542 behind on
#    the second. Over both whole files the default order was never behind the hand rule, and it was ahead in six
#    of eight comparisons, two of them only just. One cut of the second file that we made afterwards is less kind
#    (USD -155, interval USD -316 to -7), and we show it (section 7). And on the second organisation's donors whom
#    the app would actually ask (last gift 3 to 36 months before), the difference at the top 20% is USD -62 with an
#    interval from USD -217 to +93: there the default order cannot be called better or worse than the hand rule.
#    We chose this order after seeing both files.
# 4. How many people answer does not carry over between organisations either. A group can measure its own level
#    from about 100 asks. Catching a useless ranking takes about 10,000 asks with known outcomes and confirming a
#    good one about 50,000, so a single shelter cannot do it and the app says so (section 8).
# 5. Three things we tried and removed: gradient boosting (no better), a model to aim matching grants (did not
#    beat chance), and a model for how much to ask (no data to test it).
# 6. The app never sees the summary fields the model was fitted on. It builds them from a gift log. On 19,879 real
#    donors whose every gift is listed, the app's own code path gives the same features and raises the same money
#    as the path used in training (section 10).
# 7. Not every look at the data was planned. Section 11 lists, for each result, what had already been seen when
#    the test was chosen. Section 8 ends with the pilot that would settle what these files cannot, and how many
#    donors it would take.
#
# The notebook runs top to bottom in a few minutes on a CPU. It needs internet access to download the two files,
# or the files attached as a Kaggle dataset.

# %%
import glob, hashlib, io, json, os, sys, tempfile, urllib.request, warnings, zipfile
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg") if not hasattr(sys, "ps1") and "ipykernel" not in sys.modules else None
import matplotlib.pyplot as plt
import matplotlib.ticker
import lightgbm as lgb
from scipy.stats import rankdata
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
N_SIM = 100 if FAST else 400
SHARES = (0.1, 0.2, 0.3, 0.5)
pd.set_option("display.width", 200)

# Chart colours: text in ink, one accent for the thing the chart is about, grey for context.
INK, MUTED, GRID, ACCENT, GREY, BLUE, ORANGE = "#191919", "#666666", "#e6e6e6", "#b93a0b", "#9aa3af", "#257de0", "#f47230"


def tidy(ax, grid="y"):
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color(GRID)
    ax.grid(axis=grid, color=GRID, linewidth=0.8)
    ax.set_axisbelow(True)
    ax.tick_params(colors=MUTED, length=0)
    ax.xaxis.label.set_color(MUTED)
    ax.yaxis.label.set_color(MUTED)
    ax.title.set_color(INK)
    for axis in (ax.xaxis, ax.yaxis):
        if isinstance(axis.get_major_formatter(), matplotlib.ticker.ScalarFormatter) and max(abs(v) for v in axis.get_view_interval()) >= 1000:
            axis.set_major_formatter(matplotlib.ticker.StrMethodFormatter("{x:,.0f}"))


# %% [markdown]
# ## 1. Load the data
#
# The cell looks for the files under the data folder and downloads what is missing. The KDD Cup 1998 files come
# from their original host. Harvard Dataverse asks each person to fill in a short form before a download, so a
# script cannot fetch the Karlan-List file there; the cell takes a public copy from GitHub and accepts it only if
# it is byte for byte the file Dataverse publishes (same size, and the MD5 that Dataverse lists for it). To use
# your own download instead, open the DOI below, download "AER merged" in its original Stata format and put it in
# the data folder, or attach it as a Kaggle dataset; the file is recognised by its content, whatever its name.
# We do not redistribute either dataset: downloads go to a temporary folder, not to this notebook's output, and the
# files it does write hold no donor's record.

# %%
KDD_URL = "https://kdd.ics.uci.edu/databases/kddcup98/epsilon_mirror/"
# What the results below were worked out on. A file that differs is named, not used in silence.
KDD_SHA256 = {
    "cup98LRN.txt": "c78ad05586df98dee365a7c9b941bcbe10d9e0a7716cadb3318855371e1137b9",
    "cup98VAL.txt": "d1e41ebca19e1681ddd5c405ffb3ad709e892cc1db43b373fca1d134c77f8505",
    "valtargt.txt": "6d2051306c319fa0771bbc3758ad4fde3f521dee58898927629d2a7dc9b09c4c",
}
KARLAN_DOI = "https://doi.org/10.7910/DVN/27853"   # CC0 1.0
KARLAN_MIRROR = "https://raw.githubusercontent.com/embeddedlayers/replication-karlan-list-2007/HEAD/data/karlan_list_2007.dta"
KARLAN_SHA256 = "7d13b9c4394c567a663c9eed27e1212204b65fe284f64edc772d7f61bdb330b5"   # of "AER merged.dta", 5,367,918 bytes
KARLAN_MD5 = "b593034c5509bf14601ea3d8446a4850"   # what Dataverse lists for that file


def find(name):
    hits = [p for p in glob.glob(os.path.join(DATA, "**", "*"), recursive=True) if os.path.basename(p).lower() == name.lower()]
    return hits[0] if hits else None


def same_as_ours(path):
    with open(path, "rb") as f:
        same = hashlib.sha256(f.read()).hexdigest() == KDD_SHA256[os.path.basename(path)]
    print("%-13s %s" % (os.path.basename(path), "sha256 as expected" if same else "DIFFERS from the file behind the results in the text: expect other numbers"))
    return path


def kdd_file(name, zipped=None):
    path = find(name)
    if path:
        return same_as_ours(path)
    folder = os.path.join(tempfile.gettempdir(), "second-gift-data")   # not OUT: what stands there is published with the notebook
    os.makedirs(folder, exist_ok=True)
    target = os.path.join(folder, name)
    if not os.path.exists(target):
        src = zipped or name
        print("downloading", src)
        raw = urllib.request.urlopen(KDD_URL + src, timeout=300).read()
        if zipped:
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                raw = z.read(z.namelist()[0])
        with open(target, "wb") as f:
            f.write(raw)
    return same_as_ours(target)


def is_published_karlan_file(raw):
    return hashlib.sha256(raw).hexdigest() == KARLAN_SHA256 and hashlib.md5(raw).hexdigest() == KARLAN_MD5


def karlan_frame():
    for p in sorted(glob.glob(os.path.join(DATA, "**", "*.dta"), recursive=True)):
        with open(p, "rb") as f:
            raw = f.read()
        if is_published_karlan_file(raw):
            return pd.read_stata(io.BytesIO(raw))
    try:
        raw = urllib.request.urlopen(KARLAN_MIRROR, timeout=120).read()
    except Exception as err:
        raise FileNotFoundError(
            "The Karlan-List file is not in the data folder and could not be downloaded (%s). Open %s, download "
            "'AER merged' in its original Stata format, and put it in the data folder or attach it as a Kaggle dataset." % (err, KARLAN_DOI))
    assert is_published_karlan_file(raw), "the downloaded file is not the one Harvard Dataverse publishes"
    return pd.read_stata(io.BytesIO(raw))


learn = pd.read_csv(kdd_file("cup98LRN.txt", "cup98lrn.zip"), low_memory=False)
hold = pd.read_csv(kdd_file("cup98VAL.txt", "cup98val.zip"), low_memory=False)
hold = hold.merge(pd.read_csv(kdd_file("valtargt.txt")), on="CONTROLN", validate="1:1")
kl = karlan_frame()
print("KDD learning set", learn.shape, "| KDD holdout", hold.shape, "| Karlan-List", kl.shape)
print("KDD response rate: learning %.4f, holdout %.4f" % (learn.TARGET_B.mean(), hold.TARGET_B.mean()))
print("KDD mean gift among givers: learning $%.2f, holdout $%.2f" % (learn.TARGET_D[learn.TARGET_B == 1].mean(), hold.TARGET_D[hold.TARGET_B == 1].mean()))
print("Karlan-List response rate: %.4f, mean gift among givers $%.2f" % (kl.gave.mean(), kl.amount[kl.gave == 1].mean()))

# %% [markdown]
# The organisers of the 1998 cup split the donors into a learning set and a validation set and kept the validation
# answers back. We use that split as it is: every model is fitted on the learning set only, and every number in
# sections 4 to 6 comes from the 96,367 holdout donors. Model choices were made with 5-fold cross-validation inside
# the learning set (section 3). The Karlan-List donors are a second organisation that no model in sections 3 to 6
# has seen; they come in at section 7.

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


def receipts(d):
    """Month and amount of each gift made in reply to the 22 earlier mailings: two arrays, donors x 22."""
    when = np.stack([yymm(d[f"RDATE_{k}"]).values for k in range(3, 25)], 1)
    amount = np.stack([pd.to_numeric(d[f"RAMNT_{k}"], errors="coerce").values for k in range(3, 25)], 1)
    return when, amount


def kdd_features(d):
    x = pd.DataFrame(index=d.index)
    x["recency_m"] = REF - yymm(d.LASTDATE).clip(upper=REF)
    x["tenure_m"] = REF - yymm(d.FISTDATE)
    x["n_gifts"], x["total"], x["avg"] = d.NGIFTALL, d.RAMNTALL, d.AVGGIFT
    x["last"], x["max"], x["min"] = d.LASTGIFT, d.MAXRAMNT, d.MINRAMNT
    # Gifts made in reply to the 22 earlier mailings, with their dates.
    when, amount = receipts(d)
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

    Mirrors site/js/core/features.js. Gifts dated in or after `today_month` are ignored.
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
#
# **The measure.** A fundraiser has a limited number of asks, so every method is scored by the money its top
# slice of the list brings in, as dollars per 1,000 asks. Hand rules produce many ties: thousands of donors share
# the same largest gift. People tied at the cut-off are counted in proportion, which is what breaking the ties at
# random gives on average. Without this, the score of a rule moves by several percent with the order of the file.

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
        self.p = LogisticRegression(C=self.c, max_iter=5000, tol=1e-8).fit(self.sp.transform(logv), gave)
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


def top_weights(score, k):
    """1 for the k people with the highest score and 0 for the rest. People tied at the cut-off share the places
    that are left, which is what breaking ties at random gives on average."""
    neg = -np.asarray(score, float)
    cut = np.partition(neg, k - 1)[k - 1]
    above, tied = neg < cut, neg == cut
    return above + tied * ((k - above.sum()) / tied.sum())


def per_1000(score, gift, share):
    """Dollars raised per 1,000 asks if we ask only the top `share` of people by `score`."""
    k = max(int(len(gift) * share), 1)
    return float(gift @ top_weights(score, k)) / k * 1000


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
# The out-of-fold predictions of the 20-feature model are kept: section 7 uses them as development data.

# %%
cv_rows, cross_fitted = [], np.zeros(len(Xl))
for fold, (a, b) in enumerate(KFold(5, shuffle=True, random_state=SEED).split(Xl)):
    Xa, Xb = Xl.iloc[a], Xl.iloc[b]
    scores = {
        "Two-part, 9 features": TwoPart(BASE9).fit(Xa, yb[a], yd[a]).expected(Xb),
        "Two-part, 20 features": TwoPart(FEATURES).fit(Xa, yb[a], yd[a]).expected(Xb),
        "Boosting, 20 features": boosted(Xa, yd[a], Xb, seeds=1),
        "Rule: largest ever gift first": Xb["max"].values,
    }
    cross_fitted[b] = scores["Two-part, 20 features"]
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
# "Random" is the average over random choices, which is the same at every list size.

# %%
model = TwoPart(FEATURES).fit(Xl, yb, yd)
model9 = TwoPart(BASE9).fit(Xl, yb, yd)
print("logistic part converged after %d iterations (limit 5000)" % model.p.n_iter_[0])

full_cols = [c for c in learn.columns if c not in ("TARGET_B", "TARGET_D", "CONTROLN") and not c.startswith("RDATE")]
both = pd.concat([learn[full_cols], hold[full_cols]])
for c in both.select_dtypes(exclude="number"):
    both[c] = both[c].astype("category").cat.codes
full_l, full_h = both.iloc[: len(learn)], both.iloc[len(learn):]

n = len(hd)
S = {"Random": np.zeros(n)}  # one score for everyone: all tied, so per_1000 returns the average of random choices
S.update({name: f(Xh) for name, f in RULES.items()})
S["Classifier only: P(gives)"] = model.chance(Xh)
S["Two-part, 9 features"] = model9.expected(Xh)
S["Two-part, 20 features (ours)"] = model.expected(Xh)
S["Boosting, 20 features"] = boosted(Xl, yd, Xh)
S["Boosting, all 470 columns (not portable)"] = boosted(full_l, yd, full_h)
OURS, BEST_RULE, CLASSIFIER = "Two-part, 20 features (ours)", "Rule: largest ever gift first", "Classifier only: P(gives)"

draws = [rng.integers(0, n, n) for _ in range(N_BOOT)]
rows, boots = [], {}
for share in SHARES:
    boot = boots[share] = {m: np.array([per_1000(s[i], hd[i], share) for i in draws]) for m, s in S.items()}
    for m, s in S.items():
        gap = boot[OURS] - boot[m]
        rows.append(dict(share=share, method=m, dollars=per_1000(s, hd, share), lo=np.percentile(boot[m], 2.5),
                         hi=np.percentile(boot[m], 97.5), ours_minus=per_1000(S[OURS], hd, share) - per_1000(s, hd, share),
                         gap_lo=np.percentile(gap, 2.5), gap_hi=np.percentile(gap, 97.5)))
res = pd.DataFrame(rows)
for share in SHARES:
    print(f"\nAsking the top {share:.0%}: dollars per 1,000 asks")
    print(res[res.share == share].drop(columns="share").round(0).to_string(index=False))

print("\nClassifier only minus random choice:")
classifier_vs_random = {}
for share in SHARES:
    gap = boots[share][CLASSIFIER] - boots[share]["Random"]
    classifier_vs_random[share] = (per_1000(S[CLASSIFIER], hd, share) - per_1000(S["Random"], hd, share), *np.percentile(gap, [2.5, 97.5]))
    print("  top %2.0f%%: %+5.0f (95%% CI %+.0f to %+.0f)" % (100 * share, *classifier_vs_random[share]))

# %%
t20 = res[res.share == 0.2].set_index("method")
order = list(t20.index)
ypos = np.arange(len(order))
fig, ax = plt.subplots(figsize=(9, 4.8))
ax.barh(ypos, t20.dollars.values, height=0.46, color=[ACCENT if m == OURS else GREY for m in order])
ax.errorbar(t20.dollars.values, ypos, xerr=[(t20.dollars - t20.lo).values, (t20.hi - t20.dollars).values], fmt="none", ecolor=INK, elinewidth=1, capsize=2.5)
for y, m in zip(ypos, order):
    ax.text(t20.hi[m] + 18, y, f"{t20.dollars[m]:,.0f}", va="center", ha="left", color=INK, fontsize=9, fontweight="bold" if m == OURS else "normal")
ax.set_yticks(ypos)
ax.set_yticklabels(order)
ax.invert_yaxis()
ax.set_xlim(0, t20.hi.max() * 1.1)
ax.set_xlabel("US dollars raised per 1,000 asks, asking the top 20% (holdout; lines show 95% intervals)")
ax.set_title("Money raised by each way of choosing whom to ask", loc="left", fontsize=11)
tidy(ax, grid="x")
ax.tick_params(axis="y", colors=INK)
plt.tight_layout()
plt.savefig(os.path.join(OUT, "value_per_1000_asks.png"), dpi=150)
plt.show()

# %% [markdown]
# **Reading the table.**
#
# * The classifier that predicts only whether someone gives is **no better than random choice** on this file: its
#   interval against random spans zero at every list size. People who give often give little here, so ranking by
#   likelihood fills the list with small donors. Section 7 shows this is a property of this organisation, not a
#   law: on the second one, likelihood alone does beat random, and still trails the best money rule.
# * The best hand rule is "largest ever gift first". Our model beats it at every list size, and the interval for
#   the difference excludes zero each time. The gain over that rule is 8% to 10% when the top 10% to 20% are
#   asked. That is modest, and it shrinks to about 3% when half the file is asked.
# * Gradient boosting on the same 20 features is not better beyond noise, so we removed it from the product.
# * Boosting on all 470 columns is better, but it leans on data a shelter does not have. We report it as the
#   ceiling and do not use it.
#
# All of this is on donors of the same organisation the model was fitted on. Section 7 is the harder test.

# %% [markdown]
# ### Net of what an ask costs
#
# Asks are not free: a WhatsApp marketing message is charged per delivery, and every extra email costs some
# subscribers. The 1998 mailing cost USD 0.68 a piece. With a cost per ask, the decision is "ask if the expected gift
# is above the cost", which needs predictions at the right level and not just a ranking.
#
# To be fair to the hand rule we give it its best cut-off: the lowest "largest ever gift" worth mailing, chosen on
# the learning set. The model gets no tuning: it asks whenever its expected gift is above the cost.

# %%
COST = 0.68
e_h, rule_l, rule_h = S[OURS], Xl["max"].values, Xh["max"].values


def best_cut(score, gift, cost):
    """Lowest score worth asking: the threshold t that keeps the most money after costs when everyone with a
    score of t or more is asked. Returns infinity if no threshold makes money."""
    t = pd.DataFrame({"s": score, "net": gift - cost}).groupby("s").net.sum().sort_index(ascending=False).cumsum()
    return float(t.idxmax()) if t.max() > 0 else np.inf


rule_cut = best_cut(rule_l, yd, COST)
asked = {
    "Ask everyone": np.ones(n, bool),
    "Best hand rule with its best cut-off (largest gift >= $%.0f)" % rule_cut: rule_h >= rule_cut,
    "Two-part, 9 features: ask if expected gift > cost": S["Two-part, 9 features"] > COST,
    "Two-part, 20 features (ours): ask if expected gift > cost": e_h > COST,
    "Boosting, all 470 columns (not portable): ask if expected gift > cost": S["Boosting, all 470 columns (not portable)"] > COST,
}
net = lambda mask, i=slice(None): (hd[i] - COST)[mask[i]].sum()
k_everyone, k_rule, _, k_ours, k_ceiling = asked
rng_net = np.random.default_rng(41)
net_boot = pd.DataFrame([{k: net(m, i) for k, m in asked.items()} for i in (rng_net.integers(0, n, n) for _ in range(N_BOOT))])
net_table = pd.DataFrame({"net_dollars": {k: net(m) for k, m in asked.items()}, "lo": net_boot.quantile(0.025), "hi": net_boot.quantile(0.975),
                          "share_asked_pct": {k: 100 * m.mean() for k, m in asked.items()}}).loc[list(asked)]
print(net_table.round({"net_dollars": 0, "lo": 0, "hi": 0, "share_asked_pct": 1}).to_string())
net_gap = lambda a, b: (net(asked[a]) - net(asked[b]), *np.percentile(net_boot[a] - net_boot[b], [2.5, 97.5]))
net_gap_rule, net_gap_all, net_gap_ceiling = net_gap(k_ours, k_rule), net_gap(k_ours, k_everyone), net_gap(k_ours, k_ceiling)
print("\nours minus the hand rule with its best cut-off: $%.0f (95%% CI %.0f to %.0f), which is %.0f%% more" % (*net_gap_rule, 100 * net_gap_rule[0] / net(asked[k_rule])))
print("ours minus asking everyone: $%.0f (95%% CI %.0f to %.0f), which is %.0f%% more" % (*net_gap_all, 100 * net_gap_all[0] / net(asked[k_everyone])))
print("ours minus boosting on all 470 columns: $%.0f (95%% CI %.0f to %.0f)" % net_gap_ceiling)

# The 1998 competition scored its entries in exactly this way on exactly these donors: the sum of (gift - $0.68)
# over the donors an entry chose to mail. Figures as published by the organisers (KDnuggets News 98:n19,
# https://www.kdnuggets.com/news/98/n19.html).
CUP_1998 = dict(source="KDnuggets News 98:n19", entries=21, mail_everyone=10560, best_three=[14712, 14662, 13954])
print("\nKDD Cup 1998, same donors and same rule: mailing everyone $%s; the three best of %d entries $%s, $%s and $%s." % (
    f"{CUP_1998['mail_everyone']:,}", CUP_1998["entries"], *[f"{v:,}" for v in CUP_1998["best_three"]]))
print("This notebook: mailing everyone $%s; our 20-feature model $%s (95%% interval %s to %s)." % tuple(
    f"{v:,.0f}" for v in (net(asked[k_everyone]), net(asked[k_ours]), net_table.lo[k_ours], net_table.hi[k_ours])))

print("\nShare of all the money in the holdout that the top of each list brings in:")
capture = pd.DataFrame({m: {f"top {s:.0%}": 100 * per_1000(S[m], hd, s) * int(n * s) / 1000 / hd.sum() for s in (0.1, 0.2, 0.3, 0.5, 0.7)}
                        for m in (OURS, BEST_RULE, CLASSIFIER, "Random")}).T
print(capture.round(1).to_string())

# %% [markdown]
# **A check from outside.** The 1998 competition scored its 21 entries by exactly this sum over exactly these
# 96,367 donors, so the figures can be put side by side. Mailing everyone gives USD 10,560 in the organisers' table
# and here, which confirms that we score the same way. The three best entries kept USD 14,712, 14,662 and 13,954.
# Our model keeps USD 14,675.
#
# What this does and does not show. We did not take part, the answers have been public for years, and we have
# twenty-five years of hindsight. Our own interval runs from about USD 12,200 to 17,500, so the order among the top
# figures means nothing. It does show that a model of 42 numbers on 20 gift-log features is in the range of the
# best entries, which had all 481 fields to work with. It is a check on the size of our numbers.
#
# Boosting on all 470 columns keeps more than any 1998 entry did. Gradient boosting did not exist in 1998, and the
# interval for its lead over our model includes zero, so we read that row as a ceiling with noise in it.

# %% [markdown]
# ### When does choosing matter at all?
#
# If an ask costs nothing and a group can reach everyone, it should ask everyone: no ranking adds money. Choosing
# matters when asks are limited (a volunteer's evening, a sending limit, donor fatigue) or when each one costs
# money. The table shows expected net money per 1,000 donors on file for different costs per ask, written as a
# share of the typical gift, and different response levels. The 1998 mailing cost 5.8% of the typical gift. A paid
# message at an assumed RM 0.35 against a typical gift of RM 25 to RM 35 costs 1.0% to 1.4%.
#
# Lower response levels are simulated by thinning the holdout gifts; the hand rule's cut-off is learned again on
# the learning set each time, and the model is told the response level, as the app is.

# %%
typical = float(Xl["avg"].median())
sens = []
for cost_share in (0.0, 0.01, 0.02, 0.058):
    cost = cost_share * typical
    for level in (1, 0.4, 0.2, 0.1):
        g_l, g_h = yd * level, hd * level   # expected money per ask when only this share of today's givers give
        masks = {"ask_everyone": np.ones(n, bool), "rule_with_cut_off": rule_h >= best_cut(rule_l, g_l, cost), "model": level * e_h > cost}
        row = {"cost_per_ask": "%.1f%% of a typical gift" % (100 * cost_share), "response": "%.1f%%" % (100 * hb.mean() * level)}
        row.update({k: (g_h - cost)[m].sum() / n * 1000 for k, m in masks.items()})
        row["model_asks"] = "%.0f%%" % (100 * masks["model"].mean())
        sens.append(row)
sens = pd.DataFrame(sens)
print(sens.round(0).to_string(index=False))

# %% [markdown]
# **What this shows.** With free asks the three columns are equal: everyone is asked. A cheap message (1% to 2% of
# a typical gift) is worth sending to everyone as long as about 5 in 100 answer; choosing starts to matter when
# fewer than about 2 in 100 do. As asks get dearer or answers rarer, asking everyone turns into a loss, while the
# model and the hand rule with a learned cut-off both stay out of it. Where there is money to keep, the model
# keeps somewhat more than the rule. The comparison is generous to the rule: its cut-off was learned from 95,412
# past outcomes, which a rescue group does not have.
#
# A model is not what makes this product worth using. Not asking the wrong people is, and a careful hand rule
# gets much of that.

# %% [markdown]
# ## 5. Calibration and discrimination

# %%
p_hat, e_hat = model.chance(Xh), model.expected(Xh)
print("P(gives): AUC %.3f | Brier %.5f (always predicting the base rate: %.5f)" % (
    roc_auc_score(hb, p_hat), brier_score_loss(hb, p_hat), brier_score_loss(hb, np.full(n, yb.mean()))))
dec = pd.qcut(e_hat, 10, labels=False, duplicates="drop")
cal = pd.DataFrame({"decile": dec, "predicted_gift": e_hat, "actual_gift": hd, "predicted_rate": p_hat, "actual_rate": hb}).groupby("decile").mean()
print(cal.round(3).to_string())
fig, ax = plt.subplots(figsize=(4.8, 4.6))
lim = [0, float(max(cal.predicted_gift.max(), cal.actual_gift.max())) * 1.08]
ax.plot(lim, lim, linestyle=(0, (6, 4)), linewidth=1.5, color=MUTED)
ax.annotate("predicted = actual", (0.2, 0.2), xytext=(10, -12), textcoords="offset points", color=MUTED, fontsize=9, ha="left", va="top")
ax.plot(cal.predicted_gift, cal.actual_gift, "o-", color=ACCENT, linewidth=2, markersize=7, markeredgecolor="white", markeredgewidth=1.5)
ax.set_xlim(lim)
ax.set_ylim(lim)
ax.set_xlabel("predicted dollars per ask")
ax.set_ylabel("actual dollars per ask")
ax.set_title("Predicted and actual money per ask, by tenth of the holdout", loc="left", fontsize=10)
tidy(ax, grid="both")
plt.tight_layout()
plt.savefig(os.path.join(OUT, "calibration.png"), dpi=150)
plt.show()

# %% [markdown]
# The AUC is low. Nobody can tell well who will answer one letter. The predictions are still usable for the
# decision because expected dollars are calibrated across deciles. That calibration holds for this organisation;
# section 8 shows the level is the part that carries over least.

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
    t["actual_95"] = 1.96 * se
    t["gap"] = t.predicted - t.actual
    t["pred_over_actual"] = t.predicted / t.actual
    t["gap_outside_interval"] = t.gap.abs() > t.actual_95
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
# **What this shows.** Of fourteen groups, one has a gap larger than its sampling error, and only just: donors
# silent for more than 20 months gave 8% more than predicted. Among fourteen comparisons one such gap is what
# chance alone would produce. The two largest gaps in percent are among donors whose last gift was over USD 25 and
# donors who gave within the last 12 months. The model is 11% to 13% low there, inside intervals that are wide
# because those groups are small and their gifts large.
#
# So this table does not show the model to be wrong in any group. It shows where the data are too thin to tell,
# and that is where a mistake would cost most: among the largest donors. The app therefore shows a warning for
# donors whose last gift is under 4 or over 27 months ago, which is outside anything in this file. It counts a
# gift above USD 100, the 99.5th percentile of the largest gift in this file, as USD 100. And it never asks someone who
# gave in the last 90 days, which is a rule and not a model result.

# %% [markdown]
# ### A part of the country the model never saw
#
# A first, mild test of carrying the model somewhere new. We pool both KDD sets, leave out one US census region,
# fit on the rest, and score the region left out against the best hand rule (top 20%).

# %%
REGIONS = {"Northeast": "CT ME MA NH RI VT NJ NY PA", "Midwest": "IL IN MI OH WI IA KS MN MO NE ND SD",
           "South": "DE FL GA MD NC SC VA DC WV AL KY MS TN AR LA OK TX", "West": "AZ CO ID MT NV NM UT WY AK CA HI OR WA"}
state_region = {s: r for r, states in REGIONS.items() for s in states.split()}
all_X = pd.concat([Xl, Xh], ignore_index=True)
all_b, all_d = np.concatenate([yb, hb]), np.concatenate([yd, hd])
region = pd.concat([learn.STATE, hold.STATE], ignore_index=True).str.strip().map(state_region).fillna("Other").values
rng_reg = np.random.default_rng(43)
region_rows = []
for r in REGIONS:
    out = region == r
    if out.sum() < 5000:
        print("%s: only %d donors in the file, skipped" % (r, out.sum()))
        continue
    s_model = TwoPart(FEATURES).fit(all_X[~out], all_b[~out], all_d[~out]).expected(all_X[out])
    s_rule, g = all_X["max"].values[out], all_d[out]
    gap = [per_1000(s_model[i], g[i], 0.2) - per_1000(s_rule[i], g[i], 0.2) for i in (rng_reg.integers(0, out.sum(), out.sum()) for _ in range(N_BOOT))]
    region_rows.append(dict(region_left_out=r, donors=int(out.sum()), model=per_1000(s_model, g, 0.2), best_rule=per_1000(s_rule, g, 0.2),
                            model_minus_rule=per_1000(s_model, g, 0.2) - per_1000(s_rule, g, 0.2), lo=np.percentile(gap, 2.5), hi=np.percentile(gap, 97.5)))
region_table = pd.DataFrame(region_rows)
print(region_table.round(0).to_string(index=False))

# %% [markdown]
# Inside one organisation the advantage over the hand rule holds in each region the model did not see. A different
# organisation is a much bigger step, and the next section takes it.

# %% [markdown]
# ## 7. A second organisation
#
# Everything above is one organisation, one mailing. The Karlan-List file is a different charity (civil
# liberties, not veterans), a different year (2005) and a different donor base (gifts about three times larger,
# response less than half). Nothing above has touched it.
#
# The file has only four history fields: months since the last gift, years since the first gift, number of past
# gifts and the largest past gift. So we cannot run the shipped 20-feature model on it. We fit the same two-part
# model on the KDD learning set using the **7 features both files have**, rescale the money so the two files'
# typical largest gift line up (the app does the same with a group's typical gift), and score the Karlan-List
# donors. Two thirds of them were offered a matching grant; that was assigned at random, so it does not favour
# any ranking, and we use everyone.

# %%
SHARED = ["recency_m", "tenure_m", "n_gifts", "max", "gifts_per_year", "gap_m", "recency_vs_gap"]


def shared_frame(recency, tenure, n_gifts, largest):
    x = pd.DataFrame({"recency_m": recency, "tenure_m": np.maximum(tenure, recency), "n_gifts": np.maximum(n_gifts, 1), "max": largest})
    x["gifts_per_year"] = x.n_gifts / (np.maximum(x.tenure_m, 1) / 12)
    x["gap_m"] = (x.tenure_m - x.recency_m) / np.maximum(x.n_gifts - 1, 1)
    x["recency_vs_gap"] = x.recency_m / np.maximum(x.gap_m, 1)
    return x.astype(float)


k2 = kl.dropna(subset=["mrm2", "years"]).reset_index(drop=True)
amt2, gave2, largest2 = k2.amount.values.astype(float), k2.gave.values.astype(int), k2.hpa.values.astype(float)
money_scale = float(Xl["max"].median() / np.median(largest2))
Xk = shared_frame(k2.mrm2.values, k2.years.values * 12, k2.freq.values, largest2 * money_scale)   # on the KDD money scale
Xk_own = shared_frame(k2.mrm2.values, k2.years.values * 12, k2.freq.values, largest2)            # in its own dollars
shared_model = TwoPart(SHARED).fit(Xl, yb, yd)
print("7-feature model on the KDD holdout, top 20%%: $%.0f per 1,000 asks (20-feature model $%.0f, best hand rule $%.0f)" % (
    per_1000(shared_model.expected(Xh), hd, 0.2), per_1000(S[OURS], hd, 0.2), per_1000(S[BEST_RULE], hd, 0.2)))
print("Karlan-List: %d donors, response %.2f%%, mean gift among givers $%.0f, money scale %.3f" % (len(k2), 100 * gave2.mean(), amt2[gave2 == 1].mean(), money_scale))

# For reference: the same model fitted on this organisation's own donors (5-fold, out-of-fold predictions).
own_e, own_p = np.zeros(len(k2)), np.zeros(len(k2))
for a, b in KFold(5, shuffle=True, random_state=1).split(Xk_own):
    m = TwoPart(SHARED).fit(Xk_own.iloc[a], gave2[a], amt2[a])
    own_e[b], own_p[b] = m.expected(Xk_own.iloc[b]), m.chance(Xk_own.iloc[b])

K_MODEL, K_RULE = "Two-part model, fitted on KDD (the transfer test)", "Rule: largest ever gift first"
recent2 = -k2.mrm2.values.astype(float)
fifths = lambda v: pd.qcut(pd.Series(v).rank(method="first"), 5, labels=False).values.astype(float)
SK = {
    "Random": np.zeros(len(k2)),
    "Rule: most recent donors first": recent2,
    "Rule: RFM score (recency, number of gifts, largest gift)": fifths(recent2) + fifths(k2.freq.values) + fifths(largest2),
    "Rule: recency and largest gift, positions averaged": (rankdata(recent2) + rankdata(largest2)) / (2 * len(k2)),
    "Rule: largest ever gift first, the more recent first among equals": rankdata(largest2, method="dense") * 1000.0 + rankdata(recent2) / len(k2) * 999,
    K_RULE: largest2,
    "Classifier only, fitted on KDD": shared_model.chance(Xk),
    K_MODEL: shared_model.expected(Xk),
    "Classifier only, fitted on this organisation (5-fold)": own_p,
    "Two-part model, fitted on this organisation (5-fold)": own_e,
}
rng_k = np.random.default_rng(44)
k_draws = [rng_k.integers(0, len(k2), len(k2)) for _ in range(N_BOOT)]
print("\nKarlan-List donors: dollars per 1,000 asks")
print(pd.DataFrame({f"top {s:.0%}": {m: per_1000(sc, amt2, s) for m, sc in SK.items()} for s in SHARES}).round(0).to_string())
transfer = {}
print("\nKDD-fitted model minus the hand rule, with 95% intervals:")
for s in SHARES:
    gap = [per_1000(SK[K_MODEL][i], amt2[i], s) - per_1000(SK[K_RULE][i], amt2[i], s) for i in k_draws]
    transfer[s] = (per_1000(SK[K_MODEL], amt2, s) - per_1000(SK[K_RULE], amt2, s), *np.percentile(gap, [2.5, 97.5]))
    print("  top %2.0f%%: %+6.0f (95%% CI %+.0f to %+.0f)" % (100 * s, *transfer[s]))

# %% [markdown]
# **The model does not carry over at the top of the list.** It is far better than random on donors it has never
# seen, from a charity it has never seen. But when only the top 10% or 20% are asked, the one-line rule "largest
# ever gift first" raises clearly more. The model only pulls ahead when half the file is asked. Fitting the same
# model on this organisation's own donors closes most of the gap, so the form of the model is not the problem. The
# coefficients are.
#
# Is "largest ever gift first" the right rule to beat here? We tried three more hand rules that bring in how
# recently the donor gave. At the top 10% and 20% none comes near it, except the version that only uses recency
# to order donors with the same largest gift, which is the same rule within noise. When half the file is asked,
# the rules that weigh recency do better than it and about as well as the model. A fundraiser asks the top of
# the list, so "largest ever gift first" stays the rule to beat.
#
# Why: the two donor bases behave differently along the one dimension that matters most.

# %%
def by_largest_gift(X, gave, gift):
    q = pd.qcut(X["max"].rank(method="first"), 5, labels=["smallest fifth", "2", "3", "4", "largest fifth"])
    t = pd.DataFrame({"q": q, "largest": X["max"].values, "gave": gave, "gift": gift})
    out = t.groupby("q", observed=True).agg(median_largest_gift=("largest", "median"), response_pct=("gave", lambda v: 100 * v.mean()), dollars_per_ask=("gift", "mean"))
    out["gift_if_gave"] = t[t.gave == 1].groupby("q", observed=True).gift.mean()
    return out.round(2)


print("KDD holdout, by size of the largest past gift")
print(by_largest_gift(Xh, hb, hd).to_string())
print("\nKarlan-List, by size of the largest past gift")
print(by_largest_gift(Xk_own, gave2, amt2).to_string())

rev_model = TwoPart(SHARED).fit(Xk_own, gave2, amt2)
Xh_rev = Xh[SHARED].copy()
Xh_rev["max"] = Xh_rev["max"] / money_scale
rev = rev_model.expected(Xh_rev)
rev_gap = [per_1000(rev[i], hd[i], 0.2) - per_1000(S[BEST_RULE][i], hd[i], 0.2) for i in draws]
print("\nThe other way round: a model fitted on Karlan-List, scored on the KDD holdout (top 20%%): $%.0f against $%.0f for the hand rule (difference 95%% CI %+.0f to %+.0f)" % (
    per_1000(rev, hd, 0.2), per_1000(S[BEST_RULE], hd, 0.2), *np.percentile(rev_gap, [2.5, 97.5])))

# %% [markdown]
# In the KDD file, the larger a donor's past gifts, the **less** often they answer, all the way up, so a model
# learns to mark large donors down. In the Karlan-List file the same decline runs through the first four fifths
# and then breaks: the fifth with the largest past gifts answers **most** often and gives by far the most. Most of
# that organisation's money is there. A model fitted on the first pattern discounts exactly the donors the second
# organisation should ask first. The same happens the other way round: a model fitted on the Karlan-List donors
# is no better than the hand rule on the KDD holdout.
#
# We cannot know in advance which pattern a Malaysian rescue group's donors follow. So the product should not bet
# on either.
#
# ### A ranking that does not bet on one organisation
#
# The hand rule and the model fail in different places. We rank by both together: each donor's position in the
# file under the model and under the hand rule, as a share from 0 to 1, averaged with weight `w` on the model.
#
# The weight is chosen on development data only: the out-of-fold predictions on the KDD learning set, and a random
# half of the Karlan-List donors. For each weight we take the gain over the hand rule, averaged over the four list
# sizes, and keep the weight whose **worse** development set is best. The test is the KDD holdout and the other
# half of Karlan-List. On KDD the blend uses the shipped 20-feature model; on Karlan-List the 7-feature one.
#
# One caveat, stated plainly: we thought of blending, and of using ranks, after looking at all of the Karlan-List
# file and at the KDD holdout. The weight was then set on the development data, but by a person who had already
# seen how the model fared on every donor in both files. The test below is therefore not a blind test. It is
# weaker than a test on a third organisation would be, and we do not have one.

# %%
def share_rank(score):
    """Position in the file as a share: the smallest score gets 1/n, the largest 1; ties share their average."""
    return rankdata(score, method="average") / len(score)


def blend(model_score, rule_score, w):
    """The app's default ranking. Mirrors blendScores() in site/js/core/model.js."""
    return w * share_rank(model_score) + (1 - w) * share_rank(rule_score)


WEIGHTS = (0.0, 0.25, 0.5, 0.75, 1.0)
half_a = np.random.default_rng(47).random(len(k2)) < 0.5
dev = {"KDD learning set (out-of-fold)": (cross_fitted, rule_l, yd),
       "Karlan-List, half A": (SK[K_MODEL][half_a], largest2[half_a], amt2[half_a])}
tests = {"KDD holdout": (S[OURS], rule_h, hd),
         "Karlan-List, half B": (SK[K_MODEL][~half_a], largest2[~half_a], amt2[~half_a])}


def gain_over_rule(model_score, rule_score, gift, w):
    return np.mean([per_1000(blend(model_score, rule_score, w), gift, s) / per_1000(rule_score, gift, s) - 1 for s in SHARES])


dev_table = pd.DataFrame({name: [100 * gain_over_rule(*d, w) for w in WEIGHTS] for name, d in dev.items()},
                         index=["weight on the model %.2f" % w for w in WEIGHTS])
dev_table["worse of the two"] = dev_table.min(axis=1)
print("Development data: gain over the hand rule in %, averaged over the four list sizes")
print(dev_table.round(1).to_string())
BLEND_W = float(WEIGHTS[int(np.argmax(dev_table["worse of the two"].values))])
print("\nchosen weight on the model:", BLEND_W)

N_BLEND = 100 if FAST else 2000   # more draws than elsewhere: the reading below depends on where each interval ends


def against_rule(name, model_score, rule_score, gift, weight, seed):
    """The hand rule, the model alone and the two together on one set of donors: dollars per 1,000 asks, and the
    difference to the hand rule with 95% and 99% bootstrap intervals."""
    scores = {"rule": rule_score, "model": model_score, "blend": blend(model_score, rule_score, weight)}
    r = np.random.default_rng(seed)
    idx = [r.integers(0, len(gift), len(gift)) for _ in range(N_BLEND)]
    out = []
    for s in SHARES:
        value = {k: per_1000(v, gift, s) for k, v in scores.items()}
        boot = {k: np.array([per_1000(v[i], gift[i], s) for i in idx]) for k, v in scores.items()}
        row = dict(test=name, donors=len(gift), asked=f"top {s:.0%}", share=s, **value)
        for k in ("model", "blend"):
            row[k + "_minus_rule"] = value[k] - value["rule"]
            row[k + "_lo"], row[k + "_hi"] = np.percentile(boot[k] - boot["rule"], [2.5, 97.5])
            row[k + "_lo99"], row[k + "_hi99"] = np.percentile(boot[k] - boot["rule"], [0.5, 99.5])
            row[k + "_verdict"] = verdict(row[k + "_lo"], row[k + "_hi"], row[k + "_lo99"], row[k + "_hi99"])
        out.append(row)
    return out


def verdict(lo, hi, lo99, hi99):
    """Ahead or behind when the 95% interval excludes zero; "only just" when the 99% interval does not."""
    if lo > 0:
        return "ahead" if lo99 > 0 else "ahead, only just"
    if hi < 0:
        return "behind" if hi99 < 0 else "behind, only just"
    return "no clear difference"


def show(table):
    cols = ["test", "asked", "rule", "model", "blend"]
    t = table[cols].round(0).copy()
    for k in ("model", "blend"):
        t[k + " minus rule"] = ["%+.0f (%+.0f to %+.0f): %s" % v for v in zip(table[k + "_minus_rule"], table[k + "_lo"], table[k + "_hi"], table[k + "_verdict"])]
    print(t.to_string(index=False))


blend_table = pd.DataFrame(sum((against_rule(name, ms, rs, g, BLEND_W, 48 + j) for j, (name, (ms, rs, g)) in enumerate(tests.items())), []))
print("\nTest data: dollars per 1,000 asks, and the difference to the hand rule (95%% interval in brackets, %d draws)" % N_BLEND)
show(blend_table)
print("\nThe two together against the hand rule, over the %d comparisons:" % len(blend_table), blend_table.blend_verdict.value_counts().to_dict())
print("The model alone against the hand rule:", blend_table.model_verdict.value_counts().to_dict())

# %%
fig, axes = plt.subplots(1, 2, figsize=(10, 4.2))
for ax, (name, t) in zip(axes, blend_table.groupby("test", sort=False)):
    x = np.arange(len(t))
    ax.axhline(0, color=MUTED, linewidth=1.5, linestyle=(0, (6, 4)))
    for key, label, colour, dx in (("model", "Model alone", ORANGE, -0.12), ("blend", "Model and hand rule together (what the app uses)", BLUE, 0.12)):
        d = t[key + "_minus_rule"].values
        ax.errorbar(x + dx, d, yerr=[d - t[key + "_lo"].values, t[key + "_hi"].values - d], fmt="o", color=colour, ecolor=colour,
                    elinewidth=2, markersize=8, markeredgecolor="white", markeredgewidth=1.5, label=label)
    ax.set_xticks(x)
    ax.set_xticklabels(t.asked)
    ax.set_xlim(-0.5, len(t) - 0.5)
    ax.set_title(name + (": the organisation the model was fitted on" if name.startswith("KDD") else ": a second organisation"), loc="left", fontsize=10)
    ax.set_xlabel("share of the file that is asked")
    tidy(ax)
    ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: "hand rule = 0" if v == 0 else f"{v:+,.0f}"))
axes[0].set_ylabel("dollars per 1,000 asks, compared with the hand rule")
handles, labels = axes[0].get_legend_handles_labels()
fig.legend(handles, labels, loc="upper center", ncol=2, frameon=False, fontsize=9, labelcolor=INK)
plt.tight_layout(rect=(0, 0, 1, 0.93))
plt.savefig(os.path.join(OUT, "second_organisation.png"), dpi=150)
plt.show()

# %% [markdown]
# **Reading the test.** "Ahead" and "behind" mean that the 95% interval for the difference to the hand rule
# excludes zero. "Only just" means that the 99% interval does not.
#
# * On the organisation the model was fitted on, the model alone is best. The blend gives up about a third of
#   that gain and stays ahead of the hand rule at every list size: clearly at 20% and 30%, only just at 10% and
#   50%.
# * On the second organisation the model alone is behind the hand rule at the top 10% and 20%. The blend is not:
#   there is no clear difference at those sizes, and it is ahead at 30% and 50%.
# * So in the eight comparisons the blend is ahead in four, ahead only just in two, and no different in two. It
#   is behind in none. The model alone is behind in two.
#
# The app's default ranking is therefore the blend. It keeps the model's estimates for the amounts it shows and
# for deciding who is not worth a paid message, and it offers the plain hand rule as a switch. What we give up is
# about 3% on a file that happens to resemble the KDD donors. What we avoid is what the model alone did at the top
# of the second organisation's list.

# %% [markdown]
# ### Two more looks at the second organisation
#
# Neither of these is a clean test, and we report them because a reader would ask.
#
# **The whole file.** Half of it helped to set the weight, so for the blend this is not a test. For the model
# alone it is: no part of the Karlan-List file was used to fit it.
#
# **Donors like the ones the model was fitted on.** Almost every KDD donor last gave 4 to 27 months before the
# mailing, and the app marks donors outside that window as untested. So we cut the Karlan-List file the same way.
# We made this cut after a review of our results asked for it, and it is one of many cuts one could make. (The
# review was a second session of the AI assistant we work with, set up by us and given only the write-up, the
# video, the demo and this notebook. It was not an independent reviewer.)

# %%
months_since = k2.mrm2.values.astype(float)
in_window = (months_since >= 4) & (months_since <= 27)
looks = {"Karlan-List, whole file": np.ones(len(k2), bool),
         "Karlan-List, last gift 4 to 27 months before the letter": in_window,
         "Karlan-List, last gift over 27 months before": months_since > 27,
         "Karlan-List, last gift under 4 months before": months_since < 4}
other_looks = pd.DataFrame(sum((against_rule(name, SK[K_MODEL][m], largest2[m], amt2[m], BLEND_W, 60 + j) for j, (name, m) in enumerate(looks.items())), []))
print("Karlan-List donors by months since the last gift: under 4: %d, 4 to 27: %d, over 27: %d" % ((months_since < 4).sum(), in_window.sum(), (months_since > 27).sum()))
print("Response and dollars per ask in those three groups:", [(round(100 * gave2[m].mean(), 2), round(float(amt2[m].mean()), 2)) for m in (months_since < 4, in_window, months_since > 27)])
print()
show(other_looks)
whole = other_looks[other_looks.test == "Karlan-List, whole file"].set_index("share")
print("\nWhole file, the model alone against the hand rule: %s" % ", ".join("top %.0f%%: %+.0f%%" % (100 * sh, 100 * r.model_minus_rule / r.rule) for sh, r in whole.iterrows()))

# %% [markdown]
# **Reading these.**
#
# * *Whole file.* The model alone raised 37% less than the hand rule when the top 10% were asked and 17% less at
#   the top 20%. On the test half alone the same figures are 40% and 20%. The blend shows no clear difference to
#   the rule at those two sizes and is ahead at 30% and 50%, as on the test half.
# * *Donors 4 to 27 months after their last gift.* Here the blend does less well. At the top 20% it is behind the
#   hand rule, only just: USD 155 less per 1,000 asks, interval USD 316 to 7 less, about 5%. At the top 10% there is
#   no clear difference, and it is ahead at 30% and 50%. The model alone is behind at 10%, 20% and 30%.
# * *The other two groups.* Among donors who gave under 4 months before the letter, or over 27 months before,
#   almost nothing is clear either way. The app does not ask people who gave in the last 90 days at all.
#
# What we take from this. Inside each of these groups the blend has no edge over the hand rule at the top of the
# list. Its gain shows over whole files and at the larger list sizes. So the claim we can support is narrow: over
# both whole files the blend was never behind the best hand rule, and it avoided the model's large loss. It is
# not a promise for every cut of every file. The hand rule stays one click away in the app, and section 8 is
# about how a group could tell which of the two serves it better.

# %% [markdown]
# ### The donors the app would actually ask
#
# The app does not rank a whole file. It first sets aside everyone who gave in the last 90 days and everyone whose
# last gift is more than 36 months old, and ranks the rest. The comparison on the test half above ranks everyone.
# A re-test of our published results, which the project's owner passed on to us on 24 December 2026, asked what
# that comparison looks like on the donors the app would ask. We had not planned this cut. It is one more look
# made after the results were known, like the two above, and it is reported whatever it shows.
#
# The same thing can be done in two orders. *Ranked, then cut*: positions are worked out over the whole test
# half and the people outside the window are dropped afterwards. *Cut, then ranked*: the people outside the
# window are dropped first and positions are worked out among the rest, which is what the app does. The file
# gives whole months since the last gift, so "90 days" is read once as 3 months and once as 4.

# %%
test_b = ~half_a
model_b, rule_b, gift_b, months_b = SK[K_MODEL][test_b], largest2[test_b], amt2[test_b], months_since[test_b]
blend_b = blend(model_b, rule_b, BLEND_W)                     # positions over the whole test half


def paired(score, base, gift, share, seed):
    """Two rankings on the same donors: dollars per 1,000 asks under each, the difference, and the 95% interval of
    the difference when donors are resampled (both rankings always see the same resampled donors)."""
    r = np.random.default_rng(seed)
    gaps = np.empty(N_BLEND)
    for j in range(N_BLEND):
        i = r.integers(0, len(gift), len(gift))
        gaps[j] = per_1000(score[i], gift[i], share) - per_1000(base[i], gift[i], share)
    a, b = per_1000(score, gift, share), per_1000(base, gift, share)
    return a, b, a - b, *np.percentile(gaps, [2.5, 97.5])


published_b = blend_table[(blend_table.test == "Karlan-List, half B") & (blend_table.share == 0.2)].iloc[0]
window_rows = [dict(donors="everyone in the test half (the comparison above)", order="ranked over the whole half", n=int(test_b.sum()),
                    asked=int(test_b.sum() * 0.2), rule=published_b.rule, blend=published_b.blend, diff=published_b.blend_minus_rule, lo=published_b.blend_lo, hi=published_b.blend_hi)]
for j, (name, first_month) in enumerate((("last gift 3 to 36 months before the letter (the app's window)", 3), ("last gift 4 to 36 months before the letter", 4))):
    inside = (months_b >= first_month) & (months_b <= 36)
    for k, (order, score) in enumerate((("ranked over the whole half, then cut", blend_b[inside]),
                                        ("cut, then ranked (what the app does)", blend(model_b[inside], rule_b[inside], BLEND_W)))):
        a, b, d, lo, hi = paired(score, rule_b[inside], gift_b[inside], 0.2, 80 + 2 * j + k)
        window_rows.append(dict(donors=name, order=order, n=int(inside.sum()), asked=int(inside.sum() * 0.2), rule=b, blend=a, diff=d, lo=lo, hi=hi))
window_table = pd.DataFrame(window_rows)
print("Karlan-List test half, top 20%% asked: dollars per 1,000 asks, and the blend minus the hand rule (95%% interval, %d draws)" % N_BLEND)
for r in window_table.itertuples():
    print("  %-62s %-38s %6d donors, %5d asked: rule %5.0f, blend %5.0f, difference %+4.0f (%+.0f to %+.0f)" % (r.donors, r.order, r.n, r.asked, r.rule, r.blend, r.diff, r.lo, r.hi))
print("donors of the test half outside 3 to 36 months: %d who gave under 3 months before, %d over 36 months before" % ((months_b < 3).sum(), (months_b > 36).sum()))
# Where the difference over the whole half comes from: how much of each list lies outside the window, and what those places bring.
places_b, outside_b = int(test_b.sum() * 0.2), (months_b < 3) | (months_b > 36)
for label, score in (("hand rule", rule_b), ("blend", blend_b)):
    w = top_weights(score, places_b)
    print("whole half, %-9s: %4.0f of its %d places go to donors outside the window; they bring $%.0f of the $%.0f per 1,000 asks, the donors inside the window $%.0f" % (
        label, (w * outside_b).sum(), places_b, 1000 * (w * outside_b * gift_b).sum() / places_b, 1000 * (w * gift_b).sum() / places_b, 1000 * (w * ~outside_b * gift_b).sum() / places_b))

# %% [markdown]
# **Reading this.** On the donors the app would ask, the difference changes sign. Over the whole test half the
# blend raised USD 85 more per 1,000 asks than the hand rule. Among the 19,753 donors whose last gift was 3 to 36
# months old it raised USD 62 less (interval USD -217 to +93 with the cut made first, as the app does), and with the
# window read as 4 to 36 months, USD 35 less (USD -176 to +117). Every one of these intervals includes zero, and so
# does the one for the whole half. Which of the two steps comes first makes almost no difference.
#
# Where did the lead over the whole half come from? The last two lines printed above answer it. Of the 5,035
# places, the hand rule gave 1,151 to donors outside the window and the blend 1,248. Those places contributed USD 611
# of the hand rule's USD 2,727 per 1,000 asks and USD 735 of the blend's USD 2,812: USD 124 more for the blend. The places
# inside the window contributed USD 2,116 under the hand rule and USD 2,077 under the blend: USD 39 less. So the whole of
# the USD 85 came from people the app would never write to, those who had given in the last three months and those
# silent for more than three years.
#
# So, for the second organisation: at the top 20%, on the donors the app would actually ask, **we cannot say that
# the default order is better than the hand rule, and we cannot say that it is worse.** What the whole file did
# show still stands: the default order avoided the model's large loss there. The lead on the first organisation
# is not touched by this cut, because every donor in that file last gave 4 to 27 months before the mailing and
# so lies inside the window.

# %% [markdown]
# ### Every list size, not only the four we chose
#
# The eight comparisons above use four list sizes that were fixed in the first version of this notebook. A reader
# may fairly ask what happens between and beyond them. This cell draws the whole curve: every list size from 2% to
# 100% of the file in steps of 2%, on the same two test sets, with the weight unchanged.
#
# Two cautions. We added this last, at the project owner's request, after everything above had been seen, so it
# is one more look and not a new test. And the bands are 95% intervals for each list size taken alone. With 49 sizes on one
# chart, a band that only just clears zero somewhere is weak evidence.

# %%
def value_at_sizes(score, gift, ks):
    """Dollars per 1,000 asks for every list size in `ks` at once. The same sum as per_1000(): people tied at the
    cut-off share the places that are left."""
    neg = -np.asarray(score, float)
    order = np.argsort(neg, kind="stable")
    neg, total = neg[order], np.concatenate([[0.0], np.cumsum(np.asarray(gift, float)[order])])
    cut = neg[ks - 1]
    a, b = np.searchsorted(neg, cut, "left"), np.searchsorted(neg, cut, "right")
    return (total[a] + (ks - a) * (total[b] - total[a]) / (b - a)) / ks * 1000


ALL_SIZES = np.round(np.arange(0.02, 1.001, 0.02), 2)
N_CURVE = 100 if FAST else 1000


def whole_curve(name, model_score, rule_score, gift, weight, seed):
    """The hand rule, the model alone and the two together at every list size, with a 95% bootstrap band for the
    difference to the hand rule."""
    scores = {"rule": rule_score, "model": model_score, "blend": blend(model_score, rule_score, weight)}
    ks = np.maximum((len(gift) * ALL_SIZES).astype(int), 1)
    for share in SHARES:  # the fast sum has to agree with the one used everywhere else
        k = np.array([max(int(len(gift) * share), 1)])
        assert all(abs(value_at_sizes(v, gift, k)[0] - per_1000(v, gift, share)) < 1e-6 for v in scores.values())
    value = {k: value_at_sizes(v, gift, ks) for k, v in scores.items()}
    r = np.random.default_rng(seed)
    boot = {k: np.empty((N_CURVE, len(ks))) for k in scores}
    for j in range(N_CURVE):
        i = r.integers(0, len(gift), len(gift))
        for k, v in scores.items():
            boot[k][j] = value_at_sizes(v[i], gift[i], ks)
    out = pd.DataFrame(dict(test=name, share=ALL_SIZES, random=1000 * float(np.mean(gift)), **value))
    for k in ("model", "blend"):
        d = boot[k] - boot["rule"]
        out[k + "_minus_rule"] = value[k] - value["rule"]
        out[k + "_lo"], out[k + "_hi"] = np.percentile(d, 2.5, axis=0), np.percentile(d, 97.5, axis=0)
    return out


def stretches(shares, flag):
    """The list sizes at which `flag` holds, as text: "6% to 14%, 30%"."""
    out, start, last = [], None, None
    for share, f in zip(shares, flag):
        if f and start is None:
            start = share
        if not f and start is not None:
            out.append((start, last))
            start = None
        last = share
    if start is not None:
        out.append((start, last))
    return ", ".join("%.0f%%" % (100 * a) if a == b else "%.0f%% to %.0f%%" % (100 * a, 100 * b) for a, b in out) or "nowhere"


curves = pd.concat([whole_curve(name, ms, rs, g, BLEND_W, 70 + j) for j, (name, (ms, rs, g)) in enumerate(tests.items())], ignore_index=True)
print("Dollars per 1,000 asks at three list sizes, and the difference to the hand rule (95%% interval, %d draws)" % N_CURVE)
three = curves[curves.share.isin([0.1, 0.2, 0.4])]
t = three[["test", "random", "rule", "model", "blend"]].round(0).copy()
t.insert(1, "asked", ["top %.0f%%" % (100 * v) for v in three.share])
for k in ("model", "blend"):
    t[k + " minus rule"] = ["%+.0f (%+.0f to %+.0f)" % v for v in zip(three[k + "_minus_rule"], three[k + "_lo"], three[k + "_hi"])]
print(t.to_string(index=False))
print("\nList sizes, in steps of 2%, at which the 95% interval for the difference to the hand rule excludes zero:")
where = {}
for name, c in curves.groupby("test", sort=False):
    inside = c[c.share < 1]  # at 100% every order asks everyone, so the difference is zero by construction
    print(" ", name)
    for k, label in (("blend", "model and hand rule together"), ("model", "model alone")):
        where[(name, k)] = dict(ahead=stretches(inside.share, inside[k + "_lo"] > 0), behind=stretches(inside.share, inside[k + "_hi"] < 0),
                                ahead_n=int((inside[k + "_lo"] > 0).sum()), behind_n=int((inside[k + "_hi"] < 0).sum()), sizes=len(inside))
        print("    %s: ahead at %s (%d of %d sizes); behind at %s (%d of %d)" % (label, where[(name, k)]["ahead"], where[(name, k)]["ahead_n"], len(inside),
                                                                             where[(name, k)]["behind"], where[(name, k)]["behind_n"], len(inside)))
    low = inside.loc[inside.blend_minus_rule.idxmin()]
    print("    lowest point of the two together: %+.0f at the top %.0f%% (interval %+.0f to %+.0f)" % (low.blend_minus_rule, 100 * low.share, low.blend_lo, low.blend_hi))

# %%
fig, axes = plt.subplots(1, 2, figsize=(10, 4.4))
for ax, (name, c) in zip(axes, curves.groupby("test", sort=False)):
    x = 100 * c.share.values
    ax.axhline(0, color=MUTED, linewidth=1.5, linestyle=(0, (6, 4)))
    for key, label, colour in (("model", "Model alone", ORANGE), ("blend", "Model and hand rule together (what the app uses)", BLUE)):
        ax.fill_between(x, c[key + "_lo"].values, c[key + "_hi"].values, color=colour, alpha=0.16, linewidth=0)
        ax.plot(x, c[key + "_minus_rule"].values, color=colour, linewidth=2, label=label)
    four = c[c.share.isin(SHARES)]
    ax.plot(100 * four.share.values, four.blend_minus_rule.values, "o", color=BLUE, markersize=8, markeredgecolor="white", markeredgewidth=1.5,
            label="the four list sizes of the test above")
    ax.set_xlim(0, 100)
    ax.set_xticks(range(0, 101, 20))
    ax.xaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(decimals=0))
    ax.set_title(name + (": the organisation the model was fitted on" if name.startswith("KDD") else ": a second organisation"), loc="left", fontsize=10)
    ax.set_xlabel("share of the file that is asked")
    tidy(ax)
    ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: "hand rule = 0" if v == 0 else f"{v:+,.0f}"))
axes[0].set_ylabel("dollars per 1,000 asks, compared with the hand rule")
handles, labels = axes[0].get_legend_handles_labels()
fig.legend(handles, labels, loc="upper center", ncol=3, frameon=False, fontsize=9, labelcolor=INK)
plt.tight_layout(rect=(0, 0, 1, 0.93))
plt.savefig(os.path.join(OUT, "every_list_size.png"), dpi=150)
plt.show()

# %% [markdown]
# **Reading the curve.**
#
# * *The organisation the model was fitted on.* The two together are ahead of the hand rule at every list size
#   from 8% to 96% of the file and behind at none. The model alone is ahead from 10% to 80%. Below 8% the lists
#   are short and the intervals wide: the lowest point of the two together is USD 22 less than the hand rule at the
#   top 2%, with an interval from USD 323 less to USD 233 more.
# * *The second organisation.* The model alone is behind the hand rule at every size from 6% to 20%. Its failure
#   in the test above was not an accident of the four sizes we had picked. The two together are behind at no
#   size. They are ahead at most sizes from 26% up; below that the interval spans zero almost everywhere. Their
#   lowest point is USD 92 less than the hand rule at the top 16%, with an interval from USD 312 less to USD 118 more.
# * *At 10%, 20% and 40%.* On the first organisation the two together raise USD 82, 74 and 28 more per 1,000 asks
#   than the hand rule, and each interval excludes zero, at 10% by one dollar. On the second they raise USD 282 and
#   85 more at 10% and 20%, with intervals that span zero, and USD 126 more at 40%, with one that does not.
# * These intervals come from their own 1,000 draws, so they differ a little from those of the test above, which
#   used 2,000. Where an interval ends within a few dollars of zero, read it as not clear.
#
# The curve does not change the claim. It is still that the two together were never clearly behind the best hand
# rule on either test set, and that we found this ranking after the fact. The curve adds where the gain is
# missing: at the top of the second organisation's list, which is where a fundraiser with few asks works, the two
# together cannot be told apart from the hand rule.
#
# ### The top fifth, stage by stage
#
# The same test sets once more, as the steps a fundraiser would count: out of 1,000 donors on file, 200 are asked.
# How many of them give, how large is the gift, and what does that add up to? Both mailings were letters, so
# there is no step for "opened the message".

# %%
funnel_rows = []
for name, (ms, rs, g) in tests.items():
    k = max(int(len(g) * 0.2), 1)
    for label, score in (("at random", None), ("hand rule: largest ever gift first", rs), ("model alone", ms), ("model and hand rule together (the app)", blend(ms, rs, BLEND_W))):
        w = np.full(len(g), k / len(g)) if score is None else top_weights(score, k)
        gifts, dollars = float((g > 0) @ w), float(g @ w)
        funnel_rows.append(dict(test=name, chosen=label, on_file=1000, asked=200, gave=round(200 * gifts / k, 1), share_of_asked_who_gave="%.1f%%" % (100 * gifts / k),
                                average_gift=round(dollars / gifts, 2), dollars_raised=round(200 * dollars / k)))
funnel = pd.DataFrame(funnel_rows)
print("Per 1,000 donors on file, asking 200 of them (US dollars, test data)")
print(funnel.to_string(index=False))

# %% [markdown]
# **Reading the steps.** Choosing whom to ask does not mainly find more people who give. On the first organisation
# the app's 200 include fewer givers than 200 picked at random, 8.6 against 10.1. What it finds is larger gifts:
# USD 27.84 on average against USD 15.61, so USD 240 against USD 158. On the second organisation it finds more givers and
# larger gifts, USD 562 against USD 179. The hand rule leans furthest towards large gifts and the model alone furthest
# towards people likely to give. A product that predicted only *whether* someone gives would pick the wrong 200,
# which is the result of section 4 seen from the other side.

# %% [markdown]
# ### Does the result hang on a few very large gifts?
#
# Gifts have a long tail: a few donors give many times the typical amount, and a ranking could look good only
# because it happened to catch some of them. So we count every gift in the test data at no more than a cap and
# compare with the hand rule again, at the top 20% of the list. The scores are unchanged; only the money counted
# changes.

# %%
N_TAIL = 100 if FAST else 500
CAPS = (None, 100, 50, 25)
tail_rows = []
for j, (name, (ms, rs, g)) in enumerate(tests.items()):
    scores = {"rule": rs, "model": ms, "blend": blend(ms, rs, BLEND_W)}
    k = max(int(len(g) * 0.2), 1)
    counted = {cap: g if cap is None else np.minimum(g, cap) for cap in CAPS}
    r = np.random.default_rng(71 + j)
    boot = {(m, cap): [] for m in scores for cap in CAPS}
    for _ in range(N_TAIL):
        i = r.integers(0, len(g), len(g))
        for m, s in scores.items():
            w = top_weights(s[i], k)
            for cap in CAPS:
                boot[m, cap].append(float(counted[cap][i] @ w) / k * 1000)
    given = np.sort(g[g > 0])
    print("%s: %d gifts; the largest 1%% of them are %.0f%% of the money, and the largest is $%.0f"
          % (name, len(given), 100 * given[-max(len(given) // 100, 1):].sum() / given.sum(), given[-1]))
    for cap in CAPS:
        value = {m: per_1000(s, counted[cap], 0.2) for m, s in scores.items()}
        row = dict(test=name, each_gift_counted="as given" if cap is None else "at most $%d" % cap,
                   money_still_counted="%.0f%%" % (100 * counted[cap].sum() / g.sum()), **{m: round(v) for m, v in value.items()})
        for m in ("model", "blend"):
            d = np.array(boot[m, cap]) - np.array(boot["rule", cap])
            row[m + " minus rule"] = "%+.0f (%+.0f to %+.0f)" % (value[m] - value["rule"], *np.percentile(d, [2.5, 97.5]))
        tail_rows.append(row)
tail_table = pd.DataFrame(tail_rows)
print("\nTop 20%% of the list, dollars per 1,000 asks, 95%% intervals from %d draws" % N_TAIL)
print(tail_table.to_string(index=False))

# %% [markdown]
# **Reading it.** On the first organisation nothing hangs on the tail. The largest 1% of gifts are 7% of the
# money. Counting every gift at no more than USD 100 lowers all three rankings by the same USD 51, because the same
# large givers are at the top of every list, and the lead over the hand rule stays where it was. Counting gifts
# at no more than USD 25 makes the model's lead larger, USD 151 instead of USD 109: the advantage comes from ordinary
# gifts, not from a lucky few.
#
# On the second organisation the tail is where the model alone loses. As given it is USD 542 behind the hand rule.
# With gifts counted at no more than USD 50 the two are level (USD -76, interval USD -255 to +117). The hand rule finds
# the large givers there and the model alone does not. The two together keep them: level with the hand rule as
# given and at a cap of USD 100, ahead of it at caps of USD 50 and 25.
#
# This is a look we added after the main results, so it is a check on them and not a new test. The intervals come
# from a fresh set of draws and differ by a few dollars from the tables above.

# %% [markdown]
# ## 8. What a group can check on its own results
#
# A model that may not carry over needs a way to be caught. The app has two checks that run on a group's own asks
# and gifts. This section measures how many asks each one needs.
#
# ### The level: how many people answer
#
# The app needs the level to decide who is worth a paid message. It does not carry over:

# %%
p_k = shared_model.chance(Xk)
level_ratio = float(gave2.sum() / p_k.sum())
print("Karlan-List: the KDD-fitted model expects %.2f%% of donors to give; %.2f%% did. Ratio %.2f." % (100 * p_k.mean(), 100 * gave2.mean(), level_ratio))
size_k = shared_model.size(Xk) / money_scale
print("Gift size among those who gave: model $%.0f, actual $%.0f." % (size_k[gave2 == 1].mean(), amt2[gave2 == 1].mean()))
adj = pd.DataFrame({"fifth": pd.qcut(pd.Series(p_k * level_ratio * size_k).rank(method="first"), 5, labels=False) + 1,
                    "predicted_dollars_per_ask": p_k * level_ratio * size_k, "actual_dollars_per_ask": amt2})
print("\nAfter correcting the level with that one ratio, by fifth of predicted money:")
print(adj.groupby("fifth").mean().round(2).to_string())

# %% [markdown]
# So a new group should not trust the level in the file. The app lets the fundraiser state their own "gifts per
# 100 asks", and estimates it from their results as `(gifts + prior) / (gifts the model expected + prior)`, a
# ratio pulled towards 1 while gifts are few. The simulation below draws a group's first asks from five worlds:
# the KDD holdout with its response thinned to 100%, 50%, 20% and 10% of what it was, and the Karlan-List donors.
# The error is the average of `|log(estimate / truth)|`: 0.69 means off by a factor of two.

# %%
p_h = model.chance(Xh)
worlds = {"KDD as is": (p_h, hb.astype(float), 1.0), "KDD, half the response": (p_h, hb.astype(float), 0.5),
          "KDD, a fifth": (p_h, hb.astype(float), 0.2), "KDD, a tenth": (p_h, hb.astype(float), 0.1),
          "Karlan-List": (p_k, gave2.astype(float), 1.0)}
rng_l = np.random.default_rng(49)
PRIORS, ASKS = (0, 0.5, 1, 2, 5), (50, 100, 200, 500, 2000)
level_rows = []
for prior in PRIORS:
    for asks in ASKS:
        errors = {}
        for world, (p, g, thin) in worlds.items():
            truth = thin * g.sum() / p.sum()
            i = rng_l.integers(0, len(p), (4 * N_SIM, asks))
            gifts = (g[i] * (rng_l.random(i.shape) < thin)).sum(1)
            estimate = (gifts + prior) / (p[i].sum(1) + prior)
            errors[world] = np.mean(np.abs(np.log(np.maximum(estimate, 1e-3) / truth)))
        level_rows.append(dict(prior=prior, asks=asks, **errors, worst=max(errors.values())))
level_table = pd.DataFrame(level_rows)
print("Error of the estimated level, worst of the five worlds:")
print(level_table.pivot(index="prior", columns="asks", values="worst").round(2).to_string())
print("\nError if the level in the file is used unchanged:", {w: round(float(abs(np.log(1 / (thin * g.sum() / p.sum())))), 2) for w, (p, g, thin) in worlds.items()})
LEVEL_PRIOR_GIFTS, LEVEL_MIN_ASKS = 0.5, 100   # our choice from the table above; the app uses the same two numbers
row = level_table[(level_table.prior == LEVEL_PRIOR_GIFTS) & (level_table.asks == LEVEL_MIN_ASKS)].iloc[0]
print("\nWith a prior of %.1f gifts and %d asks, by world:" % (LEVEL_PRIOR_GIFTS, LEVEL_MIN_ASKS), {w: round(float(row[w]), 2) for w in worlds})

# %% [markdown]
# With no prior the estimate is useless while gifts are few. A prior of half a gift has the smallest worst case
# at 50 and 100 asks; from 200 on the choice matters little. From about 100 asks the estimate is typically within
# a factor of two of the truth in every world, which is better than using the file's level unchanged whenever the
# true level is half or less. The app offers the estimate as a setting from 100 asks, shows its interval, and
# leaves the choice to the fundraiser. If a group's donors answer like the KDD donors, leaving the setting alone
# is the better choice, and nothing forces a change.
#
# ### The ranking: is the order in use better than the hand rule?
#
# The app's second check takes a group's asks with known outcomes, compares the money from the top fifth under
# the ranking in use with the top fifth under the hand rule, and gives one of three verdicts with a 95% interval.
# How often is each verdict reached? We draw asks from the KDD holdout and run the same check as the app.

# %%
def ranking_check(score, rule, gift, share=0.2):
    """Python twin of modelBeatsRule() in site/js/core/rules.js. Returns (verdict, difference per ask, low, high)."""
    k = max(1, int(len(gift) * share))
    d = gift * (top_weights(score, k) - top_weights(rule, k))
    diff, half = d.sum() / k, 1.96 * d.std() * np.sqrt(len(gift)) / k
    return ("ahead" if diff - half > 0 else "behind" if diff + half < 0 else "unclear"), diff, diff - half, diff + half


CASES = {"A": ("the app's ranking, KDD donors asked at random", "ahead"),
         "B": ("the app's ranking, but only its own top quarter was asked", "ahead"),
         "C": ("a useless ranking (random scores), KDD donors", "behind"),
         "D": ("the model alone on the second organisation, where it really is worse", "behind")}
rng_c = np.random.default_rng(50)
right, wrong = {}, {}
for asks in (500, 1000, 2000, 5000, 10000, 20000, 50000):
    verdicts = {c: [] for c in CASES}
    for _ in range(N_SIM):
        i = rng_c.choice(n, asks, replace=False)
        verdicts["A"].append(ranking_check(blend(S[OURS][i], rule_h[i], BLEND_W), rule_h[i], hd[i])[0])
        verdicts["C"].append(ranking_check(rng_c.random(asks), rule_h[i], hd[i])[0])
        if 4 * asks <= n:
            f = rng_c.choice(n, 4 * asks, replace=False)
            b = blend(S[OURS][f], rule_h[f], BLEND_W)
            keep = np.argsort(-b, kind="stable")[:asks]
            verdicts["B"].append(ranking_check(b[keep], rule_h[f[keep]], hd[f[keep]])[0])
        j = rng_c.choice(len(k2), asks, replace=False)
        verdicts["D"].append(ranking_check(SK[K_MODEL][j], largest2[j], amt2[j])[0])
    for c, (_, truth) in CASES.items():
        if verdicts[c]:
            v = np.array(verdicts[c])
            right[(asks, c)] = 100 * np.mean(v == truth)
            wrong[(asks, c)] = 100 * np.mean(v == ("behind" if truth == "ahead" else "ahead"))
for c, (what, truth) in CASES.items():
    print("%s: %s. The right verdict is that the ranking in use is %s." % (c, what, truth))
check_table = pd.Series(right).unstack()
print("\nShare of runs (%) in which the check reaches the right verdict:")
print(check_table.round(0).to_string(na_rep="-"))
print("\nLargest share of runs with the opposite, wrong verdict in any cell: %.1f%%" % max(wrong.values()))
RANKING_MIN_ASKS = 10000   # our choice from the table above; the app uses the same number

# %% [markdown]
# **What this shows.** Gifts are rare and uneven, so two rankings are hard to tell apart.
#
# * *A useless ranking* (case C) is caught about one time in four with 5,000 asks, about half the time with
#   10,000 and nearly nine times in ten with 20,000.
# * *A ranking that really is better* (case A) is much harder to confirm, because its true lead is small: about
#   one time in six with 5,000 asks, one in five with 10,000, two in five with 20,000 and 85% with 50,000.
# * *If only the top of the list was asked* (case B), which is what a group that follows the app does, the check
#   almost never reaches a verdict: at most one run in ten. To learn which ranking is better, a group has to ask
#   some people regardless of where they stand on the list. The app does not do that for them.
# * The check almost never gives the opposite verdict (under 3% of runs in every cell). It mostly says "no clear
#   difference", which is the honest answer at that size.
#
# Case D is the failure from section 7: the model alone, on the organisation where it loses to the hand rule.
# The check would have caught it about half the time with 10,000 asks and nearly nine times in ten with 20,000.
#
# The consequences for the product:
#
# * A single shelter cannot test a ranking on its own results. We do not pretend otherwise: below 10,000 finished
#   appeals the app says the check is waiting, and why. From 10,000 it can catch a ranking that does harm. It
#   cannot yet confirm one that does good.
# * A platform that holds donation records across many groups can, if part of the file is asked at random.
# * Until then the protection is the blend itself, and the hand rule one click away.
#
# ### The pilot that would answer what these files cannot
#
# Two questions stay open after everything above. Only messages sent to real donors can answer them.
#
# 1. **Does asking bring in money that would not have come anyway?** In both files everyone was asked.
# 2. **With these donors, does the app's order raise more than the hand rule for the same number of asks?**
#
# The design below is a proposal. Nothing in it has been run. Its parts would be written down before the first
# message goes out, so that nothing is chosen after the results are in.
#
# * **Who takes part.** Past donors who are on record as having agreed to be contacted, whose last gift was 4 to
#   27 months ago, and who have not been asked in the last 90 days.
# * **Two lists of the same size.** Before anything is sent, the app's order and the hand rule each name their
#   top fifth of these donors. Most names are on both lists.
# * **A group that is not asked.** A random draw, saved before anything is sent, holds back one donor in five.
#   Nobody in that group is asked during the pilot, whichever list they are on.
# * **Everyone else on either list is asked.** One appeal: the same message, for the same vet bill, on the same
#   day. With lists of a fifth each, about a quarter of the donors who are not held back get a message.
# * **A few asks at random.** Of the donors on neither list who are not held back, one in twenty is asked as well.
#   Every donor then has a known chance of being asked. What a list drawn at random would have raised can be worked
#   out from the same pilot by weighting each person asked by one over that chance, and so can any order somebody
#   proposes later, without a new pilot.
# * **Outcome.** Money received from each donor in the 30 days after that day, by any route, net of payment
#   fees and refunds, taken from the organisation's own records. Not clicks, and not only gifts made through the
#   link. The share of each group that answers "don't ask me again" in the same 30 days is reported beside it.
# * **The measure.** Extra net money per 1,000 eligible donors: the money per donor from people on the app's list
#   who were asked, less the money per donor from people on the app's list who were held back, times the share of
#   eligible donors on the list, times 1,000, less payment fees, refunds and what the messages cost. It is the
#   figure the cost table in section 12 can only assume.
# * **Analysis by assignment.** Every donor counts in the group the draw put them in, whether or not the message
#   arrived or was opened. Question 1 compares donors on the app's list who were held back with donors on the
#   app's list who were asked. Question 2 compares, among the people asked, the money from those only on the
#   app's list with the money from those only on the hand rule's list; people on both lists count for both and
#   cancel. Both are reported once, with 95% intervals, at the end of the 30 days.
# * **When to stop early.** If more than one in fifty of the people asked answers "don't ask me again", the
#   organisation stops sending and looks at the message before anything else.
#
# How many donors would that take? The cell below sizes both questions from the gifts in the two test sets, for
# 80% power at the 5% level. For question 1 it has to assume something the files cannot show: the share of the
# money that would have arrived without the ask. We show three assumptions. For question 2 it also shows what
# the more obvious design would need, in which each list gets a random group of its own.
#
# A reviewer of this project proposed that more obvious design in full: four separate groups of equal size, in
# which nobody is asked, a fifth drawn at random is asked, the hand rule's fifth is asked, and the app's fifth is
# asked. It answers the same questions and is easier to explain, so the cell sizes it as well. The four things it
# compares are all in the design above: not asked is the held-back group, the two lists are the people asked on
# each, and the random list comes from the few asks at random.

# %%
Z_POWER = 1.959964 + 0.841621   # 5% two-sided, 80% power
HELD_BACK = 0.2                 # one donor in five is not asked
RANDOM_ASKS = 0.05              # of the donors on neither list, one in twenty is asked as well


def donors_needed(var_small, var_other, delta, ratio=1.0):
    """Donors in the smaller group needed to see a difference `delta` in mean dollars per donor. The other group
    is `ratio` times as large."""
    return Z_POWER ** 2 * (var_small + var_other / ratio) / delta ** 2


def four_groups(g, w, anyway):
    """Donors needed in all if four separate groups of equal size were used, to see what the app's fifth adds
    against a group in which nobody is asked. A gift arrives unasked with probability `anyway`."""
    asked_mean, asked_square = float((w * g).mean()), float((w * g ** 2).mean())
    rest_mean, rest_square = float(((1 - w) * g).mean()), float(((1 - w) * g ** 2).mean())
    mean_app, square_app = asked_mean + anyway * rest_mean, asked_square + anyway * rest_square
    mean_none, square_none = anyway * float(g.mean()), anyway * float((g ** 2).mean())
    return 4 * donors_needed(square_app - mean_app ** 2, square_none - mean_none ** 2, mean_app - mean_none)


q1_rows, q2_rows, random_rows = [], [], []
for name, (ms, rs, g) in tests.items():
    k = max(int(len(g) * 0.2), 1)
    w_a, w_b = top_weights(blend(ms, rs, BLEND_W), k), top_weights(rs, k)
    random_rows.append((name, (1 - HELD_BACK) * RANDOM_ASKS * float((1 - np.maximum(w_a, w_b)).mean())))
    # Question 1: donors on the app's list, asked, against donors on the app's list who were held back.
    mean_asked, square_asked = float(g @ w_a) / k, float((g ** 2) @ w_a) / k
    for anyway in (0.0, 0.25, 0.5):
        held_var = anyway * square_asked - (anyway * mean_asked) ** 2   # each gift arrives unasked with probability `anyway`
        held = donors_needed(held_var, square_asked - mean_asked ** 2, (1 - anyway) * mean_asked, ratio=(1 - HELD_BACK) / HELD_BACK)
        q1_rows.append(dict(test=name, would_have_come_anyway=f"{anyway:.0%}", dollars_per_donor_asked=round(mean_asked, 2),
                            held_back_and_on_the_list=int(np.ceil(held)), donors_in_the_pilot=int(np.ceil(held / HELD_BACK / 0.2)),
                            donors_if_four_separate_groups=int(np.ceil(four_groups(g, w_a, anyway)))))
    # Question 2: the money from people only on the app's list against people only on the hand rule's list.
    paired = g * (w_a - w_b)
    lead = float(paired.mean())                    # dollars per donor in the file; times 5 it is dollars per ask
    row = dict(test=name, lead_dollars_per_1000_asks=round(1000 * lead * len(g) / k))
    if lead > 0:
        asked_file = Z_POWER ** 2 * float(paired.var()) / lead ** 2   # donors who are not held back
        y_a, y_b = g * w_a, g * w_b
        own_groups = donors_needed(float((g ** 2 * w_a).mean() - y_a.mean() ** 2), float((g ** 2 * w_b).mean() - y_b.mean() ** 2), lead)
        row.update(donors_in_the_pilot=int(np.ceil(asked_file / (1 - HELD_BACK))), messages_sent=int(np.ceil(asked_file * float(np.maximum(w_a, w_b).mean()))),
                   donors_if_the_lead_is_half_that=int(np.ceil(4 * asked_file / (1 - HELD_BACK))),
                   donors_if_each_list_had_its_own_group=int(np.ceil(2 * own_groups / (1 - HELD_BACK))),
                   donors_if_four_separate_groups=int(np.ceil(4 * own_groups)))
    q2_rows.append(row)
pilot_q1, pilot_q2 = pd.DataFrame(q1_rows), pd.DataFrame(q2_rows)
print("Question 1: does asking bring in money that would not have come anyway? One donor in five is held back.")
print(pilot_q1.to_string(index=False))
print("\nQuestion 2: does the app's order raise more than the hand rule? Lead as measured in section 7, top 20%.")
print(pilot_q2.to_string(index=False, na_rep="no lead to confirm"))
print("\nThe few asks at random, as a share of all donors in the pilot:")
for name, share in random_rows:
    print("  %s: %.1f%%, which is %d messages for 10,000 donors" % (name, 100 * share, round(10000 * share)))
first = pilot_q1[pilot_q1.test == pilot_q1.test.iloc[0]]
print("\nFour separate groups instead of the design above, first organisation:")
print("  question 1: %s donors if none of the money would have come anyway, %s if a quarter, %s if half (the design above: %s, %s and %s)" % tuple(
    f"{v:,}" for v in list(first.donors_if_four_separate_groups) + list(first.donors_in_the_pilot)))
print("  question 2: %s donors (the design above: %s)" % tuple(f"{int(v):,}" for v in pilot_q2.iloc[0][["donors_if_four_separate_groups", "donors_in_the_pilot"]]))

# %% [markdown]
# **Reading the sizes.**
#
# * *Question 1 is within reach of an organisation with a few thousand such donors.* If none of the money would
#   have come without the ask, about 2,200 donors are enough, 89 of them held back and on the app's list. If a
#   quarter of it would have come anyway, about 7,900; if half, about 26,700. The second organisation's gifts
#   give nearly the same sizes: about 2,000, 7,000 and 23,700. We do not know how many such donors PetFinder.my
#   has. We have asked nobody there.
# * *Question 2 is not within reach of one campaign.* With the lead measured on the first organisation, USD 74 per
#   1,000 asks, the pilot needs about 74,000 donors and about 15,000 messages. If the true lead is half of that
#   it needs about 297,000 donors. On the second organisation the lead at this list size was not clear of zero,
#   so the 163,000 shown is only what such a lead would take if it were real.
# * *Why everyone on either list is asked.* Giving each list a random group of its own looks simpler. For the
#   same question it would need about 2.4 million donors, because most people are on both lists or on neither,
#   and their gifts only add noise to the difference.
# * *Why not four separate groups.* The last lines of the output give what that design would need. For question 1
#   it is several times the pilot above, and for question 2 many times more. In a group of which only a fifth is
#   asked, the other four fifths tell nothing about asking and still add their noise; the design above compares
#   only people who are on the list. Four groups remain the right choice where a design must be explained in one
#   sentence and donors are plentiful. The measure is the same in both.
#
# So a first pilot should be planned around question 1 and around the level, which takes about 100 asks (above).
# The two lists are recorded at every campaign, so the evidence on question 2 adds up over time. This is the
# same conclusion as the ranking check, reached from the other side: a platform can learn which order is better
# for its donors, and a single shelter cannot.
#
# ### Refitting on a group's own results
#
# The same model could be refitted on a group's own asks. This shows how the holdout value changes with the
# number of asked donors used for training (top 20%, six random samples per size).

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
# A refit on 2,000 asks or fewer is unstable and on average does not beat the hand rule; single samples fall far
# below it. From about 5,000 asks it usually does, and with 20,000 it did in every sample. Refitting is **not
# built** into the app. It belongs with the platform-sized file, like the ranking check.

# %% [markdown]
# ## 9. Matching grants and ask amounts: rules, not models
#
# A sponsor's matching money is limited, so we asked whether a model could aim it at the donors it would sway most.
# Karlan and List randomised a match offer across 50,083 past donors, which lets us measure this directly.

# %%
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
boots_u = []
for _ in range(N_BOOT):
    i = rng.integers(0, len(kl), len(kl))
    boots_u.append(effect(top[i], t[i], gave[i]) - effect(~top[i], t[i], gave[i]))
lo, hi = np.percentile(boots_u, [2.5, 97.5])
print("effect of the match among the 25%% the uplift model picks: %.2f points; among the rest: %.2f points" % (100 * effect(top), 100 * effect(~top)))
print("difference: 95%% CI %.2f to %.2f points" % (100 * lo, 100 * hi))
karlan_summary = dict(match_effect_points=round(100 * diff, 2), targeted_minus_rest_ci=[round(100 * lo, 2), round(100 * hi, 2)])

# %% [markdown]
# The experiment's main result holds: a match offer raises the response rate, and a 3:1 match does no better than
# 1:1. But the uplift model cannot find the people for whom the match matters more: the interval for "picked
# versus the rest" spans zero. So we do **not** ship a model that targets matching, and the demo has no matching
# feature. If a sponsor offers a match, this experiment supports the plain version: show a 1:1 match to everyone
# while the pot lasts.
#
# The same experiment also randomised the amount the letter suggested: the donor's highest past gift, 1.25 times
# it, or 1.5 times it. That is the only randomised evidence on "how much to ask" in either file, so we look at it
# directly, among the donors who got a match offer.

# %%
def suggested_amount_arms(frame):
    """Response and money by the amount the letter suggested, among donors who got a match offer."""
    arms = frame[frame.treatment == 1]
    table = arms.groupby("ask", observed=True).agg(donors=("gave", "size"), response_pct=("gave", lambda v: 100 * v.mean()),
                                                   dollars_per_1000_asks=("amount", lambda v: 1000 * v.mean()),
                                                   gift_if_given=("amount", lambda v: v[v > 0].mean()))
    print(table.round(2).to_string())
    base = arms[arms.ask == "1x"]
    for arm in ("1.25x", "1.50x"):
        other = arms[arms.ask == arm]
        for column, scale, unit in (("gave", 100, "points of response"), ("amount", 1000, "dollars per 1,000 asks")):
            gap = other[column].mean() - base[column].mean()
            half = 1.96 * np.sqrt(other[column].var() / len(other) + base[column].var() / len(base))
            print("suggesting %s instead of 1x: %+.2f %s (95%% CI %.2f to %.2f)" % (arm, scale * gap, unit, scale * (gap - half), scale * (gap + half)))


suggested_amount_arms(kl)

# %% [markdown]
# Suggesting a quarter or a half more than the donor's highest past gift changed neither the response rate nor
# the money raised by an amount this experiment could detect: every interval spans zero. The KDD file has no
# randomised amounts at all. We therefore do **not** claim a validated "how much to ask" model. The app suggests
# amounts around the donor's last gift, which is what donors in the holdout most often repeated:

# %%
givers = hb == 1
ratio = pd.Series(hd[givers] / np.maximum(Xh["last"].values[givers], 1))
print("gift divided by the donor's previous gift, among holdout givers:")
print(ratio.quantile([0.1, 0.25, 0.5, 0.75, 0.9]).round(2).to_string())
print("share giving exactly their previous amount: %.0f%%" % (100 * (ratio.sub(1).abs() < 1e-9).mean()))

# %% [markdown]
# ## 10. Export the model the app uses
#
# The JSON written here is the file the live demo loads. The fixtures let the JavaScript tests check that the
# browser gives the same numbers as this notebook: the features, the model's outputs, the blended ranking and the
# ranking check.

# %%
def coef_block(est, scaler):
    return dict(coef=[float(c) for c in np.ravel(est.coef_)], intercept=float(np.ravel(est.intercept_)[0]),
                mean=[float(v) for v in scaler.mean_], scale=[float(v) for v in scaler.scale_])


def money(value, lo, hi, **more):
    return dict(dollars=round(float(value)), lo=round(float(lo)), hi=round(float(hi)), **more)


def against_rule_json(table):
    """One row per test and list size. `verdict` is the word the app shows next to each figure."""
    side = lambda r, k: money(getattr(r, k + "_minus_rule"), getattr(r, k + "_lo"), getattr(r, k + "_hi"), lo99=round(float(getattr(r, k + "_lo99"))),
                              hi99=round(float(getattr(r, k + "_hi99"))), verdict=getattr(r, k + "_verdict"))
    return [dict(test=r.test, donors=int(r.donors), share=float(r.share), rule=round(float(r.rule)), model=round(float(r.model)), blend=round(float(r.blend)),
                 model_minus_rule=side(r, "model"), blend_minus_rule=side(r, "blend")) for r in table.itertuples()]


def score_json(m, X, part="expected"):
    """Scores donors from the exported file alone, the way the browser does."""
    v = np.log1p(np.clip(X[m["features"]].values, m["clip_lo"], m["clip_hi"]))
    z = lambda block: ((v - block["mean"]) / block["scale"]) @ np.array(block["coef"]) + block["intercept"]
    chance, size = 1 / (1 + np.exp(-z(m["chance"]))), np.expm1(z(m["size"]) + m["size"]["sigma2"] / 2)
    return {"chance": chance, "size": size, "expected": chance * size}[part]


def score_donor(m, gifts, today_month, typical_gift):
    """The app's scoring of one donor, from a gift log in the group's own currency. Mirrors scoreDonor() in
    site/js/core/model.js. Amounts are rescaled so that the group's typical gift lines up with the typical gift in
    the training data. A gift above the largest the model was fitted on is counted at that size: without this, one
    very large gift pushes "total given" far past the other amount features, a combination the training data never
    contains, and the predicted gift size falls as the gift grows. The result is converted back."""
    k = m["reference_typical_gift"] / (typical_gift if typical_gift > 0 else m["reference_typical_gift"])
    cap = m["clip_hi"][m["features"].index("max")]
    feats = features_from_gift_log([(month, min(amount * k, cap)) for month, amount in gifts], today_month)
    if feats is None:
        return None
    row = pd.DataFrame([feats])
    chance, size = float(score_json(m, row, "chance")[0]), float(score_json(m, row, "size")[0])
    return dict(chance=chance, size=size / k, expected=chance * size / k)


share20 = res[res.share == 0.2].set_index("method")
export = dict(
    name="second-gift two-part model",
    version="1.2.1",   # the model of 1.2.0, coefficient for coefficient; the file gained one table of results (blend.app_window)
    trained_on="KDD Cup 1998 learning set, 95,412 lapsed donors of a US national veterans' organisation",
    features=FEATURES,
    clip_lo=[float(v) for v in model.lo], clip_hi=[float(v) for v in model.hi],
    chance=coef_block(model.p, model.sp),
    size=dict(coef_block(model.a, model.sa), sigma2=model.sigma2),
    reference_typical_gift=float(Xl["avg"].median()),
    tested_recency_months=[4, 27],
    blend_weight=BLEND_W,
    self_check=dict(level_prior_gifts=LEVEL_PRIOR_GIFTS, level_min_asks=LEVEL_MIN_ASKS, ranking_min_asks=RANKING_MIN_ASKS),
    validation=dict(
        holdout_donors=int(n), bootstrap_draws=N_BOOT,
        per_1000_asks_top20={m: money(r.dollars, r.lo, r.hi) for m, r in share20.iterrows()},
        ours_minus_best_rule_top20=money(share20.loc[BEST_RULE, "ours_minus"], share20.loc[BEST_RULE, "gap_lo"], share20.loc[BEST_RULE, "gap_hi"]),
        classifier_minus_random_top20=money(*classifier_vs_random[0.2]),
        auc=round(float(roc_auc_score(hb, p_hat)), 3),
        net_of_cost=dict(cost_per_ask=COST, ask_everyone=round(float(net(asked[k_everyone]))), rule_with_cut_off=round(float(net(asked[k_rule]))),
                         model=round(float(net(asked[k_ours]))), model_share_asked=round(float(asked[k_ours].mean()), 3),
                         model_interval=[round(float(net_table.lo[k_ours])), round(float(net_table.hi[k_ours]))],
                         model_minus_rule=money(*net_gap_rule), model_minus_everyone=money(*net_gap_all), cup_1998=CUP_1998),
        second_organisation=dict(
            source="Karlan and List (2007), doi:10.7910/DVN/27853", donors=int(len(k2)), response_rate=round(float(gave2.mean()), 4),
            model_features=SHARED, level_ratio=round(level_ratio, 3),
            model_minus_rule={"top %d%%" % (100 * s): money(*v) for s, v in transfer.items()}),
        blend=dict(weight=BLEND_W, bootstrap_draws=N_BLEND, tests=against_rule_json(blend_table), other_looks=against_rule_json(other_looks),
                   app_window=[dict(donors=r.donors, order=r.order, n=int(r.n), asked=int(r.asked), share=0.2, rule=round(float(r.rule)), blend=round(float(r.blend)),
                                    blend_minus_rule=money(r.diff, r.lo, r.hi)) for r in window_table.itertuples()]),
        karlan_list=karlan_summary,
    ),
)
with open(os.path.join(OUT, "model.json"), "w") as f:
    json.dump(export, f, indent=1)
assert np.allclose(score_json(export, Xh), model.expected(Xh), rtol=1e-9), "the exported file does not reproduce the fitted model"

# The fixtures are made-up donors. They test the plumbing only and are not evidence; no row of either dataset is in them.
today = 2027 * 12 + 1


def made_up_log(draw, most_gifts, amounts):
    return [(int(today - draw.integers(-2, 80)), float(draw.choice(amounts))) for _ in range(int(draw.integers(1, most_gifts)))]


# Fixtures 1: feature vectors -> outputs (200 made-up donors plus edge cases).
fx_rng, rows = np.random.default_rng(14), []
while len(rows) < 200:
    feats = features_from_gift_log(made_up_log(fx_rng, 25, [3, 5, 7, 10, 12, 15, 20, 25, 30, 50, 100]), today)
    if feats is not None:
        rows.append(feats)
fx = pd.DataFrame(rows + [dict.fromkeys(FEATURES, 0.0), dict.fromkeys(FEATURES, 1e9)])[FEATURES]
model_fixtures = [dict(features=[float(v) for v in row], chance=float(c), size=float(s), expected=float(e))
                  for row, c, s, e in zip(fx.values, model.chance(fx), model.size(fx), model.expected(fx))]
with open(os.path.join(OUT, "model_fixtures.json"), "w") as f:
    json.dump(model_fixtures, f)

# Fixtures 2: gift logs -> features.
log_rng = np.random.default_rng(11)
log_fixtures = []
for _ in range(200):
    k = int(log_rng.integers(1, 15))
    gifts = [(int(today - log_rng.integers(-2, 80)), float(log_rng.choice([5, 10, 20, 30, 50, 100, 250]))) for _ in range(k)]
    feats = features_from_gift_log(gifts, today)
    log_fixtures.append(dict(today_month=today, gifts=[list(g) for g in gifts], features=None if feats is None else [feats[c] for c in FEATURES]))
with open(os.path.join(OUT, "feature_fixtures.json"), "w") as f:
    json.dump(log_fixtures, f)

# Fixtures 3: the blended ranking and the ranking check. Scores and gifts are drawn so that the largest past gift has ties
# and about one donor in twelve gives, more often where the model's score is high.
fx_rng = np.random.default_rng(12)
ranking_fixtures = []
for size, weight, scorer in ((300, BLEND_W, "blend"), (300, 0.25, "blend"), (1000, BLEND_W, "model"), (40, BLEND_W, "random")):
    rs = fx_rng.choice([5.0, 10.0, 15.0, 20.0, 25.0, 50.0, 100.0], size)
    ms = np.exp(fx_rng.normal(-0.9, 0.5, size)) * np.sqrt(rs / 20)
    g = np.where(fx_rng.random(size) < np.minimum(0.12 * ms, 0.9), np.round(rs * fx_rng.uniform(0.3, 1.2, size)), 0.0)
    in_use = blend(ms, rs, weight) if scorer == "blend" else ms if scorer == "model" else fx_rng.random(size)
    verdict, d, lo_, hi_ = ranking_check(in_use, rs, g)
    ranking_fixtures.append(dict(model=[float(v) for v in ms], rule=[float(v) for v in rs], gift=[float(v) for v in g], weight=weight,
                                 blended=[float(v) for v in blend(ms, rs, weight)], in_use=[float(v) for v in in_use],
                                 check=dict(verdict=verdict, diff=float(d), lo=float(lo_), hi=float(hi_))))
with open(os.path.join(OUT, "ranking_fixtures.json"), "w") as f:
    json.dump(ranking_fixtures, f)

# Fixtures 4: whole donors, from a gift log in the group's own currency to the three numbers the app shows.
# Some gifts are very large, so that the cap in score_donor() is exercised.
donor_rng = np.random.default_rng(13)
donor_fixtures = []
for _ in range(200):
    typical_gift = float(donor_rng.choice([8, 30, 50, 120]))
    gifts = [(int(today - donor_rng.integers(-2, 80)), float(donor_rng.choice([5, 10, 20, 30, 50, 100, 250, 1000, 5000, 20000])))
             for _ in range(int(donor_rng.integers(1, 12)))]
    donor_fixtures.append(dict(today_month=today, typical_gift=typical_gift, gifts=[list(g) for g in gifts], out=score_donor(export, gifts, today, typical_gift)))
with open(os.path.join(OUT, "donor_fixtures.json"), "w") as f:
    json.dump(donor_fixtures, f)

print("model.json sha256:", hashlib.sha256(open(os.path.join(OUT, "model.json"), "rb").read()).hexdigest())
print(json.dumps({k: v for k, v in export["validation"].items() if k != "blend"}, indent=1))

# %% [markdown]
# ### The app's own code path, on real gift logs
#
# The model was fitted on summary fields the 1998 file provides (number of gifts, total, largest, last). The app
# never sees such fields. It computes them from a gift log with `features_from_gift_log`, and scores with
# `score_donor`. Is that the same thing?
#
# For about a fifth of the donors the file also lists every gift they ever made, with month and amount, among the
# replies to the 22 earlier mailings. For these donors we rebuild the gift log a shelter would hold, run it
# through the app's two functions, and compare with what the model saw in training.

# %%
when_h, amount_h = receipts(hold)
on_file = ~np.isnan(when_h) & ~np.isnan(amount_h)
whole_history = (on_file.sum(1) == hold.NGIFTALL.values) & (on_file.sum(1) > 0) & ~(on_file & (when_h >= REF)).any(1)
rows_w = np.flatnonzero(whole_history)
real_logs = [list(zip(when_h[r][on_file[r]].astype(int).tolist(), amount_h[r][on_file[r]].tolist())) for r in rows_w]
from_log = pd.DataFrame([features_from_gift_log(g, REF) for g in real_logs])[FEATURES]
in_file = Xh.iloc[rows_w].reset_index(drop=True)
same = np.isclose(from_log.values, in_file.values, rtol=1e-6, atol=1e-6)
print("%d of %d holdout donors (%.1f%%) have their whole gift history listed gift by gift" % (len(rows_w), n, 100 * len(rows_w) / n))
print("donors for whom the gift-log builder gives the same value as the file's own field, by feature (%):")
print(pd.Series(100 * same.mean(0), index=FEATURES).round(1).to_string())
print("all 20 features the same: %.1f%% of these donors" % (100 * same.all(1).mean()))

app_score = np.array([score_donor(export, g, REF, export["reference_typical_gift"])["expected"] for g in real_logs])
fit_score, rule_w, gift_w = S[OURS][rows_w], rule_h[rows_w], hd[rows_w]
print("\nexpected gift, app path against training path: correlation %.4f, largest relative difference %.3f, donors differing by more than 1%%: %d" % (
    np.corrcoef(app_score, fit_score)[0, 1], np.max(np.abs(app_score / fit_score - 1)), int((np.abs(app_score / fit_score - 1) > 0.01).sum())))
differ = np.abs(app_score / fit_score - 1) > 0.01
cap = export["clip_hi"][FEATURES.index("max")]
has_large_gift = np.array([max(a for _, a in g) > cap for g in real_logs])
print("of those %d donors, %d have a field that does not match and %d have a gift above $%.0f, which the app counts as $%.0f; neither: %d" % (
    differ.sum(), (differ & ~same.all(1)).sum(), (differ & has_large_gift).sum(), cap, cap, (differ & same.all(1) & ~has_large_gift).sum()))
rng_w = np.random.default_rng(51)
idx_w = [rng_w.integers(0, len(rows_w), len(rows_w)) for _ in range(N_BOOT)]
log_path_rows = []
for share in SHARES:
    v = {"rule": per_1000(rule_w, gift_w, share), "training path": per_1000(fit_score, gift_w, share), "app path": per_1000(app_score, gift_w, share)}
    gap = np.array([per_1000(app_score[i], gift_w[i], share) - per_1000(rule_w[i], gift_w[i], share) for i in idx_w])
    log_path_rows.append(dict(asked=f"top {share:.0%}", **v, app_minus_rule=v["app path"] - v["rule"], lo=np.percentile(gap, 2.5), hi=np.percentile(gap, 97.5)))
log_path = pd.DataFrame(log_path_rows)
print("\ndollars per 1,000 asks on these donors:")
print(log_path.round(0).to_string(index=False))

# For a replay through the app's own JavaScript (scripts/replay-gift-logs.mjs). Off unless asked for: the file holds
# gift histories from the KDD file, which must not be published, so it is never written on Kaggle or into the repository.
if os.environ.get("SECOND_GIFT_DUMP_LOGS"):
    with open(os.path.join(OUT, "kdd_gift_logs_private.json"), "w") as f:
        json.dump(dict(today_month=int(REF), donors=[dict(gifts=[list(g) for g in log], gift=float(v)) for log, v in zip(real_logs, gift_w)]), f)
    print("wrote %d gift histories for the JavaScript replay (not for publication)" % len(real_logs))

print("\nA gift that grows must never lower the prediction. One past gift, 18 months ago, typical gift 30:")
for amount in (10, 30, 100, 300, 1000, 10000, 100000):
    out = score_donor(export, [(REF - 18, float(amount))], REF, 30.0)
    print("  gift %7d -> chance %.4f, size %8.2f, expected %.3f" % (amount, out["chance"], out["size"], out["expected"]))

# %% [markdown]
# **What this shows.**
#
# * The app's feature builder reproduces the file's own fields for 99.8% of these 19,879 donors, on all 20
#   features. The rest are donors whose "last gift" fields in the file do not match their listed gifts.
# * Scored through the app's code path, these donors raise the same money as when scored the way the model was
#   fitted: the two differ by USD 1 to 9 per 1,000 asks at every list size. The 60 donors whose score moves by more
#   than 1% are the 43 whose fields do not match and 17 with a gift above USD 100, which the app counts as USD 100.
# * On this fifth of the file alone, the model is not clearly ahead of the hand rule: every interval includes
#   zero. These are newer donors with short histories, and the group is a fifth the size of the holdout. Read
#   this as a check of the code path, not as a second estimate of what the model is worth.
# * A gift above the largest the model knows no longer lowers the prediction. The predicted chance is not
#   monotone in the amount: it falls, then rises a little once some features reach their limits. The predicted
#   gift size and the expected gift never fall.

# %% [markdown]
# ### Three things that have been called "the hand rule"
#
# Many donors share the same largest gift, so "largest ever gift first" leaves large groups of equals, and the
# end of a list usually falls inside one. Who is taken from such a group changes the money. Every table in this
# notebook shares the places among equals, which is what picking among them at random gives on average. That is
# the hand rule a group could follow with no model at all, and it is the baseline of our results.
#
# The app's "largest past gift" switch did something else until 24 December 2026: among equals it took the donor
# with the higher model estimate first. That is a hand rule with the model's help. A re-test of our results
# pointed this out, and it was right about the code. The switch now takes the more recent giver first among
# equals, which needs no model, and the app's own comparison panel uses the same plain rule. The three are
# reported apart here, on three sets of donors, so that nobody has to guess which one a figure refers to.

# %%
def ties_to(first, then):
    """`first` decides. Among donors with the same `first`, the larger `then` goes first. What is still equal is shared."""
    return rankdata(first, method="dense") + (rankdata(then, method="average") - 0.5) / len(then)


PLAIN, RECENT, HELPED, BLEND = ("largest gift first, equals share the places (the baseline of this notebook)",
                                "largest gift first, the more recent giver first among equals (the app's switch now)",
                                "largest gift first, the higher model estimate first among equals (the app's switch until 24 Dec 2026)",
                                "model and hand rule together (the app's default)")


def rule_readings(name, model_score, rule_score, months_since_gift, gift, seed, share=0.2):
    scores = {PLAIN: rule_score, RECENT: ties_to(rule_score, -months_since_gift), HELPED: ties_to(rule_score, model_score), BLEND: blend(model_score, rule_score, BLEND_W)}
    r = np.random.default_rng(seed)
    boot = {k: np.empty(N_BLEND) for k in scores}
    for j in range(N_BLEND):
        i = r.integers(0, len(gift), len(gift))
        for k, v in scores.items():
            boot[k][j] = per_1000(v[i], gift[i], share)
    rows = []
    for k, v in scores.items():
        row = dict(donors=name, n=len(gift), ranking=k, dollars=per_1000(v, gift, share))
        if k != BLEND:
            row.update(blend_minus=per_1000(scores[BLEND], gift, share) - row["dollars"], lo=np.percentile(boot[BLEND] - boot[k], 2.5), hi=np.percentile(boot[BLEND] - boot[k], 97.5))
        rows.append(row)
    return rows


readings = pd.DataFrame(
    rule_readings("KDD holdout", S[OURS], rule_h, Xh.recency_m.values, hd, 90)
    + rule_readings("KDD holdout, donors with every gift listed (scored by the app's code path)", app_score, rule_w, from_log.recency_m.values, gift_w, 91)
    + rule_readings("Karlan-List, test half", model_b, rule_b, months_b, gift_b, 92))
print("Top 20%% asked: dollars per 1,000 asks, and the app's default minus each reading of the hand rule (95%% interval, %d draws)" % N_BLEND)
for name, t in readings.groupby("donors", sort=False):
    print("\n%s (%d donors)" % (name, t.n.iloc[0]))
    for r in t.itertuples():
        print("  %-104s %5.0f%s" % (r.ranking, r.dollars, "" if r.ranking == BLEND else "   default minus this: %+4.0f (%+.0f to %+.0f)" % (r.blend_minus, r.lo, r.hi)))

# %% [markdown]
# **Reading this.**
#
# * *The whole KDD holdout.* Who is taken among equals matters here. The plain rule raises USD 1,126 per 1,000 asks,
#   the rule with the more recent giver first USD 1,130, and the rule with the model's help USD 1,152. The app's default
#   order is ahead of all three, by USD 74, 71 and 48, and each interval excludes zero. Against the helped rule the
#   lead is a third smaller, which is why that rule should not be called a hand rule. (The first interval, USD 36 to
#   117, is not the USD 35 to 118 of section 7 because it comes from other bootstrap draws.)
# * *The fifth of the holdout whose every gift is listed, through the app's code path.* The three readings are
#   the same within a dollar, and the default order's lead of about USD 20 is not clear: every interval includes
#   zero. This agrees with what the cell above found for the model alone on these donors.
# * *The second organisation's test half.* The three readings are the same within a dollar again, and the default
#   order's USD 85 is not clear against any of them.
#
# What we take from this. The baseline of our results is the plain rule, and it is the right one to name: it is
# what a group can do with a spreadsheet. The app's switch is now that rule with the more recent giver first among
# equals, which on these three sets of donors is worth between minus one and plus four dollars per 1,000 asks.
#
# **The same donors through the pages' own JavaScript.** The middle row above uses a Python copy of the app's
# scoring. On 24 December 2026 we also ran the app's own `planAsks()` on the same 19,879 gift histories, with
# `node scripts/replay-gift-logs.mjs`. That run is not part of this notebook: it needs Node, and it reads a file
# of gift histories that this notebook writes only when `SECOND_GIFT_DUMP_LOGS=1` is set and that must not be
# published. Anybody with the KDD file can repeat it. What it found, in dollars per 1,000 asks at the top 20%
# (3,974 asks; 5 donors may not be asked at all):
#
# | Order | No rescaling | Amounts rescaled by this file's typical gift, as a page does |
# |---|---|---|
# | Plain hand rule, equals share the places | 776 | 776 |
# | The switch as it is now | 775 | 775 |
# | The switch as it was (equals by the model's estimate) | 775 | 799 |
# | Model alone | 828 | 840 |
# | The app's default order | 795 | 807 |
# | Default minus plain hand rule (95% interval) | +19 (-51 to +88) | +31 (-37 to +97) |
#
# With no rescaling the JavaScript gives the figures of the Python row above, to the dollar, which is a second
# check that the pages and this notebook score alike. With the rescaling a page applies, the default order's lead
# is USD 31, and its interval includes zero as well. The switch gave the same list with the model loaded and with no
# model at all.
#
# One thing this replay taught us. Of these 19,879 donors, 14,059 have exactly the same gift history as at least
# one other donor, so the app can tell them apart by nothing but their id, and 396 such equals sit where the
# default list ends. Which of them fall inside the list moves the result by tens of dollars: with the ids of our
# file the list of whole people raises USD 817, and a re-test that numbered the same donors differently reported
# USD 844. Neither is wrong and neither is the answer. The figures in the table let equals share the places, which
# is what any numbering gives on average. For a group using the app the id order does no harm, since equals are
# equally worth asking. For a measurement it is noise, and a single list of whole people should not be quoted.

# %% [markdown]
# ### Is the live demo running this model?
#
# The cell fetches the model file the live demo serves and compares it with the one this run has just written.
# It answers three questions one by one, because they are different questions:
#
# 1. **Is it the same file?** Byte for byte. Only a run with the same library versions writes the same bytes.
#    The versions the shipped file was built with are printed below and pinned in `notebook/requirements.txt`.
# 2. **Are the numbers the same?** With other library versions the fit stops a hair's breadth elsewhere. The cell
#    prints the largest difference in any holdout donor's expected gift.
# 3. **Are the decisions the same?** Do the two files put the same donors in the top 20%, by the model alone and
#    by the app's default order, and does the replay bring in the same money? This is what the claim "the demo
#    runs the model validated here" rests on.
#
# The last line is a verdict built from those three, and it says which of them it rests on. If the demo's address
# cannot be reached from where the notebook runs, the cell reads the same file from the branch of the public
# repository that the demo is served from, and says so. (Set `SECOND_GIFT_LIVE_MODEL` to a file path to check a
# local copy instead.)

# %%
import platform
import scipy
import sklearn

BUILT_WITH = {"python": "3.13.18", "numpy": "2.5.3", "pandas": "3.0.5", "scikit-learn": "1.10.0", "scipy": "1.18.1"}   # the run that wrote the shipped file
RUNNING = {"python": platform.python_version(), "numpy": np.__version__, "pandas": pd.__version__, "scikit-learn": sklearn.__version__, "scipy": scipy.__version__}
print("this run:                       ", ", ".join(f"{k} {v}" for k, v in RUNNING.items()))
print("the shipped file was built with:", ", ".join(f"{k} {v}" for k, v in BUILT_WITH.items()), "(the same)" if RUNNING == BUILT_WITH else "(not the same as this run)")

LIVE_MODEL = os.environ.get("SECOND_GIFT_LIVE_MODEL", "https://jiangboyu66.github.io/kaggle-pet/model/model.json")
PUBLISHED_BRANCH = "https://raw.githubusercontent.com/jiangboyu66/kaggle-pet/gh-pages/model/model.json"
NUMBERS_CLOSE = 1e-4      # one part in 10,000 of a donor's expected gift: far below anything that moves a list
for where in dict.fromkeys([LIVE_MODEL, PUBLISHED_BRANCH]):
    try:
        raw = urllib.request.urlopen(where, timeout=30).read() if where.startswith("http") else open(where, "rb").read()
    except Exception as err:
        print("could not read", where, "from here:", err)
        continue
    live = json.loads(raw)
    print("\nmodel file checked:", where)
    print("its version: %s, blend weight: %s" % (live.get("version"), live.get("blend_weight")))
    same_settings = live.get("blend_weight") == export["blend_weight"] and live.get("features") == export["features"]

    here = open(os.path.join(OUT, "model.json"), "rb").read()
    same_file = hashlib.sha256(raw).hexdigest() == hashlib.sha256(here).hexdigest()
    print("\n1. the same file?       %s (sha256 there %s, here %s)" % ("yes" if same_file else "no", hashlib.sha256(raw).hexdigest()[:16], hashlib.sha256(here).hexdigest()[:16]))

    there_e, here_e = score_json(live, Xh), score_json(export, Xh)
    worst = float(np.max(np.abs(there_e / here_e - 1)))
    print("2. the same numbers?    largest difference in any donor's expected gift, over %d holdout donors: %.2e (%s)" % (
        n, worst, "none" if worst == 0 else "within one part in 10,000" if worst < NUMBERS_CLOSE else "MORE than one part in 10,000"))

    k20 = max(int(n * 0.2), 1)
    orders = {"model alone": (there_e, here_e), "the app's default order": (blend(there_e, rule_h, live.get("blend_weight", BLEND_W)), blend(here_e, rule_h, export["blend_weight"]))}
    same_lists = same_money = True
    for label, (there, mine) in orders.items():
        moved = int(round(float(np.abs(top_weights(there, k20) - top_weights(mine, k20)).sum()) / 2))
        there_money, my_money = per_1000(there, hd, 0.2), per_1000(mine, hd, 0.2)
        same_lists, same_money = same_lists and moved == 0, same_money and round(there_money, 2) == round(my_money, 2)
        print("3. the same decisions?  %-24s top 20%% (%d donors): %d differ; dollars per 1,000 asks $%.2f there, $%.2f here" % (label + ",", k20, moved, there_money, my_money))

    if same_file:
        print("\nsame model: yes. The demo serves the very file this run wrote.")
    elif same_settings and worst == 0 and same_lists and same_money:
        print("\nsame model: yes. Every prediction is identical (point 2), so the coefficients are the same. The two files differ elsewhere: in the tables of results they carry, or in their version line.")
    elif same_settings and worst < NUMBERS_CLOSE and same_lists and same_money:
        print("\nsame model: yes, refitted with other library versions. The file differs by rounding (point 2); it asks the same donors and the replay brings in the same money (point 3).")
    else:
        print("\nsame model: NO. See the points above: the demo is not serving the model of this notebook.")
    break

# %% [markdown]
# ## 11. Limits
#
# ### What was fixed before we looked, and what was not
#
# A result means less if the test was chosen after seeing how it came out. This table says, for each part of the
# analysis, what had already been seen when it was decided. The order of events is the order of the saved
# versions of this notebook in the repository.
#
# | Part of the analysis | What had been seen when it was decided | How to read the result |
# |---|---|---|
# | Learning and validation split of the KDD file | Nothing. The 1998 organisers made the split | Fixed in advance |
# | The measure (dollars per 1,000 asks) and the list sizes 10%, 20%, 30%, 50% | Set in the first saved version, before any ranking was scored on the second organisation | Fixed before section 7, not changed since |
# | 20 features instead of 9 | An earlier 9-feature version had already been scored on the KDD holdout, where it led the best hand rule by 5% to 7% | **Not a blind look.** Cross-validation inside the learning set picks the same variant (section 3), but the holdout in section 4 is a set we had seen before |
# | Two-part model, not a classifier or boosting | All three scored side by side on the holdout (section 4); two-part and boosting also in cross-validation (section 3) | All are reported, including the ones we dropped |
# | Scoring by the 1998 competition's rule | The rule and the USD 0.68 a letter are the competition's own | An outside yardstick |
# | Second organisation, 7-feature model fitted on KDD only | The KDD results. The Karlan-List file had been opened once before, for the matching-grant question in section 9 | A first look for this model, and the one that showed it failing |
# | Ranking by model and hand rule together, by position | Both files in full | **Thought of after the failure.** Not a blind test |
# | The weight 0.5 | Set by the rule in section 7 on development data, by someone who had seen everything | Not changed since it was first set |
# | The eight comparisons | List sizes and test halves were fixed when the blend was introduced | The 99% intervals, the words "only just" and the 2,000 draws were added after a first reading |
# | Whole second file; donors 4 to 27 months after their last gift | Everything above | Added because a review asked. Extra looks |
# | Every list size; the 10%, 20%, 40% table | Everything above | Added late, at the project owner's request. Extra looks |
# | The donors the app would ask (last gift 3 to 36 months); three readings of "the hand rule" | Everything above, and a re-test of the published results | Added on 24 December 2026 because that re-test asked. Extra looks |
# | Gifts counted at no more than USD 100, 50, 25 | Everything above | Added last. A check on the main results, not a new test |
# | The thresholds of the two checks (100 asks, 10,000 asks) | Chosen from the tables in section 8 | Choices, not test results |
# | The pilot in section 8 | Nothing has been run | A proposal |
#
# ### What is fixed for the next file
#
# The table above cannot be made blind after the fact. What can be done is to fix now what a further file will
# be scored by, so that the next result is one. For a third organisation, or a later period of these two, the
# following are fixed as of this version of the notebook (24 December 2026), and such a file is to be scored once:
#
# * **The order:** the mean of a donor's position under the model's expected money and under "largest ever gift
#   first", weight 0.5, as exported in section 10. If a file has no single gifts, the 7-feature model of section 7,
#   and that is then a test of the smaller model only.
# * **Who is on the list:** last gift at least 90 days and at most 36 months before the appeal, as in the app,
#   set aside first; positions are then worked out among those who are left.
# * **The hand rule it is measured against:** largest ever gift first, with equals sharing the places (the plain
#   rule of section 10). The rule that takes the more recent giver first among equals is shown beside it.
# * **Amounts:** rescaled by the ratio of typical gifts, as in the app.
# * **The measure:** money raised per 1,000 asks when the top 20% are asked, as the difference to "largest ever
#   gift first", with a 95% interval from 2,000 paired bootstrap draws of the same donors.
# * **Beside it, always:** random order, the hand rule, the model alone, the blend; expected against actual
#   share of givers; the same difference for last gifts of 3 to 4, 4 to 27 and 27 to 36 months; and with no gift
#   counted above the file's 95th percentile.
#
# No such file has been scored. Until one is, the blend's lead is a result found by people who had seen the data.
#
# We looked for one on 24 December 2026, after this list was written, and found none that is public, clearly
# licensed and lists past donors one by one: the copies on public code hosts are the first organisation's file
# again or made-up data, and the archive that holds the second file could not be searched that day. The search
# was short and proves little. An organisation can also be its own third file: the same comparison can be run
# on its own records, where the order is made from gifts up to a chosen day and scored by the gifts after it.
#
# ### What the results do not show
#
# * **Place and time.** Both organisations are American; the letters were paper, in 1997 and 2005. Malaysian
#   donors giving by DuitNow QR in 2027 may behave differently from both. Section 7 shows how much two donor bases
#   in the same country can differ, which is why the app ranks by the blend and not by the model.
# * **The second organisation tests a smaller model.** Its file has four history fields, so the transfer test uses
#   a 7-feature version of the model. The shipped 20-feature model has only been tested on KDD donors.
# * **The blend was not found blind.** Its form was chosen after seeing both files, and its weight was set by
#   someone who had seen them too. In one cut of the second file made afterwards it is behind the hand rule at
#   the top 20%, only just (section 7). On the donors the app would actually ask there, the difference at the
#   top 20% turns from plus to minus and nothing is clear either way (section 7). A third organisation would be
#   the real test.
# * **Response, not cause.** In both files everyone was asked, so the model predicts who gives when asked. It
#   cannot say how much of that money the ask itself brought in, and some of these donors would have given
#   anyway. Only an organisation that leaves a random part of its file un-asked can measure that.
# * **The level.** How many people answer did not carry over (section 8). The app asks the fundraiser for their
#   own level and measures it from their results. Until they have about 100 asks, the amounts shown are rough.
# * **Currency.** The app rescales amounts so that a group's typical gift lines up with the typical gift in the
#   training data. That is an assumption, not a result.
# * **Population.** Almost everyone in the KDD file last gave 13 to 24 months before the mailing, and nobody
#   under 4 or over 27. The model has not been tested on recent or long-gone donors of that organisation.
# * **The code path.** The check in section 10 covers the fifth of donors whose every gift is listed. For the
#   rest, the file's summary fields include gifts we cannot see one by one.
# * **One appeal.** We see the response to a single mailing. We cannot say when to ask or how often.
# * **Amounts and matching.** Not modelled, for the reasons in section 9.
# * **No field test.** Nothing here has been tried with PetFinder.my donors. Every payment in the demo is simulated.

# %% [markdown]
# ## 12. The cost table of the write-up, from one formula
#
# The write-up gives what 1,000 eligible past donors could bring in a month, in ringgit. Those figures are
# scenarios, not results: nobody has measured how Malaysian donors answer. This section works them out from one
# small function, so that anyone can change an assumption and see what follows. The app has the same function
# (`scenario` in `site/js/core/rules.js`); the cases and results below are written to `scenarios.json`, and a
# test in the repository holds the app's sums to within one sen of these.
#
# Of the people asked, a share open the link and a share of those pay. The provider keeps its fee, a small part
# is refunded, and each message has a price. The last column asks a different question: if some of these donors
# would have given that month anyway, how much did the ask itself bring in? Neither of our two files can answer
# that (section 11), so the share is an assumption here. Where fewer people give than that share, all of the
# giving is counted as giving that would have happened anyway, and the ask brought in nothing but its own cost.

# %%
def scenario(asked, open_share, pay_share, gift_rm, fee_share=0.015, refund_share=0.005, message_rm=0.0, natural_share=0.0):
    response = open_share * pay_share
    gross = asked * response * gift_rm
    keep = 1 - fee_share - refund_share
    messages = asked * message_rm
    return dict(response=response, gifts=asked * response, gross_rm=gross, fees_rm=gross * fee_share, refunds_rm=gross * refund_share,
                messages_rm=messages, net_rm=gross * keep - messages,
                extra_net_rm=asked * max(0.0, response - natural_share) * gift_rm * keep - messages,
                break_even_response=message_rm / (gift_rm * keep))


# 200 of 1,000 eligible donors are asked once. Opening and paying shares and average gifts as in the write-up.
CASES = {"Floor": dict(open_share=0.0048, gift_rm=30), "Low": dict(open_share=0.025, gift_rm=20),
         "Mid": dict(open_share=0.15, gift_rm=30), "High": dict(open_share=0.425, gift_rm=50)}
CHANNEL_RM = {"no message cost": 0.0, "email": 0.08 / 200, "WhatsApp": 0.35}   # per message; the WhatsApp price is an assumption
NATURAL = 0.008   # assumed: 0.8% of those asked would have given that month without the ask
scenario_rows, scenario_cases = [], []
for case, c in CASES.items():
    for channel, price in CHANNEL_RM.items():
        args = dict(asked=200, open_share=c["open_share"], pay_share=0.12, gift_rm=c["gift_rm"], message_rm=price, natural_share=NATURAL)
        r = scenario(**args)
        scenario_cases.append(dict(case=case, channel=channel, args=args, result=r))
        scenario_rows.append(dict(case=case, channel=channel, gifts_per_100_asks=round(100 * r["response"], 2), gross=round(r["gross_rm"], 2),
                                  net=round(r["net_rm"], 2), net_if_some_would_give_anyway=round(r["extra_net_rm"], 2) + 0.0))
scenario_table = pd.DataFrame(scenario_rows)
print(scenario_table.to_string(index=False))
mid_whatsapp = scenario(asked=200, open_share=0.15, pay_share=0.12, gift_rm=30, message_rm=0.35, natural_share=NATURAL)
print(f"\nA paid message at RM 0.35 pays for itself only when more than {100 * mid_whatsapp['break_even_response']:.2f} in 100 give a RM 30 gift "
      f"because they were asked. In the Mid case 1.8 in 100 give; if 0.8 of them would have given anyway, "
      f"200 WhatsApp messages bring in RM {mid_whatsapp['extra_net_rm']:.2f}, a loss.")
assert abs(scenario(200, 0.15, 0.12, 30)["net_rm"] - 105.84) < 0.005 and abs(mid_whatsapp["extra_net_rm"] + 11.20) < 0.005
with open(os.path.join(OUT, "scenarios.json"), "w") as f:
    json.dump(dict(note="Scenarios, not results. 200 of 1,000 eligible donors asked once; shares and prices as in the write-up.", cases=scenario_cases), f, indent=1)
print("wrote scenarios.json with", len(scenario_cases), "cases")

