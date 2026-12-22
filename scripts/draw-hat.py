"""
The wizard's hat, modelled as folded card and rendered to public/scenery/hat.webp
and hat-cast.webp (the same with its shadow).

  pip install mitsuba trimesh shapely mapbox_earcut scipy pillow
  python scripts/draw-hat.py [width] [samples]     # 1300 900 for the finished picture
"""
import os,sys,tempfile,numpy as np,mitsuba as mi,trimesh
from shapely.geometry import Polygon
mi.set_variant('llvm_ad_rgb'); W,spp=int((sys.argv+[1300])[1]),int((sys.argv+[1300,900])[2]) if len(sys.argv)>2 else 900
TMP=tempfile.mkdtemp(); OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','public','scenery','')
T=mi.ScalarTransform4f
def lin(h): c=np.array([int(h[i:i+2],16)/255 for i in(1,3,5)]); return [float(v) for v in np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)]
rs=np.random.default_rng(5); N=0
def card(c): return {'type':'twosided','b':{'type':'roughplastic','diffuse_reflectance':{'type':'rgb','value':lin(c)},'alpha':.45,'int_ior':1.28,'nonlinear':False}}
def add(sc,m,c,smooth=False):
    global N; N+=1
    if not smooth: m.unmerge_vertices()
    f=f'{TMP}/h{N}.ply'; m.export(f); sc[f'm{N}']={'type':'ply','filename':f,'face_normals':not smooth,'bsdf':card(c)}
# the axis bends over at the tip
def axis(t):
    b=max(0,t-.52)/.48
    return np.array([.16*np.sin(t*3.0)-.02+.92*b**2.2, -.10*np.sin(t*2.6), 2.75*t-.98*b**2.5])
def rad(t): return .74*(1-t)**.86*(1-.10*np.exp(-((t-.60)/.07)**2)+.05*np.exp(-((t-.48)/.07)**2))+.008
F=6 # folds, turned so no crease sits on the outline
def ring(t,n=F,k=1.,off=0):
    p=axis(t); d=axis(min(1,t+.01))-axis(max(0,t-.01)); d/=np.linalg.norm(d); u=np.cross([0,1,0],d); u/=np.linalg.norm(u); v=np.cross(d,u)
    a=np.linspace(0,2*np.pi,n,endpoint=False)+off+.22+.35*t
    # creases: ridge and valley by turns
    w=1+.085*np.where(np.arange(n)%2,1,-1)*(1-t*.6)
    r=rad(t)*k*w; return p+np.outer(r*np.cos(a),u)+np.outer(r*np.sin(a),v)
def tube(ts,k=1.,n=F*2):
    V=np.vstack([ring(t,n,k) for t in ts]); Fc=[]
    for i in range(len(ts)-1):
        for j in range(n):
            a,b=i*n+j,i*n+(j+1)%n; c,d=a+n,b+n; Fc+=[[a,b,d],[a,d,c]]
    return trimesh.Trimesh(V,Fc,process=False)
sc={'type':'scene','integrator':{'type':'path','max_depth':8,'hide_emitters':True},
 'sensor':{'type':'perspective','fov':24,'to_world':T().look_at([0.10,-9.4,3.1],[0.10,0,1.02],[0,0,1]),'film':{'type':'hdrfilm','width':W,'height':int(W*.98),'pixel_format':'rgba','rfilter':{'type':'gaussian'}},'sampler':{'type':'multijitter','sample_count':spp}},
 'env':{'type':'constant','radiance':{'type':'rgb','value':[.30,.35,.62]}},
 'key':{'type':'sphere','center':[-6,-6.2,6.4],'radius':.9,'emitter':{'type':'area','radiance':{'type':'rgb','value':[82,75,64]}}},
 'rim':{'type':'sphere','center':[-3.6,6,4.6],'radius':1.1,'emitter':{'type':'area','radiance':{'type':'rgb','value':[34,38,60]}}},
 'warm':{'type':'sphere','center':[5.5,1.5,1.0],'radius':1.2,'emitter':{'type':'area','radiance':{'type':'rgb','value':[13,6.2,3.6]}}}}
ts=np.r_[np.linspace(.008,.02,2),np.linspace(.05,.135,4),np.linspace(.17,.5,5),np.linspace(.55,1,16)]; add(sc,tube(ts),'#4F67EE')
add(sc,tube(np.r_[.02,np.linspace(.05,.135,4)],1.022),'#F0AE3E')
# brim: a card disc, gently waved
def brim():
    n=160; rr=np.linspace(.62,1.42,14); a=np.linspace(0,2*np.pi,n,endpoint=False); V=[];Fc=[]
    for r in rr:
        q=(r-.62)/.8; z=.02+.07*q**2*np.sin(2*a+.2)+.045*q**2*np.sin(3*a+2.4)+.03*q**2; V.append(np.c_[r*np.cos(a),r*np.sin(a),z])
    V=np.vstack(V); m=len(V)
    for i in range(len(rr)-1):
        for j in range(n):
            p,b=i*n+j,i*n+(j+1)%n; c,d=p+n,b+n; Fc+=[[p,b,d],[p,d,c]]
    low=V-[0,0,.03]; k=(len(rr)-1)*n
    G=[[f[0]+m,f[2]+m,f[1]+m] for f in Fc]; E=[]
    for j in range(n): p,b=k+j,k+(j+1)%n; E+=[[p,p+m,b],[b,p+m,b+m]]
    return trimesh.Trimesh(np.vstack([V,low]),Fc+G+E,process=False)
add(sc,brim(),'#435AE0')
# paper stars stuck on the front, each standing off a little
def star(s,t,ang,c='#FFE3AE',pts=4,off=.99):
    a=np.linspace(0,2*np.pi,pts*2,endpoint=False)+np.pi/2; r=np.where(np.arange(pts*2)%2,.30,1)*s
    if pts==0: a=np.linspace(0,2*np.pi,40,endpoint=False); r=np.full(40,s)
    m=trimesh.creation.extrude_polygon(Polygon(np.c_[r*np.cos(a),r*np.sin(a)]),.022)
    # a raised fold makes each point catch the light
    d=axis(min(1,t+.02))-axis(t-.02); d/=np.linalg.norm(d); u=np.array([np.sin(ang),-np.cos(ang),0]); nrm=u-d*np.dot(u,d); nrm/=np.linalg.norm(nrm); x=np.cross(d,nrm)
    M=np.eye(4); M[:3,0]=x;M[:3,1]=d;M[:3,2]=nrm;M[:3,3]=axis(t)+nrm*(rad(t)*off); m.apply_transform(M); add(sc,m,c); sc[f'm{N}']['bsdf']={'type':'twosided','b':{'type':'diffuse','reflectance':{'type':'rgb','value':[1.0,.80,.42]}}}
A=.02; star(.185,.33,A,off=1.0); star(.036,.215,A-.52,pts=0,off=1.03); star(.07,.235,A+.50,off=1.02); star(.085,.505,A+.06,off=1.02); star(.028,.44,A-.48,pts=0,off=1.03)
im=mi.render(mi.load_dict(sc)); a=np.array(im); al=a[...,3:4]; rgb=np.where(al>1e-3,a[...,:3]/np.maximum(al,1e-3),0)*1.25
s=np.where(rgb<=.0031308,rgb*12.92,1.055*np.clip(rgb,0,None)**(1/2.4)-.055)
pix=(np.clip(np.concatenate([s,al],2),0,1)*255+.5).astype(np.uint8)

# Paper grain, crop, and the shadow it drops down and to the right.
from PIL import Image
from scipy.ndimage import gaussian_filter as gf, shift
im=Image.fromarray(pix); a=np.array(im).astype(float)/255
rs=np.random.default_rng(2); g=gf(rs.normal(0,1,a.shape[:2]),.7)*1.4+gf(rs.normal(0,1,a.shape[:2]),2.2)*2
a[...,:3]=np.clip(a[...,:3]*(1+.045*g[...,None]),0,1); im=Image.fromarray((a*255+.5).astype(np.uint8)); im=im.crop(im.getchannel('A').point(lambda v:255 if v>8 else 0).getbbox()); print(im.size)
w=560; im=im.resize((w,round(im.height*w/im.width)),Image.LANCZOS); im.save(OUT+'hat.webp',quality=88,method=6,alpha_quality=95); print(im.size)

a=np.asarray(im.getchannel('A')).astype(float)/255; h,w=a.shape
W,H=round(w*1.24),round(h*1.26); x,y=round(w*.06),round(h*.05); c=np.zeros((H,W)); c[y:y+h,x:x+w]=a
s=np.clip(1-(1-gf(shift(c,(10,6),order=1),4)*.30)*(1-gf(shift(c,(40,26),order=1),20)*.38),0,1)
o=np.zeros((H,W,4),np.uint8); o[...,:3]=(5,7,32); o[...,3]=s*255; o=Image.fromarray(o); o.alpha_composite(im,(x,y)); o.save(OUT+'hat-cast.webp',quality=88,alpha_quality=90,method=6)
