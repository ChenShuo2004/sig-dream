import test from "node:test";
import assert from "node:assert/strict";
import {galaRole} from "../shared/gala-role.ts";
import type {AssetRef} from "../shared/types.ts";
const a={id:"a"} as AssetRef,b={id:"b"} as AssetRef;
test("定妆参考顺序、比例和两套衣服",()=>{
 const v=galaRole("甲",a,b,{job:"厨师",work:"厨师服",formal:"礼服"},{photo:{text:"卷发"},style:{text:"暖光"}});
 assert.deepEqual(v.inputs,[a,b]);
 for(const s of ["图2","图1","3:4","厨师服","礼服","卷发","暖光"]) assert.ok(v.prompt.includes(s));
});
test("单张照片不引用不存在的图2",()=>{
 const v=galaRole("甲",undefined,b);
 assert.doesNotMatch(v.prompt,/图2/);
 assert.match(v.prompt,/身份 · 图1/);
});
test("换人或改职业后停用旧手动稿",()=>{
 const v=galaRole("甲",a,b);
 const draft={manual:{key:v.key,text:"手动确认稿"}};
 assert.equal(galaRole("甲",a,b,draft).prompt,"手动确认稿");
 assert.equal(galaRole("甲",a,undefined,draft).isManual,false);
 assert.equal(galaRole("甲",a,b,{...draft,job:"工程师"}).isManual,false);
});
