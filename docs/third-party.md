# Third-party data, software and services

What this project uses that we did not make: where it comes from, its licence, what it costs, whether it may be passed on, and how to check that you have the same thing. Last checked on 23 December 2026.

Our own code is MIT (`LICENSE`). Our own documentation is CC BY 4.0 (`docs/LICENSE.md`).

## Data

No data set is stored in this repository, in the model file, in the notebook's saved output or behind any download in the demo. The notebook downloads the two files below when it runs.

| | KDD Cup 1998 | Karlan and List (2007) |
|---|---|---|
| What it is | 191,779 lapsed donors of a US national veterans' organisation, one renewal mailing in 1997, with whether each gave and how much | 50,083 past donors of a US civil-liberties nonprofit, one fundraising letter in 2005, sent as a randomised experiment on matching grants |
| Source | https://kdd.ics.uci.edu/databases/kddcup98/kddcup98.html | Harvard Dataverse, https://doi.org/10.7910/DVN/27853, file "AER merged" in its original Stata format |
| Cost and access | Free. No account | Free. The notebook reads a public copy of the same file from GitHub and checks its fingerprints; Dataverse itself shows a short form before the download |
| Terms | The page's usage notes: users who produce results must notify the two contacts named there with a summary; authors must send them a copy of their work; teaching material must not name the sponsoring charity (it may say "a national veterans organization") | CC0 1.0, as stated on the Dataverse page |
| What we do about the terms | We describe the charity only as "a US national veterans' organisation". The notice is the project owner's to send; the text is in `docs/zh/todo-for-owner.md` | Nothing is required. We cite the paper |
| Passed on by us? | No | No |
| Used for | Fitting the model (learning set) and testing it (the organisers' validation set) | Testing only. No model was fitted on it |

**Fingerprints of the files the committed notebook run used (SHA-256).**

| File | Bytes | SHA-256 |
|---|---|---|
| `cup98lrn.zip` | 36,468,735 | `9517071741c689cf9a27aad4a84d453dc9675d2b2981f90d16a776457daf15bf` |
| `cup98LRN.txt` (inside it) | 117,167,952 | `c78ad05586df98dee365a7c9b941bcbe10d9e0a7716cadb3318855371e1137b9` |
| `cup98val.zip` | 36,763,018 | `3112e81cc1d830a534078e65b93067805b199848a35fd41db32f1a4286dbab96` |
| `cup98VAL.txt` (inside it) | 117,943,347 | `d1e41ebca19e1681ddd5c405ffb3ad709e892cc1db43b373fca1d134c77f8505` |
| `valtargt.txt` | 1,104,529 | `6d2051306c319fa0771bbc3758ad4fde3f521dee58898927629d2a7dc9b09c4c` |
| `AER merged.dta` | 5,367,918 | `7d13b9c4394c567a663c9eed27e1212204b65fe284f64edc772d7f61bdb330b5` (MD5 `b593034c5509bf14601ea3d8446a4850`, the value Dataverse lists) |

The notebook refuses a Karlan–List file whose fingerprints differ. It does not check the KDD files' fingerprints; it prints their sizes and response rates, which should read 95,412 and 96,367 rows and 5.08% and 5.06%.

**The competition's own data.** The PetFinder.my starter data (Adoption Prediction, Pawpularity) is not used by the model, is not in this repository, and no pet from it is shown in the demo or the film. The demo's animals are fictional and drawn as emoji.

**Figures quoted from published studies.** M+R Benchmarks 2025 (email click-through 0.48%, donation page completion 12%), used only for the lowest case in `docs/unit-economics.md`. Price lists (Billplz, HitPay, Amazon SES, Cloudflare, GitHub Pages, the WhatsApp rate as reproduced by a reseller) are named with the date read in that document.

## Software

Nothing here is under a licence that forbids commercial use. There are no pretrained weights and no hosted models.

| Used in | Package | Version in the committed run | Licence |
|---|---|---|---|
| The product in the browser | none | | The site is hand-written HTML, CSS and JavaScript with no library. It carries one font file of its own (see Font, below) and asks no other site for anything |
| The server | none at run time | | It uses what the Workers runtime provides (`fetch`, Web Crypto, `node:crypto`) |
| Deploying the server | wrangler | 4.176.2 (`^4.45.0` asked for) | MIT OR Apache-2.0 |
| Browser tests and the film | playwright-core | 1.63.0 | Apache-2.0 |
| The film only | ffmpeg | 6.1.1 | LGPL/GPL. A tool we run; no part of it is distributed |
| Cutting the font down, once | fonttools, brotli | 4.69.1, 1.2.1 | MIT, MIT. Tools we ran; no part of them is distributed |
| Notebook | Python | 3.13.18 | PSF |
| | numpy | 2.5.3 | BSD-3-Clause |
| | pandas | 3.0.5 | BSD-3-Clause |
| | scikit-learn | 1.10.0 | BSD-3-Clause |
| | scipy | 1.18.1 | BSD-3-Clause |
| | matplotlib | 3.11.2 | Matplotlib licence (BSD-style) |
| | lightgbm | 4.7.0 | MIT. Used for the comparison we report and then dropped; not in the product |
| | jupytext, nbconvert | 1.19.8, 7.18.0 | MIT, BSD-3-Clause. Used to turn the `.py` source into the executed `.ipynb` |
| Tests and scripts | Node.js | 22.24.0 | MIT |
| What GitHub runs (`.github/workflows/`) | actions/checkout, actions/setup-node | v7 (7.0.1 and 7.2.0 on 23 December 2026) | MIT, MIT |

## Font

The headings are set in **DM Serif Display** (Colophon Foundry for DeepMind, copyright Adobe 2014–2017 and Google 2019), under the SIL Open Font License 1.1. The licence allows use, change and redistribution, including in commercial products, as long as the copyright notice and the licence travel with the font and it is not sold on its own. Its only reserved name is "Source", which we do not use. The rest of the text is in whatever font the visitor's device already has.

| | |
|---|---|
| Source | The Google Fonts collection, https://github.com/google/fonts, folder `ofl/dmserifdisplay/`, which records the designers' repository https://github.com/googlefonts/dm-fonts at commit `027cea4e4f45827128860a4dec7b9a0852a295d7`. Font version 5.200 |
| Cost and access | Free. No account |
| What we ship | `site/fonts/dm-serif-display-latin.woff2`: the regular style cut down to 196 glyphs (Basic Latin, Latin-1 letters, common punctuation), 14,424 bytes. The licence is beside it, `site/fonts/DM-Serif-Display-OFL.txt` |
| Passed on by us? | Yes, as the licence allows: the cut-down file, with the licence, is in this repository and is served by the demo. The page fetches it from the demo's own address, never from a font service |
| Where it remains under its own licence | The font stays under the OFL. Our MIT licence covers our code, not this file |

| File | Bytes | SHA-256 |
|---|---|---|
| `DMSerifDisplay-Regular.ttf` (the source, not in this repository) | 76,580 | `8cc3643535edf039aa5d95440a8542735e9197e4f4b8d9303e980fefbf5ab616` |
| `site/fonts/dm-serif-display-latin.woff2` | 14,424 | `6f37ffd4a1a072115be633827d45ea0df3f59a8be57bd11f6404258d6f9dd089` |
| `site/fonts/DM-Serif-Display-OFL.txt` | 4,605 | `a3e5cdd67d4571dd0a24fcc968de0efde7ae97ef752daf0906e4767619dd7231` |

To make the same file again from the source:

```
pyftsubset DMSerifDisplay-Regular.ttf --output-file=dm-serif-display-latin.woff2 --flavor=woff2 \
  --unicodes="U+0020-007E,U+00A0,U+00A3,U+00A9,U+00AB,U+00B7,U+00BB,U+00C0-00FF,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026,U+2022" \
  --layout-features='kern,liga,lnum,pnum,tnum,onum' --no-hinting --desubroutinize
```

**The mark.** The small bow in the page header, the tab icon, the thank-you card and the film's closing card is our own drawing, kept as one SVG in `site/css/style.css` (`--mark`), under this repository's MIT licence.

## Services

| Service | Used for | Plan | Terms the owner accepts | State |
|---|---|---|---|---|
| GitHub Pages | The static demo | Free | GitHub's terms; Pages is not for sites that run as an online business or handle sensitive transactions, which is why a real deployment must move (`docs/handover.md`) | In use |
| Cloudflare Workers and D1 | The server | Free | Cloudflare's terms, accepted by whoever deploys | Deployed on 23 December 2026 in the owner's account, on the free plan; the public demo uses it |
| Billplz sandbox | Test payments through a provider's test environment | Free sandbox account | Billplz's terms, accepted by whoever opens the account | Adapter written; **not run against the real sandbox** |
| GitHub Actions | The unit tests and the browser-only flow on every push; the hourly watch on the public demo (`scripts/monitor.mjs`) | Free for public repositories | GitHub's terms | Tests: in use since 23 December 2026. Watch: runs by the hour once its file is on the default branch |
| Kaggle Notebooks | Running the notebook publicly | Free | Kaggle's terms and the competition rules | **Not run there yet** |

No service is called by the product at run time in browser-only mode. In server mode the pages call only the project's own server.

## Reproducing the numbers

```sh
pip install numpy pandas scikit-learn scipy matplotlib lightgbm jupytext nbconvert
jupytext --to notebook notebook/second_gift_model.py
jupyter nbconvert --to notebook --execute --inplace notebook/second_gift_model.ipynb
```

The run takes about four minutes on a CPU and needs internet access for the two downloads, or the files in a folder named by `SECOND_GIFT_DATA`. It writes `model.json` and four fixture files to `SECOND_GIFT_OUT` (default `out/`). Random draws use fixed seeds. On our machine two full runs gave the same outputs, and the exported files are byte for byte the ones in `site/model/` and `tests/fixtures/`. Other versions of the packages may change the last digits; `npm test` then says so, because it compares the JavaScript with the fixture files to nine significant digits.
