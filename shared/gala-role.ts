import type { AssetRef } from "./types.ts";
export type GalaDraft = { job?: string; work?: string; formal?: string; manual?: {key:string; text:string} };
export type Study = {text:string; note?:string; work?:string; formal?:string};
export function galaRole(name:string, style:AssetRef|undefined, photo:AssetRef|undefined,
  draft:GalaDraft={}, study:{style?:Study;photo?:Study}={}, strength=85, note="") {
  const inputs = [style,photo].filter((a):a is AssetRef=>!!a);
  const job = draft.job?.trim();
  const wardrobe = job ? undefined : study.style;
  const key = JSON.stringify([name,style?.id,photo?.id,job,draft.work,draft.formal,strength,note]);
  const isManual = draft.manual?.key===key;
  const prompt = [
    '【任务】为「'+name+'」制作企业年会角色定妆图。3:4 竖版，单张六视图，同一位成年人、同一个手工角色模型，两套服装。'+(job?'职业：'+job+'。以职业习惯设计站姿、手势和服装细节。':''),
    photo ? '【身份 · 图'+(style?2:1)+'】'+[study.photo?.note,study.photo?.text].filter(Boolean).join(' ')+' 仅采用真人的五官、发型、肤色和辨识特征，不带入照片背景、文字和衣服。'
      : '【身份】沿用母版原人物的面部结构、发型与体态，不改变身份。',
    style ? '【美术 · 图1】仅以母版控制造型语言、头身比例、轮廓、机位和棚拍光线。'+(photo?'不要混入母版人物的五官、年龄或发型。':'')+[study.style?.note,study.style?.text].filter(Boolean).join(' ')+' 风格匹配强度 '+strength+'/100。'
      : '【美术】电影感手工定格人偶，哑光黏土面部、成束发卷、微缩织纹，浅暖灰棚背景与接触阴影。',
    '【上排 · 办公】'+(draft.work?.trim()||wardrobe?.work||(job?'符合'+job+'实际工作的日常服装，配无字工牌与不遮挡面部的职业配件。':'沿用母版上排工作装及配件，若无则穿日常职场装。')),
    '【下排 · 年会】'+(draft.formal?.trim()||wardrobe?.formal||'年会正式礼服，保留个人标志性配件，服装面料与日常装明确区分。'),
    '【构图】两排分别从左到右为正面略转四分之三、朝右标准侧面、正背面。每排脚底对齐，头顶鞋底完整。上下同列保持相同姿态和比例，只换服装鞋饰，保持眼距、鼻尖、下颌、发际线与肩宽一致。',
    note.trim() && '【定制要求】'+note.trim(),
    '【限制】不加文字、分隔线、边框、水印或多余人物。禁止写实照片贴脸、磨皮、塑料高光和上下排串衣。'
  ].filter(Boolean).join('\n');
  return {key,inputs,prompt:isManual ? draft.manual!.text : prompt,isManual};
}
