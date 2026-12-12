import numpy as np
from PIL import Image
C='/home/claude/film/capture/'
def load(n): return np.asarray(Image.open(C+n).convert('RGB')).astype(np.int16)
def pos(k):
    return np.vstack([load(f'p{k:02d}a.png'),load(f'p{k:02d}b.png')])
def full(n):
    tl,tr,bl,br=[load(f'{n}{s}.png') for s in ('tl','tr','bl','br')]
    h=min(tl.shape[0],tr.shape[0])
    top=np.hstack([tl[:h],tr[:h]]); bot=np.hstack([bl[:h],br[:h]])
    im=np.vstack([top,bot]).astype(np.uint8)
    return Image.fromarray(im)  # 1.59x scale, origin viewport 0,0
def best_dy(A,B,lo,hi):
    best=None
    for dy in range(lo,hi):
        ov=A.shape[0]-dy
        if ov<60: break
        d=np.abs(A[dy:dy+ov:2,::3]-B[:ov:2,::3]).mean()
        if best is None or d<best[1]: best=(dy,d)
    return best
imgs=[pos(k) for k in range(6)]
# footer full images -> column crop at 1.25
fulls={}
for n in ('f6','f7'):
    F=full(n); s=1.59
    W=round(F.width/s*1.25); H=round(F.height/s*1.25)
    F125=F.resize((W,H),Image.LANCZOS); fulls[n]=F125
    col=np.asarray(F125.crop((round(340*1.25),0,round(340*1.25)+1525,H)).convert('RGB')).astype(np.int16)
    imgs.append(col)
offs=[0]
for i in range(1,len(imgs)):
    A,B=imgs[i-1],imgs[i]
    dy,d=best_dy(A,B,50,A.shape[0]-60)
    print(i,dy,round(d,2))
    offs.append(offs[-1]+dy)
H=offs[-1]+imgs[-1].shape[0]
long=np.zeros((H,1525,3),np.uint8)
for o,im in zip(offs,imgs): long[o:o+im.shape[0]]=im.astype(np.uint8)
Image.fromarray(long).save('/home/claude/film/capture/landing-column.png')
print('long',long.shape, 'offs',offs)
# full-width long at 1.25: replicate edges, then paste footer full images
FW=fulls['f6'].width
fullimg=np.zeros((H,FW,3),np.uint8)
x0=round(340*1.25)
fullimg[:,x0:x0+1525]=long
fullimg[:,:x0]=long[:,:1][:, [0]*x0]
fullimg[:,x0+1525:]=long[:,-2:-1][:, [0]*(FW-x0-1525)]
for n,o in (('f6',offs[6]),('f7',offs[7])):
    a=np.asarray(fulls[n].convert('RGB'))
    fullimg[o:o+a.shape[0],:a.shape[1]]=a
Image.fromarray(fullimg).save('/home/claude/film/capture/landing-full.png')
print('full',fullimg.shape)
