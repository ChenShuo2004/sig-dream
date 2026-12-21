import brand
import json, re, shutil, subprocess, tempfile, threading, webbrowser, os
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from datetime import datetime
from PIL import Image, ImageOps, ImageDraw, ImageFont

BASE = Path(__file__).resolve().parent
ROOT = Path(os.getenv('GALA_HOME', Path.home()/'Movies'/'羊光交付台'))
manual = (BASE/'manual.txt').read_text()
parts = [s.strip() for s in manual.split('\f')]
files = dict(re.findall(r'^(.+?)：(.+?\.png)$', parts[-1], re.M))
alias = dict(zip('第一幕实际尾帧截图 办公室环境 白金光首帧截图 电影票三视图 第四幕实际尾帧截图 办公室成功庆祝 奖杯三视图'.split(),
                 '第一幕金光尾帧截图 温馨办公室全景 白金光尾帧截图 金色电影票三视图 实际影院过道尾帧截图 项目成功群像 羊年金色奖杯三视图'.split()))
cast = re.findall(r'^\d\d  (.+?)｜(.+?)\n场景：(.+?)；动作：(.+?)。.*?定格：(.+?)。',parts[1],re.M)
roles = [[job,name,*card.split(' / '),time] for (job,name,scene,act,card),time in zip(cast,[2,4,6,7.6,9,10.4])]
shots=[]
for part in parts[2:-1]:
    names=re.findall(r'^@图片\d+：(.+)$',part,re.M)
    refs=[alias.get(x,x) for x in names]
    shots.append(dict(title=part.splitlines()[0],refs=refs,labels=names,body=part.split('OUTPUT｜可复制生成指令')[1].strip()))
assert len(shots)==9 and len(roles)==6 and all(k in files for s in shots for k in s['refs'])
default=dict(company='有温度科技有限公司',year='2027',animal='羊年',title='羊光之下，皆是主角',roles=roles,
             bodies=[s['body'] for s in shots],hold=0,end=0)
keys=list(files)
def compile_shot(p,i):
    s=shots[i]
    refs=s['refs']
    groups=[[k] for k in refs]
    body=p['bodies'][i]
    if len(refs)>10:
        # Preserve all six identity sheets; combine only locations and props.
        # Only merge as many pairs as needed.
        pairs=len(refs)-10
        groups=[refs[j:j+2] for j in range(0,2*pairs,2)]+groups[2*pairs:]
        def replace(m):
            j=int(m[1])-1
            if not 0<=j<len(refs): raise ValueError('图片编号超出本段范围')
            if j<2*pairs: return '@图片%d%s侧'%(j//2+1,'左右'[j%2])
            return '@图片%d'%(j+1-pairs)
        body=re.sub(r'@图片(\d+)',replace,body.replace('@图片2—4','@图片2、@图片3、@图片4'))
        body+='\n【拼板】左右素材独立取用，不在成片中显示分割线或拼板。'
    if any(not 1<=int(x)<=len(groups) for x in re.findall(r'@图片(\d+)',body)):
        raise ValueError('图片编号超出范围')
    year=int(p['year'])
    body=body.replace('2027羊年／羊光之下／皆是主角','2027'+p['animal']+'／'+p['title'].replace('，','／'))
    body=body.replace(default['title'],p['title']).replace(default['company'],p['company'])
    body=re.sub('2026|2027',lambda m:str(year+int(m[0])-2027),body)
    mapping='、'.join(f'{k}={r[1]}（{r[0]}）' for k,r in zip(['老板','技术','销售','行政','设计','财务'],p['roles']))
    return groups, f"【项目】{p['company']} · {year}{p['animal']} · {p['title']}。角色代号仅用于指代，不叠加姓名。{mapping}。截图只作构图和光线参考，自然衔接。\n"+body


def ref(d,k): return d/f'r{keys.index(k)}.png'
def clip(d,i): return d/f'v{i}.mp4'
def dump(path,obj): path.write_text(json.dumps(obj,ensure_ascii=False,indent=2))
def instructions(p,k):
    base=f"{p['company']} · {p['year']}{p['animal']} · {p['title']}。16:9，手工黏土微缩电影布景，毛毡纤维、织物缝线，暖金轮廓光，红金色节庆细节，成人漫画比例。"
    if '截图' in k:
        return '优先从上一段已审视频提取最后清晰帧。制作前段时可先用构图草图占位，实际截图用于下一段多图参考。'
    if '双造型' in k:
        r=p['roles'][keys.index(k)-10]
        return base+f'用{r[1]}的本人授权照片锁定五官、发型、体型。岗位{r[0]}。纯净浅色背景，严格三列两行，上排日常办公装，下排首映礼礼服，每排从左到右全身正面、侧面、背面，同一人、同一比例、脚底对齐，无文字。'
    if k in ('最新电影片名','最终年会主视觉'):
        return base+('黑金场记板、红披风、胶片、立体金字片名。' if k=='最新电影片名' else '六人礼服举杯，金色舞台、礼花，中间预留片名、年份、公司及“年度盛典·正式开始”字区。')+'文字建议后期排版校对。'
    if '三视图' in k:
        return base+k.replace('羊年',p['animal'])+'，并排正面、侧面、背面，轮廓、材质、纹饰严格一致，干净底色。'
    return base+k+'。'+('按六张双造型人物图锁定角色，保持脸型与服装一致。' if k in keys[:4]+keys[26:30] else '清晰展示空间与道具，保持同场景布局和光向一致。')+'无水印，无字幕。'

def package(d,p,out):
    dump(out/'项目.json',p)
    (out/'制图说明.txt').write_text('\n\n'.join(f'{k}  {files[k]}\n{instructions(p,k)}' for k in keys))
    missing=[]
    for i,s in enumerate(shots):
        folder=out/f"{i+1:02} {s['title']}"
        folder.mkdir()
        groups,body=compile_shot(p,i)
        (folder/'手册原编号.txt').write_text('\n'.join(f'@图片{j}：{name}' for j,name in enumerate(s['labels'],1))+'\n\n'+p['bodies'][i])
        lines=[]
        for j,g in enumerate(groups,1):
            absent=[k for k in g if not ref(d,k).exists()]
            lines.append(f'@图片{j}：'+ ' ｜ '.join(g)+('  缺 '+'、'.join(absent) if absent else ''))
            missing.extend(absent)
            if absent: continue
            dst=folder/f'{j:02}.png'
            if len(g)==1: shutil.copy(ref(d,g[0]),dst)
            else:
                board=Image.new('RGB',(3072,1024),'#201b18')
                for a,k in enumerate(g):
                    im=ImageOps.contain(Image.open(ref(d,k)),(1532,1024))
                    board.paste(im,(a*1536+(1536-im.width)//2,(1024-im.height)//2))
                board.save(dst)
        (folder/'MAGI-2.txt').write_text('15 秒 · 16:9 · 1080p · 多图参考\n'+'\n'.join(lines)+'\n\n'+body)
    (out/'缺图清单.txt').write_text('\n'.join(k+'  '+files[k] for k in dict.fromkeys(missing)) or '图片齐备，待审图')
    (out/'定格文案.txt').write_text('\n'.join(' / '.join(map(str,r)) for r in p['roles']))
    dump(out/'原始图号.json',shots)

def run(*args):
    r=subprocess.run(list(map(str,args)),capture_output=True,text=True)
    if r.returncode: raise ValueError(r.stderr[-700:] or '媒体无法读取')
    return r.stdout

def plate(row,path):
    im=Image.new('RGBA',(1920,1080))
    draw=ImageDraw.Draw(im)
    draw.rounded_rectangle((80,724,1110,1010),26,fill=(21,13,14,225),outline='#ddb675',width=3)
    for y,t,size,color in [(755,row[1]+'   /   '+row[0],58,'#ffda91'),(846,row[2]+' · '+row[3],40,'white'),(921,'“'+row[4]+'”',38,'#ffda91')]:
        font=ImageFont.truetype('/System/Library/Fonts/STHeiti Medium.ttc',size)
        font=font.font_variant(size=max(1,min(size,int(size*935/max(1,font.getlength(t))))))
        draw.text((120,y),t,font=font,fill=color)
    im.save(path)

def render(d,p,out):
    if not all(clip(d,i).exists() for i in range(9)): raise ValueError('请先导入全部九段视频')
    hold=float(p['hold'])
    end=float(p['end'])
    if not (0<=hold<=8 and 0<=end<=10): raise ValueError('停留时间超出范围')
    with tempfile.TemporaryDirectory() as tmp:
        wd=Path(tmp)
        args=['ffmpeg','-v','error','-y','-filter_complex_threads','4']
        plates=[]
        filters=[]
        chain=[]
        report=[]
        for i in range(9):
            src=clip(d,i)
            info=json.loads(run('ffprobe','-v','error','-show_streams','-of','json',src))['streams']
            video=next(s for s in info if s['codec_type']=='video')
            duration=round(float(video['duration'])*25)/25
            sound=any(s['codec_type']=='audio' for s in info)
            report.append([shots[i]['title'],duration,sound])
            args+=['-threads','2','-i',src]
            filters.append(f'[{i}:v]setpts=PTS-STARTPTS,fps=25,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[v{i}]')
            audio=f'[{i}:a]asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad' if sound else 'anullsrc=r=48000:cl=stereo'
            filters.append(f'{audio},atrim=duration={duration}[a{i}]')
            if i==1 and hold:
                times=[round(float(r[5])*25)/25 for r in p['roles']]
                if not 0<times[0] or not all(a<b for a,b in zip(times,times[1:]+[duration])): raise ValueError('定格秒数须递增且在第一幕内')
                for k in 'va': filters.append(f'[{k}1]'+('a' if k=='a' else '')+'split=7'+''.join(f'[{k}s{j}]' for j in range(7)))
                for j,(a,b) in enumerate(zip([0]+times,times+[duration])):
                    v=f'[vs{j}]trim={a}:{b},setpts=PTS-STARTPTS'
                    au=f'[as{j}]atrim={a}:{b},asetpts=PTS-STARTPTS'
                    if j<6:
                        png=wd/f'{j}.png'
                        plate(p['roles'][j],png)
                        plates+=['-framerate','25','-i',png]
                        v+=f",tpad=stop_mode=clone:stop_duration={hold}[bg{j}];[bg{j}][{9+j}:v]overlay=repeatlast=1:enable='gte(t,{b-a:.4f})'"
                        au+=f',apad=pad_dur={hold}'
                    filters.extend([v+f'[c{j}]',au+f'[m{j}]'])
                    chain.append(f'[c{j}][m{j}]')
            elif i==8 and end:
                filters.extend([f'[v8]tpad=stop_mode=clone:stop_duration={end}[tail]',f'[a8]apad=pad_dur={end}[sil]'])
                chain.append('[tail][sil]')
            else: chain.append(f'[v{i}][a{i}]')
        filters.append(''.join(chain)+f'concat=n={len(chain)}:v=1:a=1[v][a]')
        dest=out/'合成.mp4'
        run(*args,*plates,'-filter_complex',';'.join(filters),'-map','[v]','-map','[a]','-r','25','-c:v','libx264','-preset','veryfast','-crf','17','-c:a','aac','-movflags','+faststart',dest)
        run('ffmpeg','-v','error','-xerror','-i',dest,'-f','null','-')
        dump(out/'核验.json',dict(segments=report,seconds=float(run('ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',dest)),decoded=True))

lock=threading.Lock()
class Handler(BaseHTTPRequestHandler):
    def send(self,data,mime='application/json',status=200):
        if not isinstance(data,bytes): data=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        match=re.fullmatch(r'/([0-9]{13})/(brand-[0-9-]+)/(1|2|8).mp4',self.path)
        if match:
            uid,folder,num=match.groups()
            video=ROOT/uid/folder/brand.source(ROOT,int(num)).name
            if video.is_file():
                size=video.stat().st_size
                span=re.fullmatch(r'bytes=(\d+)-(\d*)',self.headers.get('Range',''))
                start,end=(int(span[1]),min(size-1,int(span[2] or size-1))) if span else (0,size-1)
                if not 0<=start<=end: return self.send_error(416)
                self.send_response(206 if span else 200)
                self.send_header('Accept-Ranges','bytes')
                self.send_header('Content-Type','video/mp4')
                if span: self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
                self.send_header('Content-Length',str(end-start+1))
                self.end_headers()
                with video.open('rb') as stream:
                    stream.seek(start)
                    try: self.wfile.write(stream.read(end-start+1))
                    except (BrokenPipeError,ConnectionResetError): pass
                return
        if re.fullmatch(r'/[0-9]{13}/logo.png',self.path):
            logo=ROOT/self.path[1:]
            if logo.is_file(): return self.send(logo.read_bytes(),'image/png')
        if self.path=='/': return self.send((BASE/'index.html').read_bytes(),'text/html; charset=utf-8')
        if re.fullmatch('/guide/image([1-9]|10).jpg',self.path): return self.send((BASE/self.path[1:]).read_bytes(),'image/jpeg')
        if re.fullmatch('/[0-9]{13}/r[0-9]+.png',self.path):
            f=ROOT/self.path[1:]
            if f.is_file(): return self.send(f.read_bytes(),'image/png')
        self.send_error(404)

    def do_POST(self):
        if self.headers.get('Origin')!=f'http://127.0.0.1:{self.server.server_port}' or self.headers.get('X-Gala')!='1':
            return self.send_error(403)
        try:
            _,uid,action=self.path.split('/')
            if not re.fullmatch('[0-9]{13}',uid): raise ValueError('项目编号无效')
            d=ROOT/uid
            d.mkdir(exist_ok=True,parents=True)
            path=d/'project.json'
            size=int(self.headers['Content-Length'])
            with lock:
                if action=='load':
                    projects={f.parent.name:json.loads(f.read_text())['company'] for f in sorted(ROOT.glob('*/project.json'))}
                    return self.send(dict(projects=projects,tracks=[x[1] for x in brand.TRACKS],
                        logo=(d/'logo.png').is_file(),master=(ROOT/'母版/羊光源/Resources/local').is_dir(),p=json.loads(path.read_text()) if path.exists() else default,
                        files=files,shots=shots,assets=[f.stem for f in d.glob('[rv]*.*')]))
                if action=='logo':
                    if size>25000000: raise ValueError('请使用小于 25 MB 的图片')
                    import io
                    logo=ImageOps.exif_transpose(Image.open(io.BytesIO(self.rfile.read(size)))).convert('RGBA')
                    logo.thumbnail((1800,1800))
                    logo.save(d/'logo.png')
                    return self.send('已保存商标')
                if re.fullmatch('[rv]\\d+',action):
                    idx=int(action[1:])
                    with tempfile.TemporaryDirectory(dir=d) as tmp:
                        src=Path(tmp)/'input'
                        with src.open('wb') as stream:
                            while size:
                                chunk=self.rfile.read(min(size,1048576))
                                if not chunk: raise ValueError('上传中断')
                                stream.write(chunk)
                                size-=len(chunk)
                        if action.startswith('r'):
                            ImageOps.exif_transpose(Image.open(src)).convert('RGB').save(src,'PNG')
                            src.replace(ref(d,keys[idx]))
                        else:
                            meta=json.loads(run('ffprobe','-v','error','-select_streams','v:0','-show_streams','-of','json',src))
                            if not meta['streams']: raise ValueError('缺少视频轨道')
                            src.replace(clip(d,idx))
                    return self.send('已导入')
                p=json.loads(self.rfile.read(size))
                dump(d/'draft.tmp',p)
                (d/'draft.tmp').replace(path)
                if action=='clearlogo':
                    (d/'logo.png').unlink(missing_ok=True)
                    return self.send('已切换为纯文字')
                if action=='brand':
                    out=d/('brand-'+datetime.now().strftime('%Y%m%d-%H%M%S-%f'))
                    out.mkdir()
                    brand.export(ROOT,d,p,out)
                    return self.send(out.name)
                if re.fullmatch('use-brand-[0-9-]+',action):
                    folder=d/action[4:]
                    replacements={i:folder/brand.source(ROOT,i).name for i in (1,2,8)}
                    if not all(src.is_file() for src in replacements.values()): raise ValueError('未找到全部三段品牌视频')
                    backup=d/('替换前备份-'+datetime.now().strftime('%Y%m%d-%H%M%S-%f'))
                    backup.mkdir()
                    for i,src in replacements.items():
                        if clip(d,i).exists(): shutil.copy(clip(d,i),backup)
                        shutil.copy(src,backup/f'{i}.tmp')
                    for i in replacements: (backup/f'{i}.tmp').replace(clip(d,i))
                    return self.send('已使用三段新视频，原视频已备份。')
                if action=='rushes':
                    for i in brand.SOURCES:
                        if not clip(d,i).exists():
                            shutil.copy(brand.source(ROOT,i),clip(d,i))
                    return self.send('已补入缺失的原始视频，已有视频保持不变。第六幕需单独提供。')
                if action=='save': return self.send('已保存')
                if action=='preview': return self.send([compile_shot(p,i) for i in range(9)])
                if action=='frames':
                    count=0
                    for i,j in [(1,9),(2,18),(4,22)]:
                        target=ref(d,keys[j])
                        if clip(d,i).exists() and not target.exists():
                            run('ffmpeg','-v','error','-y','-sseof','-1','-i',clip(d,i),'-an','-vf','reverse','-frames:v','1',d/'still.png')
                            (d/'still.png').replace(target)
                            count+=1
                    return self.send(f'已补入 {count} 张截图，已有图片保留。请核对是否清晰。')
                if re.fullmatch('brand-[0-9-]+',action): out=d/action
                elif action=='open': out=d
                elif action in ['render','pack']:
                    out=d/(datetime.now().strftime('%Y%m%d-%H%M%S-%f')+(' 合成' if action=='render' else ' 制作包'))
                    out.mkdir()
                    package(d,p,out)
                    if action=='render': render(d,p,out)
                else: raise ValueError('未知操作')
                subprocess.Popen(['open',str(out)])
                self.send(str(out))
        except Exception as e: self.send(str(e) or '媒体格式有误',status=400)

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
        url=f'http://127.0.0.1:{server.server_port}/'
        print(url,flush=True)
        if not os.getenv('GALA_TEST'): webbrowser.open(url+'#brand' if (ROOT/'母版/羊光源').is_dir() else url)
        server.serve_forever()
