import json,re,struct,sys,numpy as np
from PIL import Image, ImageFilter, ImageDraw
MH='/home/claude/mh/makehuman/makehuman/data/'; TX='/home/claude/mh/x/ara/package/assets/textures/'
# ---- mesh
V=[];VT=[];F=[];FT=[];g=None
for l in open(MH+'3dobjs/base.obj'):
    p=l.split()
    if not p: continue
    if p[0]=='v': V.append([float(x) for x in p[1:4]])
    elif p[0]=='vt': VT.append([float(x) for x in p[1:3]])
    elif p[0]=='g': g=p[1]
    elif p[0]=='f' and g=='body':
        q=[x.split('/') for x in p[1:]]; F.append([int(a[0])-1 for a in q]); FT.append([int(a[1])-1 for a in q])
V=np.array(V);VT=np.array(VT)
def tgt(n,w):
    global V
    for l in open(MH+'targets/macrodetails/'+n+'.target'):
        if l[0]=='#' or not l.strip(): continue
        p=l.split(); V[int(p[0])]+=w*np.array([float(x) for x in p[1:4]])
tgt('african-male-young',.6);tgt('caucasian-male-young',.25);tgt('asian-male-young',.15)
tgt('universal-male-young-maxmuscle-averageweight',.5);tgt('universal-male-young-averagemuscle-averageweight',.25);tgt('universal-male-young-maxmuscle-minweight',.25)
tgt('proportions/male-young-averagemuscle-averageweight-idealproportions',.75)
sk=json.load(open(MH+'rigs/default.mhskel')); J={k:V[v].mean(0) for k,v in sk['joints'].items()}
B=sk['bones']
jt=lambda b,e:J[B[b][e]]
hipR=jt('upperleg01.R','head');ank=jt('foot.R','head')
S=.85/np.linalg.norm(hipR-ank)
ground=min(V[i][1] for f in F for i in f)
toRig=lambda p:np.stack([p[...,2],p[...,1]-ground,-p[...,0]],-1)*S
hx=toRig(hipR)[0]
def R(p): q=toRig(p); q[...,0]-=hx; return q
P=R(V)
bodyv=sorted({i for f in F for i in f})
print('height',P[bodyv][:,1].max(),'hip',R(hipR),'ankle',R(ank))
# ---- bones (rig space, R = +z)
bones=['pelvis','spine05','spine04','spine03','spine02','spine01','neck01','neck02','neck03','head']
for s in 'RL':
    bones+=[b+'.'+s for b in ['clavicle','upperarm01','upperarm02','lowerarm01','lowerarm02','wrist','upperleg01','upperleg02','lowerleg01','lowerleg02','foot','toes']]
    bones+=[f'finger{i}-{j}.{s}' for i in range(1,6) for j in (1,2,3)]
idx={b:i for i,b in enumerate(bones)}
def target(b):
    while True:
        s=b[-2:] if b[-2:] in('.L','.R') else ''
        r=b[:-2] if s else b
        if b in idx: return idx[b]
        if r in('root','pelvis'): return idx['pelvis']
        if r=='breast': return idx['spine02']
        if r=='shoulder01': return idx['clavicle'+s]
        if r.startswith('metacarpal'): return idx['wrist'+s]
        if r.startswith('toe'): return idx['toes'+s]
        b=B[b]['parent']
W=np.zeros((len(V),len(bones)))
mw=json.load(open(MH+'rigs/default_weights.mhw'))['weights']
for b,l in mw.items():
    t=target(b)
    for i,w in l: W[int(i),t]+=w
W/=np.maximum(W.sum(1,keepdims=True),1e-9)
def joint(b,e): return R(jt(b,e))
JO={}
for b in bones:
    s=b[-2:] if b[-2:] in('.L','.R') else '';r=b[:-2] if s else b
    if r=='pelvis': h=(joint('upperleg01.R','head')+joint('upperleg01.L','head'))/2; t=joint('spine05','head')
    elif r=='toes': h=np.mean([joint(f'toe{i}-1{s}','head') for i in range(1,6)],0); t=np.mean([joint(f'toe{i}-{2 if i==1 else 3}{s}','tail') for i in range(1,6)],0)
    elif r=='foot': h=joint(b,'head'); t=np.mean([joint(f'toe{i}-1{s}','head') for i in range(1,6)],0)
    elif r=='clavicle': h=joint(b,'head'); t=joint('upperarm01'+s,'head')
    else: h,t=joint(b,'head'),joint(b,'tail')
    JO[b]=(h,t)
for b in ['pelvis','spine05','spine04','spine03','spine02','spine01','neck01','neck02','neck03','head','clavicle.R','upperarm01.R','lowerarm01.R','wrist.R','finger3-1.R','finger3-3.R','upperleg01.R','lowerleg01.R','foot.R','toes.R']: print(b,np.round(JO[b][0],3),np.round(JO[b][1],3))
L=lambda a,b:np.linalg.norm(JO[a][0]-JO[b][0])
print('thigh',L('upperleg01.R','lowerleg01.R'),'shin',L('lowerleg01.R','foot.R'),'uarm',L('upperarm01.R','lowerarm01.R'),'farm',L('lowerarm01.R','wrist.R'))
if len(sys.argv)>1: sys.exit()
# ---- normals on the welded mesh
def normals(P,F):
    N=np.zeros_like(P)
    for f in F:
        a,b,c=P[f[0]],P[f[1]],P[f[2]]; n=np.cross(b-a,c-a)
        if len(f)>3: n=n+np.cross(c-a,P[f[3]]-a)
        for i in f: N[i]+=n
    return N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-12)
N=normals(P,F)
if (N[bodyv]*(P[bodyv]-P[bodyv].mean(0))).sum()<0: N=-N; F=[f[::-1] for f in F]; FT=[f[::-1] for f in FT]
# ---- muscle maps
ss=lambda x,a,b:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
def seg(a,b,r,soft=.035,sx=1):  # soft capsule between two points
    a,b=np.array(a,float),np.array(b,float);d=b-a;t=np.clip(((P-a)@d)/(d@d),0,1);q=np.linalg.norm(P-(a+t[:,None]*d),axis=1);return 1-ss(q,r-soft/2,r+soft/2)
x,y,z=P.T; nx,ny,nz=N.T
legR=W[:,[idx['upperleg01.R'],idx['upperleg02.R']]].sum(1);legL=W[:,[idx['upperleg01.L'],idx['upperleg02.L']]].sum(1)
shinR=W[:,[idx['lowerleg01.R'],idx['lowerleg02.R']]].sum(1);shinL=W[:,[idx['lowerleg01.L'],idx['lowerleg02.L']]].sum(1)
arms=sum(W[:,idx[b]] for b in bones if any(k in b for k in('upperarm','lowerarm','wrist','finger')))
trunk=(1-np.clip(arms*1.6,0,1))
hip=JO['upperleg01.R'][0];knee=JO['lowerleg01.R'][0];an=JO['foot.R'][0]
H={}
yh=hip[1]; ysh=JO['upperarm01.R'][0][1]
H['abs']=trunk*ss(nx,.15,.6)*(1-ss(np.abs(z),.062,.092))*ss(y,yh+.0,yh+.05)*(1-ss(y,yh+.30,yh+.35))
def sideM(s): # quadratus lumborum and obliques: waist, side and lower back of one side
    zz=z*s; wrap=ss(zz,.035,.075)
    return trunk*wrap*ss(y,yh+.045,yh+.085)*(1-ss(y,yh+.235,yh+.30))*(1-.85*ss(nx,.25,.75))
H['sideR'],H['sideL']=sideM(1),sideM(-1)
def oblM(s): zz=z*s; return trunk*ss(zz,.045,.085)*ss(y,yh+.045,yh+.085)*(1-ss(y,yh+.26,yh+.33))
H['oblR'],H['oblL']=oblM(1),oblM(-1)
H['back']=trunk*ss(-nx,.1,.55)*(1-ss(np.abs(z),.06,.095))*ss(y,yh+.03,yh+.08)*(1-ss(y,yh+.27,yh+.36))
H['up']=trunk*ss(-nx,.05,.5)*(1-ss(np.abs(z),.10,.15))*ss(y,ysh-.23,ysh-.16)*(1-ss(y,ysh+.0,ysh+.06))
nk=W[:,[idx['neck01'],idx['neck02'],idx['neck03']]].sum(1)
H['neck']=ss(nk,.35,.8)*ss(nx,-.5,.1)*(1-ss(y,JO['head'][0][1]+.01,JO['head'][0][1]+.05))
for s,k,lg,sh in((1,'R',legR,shinR),(-1,'L',legL,shinL)):
    zz=z*s; u=(yh-y)/(yh-knee[1]); side=(zz>-.004)
    th=np.clip(lg*1.5,0,1)*side; c=hip[2]+(knee[2]-hip[2])*np.clip(u,0,1)
    H['quad'+k]=th*ss(nx,-.05,.45)*ss(u,.10,.24)*(1-ss(u,.84,.96))*ss(zz-c,-.085,-.045)
    H['ham'+k]=th*ss(-nx,.05,.5)*ss(u,.17,.30)*(1-ss(u,.90,1.02))
    H['add'+k]=side*ss(-nz*s,.25,.7)*ss(u,.06,.14)*(1-ss(u,.62,.82))*np.clip(lg*2,0,1)
    H['glute'+k]=side*ss(-nx,-.05,.35)*ss(u,-.24,-.13)*(1-ss(u,.20,.30))*ss(zz,.005,.03)*trunk
    H['hipflex'+k]=side*ss(nx,.1,.5)*ss(u,-.17,-.06)*(1-ss(u,.26,.42))*ss(zz,.035,.06)*trunk
    H['calf'+k]=np.clip(sh*1.4,0,1)*side*ss(-nx,-.05,.35)*ss((knee[1]-y)/(knee[1]-an[1]),.04,.14)*(1-ss((knee[1]-y)/(knee[1]-an[1]),.50,.66))
names=list(H); HM=np.stack([H[n] for n in names],1)
# smooth the maps a little over the surface
adj=[[] for _ in V]
for f in F:
    for a,b in zip(f,f[1:]+f[:1]): adj[a].append(b);adj[b].append(a)
def smoothf(A,n):
    for _ in range(n):
        B2=A.copy()
        for i in bodyv: B2[i]=.5*A[i]+.5*A[adj[i]].mean(0)
        A=B2
    return A
HM=smoothf(HM,2)
# ---- clothing: shells pushed out from the body, hems cut smoothly in the shader through a signed field (metres inside the garment)
def thighT(s): # distance down the thigh axis
    a=JO['upperleg01.'+s][0];b=JO['lowerleg01.'+s][0];d=(b-a)/np.linalg.norm(b-a);return (P-a)@d
Lth=L('upperleg01.R','lowerleg01.R')
down=np.where(z>0,thighT('R'),thighT('L'))
waist=yh+.085+.012*np.clip(-x/.1,-1,1)
shorts=np.minimum(Lth*.60-down, waist-y); shorts=np.where(arms>.3,-.05,shorts)
ua=JO['upperarm01.R'][0];ue=JO['lowerarm01.R'][0]
def armT(s): a=JO['upperarm01.'+s][0];b=JO['lowerarm01.'+s][0];d=(b-a)/np.linalg.norm(b-a);return (P-a)@d
at=np.where(z>0,armT('R'),armT('L'))
sleeve=np.where((arms>.02)&(np.abs(z)>.12),.125-at,.3)
nb=JO['neck01'][0]; dn=np.sqrt(((x-nb[0]-.012)/1.0)**2+(z/1.08)**2+((y-nb[1]-.035)/.95)**2)
neckf=dn-.088
neckf=smoothf(neckf[:,None],3)[:,0];neckf=np.where((y>nb[1]+.07)|(W[:,idx['head']]>.3),-.05,neckf)
shirt=np.minimum(np.minimum(sleeve,neckf),y-(yh+.062)); shirt=np.where(arms*0+W[:,[idx[b] for b in bones if 'lower' in b or 'wrist' in b or 'finger' in b]].sum(1)>.2,-.05,shirt)
# relaxed cloth: smooth the surface under the garment so it bridges creases, then push out
def shell(field,off,its,margin=.03):
    use={i for i in bodyv if field[i]>-margin}
    fs=[k for k,f in enumerate(F) if all(i in use for i in f) and max(field[i] for i in f)>-.002]
    vs=sorted({i for k in fs for i in F[k]}); A=P.copy(); nb_=[[j for j in adj[i]] for i in range(len(V))]
    for _ in range(its):
        B2=A.copy()
        for i in vs: B2[i]=.45*A[i]+.55*A[nb_[i]].mean(0)
        A=B2
    M=normals(A,F); d=((P-A)*M).sum(1); Q=A+M*(np.maximum(d,0)+off(np.arange(len(V))))[:,None]
    # second light smoothing of the pushed surface
    for _ in range(2):
        B2=Q.copy(); vset=set(vs)
        for i in vs:
            n=[j for j in nb_[i] if j in vset]
            if len(n)>2: B2[i]=.6*Q[i]+.4*Q[n].mean(0)
        Q=B2
    Q=Q+M*.0015
    return fs,vs,Q,normals(Q,F)
flare=lambda i: .0075+.014*ss(down[i],.06,Lth*.6)*(1-.6*ss(-nz[i]*np.sign(z[i]),.2,.8))
# ---- output
quads=lambda f:[[f[0],f[1],f[2]],[f[0],f[2],f[3]]] if len(f)==4 else [f]
def emit(fs,Pq,Nq,uvs=True,extra=None):
    m={};vv=[];uu=[];ii=[]
    for k in fs:
        f=[]
        for a,b in zip(F[k],FT[k]):
            key=(a,b) if uvs else a
            if key not in m: m[key]=len(vv); vv.append(a); uu.append(VT[b])
            f.append(m[key])
        for t in quads(f): ii+=t
    vv=np.array(vv); return dict(v=vv,p=Pq[vv],n=Nq[vv],uv=np.array(uu),i=np.array(ii))
hide=np.maximum(shorts,shirt)
bf=[k for k,f in enumerate(F) if min(hide[i] for i in f)<.046]
body=emit(bf,P,N)
fs,vs,Q,M=shell(shorts,flare,14); sh=emit(fs,Q,M,False)
fs2,vs2,Q2,M2=shell(shirt,lambda i:.0045+0*i,6); ti=emit(fs2,Q2,M2,False)
# eyes: two simple spheres placed at the eye joints
out=[];buf=bytearray()
def put(name,a,t):
    global buf
    a=np.asarray(a); b=a.astype(t).tobytes(); buf+=b'\0'*((-len(buf))%4); out.append([name,str(np.dtype(t)),len(buf),int(a.size)]); buf+=b
def top4(v):
    w=W[v];o=np.argsort(-w,1)[:,:4];ww=np.take_along_axis(w,o,1);ww/=ww.sum(1,keepdims=True);q=np.round(ww*255).astype(int);q[:,0]+=255-q.sum(1);return o,q
for nm,m,fld in(('body',body,hide),('shorts',sh,shorts),('shirt',ti,shirt)):
    o,q=top4(m['v'])
    put(nm+'.p',np.round(m['p']*16000).ravel(),'int16');put(nm+'.n',np.round(m['n']*127).ravel(),'int8');put(nm+'.uv',np.round(np.clip(m['uv'],0,1)*65535).ravel(),'uint16')
    put(nm+'.si',o.ravel(),'uint8');put(nm+'.sw',q.ravel(),'uint8');put(nm+'.f',np.round(np.clip(fld[m['v']],-.06,.06)*2000).ravel(),'int8')
    put(nm+'.h',np.round(np.clip(HM[m['v']],0,1)*255).T.ravel(),'uint8');put(nm+'.i',m['i'],'uint16'); print(nm,len(m['v']),len(m['i'])//3)
eye={s:[R(jt('eye.'+s,'head')).tolist()] for s in 'RL'}
hdr=json.dumps(dict(a=out,bones=bones,rest=[[np.round(JO[b][0],5).tolist(),np.round(JO[b][1],5).tolist()] for b in bones],muscles=names,eye=eye)).encode(); hdr+=b' '*((-len(hdr)-4)%4)
open('body.bin','wb').write(struct.pack('<I',len(hdr))+hdr+bytes(buf)); print('bytes',len(buf)+len(hdr))
# ---- skin: clean the areas under the clothes, lighten, resize
im=Image.open(TX+'skin_young_african_male.jpg').convert('RGB'); A=np.asarray(im).astype(float)
cov=Image.new('L',im.size,0);dr=ImageDraw.Draw(cov)
for k,f in enumerate(F):
    if min(hide[i] for i in f)>.004: dr.polygon([(VT[t][0]*2048,(1-VT[t][1])*2048) for t in FT[k]],fill=255)
c=np.asarray(cov.filter(ImageFilter.GaussianBlur(5))).astype(float)[...,None]/255
tone=np.array([104,67,48.]); A=A*(1-c)+tone*c
A[1480:, 1930:]=tone   # texture label
lum=A.mean(-1,keepdims=True)
A=np.clip(255*(np.clip(A,0,255)/255)**.72*np.array([1.10,1.07,1.05]),0,255)
Image.fromarray(A.astype('uint8')).resize((1024,1024),Image.LANCZOS).save('skin.jpg',quality=84,optimize=True)
