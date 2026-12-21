"""Video title layers for the supplied 24 fps Jianying rushes."""
from pathlib import Path
import subprocess, json, shutil
from PIL import Image, ImageDraw, ImageFont, ImageOps

SOURCES = {0:'820fc',1:'1db4a',2:'3f1fa',3:'77812',4:'3d73c',5:'359fa',6:'e2ace',8:'da442'}
# Frame, x, y, width, height in the 240 x 135 reference viewport.
TRACKS = [
    (1,'办公室 · 开场',[(0,63,28,44,14),(24,58,25,48,15),(48,46,22,54,17),(56,39,22,57,17),(60,36,22,57,17)]),
    (1,'办公室 · 金光',[(280,38,13,69,19),(288,40,14,67,19),(300,44,15,62,19),(324,47,17,59,18),(360,49,18,58,18)]),
    (2,'电影票 · 全景',[(0,48,17,60,18),(69,48,17,60,18)]),
    (2,'电影票 · 返回',[(103,48,17,60,18),(132,48,17,60,18),(144,53,17,61,18),(150,57,17,63,18),(156,62,17,66,19),(158,65,17,67,19)]),
    (2,'时空门 · 右墙',[(159,144,22,41,22),(162,152,22,45,23),(168,162,22,46,23),(180,164,22,46,23),(264,164,22,46,23),(288,165,21,47,24),(300,168,19,48,25),(306,173,16,51,26),(312,180,11,54,29),(315,184,6,56,30),(318,190,2,57,31),(321,193,-5,62,36),(324,199,-13,68,36),(327,207,-19,72,36),(330,217,-26,76,41),(332,229,-30,80,42)]),
    (8,'片尾 · 公司全称',[(350,77,68,79,11),(360,77,68,79,11)])]
FONT='/System/Library/Fonts/STHeiti Medium.ttc'

def source(root,i):
    return next((root/'母版/羊光源/Resources/local').glob(SOURCES[i]+'*.mp4'))

def box(points,n):
    for a,b in zip(points,points[1:]):
        if a[0]<=n<=b[0]:
            return [x+(y-x)*(n-a[0])/(b[0]-a[0]) for x,y in zip(a[1:],b[1:])]

def badge(d,p,tail):
    im=Image.new('RGBA',(960,190))
    draw=ImageDraw.Draw(im)
    fill='#671c11' if tail else '#452314'
    draw.rounded_rectangle((0,0,959,189),30,fill=fill,outline='#f3c278',width=6)
    draw.rounded_rectangle((12,12,947,177),22,outline='#a86931',width=2)
    start=35
    if not tail and (d/'logo.png').exists():
        logo=ImageOps.contain(Image.open(d/'logo.png').convert('RGBA'),(250,138))
        im.alpha_composite(logo,(34,(190-logo.height)//2))
        start=logo.width+60
    name=(p['company'] if tail else p.get('brand','') or p['company']).strip()
    if not name or len(name)>40: raise ValueError('请填写 1–40 字的品牌名和公司全称')
    font=ImageFont.truetype(FONT,124)
    font=font.font_variant(size=min(124,int(124*(925-start)/max(1,font.getlength(name)))))
    draw.text(((start+925)//2,94),name,font=font,fill='#ffe1a0',anchor='mm')
    return im

def overlay(d,p,i,n,base):
    layer=Image.new('RGBA',(1280,720))
    for j,(idx,_,points) in enumerate(TRACKS):
        if idx!=i: continue
        rect=box(points,n)
        if rect is None: continue
        x,y,w,h=rect
        dx,dy,scale=map(float,p.get('adjust',{}).get(str(j),[0,0,100]))
        if not (50<=scale<=200 and abs(dx)<=1280 and abs(dy)<=720): raise ValueError('缩放范围 50–200%，位移须在画面范围内')
        k=1280/240
        W,H=round(w*k*scale/100),round(h*k*scale/100)
        X,Y=round((x+w/2)*k-W/2+dx),round((y+h/2)*k-H/2+dy)
        mark=base.resize((W,H),Image.Resampling.LANCZOS)
        if j==0 and n>=57:
            edge={57:105,58:70,59:70,60:46}[n]
            if X>=edge*k: continue
            mark=mark.crop((0,0,min(W,round(edge*k-X)),H))
        if j==5 and n<=352:
            # Keep the diagonal film strip in front of the closing title.
            edge={350:92,351:123,352:151}[n]*k
            mask=Image.new('L',(W,H))
            ImageDraw.Draw(mask).polygon([(0,0),(edge-X+73*k-Y,0),(edge-X+73*k-Y-H,H),(0,H)],fill=255)
            import PIL.ImageChops
            mark.putalpha(PIL.ImageChops.multiply(mark.getchannel('A'),mask))
        layer.alpha_composite(mark,(X,Y))
    return layer

def export(root,d,p,out):
    for i in [1,2,8]:
        src=source(root,i)
        base=badge(d,p,i==8)
        dest=out/src.name
        cmd=['ffmpeg','-v','error','-y','-i',str(src),'-f','rawvideo','-pix_fmt','rgba','-s','1280x720','-r','24','-i','pipe:0',
             '-filter_complex','[0:v][1:v]overlay=shortest=1:format=auto,format=yuv420p[v]','-map','[v]','-map','0:a?','-c:a','copy',
             '-c:v','libx264','-crf','15','-preset','veryfast','-movflags','+faststart',str(dest)]
        with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
            for n in range(361):
                proc.stdin.write(overlay(d,p,i,n,base).tobytes())
            proc.stdin.close()
            if proc.wait(): raise ValueError('视频合成失败')
        subprocess.run(['ffmpeg','-v','error','-xerror','-i',str(dest),'-f','null','-'],check=True)
    (out/'使用说明.txt').write_text('按原文件名在剪映副本中替换。1db4a 开头为第一幕，3f1fa 为第二幕，da442 为片尾。第一幕另有同内容副本 820c8166，按实际引用替换。请逐帧检查墙标、转场与片尾，工程内额外图层需另审。')
    (out/'品牌配置.json').write_text(json.dumps({k:p.get(k) for k in ['brand','company','adjust']},ensure_ascii=False,indent=2))
    if (d/'logo.png').exists(): shutil.copy(d/'logo.png',out)
