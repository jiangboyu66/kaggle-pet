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

**The competition's own data.** The PetFinder.my starter data (Adoption Prediction, Pawpularity) is not used by the model, is not in this repository, and no pet from it is shown in the demo or the film. The demo's animals are fictional and are shown as drawings from an open-source set (The look, below), not as photographs.

**Figures quoted from published studies.** M+R Benchmarks 2025 (email click-through 0.48%, donation page completion 12%), used only for the lowest case in `docs/unit-economics.md`. Price lists (Billplz, HitPay, Amazon SES, Cloudflare, GitHub Pages, the WhatsApp rate as reproduced by a reseller) are named with the date read in that document.

## Software

Nothing here is under a licence that forbids commercial use. There are no pretrained weights and no hosted models.

| Used in | Package | Version in the committed run | Licence |
|---|---|---|---|
| The product in the browser | none | | The site is hand-written HTML, CSS and JavaScript with no library and no build step. It carries a palette, one font file, fifteen icons and seven drawings that others made (see The look, below) and asks no other site for anything |
| The server | none at run time | | It uses what the Workers runtime provides (`fetch`, Web Crypto, `node:crypto`) |
| Deploying the server | wrangler | 4.176.2 (`^4.45.0` asked for) | MIT OR Apache-2.0 |
| Browser tests and the film | playwright-core | 1.63.0 | Apache-2.0 |
| The film only | ffmpeg | 6.1.1 | LGPL/GPL. A tool we run; no part of it is distributed |
| Cutting the font down, once | fonttools, brotli | 4.69.1, 1.2.1 | MIT, MIT. Tools we ran; no part of them is distributed |
| Saving the drawings as WebP, once | Pillow | 13.0.0 | MIT-CMU. A tool we ran; no part of it is distributed |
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

## The look: palette, font, icons, drawings

The pages were given a new look on 23 December 2026 after the owner asked for one modelled on open-source projects on GitHub. Four things in the site were made by others. Each is under a licence that allows commercial use, each is free and open to any entrant, and each one's notice is in the site beside the file that carries it. Nothing is fetched from another site when a page loads.

### Palette

The colours follow **PawPath** (https://github.com/xiaoyixuan0308-cyber/pawpath-shelter-management), an open-source shelter management product under the MIT licence, copyright 2026 Yixuan (Aaron) Xiao; 154 stars when read on 23 December 2026.

| | |
|---|---|
| What we took | About twenty colour values from its token file `src/app/globals.css`: the grey-blue page, the sage greens, the apricots and the tints for notes. They are the variables at the top of `site/css/style.css`. Some of ours were made darker so that text passes 4.5:1 |
| What we did not take | Its code, its components, its layout files and its animal photographs. Its rounded cards and pill buttons were followed by eye, which is a style and not a copy |
| Cost and access | Free. No account |
| Passed on by us? | The colour values, yes, inside our stylesheet, with its notice at `site/css/LICENSE-pawpath.txt` as the MIT licence asks |

| `site/css/LICENSE-pawpath.txt` | 1,076 | `fff54f0ffa190da2e660c6ff5f928974c181edf405aa4997c6fe620b300908f6` |

Two other projects were read for how a donation page is laid out, and nothing of them is in this repository: `podkrepi-bg/frontend` (MIT, 191 stars) and `karmacircleCommunity/KarmaCircle` (MIT, 401 stars). Only their README files were opened.

### Font

The headings are set in **Geist** Bold (copyright 2023 Vercel, in collaboration with basement.studio), under the SIL Open Font License 1.1. The licence allows use, change and redistribution, including in commercial products, as long as the copyright notice and the licence travel with the font and it is not sold on its own. It names no reserved font name. The rest of the text is in whatever font the visitor's device already has.

| | |
|---|---|
| Source | The npm package `geist`, version 1.10.0, https://registry.npmjs.org/geist/-/geist-1.10.0.tgz, file `dist/fonts/geist-sans/Geist-Bold.ttf`. Font version 1.900 |
| Cost and access | Free. No account |
| What we ship | `site/fonts/geist-bold-latin.woff2`: the bold style cut down to 210 glyphs (Basic Latin, Latin-1 letters, common punctuation). The licence is beside it, `site/fonts/Geist-OFL.txt` |
| Passed on by us? | Yes, as the licence allows: the cut-down file, with the licence, is in this repository and is served by the demo. The page fetches it from the demo's own address, never from a font service |
| Where it remains under its own licence | The font stays under the OFL. Our MIT licence covers our code, not this file |

| File | Bytes | SHA-256 |
|---|---|---|
| `geist-1.10.0.tgz` (the package, not in this repository) | 5,275,543 | `99d857a86c158a2b509beabc19cf3a2fc06526baf915a39d760a2a7f8c450d56` |
| `Geist-Bold.ttf` (the source, not in this repository) | 128,868 | `f911b9088a14bbc90214a8c0c69fed11320f6976fb9445a90029b2196879b2f8` |
| `site/fonts/geist-bold-latin.woff2` | 8,844 | `aead559ac12595393c4e168b40213751c42fda844a072aab664811c88cd9d40f` |
| `site/fonts/Geist-OFL.txt` | 4,368 | `930853ee1daa68554d9e35c8a9175affb74f699fad9a5da6ee5ebe76379d9137` |

To make the same file again from the source:

```
pyftsubset Geist-Bold.ttf --output-file=geist-bold-latin.woff2 --flavor=woff2 \
  --unicodes="U+0020-007E,U+00A0,U+00A3,U+00A9,U+00AB,U+00B7,U+00BB,U+00C0-00FF,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026,U+2022" \
  --layout-features='kern,liga,lnum,pnum,tnum,onum' --no-hinting --desubroutinize
```

### Icons

The fifteen small line icons (in the navigation, beside the section headings and on a few buttons) are from **Lucide** (https://lucide.dev), under the ISC licence, copyright 2026 Lucide Icons and Contributors. Some Lucide icons are derived from Feather and carry an MIT notice, copyright 2013 to the present Cole Bemis; both notices are in the copy of the licence we ship.

| | |
|---|---|
| Source | The npm package `lucide-static`, version 1.96.0, https://registry.npmjs.org/lucide-static/-/lucide-static-1.96.0.tgz, folder `icons/` |
| Which ones | `users`, `smartphone`, `receipt`, `book-open`, `file-spreadsheet`, `calendar-days`, `list-ordered`, `stethoscope`, `shield-check`, `sparkles`, `arrow-right`, `heart`, `chevron-down`, `paw-print`, `badge-check` |
| Cost and access | Free. No account |
| What we ship | Each icon's paths, unchanged, written into `site/css/style.css` as an SVG data URL (the variables `--i-…`) and used as a mask, so the page gives the colour and no icon file is fetched. The licence is beside the stylesheet, `site/css/LICENSE-lucide.txt` |
| Passed on by us? | Yes, as the licence allows, with its notice |

| File | Bytes | SHA-256 |
|---|---|---|
| `lucide-static-1.96.0.tgz` (the package, not in this repository) | 8,365,302 | `55faf332b704730797ac13af8158324f35ac6e700076f9850c537d342a21ee58` |
| `site/css/LICENSE-lucide.txt` | 3,208 | `b495047bd93a9b06913511076f504daba17d5bbeb3e0650f3bb53a4220329c57` |

### Drawn animals

The demo's animals are fictional, and each is shown as a drawing, not a photograph: seven pictures from Microsoft's **Fluent Emoji** (https://github.com/microsoft/fluentui-emoji), 3D style, under the MIT licence, copyright Microsoft Corporation. A drawing kept in the site looks the same on every device, which an emoji drawn by the visitor's own system does not.

| | |
|---|---|
| Source | The `main` branch as it stood on 23 December 2026, the 256 by 256 PNG in each emoji's `3D` folder. The checksums below pin the seven files |
| Cost and access | Free. No account |
| What we ship | The seven pictures in `site/img/`, saved again as WebP at the same size (Pillow, quality 84, method 6) and otherwise unchanged. The licence is beside them, `site/img/LICENSE-fluentui-emoji.txt` |
| Passed on by us? | Yes, as the licence allows, with its notice. They are in this repository and are served by the demo |
| Where they are used | The first page, the bills, the donor's page, the card a donor can download, the cover and the film. A rescuer's own photo of an animal replaces the drawing on that bill; the public demo asks for made-up pictures only |

| Source file | Bytes | SHA-256 | In the site | Bytes | SHA-256 |
|---|---|---|---|---|---|
| `assets/Dog/3D/dog_3d.png` | 33,878 | `27ce5eadb088d9c7a5658b6c3b6aa4484c7a75983e8e1a9988845a54f90f1bcb` | `site/img/dog.webp` | 6,200 | `d6ac463ef652d2c440e318f326870c0a77b2724c7dfb81b2bf81ad0b7a462327` |
| `assets/Dog face/3D/dog_face_3d.png` | 43,188 | `7db4c311218a47053e490ec53e7b3995bb83246b0d6992e135868a5220bb32e7` | `site/img/puppy.webp` | 4,470 | `a2bc4c3f37174ff8cc842c3023f9dbe9f1b76ad111535a77686f0cc4c47f4e51` |
| `assets/Cat/3D/cat_3d.png` | 33,603 | `5d3fcbbfb0be45d9be0ade47fe4eb1b97d33130fe67d46a8db697e434f13289b` | `site/img/cat.webp` | 6,118 | `a785993edd8811396a3f64aba22c2d8656ed3fe6eda8f35f4249f5900b1a694d` |
| `assets/Cat face/3D/cat_face_3d.png` | 37,653 | `d930f2aee8ae47cb3ca26f2594ddd15df42345d952b5903b776adf4a728860b5` | `site/img/kitten.webp` | 5,204 | `6c00b56f8fef7e50f1a9fb5ea15715f2db3b6673fa35196bd2beea9212cccf05` |
| `assets/Rabbit/3D/rabbit_3d.png` | 30,732 | `7562dc09000d602286688df3adf20a082250b7d944348cc5c76639fc5a9c9ca4` | `site/img/rabbit.webp` | 4,292 | `e2a935c2753aa52b75cdec9faea8f3f65ed2de4c5c54a373e616c01250a9cb30` |
| `assets/Bird/3D/bird_3d.png` | 32,043 | `eeb6e0a3a54f7b5ec2b32995a1062ba3380eebd5f9a00d7158f3cfbb978c31a2` | `site/img/bird.webp` | 4,780 | `6b61a8caaa5a7a18f3b86dad30d67643cc3795ee3c6a167d275e5b314e25e6c9` |
| `assets/Paw prints/3D/paw_prints_3d.png` | 26,997 | `4332fe23d9d3c6f0c5a91b26bc835b972301d9b50031a7365c176d3c5afbbf51` | `site/img/other.webp` | 5,534 | `9b64ded0dc993ddc549cb43fe0323be46142683a366bbce49d0f9b502ed04118` |

| `site/img/LICENSE-fluentui-emoji.txt` | 1,141 | `c2cfccb812fe482101a8f04597dfc5a9991a6b2748266c47ac91b6a5aae15383` |

**The mark.** The small bow in the page header, the tab icon, the thank-you card and the film's closing card is our own drawing, kept as one SVG in `site/css/style.css` (`--mark`), under this repository's MIT licence.

## Services

| Service | Used for | Plan | Terms the owner accepts | State |
|---|---|---|---|---|
| GitHub Pages | The static demo | Free | GitHub's terms; Pages is not for sites that run as an online business or handle sensitive transactions, which is why a real deployment must move (`docs/handover.md`) | In use |
| Cloudflare Workers and D1 | The server | Free | Cloudflare's terms, accepted by whoever deploys | Deployed on 23 December 2026 in the owner's account, on the free plan; the public demo uses it |
| Billplz sandbox | Test payments through a provider's test environment | Free sandbox account | Billplz's terms, accepted by whoever opens the account | Adapter written; **not run against the real sandbox** |
| GitHub Actions | The unit tests and the browser-only flow on every push; the hourly watch on the public demo (`scripts/monitor.mjs`) | Free for public repositories | GitHub's terms | Tests: in use since 23 December 2026. Watch: on `main` since 23 December 2026, 15:39 Malaysia time; the runs that a push started passed, and **no run started by the schedule had appeared by 19:24 that day** (`docs/handover.md`, part D) |
| Kaggle Notebooks | Running the notebook publicly | Free | Kaggle's terms and the competition rules | **Not run there yet** |

No service is called by the product at run time in browser-only mode. In server mode the pages call only the project's own server.

## Reproducing the numbers

```sh
pip install numpy pandas scikit-learn scipy matplotlib lightgbm jupytext nbconvert
jupytext --to notebook notebook/second_gift_model.py
jupyter nbconvert --to notebook --execute --inplace notebook/second_gift_model.ipynb
```

The run takes about four minutes on a CPU and needs internet access for the two downloads, or the files in a folder named by `SECOND_GIFT_DATA`. It writes `model.json` and four fixture files to `SECOND_GIFT_OUT` (default `out/`). Random draws use fixed seeds. On our machine two full runs gave the same outputs, and the exported files are byte for byte the ones in `site/model/` and `tests/fixtures/`. Other versions of the packages may change the last digits; `npm test` then says so, because it compares the JavaScript with the fixture files to nine significant digits.
