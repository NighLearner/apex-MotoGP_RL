# AGEA mosaic sampler + alignment check: game road edges drawn over the photo at the four spots
import json, math, os, numpy as np
from PIL import Image, ImageDraw
D=os.path.join(os.path.dirname(os.path.abspath(__file__)), '../cache/agea2024_monza')
c=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public/circuits/monza.json')))
lonS,latS=c['startLonLat']; x0,z0=c['pts'][0][0],c['pts'][0][1]; phi=math.radians(latS)
my=111132.92-559.82*math.cos(2*phi)+1.175*math.cos(4*phi); mx=111412.84*math.cos(phi)-93.5*math.cos(3*phi)+0.118*math.cos(5*phi)
Z=18; n=2**Z*256
tiles={}
def tl(x,y):
  k=(x,y)
  if k not in tiles:
    f=f'{D}/{Z}_{x}_{y}.jpg'; tiles[k]=np.asarray(Image.open(f).convert('RGB')) if os.path.exists(f) else None
  return tiles[k]
def sample(X,Z_):  # game coords arrays -> rgb
  lon=lonS+(X-x0)/mx; lat=latS-(Z_-z0)/my
  px=(lon+180)/360*n; py=(1-np.log(np.tan(np.radians(lat))+1/np.cos(np.radians(lat)))/np.pi)/2*n
  out=np.zeros(X.shape+(3,),np.uint8)
  tx=(px//256).astype(int); ty=(py//256).astype(int); ix=(px%256).astype(int); iy=(py%256).astype(int)
  for (a,b) in set(zip(tx.ravel().tolist(),ty.ravel().tolist())):
    t=tl(a,b)
    if t is None: continue
    m=(tx==a)&(ty==b); out[m]=t[iy[m],ix[m]]
  return out
