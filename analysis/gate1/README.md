# Gate 1 baselines

Throwaway scripts that tested the riskiest assumptions before any product code was written. The results are quoted in `docs/gate1/evidence.md`. No data is stored in this repository.

| Script | Data (download it yourself) | Run |
|---|---|---|
| `baseline.py` | KDD Cup 1998: `cup98LRN.txt`, `cup98VAL.txt`, `valtargt.txt` from https://kdd.ics.uci.edu/databases/kddcup98/kddcup98.html | `python baseline.py <folder>` |
| `supp.py` | same | `python supp.py <folder>` |
| `uplift.py` | Karlan & List (2007), Harvard Dataverse doi:10.7910/DVN/27853 (CC0) | `python uplift.py <karlan_list_2007.dta>` |

Needs Python 3.11+, pandas, numpy, scikit-learn, lightgbm.

The KDD Cup 1998 usage notes ask users to notify the data contacts named on the UCI page when they produce results, and not to name the sponsoring charity in training material. We refer to it as "a US national veterans' organisation".
