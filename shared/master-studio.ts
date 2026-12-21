import type { AssetRef, CanvasDocument } from './types.ts';

export type Mode = '严格' | '智能' | '自由';
export type Rule = { from: string; to: string; node?: string };

export type TextMatch = { from: string; to: string; start: number; end: number };
export type Change = {
  id: string;
  field: string;
  before: string;
  after: string;
  matches: TextMatch[];
};

const identifier = /^(?!\p{Script=Han})[\p{L}\p{M}\p{N}\p{Pc}]/u;
const han = /^\p{Script=Han}/u;
const organization = /(?:公司|集团|工作室|事务所|研究[所院]|合作社|合伙企业|基金会|协会|医院|银行|大学|工厂)$/u;
// Short names in unspaced Chinese often touch a verb or conjunction. Be
// conservative in ambiguous compounds, especially surnames and brand prefixes.
const beforeName = /(?:[和与及或的由在向从给跟把让被为是到叫请看对将陪同祝]|欢迎|欢迎光临|祝贺|走进|走出|跑进|进入|加入|来自|接过|遇见|变成|介绍|镜头|主角|旁白|饰演|身穿|换上|穿着|感谢|邀请|出现)$/u;
const afterName = /^(?:[和与及或的在向从给跟把让被为是也将正已说问答喊笑走跑看站坐穿戴拿带来去到对又还要祝]|出席|出现|出场|登场|上台|发言|转身|回头|挥手|微笑|点头|举起|抬头|抬手|推开|接过|进入|离开|变身|开始|结束|起始|全镜|保持|旁边|身旁|面前|左侧|右侧|背后|面对|迎接|表示|回应|回答|宣布|致辞|参加|年会|庆典|团队|品牌|标志|标识|大楼|门口|门前|大厅|办公室|舞台|镜头|特写|亮相|合影|欢迎)/u;

function textBoundary(value: string, key: string, start: number) {
  const left = value.slice(0, start);
  const right = value.slice(start + key.length);
  const prev = left.match(/.$/su)?.[0] ?? "";
  const last = key.match(/.$/su)?.[0] ?? "";
  if ((identifier.test(key) && identifier.test(prev)) ||
      (identifier.test(last) && identifier.test(right))) return false;
  const company = organization.test(key);
  if ((company || (key.length <= 3 && han.test(key))) && han.test(prev) && !beforeName.test(left)) return false;
  if (han.test(last) && han.test(right)) {
    if (/^(?:(?:股份)?有限(?:责任)?公司|集团|公司|工作室)/.test(right)) return false;
    if (!company && key.length <= 3 && !afterName.test(right)) return false;
  }
  return true;
}

export function hasTextMatch(text: string, key: string) {
  if (!key) return false;
  for (let pos = text.indexOf(key); pos !== -1; pos = text.indexOf(key, pos + 1)) {
    if (textBoundary(text, key, pos)) return true;
  }
  return false;
}

function textEditor(rules: Rule[]) {
  const mapping = new Map<string, string>();
  for (const { from, to } of rules) {
    if (from.trim() && to.trim()) mapping.set(from, to);
  }
  const keys = [...mapping.keys()].sort((a, b) => b.length - a.length);
  const alternatives = keys.map(k => k.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')).join('|');
  // Treat image markers as atomic, even when a rule targets a digit or "图".
  const pattern = alternatives ? new RegExp(/[@＠]\s*(?:图片?|[Ii][Mm][Aa][Gg][Ee])\s*\d+/.source + '|(' + alternatives + ')', 'gu') : null;
  return (before: string, matches: TextMatch[]) => {
    if (!pattern) return before;
    return before.replace(pattern, (from: string, literal: string | undefined, start: number) => {
      if (!literal) return from;
      const to = mapping.get(from)!;
      if (from === to || !textBoundary(before, from, start)) return from;
      matches.push({ from, to, start, end: start + from.length });
      return to;
    });
  };
}

export function compileMaster(source: CanvasDocument, rules: Rule[], mode: Mode, assets: Record<string, AssetRef> = {}, invalidated: string[] = [], options: { preserveStoryStructure?: boolean } = {}) {
  const draft = structuredClone(source);
  const changed = new Set<string>(invalidated);
  const replacements = new Map<string,AssetRef[]>();
  const changes: Change[] = [];
  const global = rules.filter(r => !r.node);
  const editors = new Map([['', textEditor(global)]]);
  for (const node of new Set(rules.map(r => r.node))) {
    if (node) editors.set(node, textEditor([...global, ...rules.filter(r => r.node === node)]));
  }
  for (const {id,data} of draft.nodes) {
    function editor(node: string, prefix = '') {
      const replace = editors.get(node) ?? editors.get('')!;
      return (field: string, before: string) => {
        const matches: TextMatch[] = [];
        // The generated cue already contains destination names and final image numbers.
        const cueAt = field === 'prompt' && data.studioForms && before.endsWith('【形态结束】')
          ? before.lastIndexOf('\n【出镜形态】') : -1;
        const after = cueAt < 0 ? replace(before, matches) :
          replace(before.slice(0, cueAt), matches) + before.slice(cueAt);
        if (before !== after) {
          changed.add(id);
          changed.add(node);
          changes.push({ id, field: prefix + field, before, after, matches });
        }
        return after;
      };
    }
    const edit = editor(id);
    for (const key of ['prompt','dialogueText'] as const) if (data[key]) data[key] = edit(key, data[key]);
    if (mode !== '严格') {
      data.label = edit('label', data.label);
      if (data.speakerName) data.speakerName = edit('speakerName', data.speakerName);
      for (const [index, shot] of (data.scriptShots ?? []).entries()) {
        const editShot = editor(options.preserveStoryStructure && shot.videoNodeId || id, 'scriptShots[' + index + '].');
        for (const key of ['title','scene','visualPrompt','dialogue'] as const) if (shot[key]) shot[key] = editShot(key, shot[key]);
        if (shot.characters) shot.characters = shot.characters.map((name, i) => editShot('characters[' + i + ']', name));
        for (const [i, line] of (shot.lines ?? []).entries()) {
          line.text = editShot('lines[' + i + '].text', line.text);
          line.speakerName = editShot('lines[' + i + '].speakerName', line.speakerName);
        }
        if (mode === '自由') for (const key of ['camera','lighting','motionPrompt','sfxPrompt'] as const) if (shot[key]) shot[key] = editShot(key, shot[key]);
      }
    }
    if (data.nodeType==='image' && data.outputAssets?.length) {
      const output=data.outputAssets.map((a,i)=>{
        const b=assets[a.id];
        if(!b || b.kind!=='image' || b.id===a.id)return a;
        changed.add(id);
        changes.push({id,field:'outputAssets[' + i + ']',before:a.name,after:b.name,matches:[]});
        return {...b,role:a.role,category:a.category};
      });
      if(options.preserveStoryStructure || (!data.prompt && !draft.edges.some(e=>e.target===id)) || output.some((a,i)=>a.id!==data.outputAssets?.[i]?.id)) replacements.set(id,output);
    }
    if (data.inputAssets) data.inputAssets = data.inputAssets.map((a,i) => {
      const b = assets[a.id];
      if (!b || b.kind !== a.kind || b.id === a.id) return a;
      changed.add(id);
      changes.push({id,field:'inputAssets[' + i + ']',before:a.name,after:b.name,matches:[]});
      return {...b,role:a.role,category:a.category};
    });
  }
  const affected = new Set(changed);
  const storyTargets = new Map(draft.nodes.map(n => [n.id, new Set(
    options.preserveStoryStructure ? n.data.scriptShots?.flatMap(s => [s.videoNodeId, s.imageNodeId, s.audioNodeId]) : [],
  )]));
  for (const id of affected) for (const edge of draft.edges) {
    if (edge.source === id && !storyTargets.get(id)?.has(edge.target)) affected.add(edge.target);
  }
  for (const {id,data} of draft.nodes) {
    if (['waiting','running','queued'].includes(data.status)) throw new Error('请等待母版任务结束');
    if (!affected.has(id)) continue;
    data.status = 'idle';
    data.stale = true;
    data.staleReason = '母版内容变更，请核对参考素材与时间轴';
    for (const key of ['outputAssets','outputText','takeHistory','activeTakeIndex','lastJobId','lastCostUsd','lastDurationMs','errorMessage','errorCode','adaptFilmReview','adaptFrameReview','adaptContinuity']) delete data[key];
  }
  for(const {id,data} of draft.nodes){
    const output=replacements.get(id);
    if(output && affected.has(id)){
      data.outputAssets=output;
      data.status='completed';
      delete data.stale;
      delete data.staleReason;
    }
  }
  return {draft,affected,changes};
}

const links = ['imageNodeId','videoNodeId','audioNodeId'] as const;

export function editBlock(source: CanvasDocument, selected: string[], name: string, token: string, remove=false) {
  const doc = structuredClone(source);
  const ids = new Set(selected);
  const group = doc.nodes.filter(n=>ids.has(n.id));
  if (!group.length || group.some(n=>n.data.scriptShots?.length || n.type==='editor')) throw Error('请选择镜头节点，保留分镜表和剪辑节点');
  if (!remove && !name.trim()) throw Error('请填写新段落名称');
  const remap = (id:string)=>ids.has(id)?token+'-'+id:id;
  const dirty = new Set<string>();
  const notes:string[]=[];
  for(const n of doc.nodes) {
    const shots=n.data.scriptShots;
    if(!shots?.length) continue;
    const matched=shots.filter(s=>links.some(k=>s[k] && ids.has(s[k]!)));
    if(!matched.length) continue;
    for(const s of matched) for(const k of links) {
      const id=s[k];
      if(id && !ids.has(id)) throw Error('请同时选择同一镜头关联的节点 '+id);
    }
    if(remove && matched.length===shots.length) throw Error('分镜表至少保留一个镜头');
    const last=shots.indexOf(matched[matched.length-1]);
    if(remove) n.data.scriptShots=shots.filter(s=>!matched.includes(s));
    else {
      const copies=structuredClone(matched);
      for(const s of copies){
        s.id=token+'-'+s.id;
        s.sceneId=token+'-'+(s.sceneId??'scene');
        s.title=name+' · '+s.title;
        for(const k of links) if(s[k]) s[k]=remap(s[k]!);
      }
      shots.splice(last+1,0,...copies);
    }
    (n.data.scriptShots ?? shots).forEach((s,i)=>s.index=i+1);
    // The shot list changed, but existing shots keep their approved takes.
    n.data.stale=true;
    n.data.staleReason='段落已调整，请核对分镜与剧本';
    delete n.data.outputText;
  }
  for(const e of doc.edges) if(ids.has(e.source)&&!ids.has(e.target)){
    if(remove || doc.nodes.some(n=>n.id===e.target && n.type==='editor')) dirty.add(e.target);
    if(!remove && doc.nodes.find(n=>n.id===e.target)?.type!=='editor') notes.push('未自动接入 '+e.target+'，请核对后续镜头');
    if(remove) notes.push('已移除通往 '+e.target+' 的连线，请检查衔接');
  }
  if(remove){
    doc.nodes=doc.nodes.filter(n=>!ids.has(n.id));
    doc.edges=doc.edges.filter(e=>!ids.has(e.source)&&!ids.has(e.target));
  }else{
    const offset=Math.max(...doc.nodes.map(n=>n.position.y+(n.height??400)))+100-Math.min(...group.map(n=>n.position.y));
    for(const n of structuredClone(group)){
      n.id=remap(n.id);
      n.position.y+=offset;
      n.data.label=name+' · '+n.data.label;
      dirty.add(n.id);
      doc.nodes.push(n);
    }
    const editors=new Set(doc.nodes.filter(n=>n.type==='editor').map(n=>n.id));
    for(const e of [...doc.edges]) if(ids.has(e.target)||(ids.has(e.source)&&editors.has(e.target))){
      doc.edges.push({...e,id:token+'-'+e.id,source:remap(e.source),target:remap(e.target)});
    }
  }
  if(!doc.nodes.length) throw Error('至少保留一个节点');
  if(doc.nodes.some(n=>n.type==='editor')) notes.push('请在剪辑器复核原时间轴，新增片段尚未排入');
  return {canvas:compileMaster(doc,[],'智能',{},[...dirty]).draft,notes};
}
