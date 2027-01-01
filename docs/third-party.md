# Third-party data, software and services

What this project uses that we did not make: where it comes from, its licence, what it costs, whether it may be passed on, and how to check that you have the same thing. Last checked on 23 December 2026; the shelter records and the licence of the KDD Cup data on 30 December 2026.

Our own code is MIT (`LICENSE`). Our own documentation is CC BY 4.0 (`docs/LICENSE.md`).

## Data

No donation data is stored in this repository, in the model file, in the notebook's saved output or behind any download in the demo. The notebook downloads the two files below when it runs. The one outside data set the demo shows is a list of 28 animals from public shelter records, described after them.

| | KDD Cup 1998 | Karlan and List (2007) |
|---|---|---|
| What it is | 191,779 lapsed donors of a US national veterans' organisation, one renewal mailing in 1997, with whether each gave and how much | 50,083 past donors of a US civil-liberties nonprofit, one fundraising letter in 2005, sent as a randomised experiment on matching grants |
| Source | https://kdd.ics.uci.edu/databases/kddcup98/kddcup98.html | Harvard Dataverse, https://doi.org/10.7910/DVN/27853, file "AER merged" in its original Stata format |
| Cost and access | Free. No account | Free. The notebook reads a public copy of the same file from GitHub and checks its fingerprints; Dataverse itself shows a short form before the download |
| Terms | **CC BY 4.0**, as stated on the UCI Machine Learning Repository's page for the set (https://archive.ics.uci.edu/dataset/129/kdd+cup+1998+data, read on 30 December 2026), so commercial use is allowed with credit: Parsa, I. (1998). KDD Cup 1998 [Dataset]. UCI Machine Learning Repository. https://doi.org/10.24432/C5401H. The older page's usage notes add: users who produce results must notify the two contacts named there with a summary; authors must send them a copy of their work; teaching material must not name the sponsoring charity (it may say "a national veterans organization") | CC0 1.0, as stated on the Dataverse page |
| What we do about the terms | We describe the charity only as "a US national veterans' organisation". The notice is the project owner's to send; the text is in `docs/zh/todo-for-owner.md` | Nothing is required. We cite the paper |
| Passed on by us? | No. The notebook keeps its download in a temporary folder, outside its published output. Until 1 January 2027 two test files in this repository held values worked out from 200 and about 1,600 holdout donors, without a name, an ID or a raw row; they were replaced by made-up donors, and are still in the history | No |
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

**Animals from the competition's starter data.** The row "Real animals" on the bills page, and the donor page of a practice bill started from it, show 12 real animals from Malaysia with a photograph of each.

| | |
|---|---|
| Data set | PetFinder.my Adoption Prediction, part of the starter data of the Kaggle competition "PetFinder.my - AI Fur Good". **Credit: PetFinder.my** |
| Terms | The competition's rules. The organisers' FAQ (Kaggle discussion 772118, read on 30 December 2026) allows the starter data's information and photographs in a demo with credit to PetFinder.my, asks entrants not to offer the raw data for download, and answers "Yes, that is fine" to an entrant whose public repository holds 12 credited photographs. The photographs and details are **not** covered by this repository's MIT and CC BY 4.0 licences. Anyone who wants to use them elsewhere has to ask PetFinder.my |
| What we took | From 14,993 records: name, kind, sex, age and state of 12 animals whose record gives a minor or serious injury, and one photograph each, cropped and stored without camera data. No faces of people, telephone numbers, rescuers' ids or original descriptions |
| What we wrote | The need and the short note on each card, from the animal's description |
| Where it is | `site/img/animals/` (12 pictures, 300 KB), `site/js/starter-pets.js` (what the page loads, written by `scripts/import-starter-pets.mjs`), `scripts/animals/starter-selection.json` (the choice and our texts). The package they were taken from is not in the repository |
| What is not real | Any bill for one of these animals. The records are from an earlier year, and the pages say so |
| Not in any picture that leaves the site | The thank-you picture a donor can save uses only the public-domain photographs below |

**Animals from public shelter records.** The same row shows 28 real animals from Taiwan.

| | |
|---|---|
| Data set | "Animals for adoption" (動物認領養), Ministry of Agriculture, Taiwan, 2026, https://data.gov.tw/dataset/85903. Free, no account, updated daily |
| The file we used | https://data.moa.gov.tw/Service/OpenData/TransService.aspx?UnitId=QcbUEzN6E6DL&IsTransData=1, downloaded on 29 December 2026 at 17:10 UTC: 8,839 animals in 37 shelters, 9,363,557 bytes, SHA-256 `eae01e2dc1043d67a52dab419826a83ed957df70f9a11e6389a9cd32fd8da866`. Tomorrow's file will differ: animals come and go |
| Licence | Open Government Data License, version 1.0 (政府資料開放授權條款-第1版), https://data.gov.tw/license. It allows any use, commercial use included, changes and passing on, and it states that it is compatible with CC BY 4.0. It asks for the notice below |
| Notice | Ministry of Agriculture, Taiwan, 2026, Animals for adoption (動物認領養). The Open Data is made available to the public under the Open Government Data License. User can make use of it when complying to the condition and obligation of its terms. Open Government Data License: https://data.gov.tw/license |
| What we changed | We chose 28 dogs and cats whose note mentions an illness, an injury or a treatment, translated the notes and the shelters' names into English, and left out the shelters' telephone numbers and addresses. The shelter's own words stand beside each translation. An animal without a name in its record is called by its number |
| Where it is | `scripts/animals/records.json` (the 28 records), `scripts/animals/selection.json` (the choice and the translations), `site/js/animals.js` (what the page loads, written by `scripts/import-animals.mjs`) |
| What is not real | Any bill for one of these animals. The clinic, the invoice, the amount and the rescuer are made up, and the pages that show such a bill say so. No shelter has asked for money, took part in this project or endorses it |
| Photographs | Not used yet. The records link to photographs on the ministry's site `www.pet.gov.tw`, which answered neither the network this was built on nor the owner's in Malaysia. The site shows drawings and says so. `scripts/fetch-animal-photos.mjs` downloads them from a network that can reach the site. The data set's page has no separate statement about them; the ministry's website declaration covers photographs except those marked otherwise |

**The rest of the competition's own data.** Apart from the 12 animals above, the PetFinder.my starter data (Adoption Prediction, Pawpularity) is not in this repository. The model does not use it, and the film does not show it. The four bills the demo starts with are fictional and are shown with public-domain photographs from another source (Photographs, below).

**Figures quoted from published studies.** M+R Benchmarks 2025 (email click-through 0.48%, donation page completion 12%), used only for the lowest case in `docs/unit-economics.md`. Price lists (Billplz, HitPay, Amazon SES, Cloudflare, GitHub Pages, the WhatsApp rate as reproduced by a reseller) are named with the date read in that document.

## Software

Nothing here is under a licence that forbids commercial use. There are no pretrained weights and no hosted models.

| Used in | Package | Version in the committed run | Licence |
|---|---|---|---|
| The product in the browser | none | | The site is hand-written HTML, CSS and JavaScript with no library and no build step. It carries fourteen photographs, two font files, twenty-three icons and seven drawings that others made (see The look, below) and asks no other site for anything |
| The server | none at run time | | It uses what the Workers runtime provides (`fetch`, Web Crypto, `node:crypto`) |
| Deploying the server | wrangler | 4.176.2 (`^4.45.0` asked for) | MIT OR Apache-2.0 |
| Browser tests and the film | playwright-core | 1.63.0 | Apache-2.0 |
| The film only | ffmpeg | 6.1.1 | LGPL/GPL. A tool we run; no part of it is distributed |
| Cutting the fonts down, once | fonttools, brotli | 4.69.1, 1.2.1 | MIT, MIT. Tools we ran; no part of them is distributed |
| Cutting the photographs and saving the pictures as WebP, once | Pillow | 13.0.0 | MIT-CMU. A tool we ran; no part of it is distributed |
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

## The look: photographs, fonts, icons, drawings

The owner asked for a new look four times on 23 and 24 December 2026 and a fifth time on 30 December. The fifth request pointed again at an interface of the owner's own, a private project. From it come the frame (a side column that folds, the page as a rounded sheet beside it), hairline cards without shadows, a book typeface for headings, and lines that draw themselves under the pointer. It was read for how it works; no code, image, logo, font file or name from it is in this project. The photographs, the green and the yellow and the ways of working came with the two requests before. The third request named a pet food maker's "Find a pet" page, with large photographs and rows of photo cards. The fourth request was about how the pages work and how their lists look, and named two websites. From the pet food maker's breed finder come the way of asking one question at a time along a line of steps, results as large cards with a picture and a few facts with the figure first. From an animal rescue's home page come the round signs with figures that count up. The breed finder was opened and walked through. The rescue's site asks visitors to prove that they are human, so it was seen only through a picture the owner sent and the text of its page. Nothing in either was copied: their names, logos, photographs, icons, typefaces, wording, figures and brand colours are not in this project. The stylesheets, the code and the drawings of the mark are ours.

Four things in the site were made by others. Each is under a licence that allows commercial use, and each is free and open to any entrant. Nothing is fetched from another site when a page loads.

### Photographs

The fourteen photographs come from the **WordPress Photo Directory** (https://wordpress.org/photos/), where every photograph is published under **CC0 1.0** (https://creativecommons.org/publicdomain/zero/1.0/): its author has given up copyright, so it may be used, changed and passed on, also commercially, without asking and without a credit. We name the authors anyway. Each photograph's own page was opened on 23 or 24 December 2026 and shows the CC0 link.

The animals in the photographs are strangers' pets and street animals. They are not PetFinder.my listings and not the competition's data. The names, illnesses and bills beside them are made up, and the foot of every page says so.

| File in `site/img/photos/` | Where it is shown | Page it came from | Photographer | Bytes | SHA-256 |
|---|---|---|---|---|---|
| `hero-dog.webp` | First page, at the top; the cover; the film's closing card | https://wordpress.org/photos/photo/2156b11128/ | spinkay17 | 86,170 | `4c14a7fab459c17fc43356c1ace6b246b2393349da6d2039b717813328706a4f` |
| `milo.webp` | The bill for Milo | https://wordpress.org/photos/photo/9316aebb3c/ | Ricardo Ulate Alpizar | 50,272 | `a62d1db01e556229c7fb0720b1be544dfc79e57f8945924e4ef890e18fe589e3` |
| `oyen.webp` | The bill for Oyen; the donor page without a link | https://wordpress.org/photos/photo/4646afe11d/ | Emmanuel Salazar Arias | 40,492 | `ab4927b1971aa5123ec4e8c7b3bd54b12dcdc7e72dfd6a4edbfcf63f8842c0b9` |
| `bella.webp` | The bill for Bella | https://wordpress.org/photos/photo/5716aea66e/ | kemblystefy | 15,782 | `f3b7b1cfa46a2be777b62daed438006d98fa30c023ff4f225e377e20ea62c2dd` |
| `kopi.webp` | The bill for Kopi | https://wordpress.org/photos/photo/2826aea7b4/ | Justin Alvarado | 29,538 | `415708a1549bd91889da0026f33d9c6a2ed4b1a0cd42a6bc64b723f17018b9d6` |
| `band-calico.webp` | First page, the green panel | https://wordpress.org/photos/photo/1046af53d9/ | kemblystefy | 22,562 | `19808cc11dab4c48648fef61bbab779dfffe4ba0b42419a2c627c0f6359dd501` |
| `band-dog.webp` | First page, the green panel | https://wordpress.org/photos/photo/3046afa0b5/ | Justin Alvarado | 23,516 | `41c0da9282e50182be427cbe179f6017ba2958412e8151d28b275615169a2145` |
| `band-tuxedo.webp` | First page, the green panel | https://wordpress.org/photos/photo/7546affa7c/ | Monica Vargas | 37,768 | `af5eecab649de63b31a22973bf346a38fe0f45320f8f596754808f555595239c` |
| `head-ledger.webp` | Bills and ledger, the header | https://wordpress.org/photos/photo/916a7a831f/ | nicolaskankrini | 60,924 | `fe29c21755ad09aa135201cfa3a91d7e71d670a84cc06dce6c04e1d1792e683b` |
| `head-about.webp` | How it works, the header | https://wordpress.org/photos/photo/6896b0c9dc/ | Monica Vargas | 59,986 | `f3b0c1522db69f363ac3efa20527eb51a24378ce067ec9cda49a31d3513af705` |
| `step-log.webp` | First page, step 1 of the questions | https://wordpress.org/photos/photo/6406ae14ba/ | Ricardo Ulate Alpizar | 16,808 | `9eca301aaabce9a257854ce2a00546486c292635bae0701f796831708c1be846` |
| `step-people.webp` | First page, step 2 | https://wordpress.org/photos/photo/2476aee2e3/ | Monica Vargas | 45,438 | `4ca238444c5648156765a0ea46ce6a4c4ea36a817688193bf2a6c23918a7c0a4` |
| `step-message.webp` | First page, step 3 | https://wordpress.org/photos/photo/9616aea7b8/ | Justin Alvarado | 15,230 | `6389f7687d1c23e53f6eb631df61fed19d782ac7a8cacd931dccedb09ff2adcf` |
| `step-rank.webp` | First page, step 4 | https://wordpress.org/photos/photo/7936a9f02f/ | diaz827 | 31,788 | `0816d07248951576bb65bf3df07123dee069701b76f42ecde2971387ec3d3e3e` |

How each file was cut. The crop is given as fractions of the original's width and height (left, top, right, bottom); the size is in pixels; the last column is Pillow's WebP quality (method 6, Lanczos).

| File | Original, in the size we downloaded | Bytes | SHA-256 of the original | Crop | Size | Quality |
|---|---|---|---|---|---|---|
| `hero-dog.webp` | https://pd.w.org/2026/12/2156b1112835081e9.03039812-1152x2048.jpg | 390,871 | `edc8b1bf83eae9e3ed93b66d2b26077b9009a0545bcf6736ed5422b7007b6e23` | 0, 0.27, 1, 0.739 | 1200 by 1000 | 56 |
| `milo.webp` | https://pd.w.org/2026/11/9316aebb3c0332505.42084732-1153x2048.jpg | 435,235 | `bcff7541ca8cdaa475d95043977f0d9f117a3cc6a680fc4a13d470d574732d3e` | 0, 0.1, 1, 0.522 | 800 by 600 | 62 |
| `oyen.webp` | https://pd.w.org/2026/11/4646afe11d638dc68.76426217-1152x1536.jpg | 255,622 | `a8d3681dcd5163ad655083c893988ab74f53d984cfa714985714ceac0dcfe269` | 0, 0.09, 1, 0.652 | 800 by 600 | 72 |
| `bella.webp` | https://pd.w.org/2026/11/5716aea66ef278e47.40505903-1324x1536.jpg | 126,406 | `4833a2cba0121598052c7d9fd5b3d3b8d3e5b4df7616b119bd55ca023da0d55c` | 0.08, 0.1, 1, 0.695 | 800 by 600 | 72 |
| `kopi.webp` | https://pd.w.org/2026/11/2826aea7b49413750.44949413-1152x2048.jpeg | 364,847 | `9a20748f2ff22826f8af2b912dcd10017048e0bf0fb18bf7f55157823fbdefe7` | 0, 0.17, 1, 0.592 | 800 by 600 | 70 |
| `band-calico.webp` | https://pd.w.org/2026/11/1046af53d9c5d1755.54872812-1280x1536.jpg | 198,453 | `05f8f51cfaf06129843ceabd290d69e21fd9453827d60dea253508b9ced9cbce` | 0.02, 0, 0.92, 1 | 480 by 640 | 70 |
| `band-dog.webp` | https://pd.w.org/2026/11/3046afa0b5a2634b8.74420835-1301x1536.jpeg | 301,671 | `05c758a38e3372dabcb4e95b6e6064bb1425afecc0de24bd4976dad5963b958f` | 0.16, 0.04, 0.9, 0.876 | 480 by 640 | 70 |
| `band-tuxedo.webp` | https://pd.w.org/2026/11/7546affa7cc63df97.25616320-1152x1536.jpg | 289,940 | `032d84e1e4ac2b2430436796921a9ba6345dde0a8c8c989328f774e740725167` | 0, 0.03, 1, 1 | 480 by 640 | 66 |
| `head-ledger.webp` | https://pd.w.org/2026/08/916a7a831f759df3.22407626-1024x1024.jpg | 216,984 | `c3a8a80df0fab61a8beb0e4c2733dcd27a03d0d53ffd88bd13271541e8f8b04b` | 0, 0.2, 1, 0.8 | 1000 by 600 | 68 |
| `head-about.webp` | https://pd.w.org/2026/11/6896b0c9dcb9bcce2.90964273-1152x1536.jpg | 308,769 | `05a9394cef79f0b7c6d3242cfd6a8fb36cf61c4f7e0df041634412c8c9199478` | 0, 0.16, 1, 0.61 | 1000 by 600 | 68 |
| `step-log.webp` | https://pd.w.org/2026/10/6406ae14ba46ebae3.72727370-1152x1536.jpg | 196,851 | `27f36a508c42bc5a762d306e84d486c5075b086cefc4d6149ed77d479b2358ef` | 0.0533, 0.0175, 0.8867, 0.6425 | 520 by 520 | 66 |
| `step-people.webp` | https://pd.w.org/2026/11/2476aee2e3e137fc5.29108215-1152x1536.jpg | 421,383 | `549bc021da8eac2eafd333217c47a8e51684a3892e25318ea71d1a330c393bf0` | 0.0016, 0.0312, 0.8784, 0.6888 | 520 by 520 | 58 |
| `step-message.webp` | https://pd.w.org/2026/11/9616aea7b86091f33.75731161-1152x2048.jpeg | 252,536 | `d41ec5417cad29198582e8f93bc64fca7cc1f952c4c156731bac3fa3b70744a1` | 0, 0.1429, 0.8073, 0.5971 | 520 by 520 | 64 |
| `step-rank.webp` | https://pd.w.org/2026/09/7936a9f02f4589272.76509746-1024x768.jpg | 221,370 | `1734963eae25a87bfcd3c953722d58836623358d5b340dae043c95db08c49e8e` | 0.3109, 0.0095, 0.7991, 0.6605 | 520 by 520 | 72 |

| | |
|---|---|
| Cost and access | Free. No account |
| Passed on by us? | Yes: the cut files are in this repository and are served by the demo. The thank-you card a donor can download holds the photograph of its bill, which is why only public-domain photographs are used for the demo's bills. A photograph somebody adds to a bill of their own never goes into that card; the card then holds a drawing |

### Fonts

Two typefaces, both under the SIL Open Font License 1.1. The licence allows use, change and redistribution, including in commercial products, as long as the copyright notice and the licence travel with the font and it is not sold on its own. Neither names a reserved font name.

| | Literata SemiBold | Inter |
|---|---|---|
| Used for | Every heading, the amounts, the thank-you card, the cover | The text of the three pages for the organisation. The donor's page uses the font of the donor's own device, so it has less to download |
| Copyright | 2017 The Literata Project Authors (https://github.com/googlefonts/literata) | 2016 The Inter Project Authors (https://github.com/rsms/inter) |
| Source | The Google Fonts repository (https://github.com/google/fonts), folder `ofl/literata`, file `Literata[opsz,wght].ttf` (font version 3.103) | npm package `@fontsource-variable/inter` 5.3.2, file `files/inter-latin-wght-normal.woff2` (font version 4.001) |
| What we ship | `site/fonts/literata-600-latin.woff2`: one weight (600) at one optical size (36), Basic Latin, Latin-1 letters and common punctuation | `site/fonts/inter-latin.woff2`: weights 400 to 700, the same characters and a few arrows and signs |
| The licence, beside it | `site/fonts/Literata-OFL.txt` | `site/fonts/Inter-OFL.txt` |
| Cost and access | Free. No account | Free. No account |
| Passed on by us? | Yes, as the licence allows. The page fetches it from the demo's own address, never from a font service | Yes, in the same way |

The fonts stay under the OFL. Our MIT licence covers our code, not these files.

| File | Bytes | SHA-256 |
|---|---|---|
| `Literata[opsz,wght].ttf` (the source, not in this repository) | 955,132 | `b41138c9373112f32abb589cc22e8674b06ed4048b0c513be922bdd26f274440` |
| `site/fonts/literata-600-latin.woff2` | 17,076 | `2b20d7fa63c8ea000fc1119fedb9e12ebf48419b1d3407a5875e698de12e5530` |
| `site/fonts/Literata-OFL.txt` | 4,389 | `8742963604cd89dc81437811a850018fc03b2bfad686d7422c8235967c87614e` |
| `inter-latin-wght-normal.woff2` (the source, not in this repository) | 48,368 | `7607354f1c7c3affaa83d5efbc70b35528d5f4a9d2976f5537c21a5ffc9caa90` |
| `site/fonts/inter-latin.woff2` | 21,948 | `89add1b02d96869e69a3df514dc662b3861aca95eb590ef8f9b91ade53fb8545` |
| `site/fonts/Inter-OFL.txt` | 4,477 | `3b0a5fca3d17942cde889069889dedbbbd075e9b599968c82a95f4d944e9b345` |

To make the two files again from the sources:

```
LATIN="U+0020-007E,U+00A0,U+00A3,U+00A9,U+00AB,U+00B7,U+00BB,U+00C0-00FF,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026,U+2022"
fonttools varLib.instancer "Literata[opsz,wght].ttf" wght=600 opsz=36 --update-name-table -o literata-600.ttf
pyftsubset literata-600.ttf --output-file=literata-600-latin.woff2 --flavor=woff2 --unicodes="$LATIN" \
  --layout-features="kern,liga,ccmp,locl,mark,mkmk,lnum,tnum" --no-hinting --desubroutinize
pyftsubset inter-latin-wght-normal.woff2 --output-file=inter-tmp.woff2 --flavor=woff2 --no-hinting \
  --unicodes="$LATIN,U+2212,U+2192,U+25B2,U+25B3,U+25BC,U+25BD,U+2248,U+00D7,U+2713" \
  --layout-features="kern,liga,calt,ccmp,locl,mark,mkmk,tnum,case"
fonttools varLib.instancer inter-tmp.woff2 wght=400:700 -o inter-latin.woff2
```

### Icons

The twenty-three line icons (arrows, the heart on the Give button, the signs in the yellow circles, the signs in the side column, the steps and the search box) are from **Lucide** (https://lucide.dev), under the ISC licence, copyright 2026 Lucide Icons and Contributors. Some Lucide icons are derived from Feather and carry an MIT notice, copyright 2013 to the present Cole Bemis; both notices are in the copy of the licence we ship.

| | |
|---|---|
| Source | The npm package `lucide-static`, version 1.96.0, https://registry.npmjs.org/lucide-static/-/lucide-static-1.96.0.tgz, folder `icons/` |
| Which ones | `arrow-right`, `book-open`, `check`, `chart-column-increasing`, `chevron-down`, `clipboard-list`, `file-heart`, `hand-coins`, `hand-heart`, `heart`, `hospital`, `layout-grid`, `menu`, `message-circle-heart`, `panel-left`, `pencil`, `receipt-text`, `rows-3`, `scale`, `search`, `shield-check`, `users-round`, `x` |
| Cost and access | Free. No account |
| What we ship | Each icon's paths, unchanged, written into `site/css/style.css` and `site/css/desk.css` as SVG data URLs (the variables `--i-…`), so no icon file is fetched. The five of the side column are in `site/js/ui/menu.js` as shapes, so that their lines can draw themselves under the pointer. The lines of the large signs are drawn thinner and those of the check marks thicker than in the original. The licence is beside the stylesheets, `site/css/LICENSE-lucide.txt` |
| Passed on by us? | Yes, as the licence allows, with its notice |

| File | Bytes | SHA-256 |
|---|---|---|
| `lucide-static-1.96.0.tgz` (the package, not in this repository) | 8,365,302 | `55faf332b704730797ac13af8158324f35ac6e700076f9850c537d342a21ee58` |
| `site/css/LICENSE-lucide.txt` | 3,208 | `b495047bd93a9b06913511076f504daba17d5bbeb3e0650f3bb53a4220329c57` |

### Drawn animals

A bill that somebody adds without a photograph is shown with a drawing of its kind of animal: seven pictures from Microsoft's **Fluent Emoji** (https://github.com/microsoft/fluentui-emoji), 3D style, under the MIT licence, copyright Microsoft Corporation. A drawing kept in the site looks the same on every device, which an emoji drawn by the visitor's own system does not.

| | |
|---|---|
| Source | The `main` branch as it stood on 23 December 2026, the 256 by 256 PNG in each emoji's `3D` folder. The checksums below pin the seven files |
| Cost and access | Free. No account |
| What we ship | The seven pictures in `site/img/`, saved again as WebP at the same size (Pillow, quality 84, method 6) and otherwise unchanged. The licence is beside them, `site/img/LICENSE-fluentui-emoji.txt` |
| Passed on by us? | Yes, as the licence allows, with its notice. They are in this repository and are served by the demo |
| Where they are used | Bills added in the demo without a photograph, their donor page, and the thank-you card of any bill that has no public-domain photograph |

| Source file | Bytes | SHA-256 | In the site | Bytes | SHA-256 |
|---|---|---|---|---|---|
| `assets/Dog/3D/dog_3d.png` | 33,878 | `27ce5eadb088d9c7a5658b6c3b6aa4484c7a75983e8e1a9988845a54f90f1bcb` | `site/img/dog.webp` | 6,200 | `d6ac463ef652d2c440e318f326870c0a77b2724c7dfb81b2bf81ad0b7a462327` |
| `assets/Dog face/3D/dog_face_3d.png` | 43,188 | `7db4c311218a47053e490ec53e7b3995bb83246b0d6992e135868a5220bb32e7` | `site/img/puppy.webp` | 4,470 | `a2bc4c3f37174ff8cc842c3023f9dbe9f1b76ad111535a77686f0cc4c47f4e51` |
| `assets/Cat/3D/cat_3d.png` | 33,603 | `5d3fcbbfb0be45d9be0ade47fe4eb1b97d33130fe67d46a8db697e434f13289b` | `site/img/cat.webp` | 6,118 | `a785993edd8811396a3f64aba22c2d8656ed3fe6eda8f35f4249f5900b1a694d` |
| `assets/Cat face/3D/cat_face_3d.png` | 37,653 | `d930f2aee8ae47cb3ca26f2594ddd15df42345d952b5903b776adf4a728860b5` | `site/img/kitten.webp` | 5,204 | `6c00b56f8fef7e50f1a9fb5ea15715f2db3b6673fa35196bd2beea9212cccf05` |
| `assets/Rabbit/3D/rabbit_3d.png` | 30,732 | `7562dc09000d602286688df3adf20a082250b7d944348cc5c76639fc5a9c9ca4` | `site/img/rabbit.webp` | 4,292 | `e2a935c2753aa52b75cdec9faea8f3f65ed2de4c5c54a373e616c01250a9cb30` |
| `assets/Bird/3D/bird_3d.png` | 32,043 | `eeb6e0a3a54f7b5ec2b32995a1062ba3380eebd5f9a00d7158f3cfbb978c31a2` | `site/img/bird.webp` | 4,780 | `6b61a8caaa5a7a18f3b86dad30d67643cc3795ee3c6a167d275e5b314e25e6c9` |
| `assets/Paw prints/3D/paw_prints_3d.png` | 26,997 | `4332fe23d9d3c6f0c5a91b26bc835b972301d9b50031a7365c176d3c5afbbf51` | `site/img/other.webp` | 5,534 | `9b64ded0dc993ddc549cb43fe0323be46142683a366bbce49d0f9b502ed04118` |
| the project's licence | 1,141 | | `site/img/LICENSE-fluentui-emoji.txt` | 1,141 | `c2cfccb812fe482101a8f04597dfc5a9991a6b2748266c47ac91b6a5aae15383` |

**The mark.** The small bow in the page header, the tab icon, the thank-you card, the cover and the film's closing card is our own drawing, kept as one SVG in `site/css/style.css` (`--mark`), under this repository's MIT licence.

## Services

| Service | Used for | Plan | Terms the owner accepts | State |
|---|---|---|---|---|
| GitHub Pages | The static demo | Free | GitHub's terms; Pages is not for sites that run as an online business or handle sensitive transactions, which is why a real deployment must move (`docs/handover.md`) | In use |
| Cloudflare Workers and D1 | The server | Free | Cloudflare's terms, accepted by whoever deploys | Deployed on 23 December 2026 in the owner's account, on the free plan; the public demo uses it |
| Billplz sandbox | Test payments through a provider's test environment | Free sandbox account | Billplz's terms, accepted by whoever opens the account | Adapter written; **not run against the real sandbox** |
| GitHub Actions | The unit tests and the browser-only flow on every push; the hourly watch on the public demo (`scripts/monitor.mjs`) | Free for public repositories | GitHub's terms | Tests: in use since 23 December 2026. Watch: on `main` since 23 December 2026, 15:39 Malaysia time; the runs that a push started passed; in the first eleven hours the schedule started one run, which raised a false alarm that has been put right (`docs/handover.md`, part D) |
| Kaggle Notebooks | Running the notebook publicly | Free | Kaggle's terms and the competition rules | Ran there from start to finish on 1 January 2027 as a private notebook: 639 seconds, no accelerator, no errors, and no donor data among its ten output files. Kaggle's library versions are older than ours: no donor's expected gift differs by more than 0.0000009, and the list and the money are the same. Not public yet |

No service is called by the product at run time in browser-only mode. In server mode the pages call only the project's own server.

## Reproducing the numbers

```sh
pip install numpy pandas scikit-learn scipy matplotlib lightgbm jupytext nbconvert
jupytext --to notebook notebook/second_gift_model.py
jupyter nbconvert --to notebook --execute --inplace notebook/second_gift_model.ipynb
```

The run takes three to eight minutes on a CPU and needs internet access for the two downloads, or the files in a folder named by `SECOND_GIFT_DATA`. It writes `model.json`, `scenarios.json` (the cost cases of the write-up) and four fixture files to `SECOND_GIFT_OUT` (default `out/`). Random draws use fixed seeds. On our machine two full runs gave the same outputs, and the exported files are byte for byte the ones in `site/model/` and `tests/fixtures/`. Other versions of the packages may change the last digits; `npm test` then says so, because it compares the JavaScript with the fixture files to nine significant digits.
