import pandas as pd,numpy as np,lightgbm as lgb,warnings
from sklearn.linear_model import LogisticRegression,Ridge
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.metrics import roc_auc_score
warnings.filterwarnings('ignore')
import sys; D=sys.argv[1].rstrip('/')+'/'  # folder holding cup98LRN.txt, cup98VAL.txt, valtargt.txt
tr=pd.read_csv(D+'cup98LRN.txt',low_memory=False); va=pd.read_csv(D+'cup98VAL.txt',low_memory=False)
t=pd.read_csv(D+'valtargt.txt'); va=va.merge(t,on='CONTROLN',validate='1:1')
print(tr.shape,va.shape,tr.TARGET_B.mean(),va.TARGET_B.mean(),va.TARGET_D.sum())
mon=lambda s:(pd.to_numeric(s,errors='coerce')//100)*12+pd.to_numeric(s,errors='coerce')%100
ref=97*12+6
def port(d):
    x=pd.DataFrame(index=d.index)
    x['recency_m']=ref-mon(d.LASTDATE).clip(upper=ref); x['tenure_m']=ref-mon(d.FISTDATE)
    x['n_gifts']=d.NGIFTALL; x['total']=d.RAMNTALL; x['avg']=d.AVGGIFT; x['last']=d.LASTGIFT
    x['max']=d.MAXRAMNT; x['min']=d.MINRAMNT; x['n_asks']=d.NUMPROM; x['asks_12m']=d.NUMPRM12
    x['gift_per_ask']=d.NGIFTALL/d.NUMPROM.clip(lower=1); x['last_vs_avg']=d.LASTGIFT/d.AVGGIFT.clip(lower=.5)
    return x.astype(float)
Xt,Xv=port(tr),port(va); print('LASTDATE max',tr.LASTDATE.max(), Xt.describe().T[['min','50%','max']]); print(Xt.isna().sum()[lambda s:s>0])
yb,yd=tr.TARGET_B.values,tr.TARGET_D.values; vb,vd=va.TARGET_B.values,va.TARGET_D.values
med=Xt.median(); L=lambda X:np.log1p(X.fillna(med).clip(lower=0))
lr=make_pipeline(StandardScaler(),LogisticRegression(C=.1,max_iter=500)).fit(L(Xt),yb); p_lr=lr.predict_proba(L(Xv))[:,1]
r=yb==1; amt=make_pipeline(StandardScaler(),Ridge(1)).fit(L(Xt)[r],np.log1p(yd[r])); s=np.var(np.log1p(yd[r])-amt.predict(L(Xt)[r]))
a_lr=np.expm1(amt.predict(L(Xv))+s/2)
P=dict(learning_rate=.03,num_leaves=15,min_child_samples=200,subsample=.8,subsample_freq=1,colsample_bytree=.7,reg_lambda=10,verbose=-1,n_jobs=4)
def gb(X,V,seeds=3):
    p=np.mean([lgb.LGBMClassifier(n_estimators=200,random_state=k,**P).fit(X,yb).predict_proba(V)[:,1] for k in range(seeds)],0)
    e=np.mean([lgb.LGBMRegressor(n_estimators=150,objective='tweedie',random_state=k,**P).fit(X,yd).predict(V) for k in range(seeds)],0)
    return p,e
p_gb,e_gb=gb(Xt,Xv)
drop=['TARGET_B','TARGET_D','CONTROLN']
F=pd.concat([tr,va]); F=F.drop(columns=drop+[c for c in F if c.startswith('RDATE')])
for c in F.select_dtypes(exclude='number'): F[c]=F[c].astype('category').cat.codes
Fa,Fv=F.iloc[:len(tr)],F.iloc[len(tr):]
p_full,e_full=gb(Fa,Fv)
rng=np.random.default_rng(0)
S={'random':rng.random(len(vd)),
 'rule: most recent, then most gifts':-Xv.recency_m+Xv.n_gifts/1000,
 'rule: last gift size':Xv['last'],
 'rule: RFM quintile sum':sum(pd.qcut(z.rank(method='first'),5,labels=False) for z in(-Xv.recency_m,Xv.n_gifts,Xv['last'])),
 'P(give) logistic only':p_lr,'P(give) LGBM only':p_gb,
 'E[gift] logistic x ridge':p_lr*a_lr,'E[gift] LGBM tweedie portable':e_gb,'E[gift] LGBM p x ridge amt':p_gb*a_lr,'E[gift] LGBM tweedie 470 cols':e_full}
S={k:np.asarray(v,float)+rng.random(len(vd))*1e-9 for k,v in S.items()}
print('AUC lr %.4f gb %.4f full %.4f'%tuple(roc_auc_score(vb,p) for p in(p_lr,p_gb,p_full)))
n=len(vd); cost=.68
B=400; idx=[rng.integers(0,n,n) for _ in range(B)]
def topv(s,d,k): return d[np.argpartition(-s,k)[:k]].mean()*1000
rows=[]
for f in(.05,.1,.2,.3,.5):
    k=int(n*f); base='rule: RFM quintile sum'
    boots={m:np.array([topv(s[i],vd[i],k) for i in idx]) for m,s in S.items()}
    for m,s in S.items():
        dif=boots[m]-boots[base]
        rows.append([f,m,topv(s,vd,k),*np.percentile(boots[m],[2.5,97.5]),topv(s,vd,k)-topv(S[base],vd,k),*np.percentile(dif,[2.5,97.5])])
R=pd.DataFrame(rows,columns='top method gross_per_1000 lo hi diff_vs_RFM dlo dhi'.split()); pd.set_option('display.width',220); print(R.round(0).to_string())
print('mail all net',(vd-cost).sum())
for m,e in{'lr x ridge':p_lr*a_lr,'lgb tweedie':e_gb,'lgb full':e_full}.items(): print(m,'cup net',(vd-cost)[e>cost].sum(),(e>cost).mean())
e=p_lr*a_lr
for nme,e in{'lr x ridge':p_lr*a_lr,'lgb':e_gb}.items():
    q=pd.qcut(e,10,labels=False,duplicates='drop'); print(nme,pd.DataFrame({'q':q,'pred':e,'act':vd,'resp':vb}).groupby('q').mean().round(3).to_string())
q=pd.qcut(Xv['last'].rank(method='first'),5,labels=False); print(pd.DataFrame({'q':q,'last':Xv['last'],'resp':vb,'gift':vd}).groupby('q').mean())
g=vb==1; ratio=vd[g]/Xv['last'][g].clip(lower=1); print('gift/last ratio quantiles',ratio.quantile([.1,.25,.5,.75,.9]).to_dict())
# learning curve
for m in(500,2000,5000,20000,95412):
    o=[]
    for k in range(5 if m<95412 else 1):
        i=rng.choice(len(tr),m,replace=False); 
        if yb[i].sum()<8: continue
        l=make_pipeline(StandardScaler(),LogisticRegression(C=.1,max_iter=500)).fit(L(Xt).iloc[i],yb[i]); j=i[yb[i]==1]
        a=make_pipeline(StandardScaler(),Ridge(5)).fit(L(Xt).iloc[j],np.log1p(yd[j])); o.append(topv(l.predict_proba(L(Xv))[:,1]*np.expm1(a.predict(L(Xv))),vd,int(n*.2)))
    print('train n',m,'top20 gross/1000',np.mean(o).round(0),np.round(o))
