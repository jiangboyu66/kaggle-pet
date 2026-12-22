import pandas as pd,numpy as np,warnings
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.model_selection import KFold
warnings.filterwarnings('ignore')
d=pd.read_stata(__import__('sys').argv[1])  # path to karlan_list_2007.dta (Harvard Dataverse doi:10.7910/DVN/27853, CC0)
print(d.shape); print(list(d.columns))
print(d.groupby('treatment')[['gave','amount']].agg(['mean','count']))
print(d.groupby('ratio')[['gave','amount']].mean())
for c in ['ask','askd1','askd2','askd3','size']:
    if c in d: print(c, d.groupby(c)[['gave','amount']].mean().round(4).to_dict())
feat_port=['freq','hpa','mrm2','years','female','couple','dormant']
feat_port=[c for c in feat_port if c in d]
feat_all=feat_port+[c for c in['red0','redcty'] if c in d]
print('features',feat_port)
rng=np.random.default_rng(0)
def run(feats,label):
    x=d[feats].astype(float); x=x.fillna(x.median()); X=np.log1p(x.clip(lower=0)).values
    t=d.treatment.values.astype(int); y=d.gave.values.astype(float); amt=d.amount.values.astype(float)
    up=np.zeros(len(d))
    for rep in range(5):
        for a,b in KFold(5,shuffle=True,random_state=rep).split(X):
            m1=make_pipeline(StandardScaler(),LogisticRegression(C=.05,max_iter=300)).fit(X[a][t[a]==1],y[a][t[a]==1])
            m0=make_pipeline(StandardScaler(),LogisticRegression(C=.05,max_iter=300)).fit(X[a][t[a]==0],y[a][t[a]==0])
            up[b]+=(m1.predict_proba(X[b])[:,1]-m0.predict_proba(X[b])[:,1])/5
    def eff(mask,v): return v[mask&(t==1)].mean()-v[mask&(t==0)].mean()
    order=np.argsort(-up); n=len(d)
    for f in(.25,.5):
        top=np.zeros(n,bool); top[order[:int(n*f)]]=True
        bs=[]
        for _ in range(500):
            i=rng.integers(0,n,n); tt,yy,mm=t[i],y[i],top[i]
            e_top=yy[mm&(tt==1)].mean()-yy[mm&(tt==0)].mean(); e_rest=yy[~mm&(tt==1)].mean()-yy[~mm&(tt==0)].mean()
            bs.append(e_top-e_rest)
        print(label,'top %.0f%% by predicted uplift: effect on response %.4f vs rest %.4f; diff CI [%.4f, %.4f]; $ effect top %.3f rest %.3f'%(f*100,eff(top,y),eff(~top,y),*np.percentile(bs,[2.5,97.5]),eff(top,amt),eff(~top,amt)))
run(feat_port,'portable'); run(feat_all,'with US red-state flags')
