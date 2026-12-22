import pandas as pd,numpy as np,warnings
from sklearn.linear_model import LogisticRegression,Ridge
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
warnings.filterwarnings('ignore')
import sys; D=sys.argv[1].rstrip('/')+'/'  # folder holding cup98LRN.txt, cup98VAL.txt, valtargt.txt
tr=pd.read_csv(D+'cup98LRN.txt',low_memory=False); va=pd.read_csv(D+'cup98VAL.txt',low_memory=False).merge(pd.read_csv(D+'valtargt.txt'),on='CONTROLN')
mon=lambda s:(pd.to_numeric(s,errors='coerce')//100)*12+pd.to_numeric(s,errors='coerce')%100
ref=97*12+6
def port(d):
    x=pd.DataFrame(index=d.index)
    x['recency_m']=ref-mon(d.LASTDATE).clip(upper=ref); x['tenure_m']=ref-mon(d.FISTDATE)
    x['n_gifts']=d.NGIFTALL; x['total']=d.RAMNTALL; x['avg']=d.AVGGIFT; x['last']=d.LASTGIFT
    x['max']=d.MAXRAMNT; x['min']=d.MINRAMNT; x['last_vs_avg']=d.LASTGIFT/d.AVGGIFT.clip(lower=.5)
    x['n_asks']=d.NUMPROM; x['asks_12m']=d.NUMPRM12; x['gift_per_ask']=d.NGIFTALL/d.NUMPROM.clip(lower=1)
    return x.astype(float)
Xt,Xv=port(tr),port(va); yb,yd=tr.TARGET_B.values,tr.TARGET_D.values; vb,vd=va.TARGET_B.values,va.TARGET_D.values
def fit(cols):
    L=lambda X:np.log1p(X[cols].clip(lower=0))
    lr=make_pipeline(StandardScaler(),LogisticRegression(C=.1,max_iter=500)).fit(L(Xt),yb); r=yb==1
    am=make_pipeline(StandardScaler(),Ridge(1)).fit(L(Xt)[r],np.log1p(yd[r])); s=np.var(np.log1p(yd[r])-am.predict(L(Xt)[r]))
    return lr.predict_proba(L(Xv))[:,1]*np.expm1(am.predict(L(Xv))+s/2),lr,am
allc=list(Xt.columns); gift=allc[:9]
e_all,_,_=fit(allc); e_gift,lr,am=fit(gift)
print('coef P(give):',dict(zip(gift,lr[-1].coef_[0].round(3)))); print('coef amount:',dict(zip(gift,am[-1].coef_.round(3))))
rng=np.random.default_rng(1); n=len(vd); jit=rng.random(n)*1e-9
S={'model 12 feats':e_all,'model gift-log only (9 feats)':e_gift,'rule last gift':Xv['last'].values+jit,'rule max gift':Xv['max'].values+jit,'rule avg gift':Xv['avg'].values+jit,'random':rng.random(n)}
idx=[rng.integers(0,n,n) for _ in range(500)]
top=lambda s,d,k:d[np.argpartition(-s,k)[:k]].mean()*1000
for f in(.1,.2,.3):
    k=int(n*f); b={m:np.array([top(s[i],vd[i],k) for i in idx]) for m,s in S.items()}
    best=max(['rule last gift','rule max gift','rule avg gift'],key=lambda m:top(S[m],vd,k))
    for m,s in S.items():
        d=b[m]-b[best]; print('top%2.0f%% %-30s $%5.0f/1000 asks | vs best rule (%s): %+5.0f [%+5.0f,%+5.0f]'%(f*100,m,top(s,vd,k),best,top(s,vd,k)-top(S[best],vd,k),*np.percentile(d,[2.5,97.5])))
# net of 0.68/ask for model vs ask-all
for f in (.1,.2,.3,.5,1):
    k=int(n*f)-1; print('ask top',f,'net per 1000 lapsed donors on file (model gift-only): $%.0f'%((vd-0.68)[np.argpartition(-e_gift,k)[:k]].sum()/n*1000))
