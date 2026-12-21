import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdir,rm,stat,appendFile,readFile,writeFile,rename} from 'node:fs/promises';

const run=promisify(execFile);
const bin=name=>fileURLToPath(new URL('../media/'+name,import.meta.url));
const opts={timeout:1800000,maxBuffer:16*1024*1024};
const active=new Set();
export function splitShots(duration,marks){
  const cuts=[0];
  for(const t of marks){
    if(t-cuts.at(-1)>=4 && duration-t>=4) cuts.push(t);
  }
  cuts.push(duration);
  const result=[];
  for(let j=1;j<cuts.length;j++){
    const start=cuts[j-1],len=cuts[j]-start,parts=Math.ceil(len/30);
    for(let s=0;s<parts;s++)result.push([start+s*len/parts,len/parts]);
  }
  return result;
}
async function convert(dir,store,id,progress){
 const input=join(dir,'input');
 const flags=['-protocol_whitelist','file','-format_whitelist','mov,matroska,webm,mp4,m4a,3gp,3g2,mj2'];
 const probe=JSON.parse((await run(bin('ffprobe'),['-v','error',...flags,'-show_streams','-show_format','-of','json',input],opts)).stdout);
 const stream=probe.streams.find(s=>s.codec_type==='video'&&!s.disposition?.attached_pic);
 const duration=Number(probe.format.duration);
 if(!stream||!Number.isFinite(duration)||duration<=0||duration>14400)throw Error('请选择有效视频，单文件最长 4 小时');
 const ff=args=>run(bin('ffmpeg'),['-nostdin','-hide_banner','-y',...args],opts);
 const proxy=join(dir,'preview.mp4');
 const codec=['-c:v','libopenh264','-b:v','1250k','-pix_fmt','yuv420p','-c:a','aac','-b:a','96k'];
 const cached=async name=>stat(join(dir,name)).then(()=>true,()=>false);
 if(!await cached('preview.mp4')){
   progress('正在建立本地分析副本');
   await ff([...flags,'-i',input,'-map','0:v:0','-map','0:a:0?','-vf',"scale='min(960,iw)':'min(960,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=25",...codec,join(dir,'part.mp4')]);
   await rename(join(dir,'part.mp4'),proxy);
 }
 progress('正在检测切镜');
 const {stderr}=await ff(['-i',proxy,'-an','-vf',"scale=192:-2,select='gt(scene,0.32)',showinfo",'-f','null','-']);
 const shots=splitShots(duration,[...stderr.matchAll(/pts_time:\s*([\d.]+)/g)].map(m=>Number(m[1])));
 const assets=[];
 for(const [index,[start,len]] of shots.entries()){
   progress('正在提取画面与原声 '+(index+1)+' / '+shots.length);
   const saved=join(dir,index+'.json');
   if(await cached(index+'.json')){assets.push(JSON.parse(await readFile(saved,'utf8')));continue}
   const video=join(dir,'clip.mp4'),image=join(dir,'ref.jpg');
   await ff(['-ss',String(start),'-i',proxy,'-t',String(len),...codec,video]);
   await ff(['-ss',String(Math.min(len/2,Math.max(0,len-.08))),'-i',video,'-frames:v','1','-q:v','3',image]);
   const save=(file,suffix)=>store.importAssetFile(id,file,{source:'uploaded',filename:'shot-'+(index+1)+suffix,role:'reference'});
   const entry={start,len,frame:await save(image,'.jpg'),clip:await save(video,'.mp4')};
   await writeFile(saved,JSON.stringify(entry));
   assets.push(entry);
 }
 return assets;
}
export function registerMedia(api,store,allowed){
 const jobs=new Map();
 api.post('/projects/:id/studio-media/:key/:op',async c=>{
   const {id,key,op}=c.req.param();
   if(!allowed(c,id)||!/^[-a-z0-9]{8,80}$/i.test(key))return c.notFound();
   const dir=join(tmpdir(),'sig-studio-'+id+'-'+key),input=join(dir,'input');
   const size=async()=> (await stat(input).catch(()=>null))?.size??0;
   if(op==='status')return c.json({offset:await size(),...jobs.get(dir)});
   if(active.has(dir))return c.json({error:'处理中'},409);
   active.add(dir);
   try{
     if(op==='finish'){await rm(dir,{force:true,recursive:true});jobs.delete(dir);return c.json({ok:true})}
     await mkdir(dir,{recursive:true,mode:0o700});
     if(op==='append'){
       const offset=Number(c.req.query('offset')),length=Number(c.req.header('content-length'));
       if(!Number.isSafeInteger(length)||length<=0||length>8*1024*1024||offset!==await size()||offset+length>32*1024**3)return c.json({error:'分块大小或位置异常，请重新选择原文件续传'},400);
       const data=Buffer.from(await c.req.arrayBuffer());
       if(data.length!==length)return c.json({error:'分块不完整'},400);
       await appendFile(input,data);
       return c.json({offset:offset+length});
     }
     if(op!=='convert'||Number(c.req.query('size'))!==await size())return c.json({error:'文件尚未传完'},400);
     jobs.set(dir,{progress:'读取视频'});
     void convert(dir,store,id,progress=>jobs.set(dir,{progress})).then(assets=>jobs.set(dir,{assets}),err=>jobs.set(dir,{error:String(err.message).slice(-320)})).finally(()=>active.delete(dir));
     return c.json({ok:true});
   }finally{if(!jobs.get(dir)?.progress)active.delete(dir);}
 });
}
