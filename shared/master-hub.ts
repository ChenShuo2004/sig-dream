import type {AdaptAnalysis,AdaptDraft} from './remake-types.ts';
import type {CanvasDocument,CanvasNode,AssetRef} from './types.ts';
import {roleName, type Item} from './studio-library.ts';
import {hasTextMatch} from './master-studio.ts';
export type Part={start:number;len:number;clip:AssetRef;frame:AssetRef};
const serial=(n:number)=>String(n+1).padStart(3,'0');
export function localMaster(parts:Part[]){
 const nodes:CanvasNode[]=[],edges:CanvasDocument['edges']=[];
 parts.forEach(({start,len,clip,frame},j)=>{
   const row=j*490, source='frame-'+j,target='shot-'+j;
   const ratio=frame.width&&frame.height&&frame.width<frame.height?'9:16':'16:9';
   const label=serial(j)+' · '+start.toFixed(1)+'–'+(start+len).toFixed(1)+' 秒';
   nodes.push({id:source,type:'image',position:{x:0,y:row},data:{label:'分镜 '+label,nodeType:'image',status:'completed',outputAssets:[frame],studioItem:{kind:'分镜图',kindSource:'entry'}}},
    {id:target,type:'video',position:{x:660,y:row},data:{label,nodeType:'video',status:'completed',aspectRatio:ratio,durationSec:Math.max(4,Math.round(len)),studioRange:[start,start+len],outputAssets:[clip],prompt:'参照图1的构图、光线与主体，保持场景连续。'}});
   edges.push({id:'ref-'+j,source,target});
 });
 return {nodes,edges};
}
export function fromAnalysis(a:AdaptAnalysis,d?:AdaptDraft|null){
 const items:Record<string,Item>={},refs:Record<string,string[]>={};
 for(const c of d?.characters??a.characters){
   const id='role-'+c.id;
   items[id]={id,name:c.name,kind:'角色',kindSource:'entry',note:'visualPrompt' in c?c.visualPrompt:c.appearance};
 }
 for(const scene of d?.scenes??[]){
   const id='scene-'+scene.id;
   items[id]={id,name:scene.name,kind:'场景',kindSource:'entry',note:scene.visualPrompt};
 }
 const nodes:CanvasNode[]=(d?.shots??a.beats).map((s,j)=>{
   const id='shot-'+j;
   const prompt=('visualPrompt' in s?[s.visualPrompt,s.camera,s.motionPrompt,s.dialogue]:[s.summary,s.camera,s.emotion,s.keyLine]).filter(Boolean).join('\n');
   refs[id]='characterIds' in s?[...s.characterIds.map(x=>'role-'+x),'scene-'+s.sceneId].filter(x=>Object.hasOwn(items,x)):
      Object.values(items).filter(i=>i.name&&prompt.includes(i.name)).map(i=>i.id);
   return {id,type:'video',position:{x:650,y:480*j},data:{nodeType:'video',status:'idle',label:serial(j)+' · '+('title' in s?s.title:s.timeRange),prompt,durationSec:Math.max(4,Math.min(30,Math.round(s.durationSec||8))),aspectRatio:d?.aspectRatio??a.aspectRatio}};
 });
 return {nodes,items,refs};
}
export function suggestRefs(text:string,current:string[],items:Item[],names:Record<string,string>){
 const present = new Set(current);
 for (const i of items) {
   if (i.kind === '造型' && i.owner && present.has(i.id)) present.add(i.owner);
 }
 const extra = items.filter(i => i.kind !== '造型' && !present.has(i.id) &&
   [i.name, names[i.id], roleName(i.name)].some(v => v?.trim().length >= 2 && hasTextMatch(text, v.trim())));
 return [...current, ...extra.map(i => i.id)];
}
