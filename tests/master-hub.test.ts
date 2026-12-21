import test from 'node:test';
import assert from 'node:assert/strict';
import {localMaster,fromAnalysis,suggestRefs} from '../shared/master-hub.ts';
import {splitShots} from '../server/studio-media.mjs';
import type {AssetRef} from '../shared/types.ts';
import type {AdaptAnalysis} from '../shared/remake-types.ts';
test('长视频保留总时长，近邻切点合并，每段不超过30秒',()=>{
 const slices=splitShots(137.4,[2,5,7,12,66,136]);
 assert.equal(slices[0][1],5);
 assert.ok(slices.every(([,d]:number[])=>d>=4&&d<=30));
 assert.ok(Math.abs(slices.reduce((sum:number,[,d]:number[])=>sum+d,0)-137.4)<1e-6);
});
test('本地关键帧、视频、精确时码与引用匹配',()=>{
 const r=localMaster([{start:6,len:11.3,clip:{id:'v'} as AssetRef,frame:{id:'f'} as AssetRef}]);
 assert.equal(r.edges[0].source,r.nodes[0].id);
 assert.equal(r.edges[0].target,r.nodes[1].id);
 assert.equal(r.nodes[1].data.outputAssets?.[0].id,'v');
 assert.deepEqual(r.nodes[1].data.studioRange,[6,17.3]);
});
test('拆解转母版按人物名编排，保留台词且不会重复挂图',()=>{
 const {items,refs,nodes}=fromAnalysis({characters:[{id:'a',name:'阿青',appearance:'蓝衣'}],beats:[{summary:'阿青转身',durationSec:5,keyLine:'我们回家。'}]} as AdaptAnalysis);
 assert.deepEqual(refs['shot-0'],['role-a']);
 assert.match(nodes[0].data.prompt!,/我们回家。/);
 assert.deepEqual(suggestRefs('阿青',refs['shot-0'],Object.values(items),{}),['role-a']);
});
test('换人后已有造型不再追加基础形象，长人名中的短名不触发补图',()=>{
 const items = [
   {id:'a',kind:'角色' as const,name:'张三'},
   {id:'b',kind:'角色' as const,name:'李四'},
   {id:'suit',kind:'造型' as const,owner:'b',name:'西装'},
 ];
 assert.deepEqual(suggestRefs('张三丰与李四走进门',['suit'],items,{}),['suit']);
 assert.deepEqual(suggestRefs('张三挥手，李四走进门',['suit'],items,{}),['suit','a']);
});
