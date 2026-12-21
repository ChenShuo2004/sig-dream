import test from 'node:test';
import assert from 'node:assert/strict';
import {guideSteps,guideIndex,validateGuideRefs} from '../shared/studio-guide.ts';
test('向导先预览再生产，所有子库能返回匹配步骤',()=>{
 assert.deepEqual(guideSteps.map(x=>x.page),[0,2,3,8,9,10]);
 guideSteps.forEach((x,i)=>assert.equal(guideIndex(x.page),i));
 for(const id of [4,5,6,7])assert.equal(guideIndex(id),3);
});
test('拒绝清空原引用、镜号变化或超过十张的编排',()=>{
 const check=(parts:string[],id='a')=>validateGuideRefs([{id,parts}],['a'],()=>['old']);
 assert.throws(()=>check([]));assert.throws(()=>check(['x'],'b'));
 assert.throws(()=>check(Array.from({length:11},(_,i)=>String(i))));
 check(['new','scene']);check(Array.from({length:10},(_,i)=>String(i)));
});
