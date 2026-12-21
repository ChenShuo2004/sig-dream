export const guideSteps = [
  { page: 0, title: "客户资料", hint: "导入客户介绍或直接填写需求，核对母版中的公司名称。" },
  { page: 2, title: "剧本改编", hint: "导入剧本或沿用客户需求，点击 AI 改编剧本，逐镜核对后应用。" },
  { page: 3, title: "人物照片", hint: "选中要替换的人物，上传真人照。生成后在版本记录中选择满意的定妆图。" },
  { page: 8, title: "智能匹配", hint: "按剧本安排出镜人物、造型与场景。核对每镜图序和提示词后应用到草稿。" },
  { page: 9, title: "预览确认", hint: "对照母版检查修改。可直接另存画布，或进入批量生产核对费用。" },
  { page: 10, title: "批量生产", hint: "先确认图片，再生成受影响的视频。审核并应用成片后，创建同款画布。" },
];
export function guideIndex(page: number) {
  if (page >= 4 && page <= 7) return 3;
  return Math.max(0, guideSteps.findIndex(s => s.page === page));
}
export function validateGuideRefs(rows: {id:string;parts:string[]}[], shots:string[], current:(id:string)=>string[]) {
  if (rows.length !== shots.length || rows.some((r,i)=>r.id!==shots[i])) throw Error("镜头已变化，请重新匹配");
  for (const [i,row] of rows.entries()) {
    if (row.parts.length > 10 || (!row.parts.length && current(row.id).length))
      throw Error("第 "+(i+1)+" 镜参考图为空或超过 10 张，请重新匹配或手动编排");
  }
}
