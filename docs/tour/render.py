"""Run python3 docs/tour/render.py with Inkscape, ImageMagick and FFmpeg installed."""
from pathlib import Path
from subprocess import run
import os
os.chdir(Path(__file__).resolve().parent)
def call(*args):
    run(args,check=True)
def panel(x,y,w,h,label,file):
    folder='demos' if 'poster' in file else 'screenshots'
    return f'''<g transform="translate({x} {y})">
    <rect width="{w}" height="{h+74}" rx="20" fill="#111e2d" stroke="#395067" stroke-width="2"/>
    <circle cx="32" cy="34" r="7" fill="#75e0cf"/>
    <text x="56" y="45" fill="white" font-size="32">{label}</text>
    <image x="10" y="64" width="{w-20}" height="{h}" xlink:href="../{folder}/{file}"/>
    </g>'''
def export(name,n,title,panels):
    svg=f'''<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="2160" height="1010">
    <defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#154554"/><stop offset=".52" stop-color="#081320"/><stop offset="1" stop-color="#43291f"/></linearGradient></defs>
    <rect width="2160" height="1010" fill="url(#bg)"/>
    <g font-family="Arial" font-weight="bold">
    <text x="48" y="88" fill="#88f4de" font-size="52">{n} /</text>
    <text x="182" y="88" fill="#ffffff" font-size="52">{title}</text>
    <text x="2110" y="84" text-anchor="end" fill="#ffd29b" font-size="40">sig-dream</text>
    {panels}</g></svg>'''
    Path(name+'.svg').write_text(svg+'\n')
    call('inkscape',name+'.svg','-o',name+'.png')
    call('magick',name+'.png','-sampling-factor','4:4:4','-quality','91',name+'.jpg')
    Path(name+'.png').unlink()
export('workspace','01','Creative workspace',
    panel(44,137,1350,748,'Home','home-overview-dark.jpg')+
    panel(1420,137,696,323,'Prompt library','prompt-library.png')+
    panel(1420,561,696,323,'Skills','skills-center-dark.jpg'))
export('canvas','02','Infinite canvas',
    panel(44,137,1240,748,'Reference image editing','canvas-edit.png')+
    panel(1310,137,806,350,'Project map','canvas-board.png')+
    panel(1310,585,806,300,'Node setup','02-infinite-canvas-poster.png'))
export('studios','03','Video studios',
    panel(44,137,1080,748,'Script  /  Storyboard','03-script-studio-poster.png')+
    panel(1150,137,966,323,'Replication  /  Camera movement','04-replication-studio-poster.png')+
    panel(1150,561,966,323,'Replacement  /  Face and voice','06-replacement-studio-poster.png'))
call('ffmpeg','-loglevel','error','-i','../demos/00-full-overview-promo.mp4','-vf',"select='lt(mod(t,8),1.25)',setpts=N/24/TB,fps=5,scale=480:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer",'-loop','0','-y','overview.gif')
