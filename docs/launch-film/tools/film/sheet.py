import sys, glob
from PIL import Image, ImageDraw
files=sys.argv[2:]; out=sys.argv[1]
cols=3; w,h=640,360
rows=(len(files)+cols-1)//cols
S=Image.new('RGB',(cols*w,rows*(h+20)),'black')
d=ImageDraw.Draw(S)
for i,f in enumerate(files):
    im=Image.open(f).resize((w,h))
    x,y=(i%cols)*w,(i//cols)*(h+20)
    S.paste(im,(x,y+20)); d.text((x+4,y+4),f.split('/')[-1],fill='white')
S.save(out,quality=85)
