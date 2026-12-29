import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { galaRole, type Study } from "@shared/gala-role";
import {
  customize,
  parseAdaptation,
  type Custom,
} from "@shared/master-custom";
import { suggestRefs } from "@shared/master-hub";
import { libVideoFormat } from "@shared/studio-channel";
import { impactSummary, splitDualLookItems } from "@shared/studio-coordination";
import { mediaHealthKey } from "@shared/media-refs";
import { inspectShot, type ShotReport } from "@shared/studio-preflight";
import { lockedVersion, videoState } from "@shared/studio-queue";
import type { ShotEdit } from "@shared/studio-shot";
import { imageSet, mergeCustomers, orderedShots, type Customer } from "@shared/studio-delivery";
import { formPlan } from "@shared/studio-forms";
import { guideIndex, validateGuideRefs } from "@shared/studio-guide";
import {
  bindings,
  catalog,
  kinds,
  parseAssignments,
  restoreLibrary,
  selectedArt,
  usableImage,
  type Item,
  type Kind,
} from "@shared/studio-library";
import {
  signature,
  type RequestSpec,
  type Version,
} from "@shared/studio-production";
import type { AssetRef, CanvasDocument, CanvasNode, ModelDescriptor } from "@shared/types";
import { api } from "../../../api/client";
import { buildWorkspacePath } from "../../../router/paths";
import { canvasKey, useAppStore } from "../../../store/useAppStore";
import { useProduction } from "../useProduction";
import {
  buildLibraryRequestSpec,
  buildScriptAdaptRequest,
  buildStudyKey,
  buildVideoRequestSpec,
  type PreviewTab,
  type RefProposal,
  type StudioTicket,
} from "./studioHelpers";
import {
  clipAnalysisKey,
  deleteSnapshot,
  draftStorageKey,
  readSnapshots,
  readStudioJson,
  readStudioString,
  restoreDraft,
  saveSnapshot,
  STUDIO_LAYOUT_KEY,
  taskStorageKey,
  writeStudioJson,
  writeStudioString,
  type StudioSnapshot,
} from "./studioStorage";

export function useCustomStudio({
  project,
  current,
  close,
}: {
  project: string;
  current: CanvasDocument;
  close: () => void;
}) {
  const nav = useNavigate();
  const [ticket] = useState(() =>
    readStudioJson<StudioTicket>(taskStorageKey(project, current.id)),
  );
  const key = draftStorageKey(project, ticket?.source ?? current.id);
  const [src, setSource] = useState(current);
  const [session] = useState(() => readStudioJson<{
    page: number; shot: string; focus: string; customers: string;
    created?: { id: string; name: string }[]; customerRows?: Customer[];
    pending?: Record<string, string>; candidate?: string;
    suggest?: ReturnType<typeof parseAssignments>; fullCast?: boolean;
    suggestAction?: StudioTicket["action"];
  }>(key + ".session"));
  const [unsaved, setUnsaved] = useState(false);
  const [invalidFiles, setInvalidFiles] = useState<Set<string>>(new Set());
  const [d, set] = useState<Custom>(
    () => restoreDraft(key, current),
  );
  const [step, go] = useState(
    ticket?.page ?? (ticket ? (ticket.role ? 3 : 2) : session?.page ?? 0),
  );
  const [pro, setPro] = useState(
    () => readStudioString(STUDIO_LAYOUT_KEY) !== "guide",
  );
  const stage = guideIndex(step);
  const [fullCast, setFullCast] = useState(!!session?.fullCast);
  const [preview, view] = useState<PreviewTab>("原片");
  const [reading, readProgress] = useState("");
  const [customers, clients] = useState(session?.customerRows ? session.customers ?? "" : "");
  const [customerRows, setCustomerRows] = useState<Customer[]>(() => session?.customerRows ??
    mergeCustomers((session?.created ?? []).map(row => ({ ...row, intro: "" })), session?.customers ?? ""));
  const [selectedShot, setSelectedShot] = useState(session?.shot);
  const [busy, lock] = useState(false);
  const [msg, say] = useState("");
  const [pick, select] = useState("");
  const [search, filter] = useState("");
  const [compare, show] = useState(false);
  const [pending, propose] = useState<Record<string, string> | undefined>(session?.pending);
  const [handled, done] = useState(false);
  const [focus, openItem] = useState(ticket?.ids[0] ?? session?.focus ?? "");
  const [suggest, review] = useState<ReturnType<typeof parseAssignments> | undefined>(session?.suggest);
  const [studies, setStudies] = useState<Record<string, Study>>({});
  const [candidate, markCandidate] = useState(session?.candidate ?? "");
  const [suggestAction, setSuggestAction] = useState(ticket?.action ?? session?.suggestAction);
  const [snapshots, setSnapshots] = useState<StudioSnapshot[]>(() => readSnapshots(key));

  useEffect(() => {
    setSnapshots(readSnapshots(key));
  }, [key]);

  function createSnapshot(label?: string) {
    const res = saveSnapshot(key, label ?? "", d);
    setSnapshots(res.list);
    say(res.ok ? "已保存修订快照" : "本机存储空间不足，快照未保存");
  }

  function restoreSnapshot(id: string) {
    const hit = snapshots.find((s) => s.id === id);
    if (!hit) return;
    set(restoreLibrary(src, structuredClone(hit.draft)));
    say("已恢复修订快照 · " + hit.name);
  }

  function removeSnapshot(id: string) {
    setSnapshots(deleteSnapshot(key, id));
  }

  async function splitDualLook(role: Item) {
    const source = art(role);
    if (!source) throw Error("请先确认该角色的双造型使用图");
    const response = await fetch(img(source));
    if (!response.ok) throw Error("无法读取角色图片");
    const bitmap = await createImageBitmap(await response.blob());
    const half = Math.floor(bitmap.height / 2);
    if (half < 64) throw Error("图片高度不足，无法拆分为上下两排");
    const slice = async (y: number, h: number, suffix: string) => {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("浏览器不支持本地裁图");
      ctx.drawImage(bitmap, 0, y, bitmap.width, h, 0, 0, bitmap.width, h);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(Error("导出裁图失败"))), "image/png"),
      );
      const file = new File([blob], `${name(role)}-${suffix}.png`, { type: "image/png" });
      return useAppStore.getState().uploadAsset(project, file);
    };
    const topAsset = await slice(0, half, "上排办公装");
    const bottomAsset = await slice(half, bitmap.height - half, "下排礼服");
    bitmap.close();
    const res = splitDualLookItems(role, topAsset, bottomAsset, items, d);
    patch(res.patch);
    say(`已本地零积分拆出「${res.work.name}」与「${res.formal.name}」，单服装镜可直接选用防串衣`);
  }

  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const requests = useRef(new Map<string, Promise<Study>>());

  const library = useAppStore((s) => s.projectAssets[project]);
  const task = current.nodes[0]?.data;

  useEffect(() => {
    dialog.current?.showModal();
    void useAppStore.getState().refreshProjectAssets(project);
    if (ticket) {
      void api
        .getCanvas(project, ticket.source)
        .then(doc => {
          setSource(doc);
          set(restoreDraft(key, doc));
        })
        .catch(() => say("找不到原母版，请从原画布打开"));
    }
  }, [project, ticket, key]);

  const patch = (v: Partial<Custom>) => set((old) => ({ ...old, ...v }));
  const img = (a: AssetRef) =>
    api.getAssetFileUrl(a.sourceProjectId ?? project, a.relativePath);

  const pictures = src.nodes.filter(
    (n) => n.type === "image" && n.data.outputAssets?.[0]?.kind === "image",
  );
  const shots = orderedShots(src);
  const idx = Math.max(0, shots.findIndex(n => n.id === selectedShot));
  const shot = shots[idx];
  const choose = (index: number) => setSelectedShot(shots[index]?.id);
  const ready = !ticket || src.id === ticket.source;
  useLayoutEffect(() => {
    if (!ready) return;
    const saved = writeStudioJson(key, d);
    const cursor = writeStudioJson(key + ".session", {
      page: step, shot: shot?.id, focus, customers, customerRows,
      pending, candidate, suggest, fullCast, suggestAction,
    });
    setUnsaved(!saved || !cursor);
  }, [key, ready, d, step, shot?.id, focus, customers, customerRows, pending, candidate, suggest, fullCast, suggestAction]);
  function editShot(id: string, values: ShotEdit) {
    patch({ shotEdits: { ...d.shotEdits, [id]: { ...d.shotEdits?.[id], ...values } } });
  }
  const running = src.nodes.some((n) =>
    ["running", "waiting", "queued"].includes(n.data.status),
  );
  const plan = useMemo(() => running || !ready ? null : customize(src, d), [running, ready, src, d]);
  const title = d.name.trim() || d.company.trim() || src.name + " · 同款";

  function move(i: number) {
    go(i);
    select("");
    say("");
    filter("");
    body.current?.scrollTo(0, 0);
  }

  async function attempt(fn: () => Promise<void>) {
    if (busy) return;
    lock(true);
    say("");
    try {
      await fn();
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
    } finally {
      lock(false);
    }
  }

  function replace(id: string, a?: AssetRef) {
    const images = { ...d.images };
    if (a) images[id] = a;
    else delete images[id];
    patch({ images });
    select("");
  }

  const items = useMemo(() => catalog(src, d), [src, d]);
  const roleIds = new Set(items.filter(i => i.kind === "角色").map(i => i.id));
  const roles = pictures.filter(n => roleIds.has(n.id));
  const originalItems = useMemo(() => catalog(src, {}), [src]);
  const get = (id: string) => items.find((x) => x.id === id);
  const art = (i: Item) => selectedArt(i, d.images);
  const unreadable = (a: AssetRef) => invalidFiles.has(img(a));
  const needsImage = (i: Item) => !usableImage(art(i), unreadable);
  function editAsset(i: Item) {
    move(3 + kinds.indexOf(i.kind));
    openItem(i.id);
    requestAnimationFrame(() => body.current?.querySelector(".st-grid > article")?.scrollIntoView({ block: "start" }));
  }
  const name = (i: Item) => d.roles[i.id] || i.name;
  const refs = (id: string) => bindings(src, d, id);

  const kind = kinds[step - 3];
  const group = items
    .filter((i) => i.kind === kind)
    .sort((a, b) => a.name.localeCompare(b.name, "zh", { numeric: true }));
  const matches = group.filter((a) =>
    [name(a), a.name, a.group].some((v) =>
      v?.toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
  const selected = group.find((i) => i.id === focus) ?? group[0];

  const studyKey = (a: AssetRef, k: "style" | "photo") =>
    buildStudyKey(project, a, k);

  const measure = useCallback(
    (a: AssetRef | undefined, k: "style" | "photo") => {
      if (!a) return Promise.resolve(undefined);
      const cacheKey = buildStudyKey(project, a, k);
      let inflight = requests.current.get(cacheKey);
      if (!inflight) {
        inflight = api
          .studyRole(a.sourceProjectId ?? project, a.relativePath, k)
          .catch(() => ({ text: "" }))
          .then((value) => {
            setStudies((old) => ({ ...old, [cacheKey]: value }));
            return value;
          });
        requests.current.set(cacheKey, inflight);
      }
      return inflight;
    },
    [project],
  );

  const roleStyle = (i: Item) => i.styleRef ?? i.original;
  const rolePhoto = (i: Item) => i.photo ?? d.photos[i.id];

  async function study(i: Item) {
    const style = await measure(roleStyle(i), "style");
    const photo = await measure(rolePhoto(i), "photo");
    return { style, photo };
  }

  const selectedIsRole = selected?.kind === "角色";
  const selectedStyleAsset = selectedIsRole ? roleStyle(selected) : undefined;
  const selectedPhotoAsset = selectedIsRole ? rolePhoto(selected) : undefined;

  useEffect(() => {
    if (!selectedIsRole) return;
    void measure(selectedStyleAsset, "style");
    void measure(selectedPhotoAsset, "photo");
  }, [selectedIsRole, selectedStyleAsset, selectedPhotoAsset, measure]);

  function roleSpec(i: Item, analysis?: { style?: Study; photo?: Study }) {
    const style = roleStyle(i);
    const photo = rolePhoto(i);
    return galaRole(
      name(i),
      style,
      photo,
      i.gala,
      analysis ?? {
        style: style && studies[studyKey(style, "style")],
        photo: photo && studies[studyKey(photo, "photo")],
      },
      i.strength,
      i.note,
    );
  }

  function update(i: Item, v: Partial<Item>) {
    patch({ items: { ...d.items, [i.id]: { ...i, ...v } } });
  }

  function add(k: Kind, owner?: string) {
    const id = "asset-" + crypto.randomUUID();
    let number = items.filter((a) => a.kind === k).length + 1;
    while (items.some((a) => name(a) === "新" + k + " " + number)) number++;
    const i: Item = {
      id,
      kind: k,
      kindSource: "entry",
      name: "新" + k + " " + number,
      owner,
    };
    update(i, {});
    move(kinds.indexOf(k) + 3);
    openItem(id);
  }

  function assign(id: string, list: string[]) {
    patch({ refs: { ...d.refs, [id]: list } });
  }

  function remove(i: Item) {
    const edits = { ...d.items, [i.id]: { ...i, hidden: true } };
    const links = { ...d.refs };
    for (const n of shots) {
      if (refs(n.id).includes(i.id)) {
        links[n.id] = refs(n.id).filter((x) => x !== i.id);
      }
    }
    for (const a of items) {
      if (a.parts?.includes(i.id)) {
        edits[a.id] = { ...a, parts: a.parts.filter((x) => x !== i.id) };
      }
    }
    const names = { ...d.roles };
    delete names[i.id];
    patch({ items: edits, refs: links, roles: names });
    openItem("");
  }

  const missing = items.filter(
    (i) =>
      needsImage(i) ||
      (i.kind === "造型" &&
        !items.some((r) => r.id === i.owner && r.kind === "角色")),
  );
  const formInfo = (n: CanvasNode) => formPlan(plan?.draft.nodes.find(x => x.id === n.id) ?? n, d, items, refs(n.id));
  function inspect(id: string, model?: ModelDescriptor): ShotReport | undefined {
    const n = shots.find(x => x.id === id);
    if (!n || !plan) return;
    const errors = [...formInfo(n).errors];
    if (plan.editErrors[id]) errors.push(plan.editErrors[id]);
    return inspectShot({
      src, draft: plan.draft, custom: d, shot: n, items, originalItems, errors, model,
      unreadable,
    });
  }
  const broken = shots.filter((n) => refs(n.id).some((id) => !get(id)));
  const changedParts = items.filter(
    (i) =>
      i.kind === "分镜图" &&
      !i.art &&
      i.parts?.some((id) => {
        const a = get(id);
        return a && art(a)?.id !== a.original?.id;
      }),
  );

  function build(action: "style" | "detect" | "cast", i?: Item): RequestSpec {
    return buildLibraryRequestSpec({
      action,
      item: i,
      ready,
      pro,
      draft: d,
      items,
      shots,
      pictures,
      getItem: get,
      resolveArt: art,
      resolveName: name,
      resolveRefs: refs,
    });
  }

  async function prepareSpec(
    action: "style" | "detect" | "cast",
    i?: Item,
  ): Promise<RequestSpec> {
    if (action !== "style" || i?.kind !== "角色") return build(action, i);
    if (!ready) throw Error("母版加载中");
    const spec = roleSpec(i, await study(i));
    if (!spec.inputs.length) throw Error("请先添加风格母版或真人照");
    if (!spec.prompt.trim()) throw Error("请填写定妆提示词或恢复自动稿");
    return {
      action,
      ids: [i.id],
      studioKind: i.kind,
      label: "同风格生成 · " + name(i),
      prompt: spec.prompt,
      inputs: spec.inputs,
      ratio: "3:4",
    };
  }

  function videoSpec(n: CanvasNode, testMode = production.testMode): RequestSpec {
    const spec = buildVideoRequestSpec({
      shot: n,
      plan,
      formErrors: formInfo(n).errors,
      refs: refs(n.id),
      getItem: get,
      resolveArt: art,
    });
    return testMode ? spec : { ...spec, ...libVideoFormat(spec.ratio) };
  }

  function accept(v: Version) {
    if (v.channel === "test") throw Error("测试结果仅限预览");
    const id = v.ids[0];
    if (v.action === "style") {
      const i = get(id);
      if (!i || !v.asset) throw Error("素材已移除");
      update(i, { art: v.asset });
      move(3 + kinds.indexOf(i.kind));
      openItem(id);
    } else if (v.action === "video") {
      const n = shots.find((a) => a.id === id);
      if (!n || !v.asset || v.signature !== signature(videoSpec(n))) {
        throw Error("镜头或素材已变更，请重新生成。历史版仍可预览。");
      }
      patch({
        videos: {
          ...d.videos,
          [id]: { asset: v.asset, signature: v.signature },
        },
      });
      choose(shots.indexOf(n));
      move(8);
    } else if (v.action === "script") {
      markCandidate(v.node);
      propose(parseAdaptation(v.text ?? "", v.ids));
      move(2);
    } else {
      const rows = parseAssignments(
        v.text ?? "",
        v.ids,
        v.options ?? [],
        v.action === "cast",
      );
      if (rows.some((r) => r.parts.some((x) => !get(x)))) {
        throw Error("候选引用的素材已移除");
      }
      markCandidate(v.node);
      if (v.fullCast) {
        validateGuideRefs(
          rows,
          shots.map((n) => n.id),
          refs,
        );
      }
      setFullCast(!!v.fullCast);
      setSuggestAction(v.action);
      review(rows);
      move(v.action === "detect" ? 7 : 8);
      openItem(id);
    }
    say(v.asset ? "已应用到草稿，原版仍可查看" : "请审阅候选，再确认应用");
  }

  async function checkFiles(assets: AssetRef[], canvas = src.id) {
    const unique = [...new Map(assets.map(a => [img(a), a])).values()];
    const local = unique.filter(a => !a.sourceProjectId || a.sourceProjectId === project);
    const invalid = new Set<string>();
    for (let i = 0; i < local.length; i += 500) {
      const chunk = local.slice(i, i + 500);
      const health = await api.checkCanvasMediaHealth(project, canvas,
        chunk.map(a => ({ kind: "image", relativePath: a.relativePath, label: a.name })),
        AbortSignal.timeout(30000));
      for (const a of chunk) {
        if (health[mediaHealthKey("image", a.relativePath)]) invalid.add(img(a));
      }
    }
    for (const a of unique.filter(a => a.sourceProjectId && a.sourceProjectId !== project)) {
      const response = await fetch(img(a), { method: "HEAD", signal: AbortSignal.timeout(10000) });
      if (!response.ok) invalid.add(img(a));
    }
    if (canvas === src.id) setInvalidFiles(previous => {
      const next = new Set(previous);
      for (const a of unique) next.delete(img(a));
      for (const url of invalid) next.add(url);
      return next;
    });
    return invalid;
  }

  async function verifyInputs(list: RequestSpec[]) {
    const invalid = await checkFiles(list.flatMap(s => s.inputs.filter(a => a.kind === "image")));
    const broken = list.find(s => s.inputs.some(a => invalid.has(img(a))));
    if (broken) throw Error(broken.label + " 有缺失或损坏的图片，请修复后重新体检");
  }

  function edit(id: string) {
    const index = shots.findIndex(n => n.id === id);
    if (index < 0) return say("原镜头已移除");
    move(8);
    choose(index);
    view("定制");
  }

  function reject(v: Version) {
    const id = v.ids[0];
    const videos = { ...d.videos };
    if (videos[id]?.asset.id === v.asset?.id) {
      delete videos[id];
      patch({ videos });
    }
    edit(id);
    say("已退回，旧版仍可对比。修改提示词或素材后可单镜重跑。");
  }

  function resume(list: Version[]) {
    if (list[0]?.action === "style") {
      return batch(list.map(v => get(v.ids[0])).filter((i): i is Item => !!i));
    }
    videos(list.map(v => shots.find(n => n.id === v.ids[0])).filter((n): n is CanvasNode => !!n));
  }

  const production = useProduction(project, key, src, img, accept, say, () =>
    body.current?.scrollTo(0, 0), { edit, reject, resume, inspect, verifyInputs },
  );
  const reports: Record<string, ShotReport> = {};
  for (const n of shots) {
    const report = inspect(n.id, production.model({ action: "video", ids: [n.id] }));
    if (report) reports[n.id] = report;
  }
  const issues = shots.flatMap(n => (reports[n.id]?.errors ?? []).map(e => n.data.label + " · " + e));
  async function preflight() {
    move(9);
    show(true);
    const assets = Object.values(reports).flatMap(r =>
      r.after.refs.flatMap(ref => ref.asset?.relativePath ? [ref.asset] : []));
    const invalid = await checkFiles(assets);
    writeStudioJson(key + ".check", { files: imageSet(assets), invalid: invalid.size });
    say("已检查 " + shots.length + " 镜 · " + invalid.size + " 份图片文件异常，请查阅体检报告");
  }

  async function prepare() {
    production.open([buildScriptAdaptRequest(d, shots, plan)]);
  }

  async function ai(action: "style" | "detect" | "cast", i?: Item) {
    production.open([await prepareSpec(action, i)]);
  }

  const batch = (list: Item[]) =>
    void attempt(async () => {
      const specs: RequestSpec[] = [];
      for (const i of list) specs.push(await prepareSpec("style", i));
      production.open(specs);
    });

  const videos = (list: CanvasNode[]) =>
    void attempt(async () => {
      if (!plan) throw Error("请等待母版任务完成");
      if (pending || suggest) throw Error("请先应用或放弃 AI 候选");
      for (const n of list) {
        if (production.history.some(v => v.action === "video" && v.ids[0] === n.id && lockedVersion(v))) {
          throw Error(n.data.label + " 正在处理或待核对，未重复提交");
        }
        const problem = reports[n.id]?.errors[0];
        if (problem) {
          edit(n.id);
          throw Error(n.data.label + " · " + problem);
        }
      }
      production.open(list.map(n => videoSpec(n)));
    });

  function approved(n: CanvasNode) {
    try {
      const v = d.videos?.[n.id];
      return v && v.signature === signature(videoSpec(n, false)) ? v.asset : undefined;
    } catch {
      // fail-open: shots with incomplete form rules or missing refs simply have no approved video yet
      return undefined;
    }
  }

  function status(n: CanvasNode) {
    let input: string | undefined;
    try {
      input = signature(videoSpec(n));
    } catch {
      // Missing inputs can still have a live job that must not be submitted twice.
    }
    return videoState(production.history, n.id, input);
  }
  const affected = shots.filter(n =>
    !approved(n) && (plan?.affected.has(n.id) || !n.data.outputAssets?.length || status(n) === "已退回"),
  );
  const queueable = shots.filter(n => !approved(n) && !production.history.some(v =>
    v.action === "video" && v.ids[0] === n.id && lockedVersion(v)) && status(n) !== "待审核");
  const todoShots = affected.filter(n => queueable.includes(n));
  const impact = useMemo(
    () =>
      plan
        ? impactSummary({
            src,
            d,
            items,
            shots,
            affectedSet: plan.affected,
            isApproved: (n) => !!approved(n),
          })
        : null,
    [plan, src, d, items, shots, approved],
  );

  function applySuggestion() {
    if (!suggest) return;
    if (candidate) production.mark(candidate);
    if (suggestAction === "detect") {
      const i = get(suggest[0].id);
      if (i) {
        update(i, { parts: suggest[0].parts });
        openItem(i.id);
      }
    } else {
      const links = { ...d.refs };
      const scripts = { ...d.scripts };
      for (const row of suggest) {
        if (fullCast) {
          links[row.id] = row.parts;
          scripts[row.id] = row.prompt;
          continue;
        }
        const old = refs(row.id);
        const rest = row.parts.slice();
        const list = old.filter((id) => {
          const a = get(id);
          if (!a || !["角色", "造型"].includes(a.kind)) return true;
          const k = rest.indexOf(a.owner || id);
          if (k < 0) return false;
          rest.splice(k, 1);
          return true;
        });
        links[row.id] = [...list, ...rest];
        scripts[row.id] = row.prompt;
      }
      patch({ refs: links, scripts });
    }
    review(undefined);
    done(true);
    say("已应用到草稿，可继续调整");
  }

  function applyAI() {
    if (!ticket || !ready) return;
    if ((ticket.role || ticket.action === "style") && task?.providerId !== "libtv") return;
    if (ticket.action) {
      try {
        if (ticket.action === "style") {
          const i = get(ticket.ids[0]);
          const a = task?.outputAssets?.[0];
          if (!i || a?.kind !== "image") throw Error("结果缺失");
          update(i, { art: a });
          openItem(i.id);
          done(true);
          say("已应用到草稿");
        } else {
          const results = parseAssignments(
            task?.outputText ?? "",
            ticket.ids,
            ticket.options ?? [],
            ticket.action === "cast",
          );
          if (results.some((r) => r.parts.some((id) => !get(id)))) {
            throw Error("编号不符");
          }
          setFullCast(false);
          setSuggestAction(ticket.action);
          review(results);
        }
      } catch {
        say("结果缺失或编号不符，请检查准备画布。草稿未修改。");
      }
      return;
    }
    if (ticket.role) {
      const old = src.nodes.find((x) => x.id === ticket.role)?.data
        .outputAssets?.[0];
      const a = task?.outputAssets?.[0];
      if (old && a?.kind === "image") {
        replace(old.id, a);
        done(true);
        say("设定图已应用到草稿");
      }
    } else {
      try {
        propose(parseAdaptation(task?.outputText ?? "", ticket.ids));
        say("请逐镜对比并确认应用");
      } catch {
        say("AI 返回的结构与母版不一致，未覆盖剧本。请在准备画布检查结果。");
      }
    }
  }

  async function create() {
    if (!plan || !ready || blocked) return;
    await verifyInputs(shots.filter(n => reports[n.id] && !reports[n.id].errors.length).map(n => videoSpec(n)));
    const store = useAppStore.getState();
    const newCanvas = await store.createCanvas(project, title);
    if (!newCanvas) return;
    const { nodes, edges, viewport, consistencyLock } = structuredClone(plan.draft);
    for (const n of nodes.filter((node) => node.type === "video")) {
      const used = approved(n);
      if (used) {
        n.data.outputAssets = [used];
        n.data.status = "completed";
        delete n.data.stale;
        delete n.data.staleReason;
      }
    }
    if (d.logo || d.intro.trim() || d.brief.trim() || d.company.trim()) {
      const x = Math.min(0, ...nodes.map((n) => n.position.x)) - 650;
      nodes.push({
        id: crypto.randomUUID(),
        type: "text",
        position: { x, y: 0 },
        data: {
          label: "客户资料 · 制作备注",
          nodeType: "text",
          status: "idle",
          prompt: [d.company, d.intro, d.brief].filter(Boolean).join("\n"),
        },
      });
      if (d.logo) {
        nodes.push({
          id: crypto.randomUUID(),
          type: "image",
          position: { x, y: 550 },
          data: {
            label: "企业 Logo · 备用素材",
            nodeType: "image",
            status: "completed",
            outputAssets: [d.logo],
          },
        });
      }
    }
    const k = canvasKey(project, newCanvas.id);
    useAppStore.setState((s) => ({
      canvases: {
        ...s.canvases,
        [k]: { ...newCanvas, nodes, edges, viewport, consistencyLock },
      },
    }));
    await store.saveCanvas(project, newCanvas.id, true);
    const saved = await api.getCanvas(project, newCanvas.id);
    if (
      saved.nodes.length !== nodes.length ||
      saved.edges.length !== edges.length
    ) {
      throw Error("新画布保存未通过校验，草稿已保留");
    }
    close();
    void nav(buildWorkspacePath(project, "canvas", newCanvas.id));
  }

  const proposals: RefProposal[] = shots
    .map((n) => {
      const existing = refs(n.id);
      const next = suggestRefs(
        reports[n.id]?.after.prompt ?? d.scripts[n.id] ?? n.data.prompt ?? "",
        existing,
        items,
        d.roles,
      );
      return { n, existing, next };
    })
    .filter((x) => x.next.length > x.existing.length);

  async function createCopies() {
    if (!ready || running || unsaved || production.testMode) return;
    const pendingRows = customerRows.filter(row => !row.id);
    if (!pendingRows.length) return;
    const names = customerRows.map(row => row.name.trim());
    if (names.includes("") || new Set(names).size !== names.length) throw Error("请填写公司名称，检查重复客户");
    if (!window.confirm("将创建 " + pendingRows.length + " 份独立客户草稿，共享当前项目素材与剧本。不提交生成，是否继续？")) return;
    for (const row of pendingRows) {
      const company = row.name.trim();
      const copy: Custom = { ...d, name: company + " · 定制", company, intro: row.intro.trim() || d.intro, videos: {} };
      const blank = await api.createProductionCanvas(project, copy.name, []);
      const saved = await api.saveCanvas(project, {
        ...blank, nodes: src.nodes, edges: src.edges, viewport: src.viewport, consistencyLock: src.consistencyLock,
      });
      const copyKey = draftStorageKey(project, saved.id);
      setCustomerRows(prev => prev.map(c => c === row ? { ...c, name: company, id: saved.id } : c));
      if (!writeStudioJson(copyKey, copy) || !writeStudioJson(copyKey + ".parent", src.id))
        throw Error("本机空间不足，已保留客户画布，请核对草稿");
    }
    await useAppStore.getState().refreshProjects();
    say("已另存客户草稿，尚未提交付费任务");
  }

  const localClips = shots.filter(
    (n) => n.data.studioRange && n.data.outputAssets?.[0]?.kind === "video",
  );
  const analysisKeyFor = (n: CanvasNode) =>
    clipAnalysisKey(key, n.data.outputAssets?.[0]?.id);
  const [reviewed, saveReview] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      localClips.map((n) => [
        n.id,
        readStudioString(analysisKeyFor(n)) ?? "",
      ]),
    ),
  );
  const todo = localClips.filter((n) => !reviewed[n.id]);

  async function analyzeClips() {
    if (
      !todo.length ||
      !window.confirm(
        "将依次向配置的 AI 服务发送 " +
          todo.length +
          " 段分析副本（含原声）。可能按段扣费，费用以服务商为准。仅拆解，不生成视频。确认继续？",
      )
    ) {
      return;
    }
    try {
      const { remakeApi } = await import("../../../api/remake");
      for (const [j, n] of todo.entries()) {
        const clip = n.data.outputAssets![0];
        readProgress("AI 拆解 " + (j + 1) + " / " + todo.length);
        const blob = await api.fetchAssetBlob(
          clip.sourceProjectId ?? project,
          clip.relativePath,
        );
        const file = new File([blob], n.id + ".mp4", { type: "video/mp4" });
        const { analysis } = await remakeApi.analyzeReference({
          videoFile: file,
          title: n.data.label,
        });
        const text =
          analysis.beats
            .map((b) =>
              [b.summary, b.camera, b.emotion, b.keyLine]
                .filter(Boolean)
                .join("。"),
            )
            .join("\n") || analysis.logline;
        if (!text) throw Error(n.data.label + " 未返回可用提示词");
        writeStudioString(analysisKeyFor(n), text);
        saveReview((prev) => ({ ...prev, [n.id]: text }));
      }
      say("拆解完成，请核对分镜，再应用到剧本");
    } finally {
      readProgress("");
    }
  }

  const photos = items.filter(
    (i) => i.kind === "角色" && rolePhoto(i) && !i.art,
  );

  function switchLayout(next: boolean) {
    if (next === pro || busy || production.sending) return;
    setPro(next);
    if (!writeStudioString(STUDIO_LAYOUT_KEY, next ? "pro" : "guide")) {
      say("已切换，本机未能保存布局偏好");
    }
  }

  function uploadImage(file: File, onAsset: (asset: AssetRef) => void) {
    void attempt(async () => {
      const store = useAppStore.getState();
      const asset = await store.uploadAsset(project, file);
      if (asset.kind !== "image") throw Error("请选择图片");
      onAsset(asset);
    });
  }

  const blocked =
    !ready ||
    !plan ||
    !!pending ||
    !!suggest ||
    shots.some(n => !!reports[n.id]?.errors.length && (affected.includes(n) || plan.affected.has(n.id))) ||
    !!broken.length ||
    !src.nodes.length;

  return {
    project,
    unsaved,
    editShot,
    preflight,
    reports,
    edit,
    status,
    queueable,
    todoShots,
    nav,
    ticket,
    src,
    d,
    set,
    patch,
    step,
    pro,
    stage,
    preview,
    view,
    reading,
    customers,
    clients,
    setCustomerRows,
    checkFiles,
    parent: readStudioJson<string>(key + ".parent"),
    idx,
    choose,
    busy,
    msg,
    say,
    pick,
    select,
    search,
    filter,
    compare,
    show,
    pending,
    propose,
    handled,
    done,
    focus,
    openItem,
    suggest,
    review,
    studies,
    unreadable,
    needsImage,
    editAsset,
    candidate,
    dialog,
    body,
    library,
    task,
    img,
    pictures,
    roles,
    shots,
    shot,
    running,
    plan,
    ready,
    title,
    move,
    attempt,
    replace,
    items,
    get,
    art,
    name,
    refs,
    kind,
    group,
    matches,
    selected,
    studyKey,
    roleStyle,
    rolePhoto,
    roleSpec,
    update,
    add,
    assign,
    remove,
    missing,
    formInfo,
    issues,
    broken,
    changedParts,
    ai,
    prepare,
    batch,
    videos,
    approved,
    affected,
    applySuggestion,
    applyAI,
    create,
    proposals,
    customerRows,
    createCopies,
    localClips,
    reviewed,
    todo,
    analyzeClips,
    photos,
    switchLayout,
    uploadImage,
    blocked,
    production,
    impact,
    snapshots,
    createSnapshot,
    restoreSnapshot,
    removeSnapshot,
    splitDualLook,
  };
}

export type CustomStudioController = ReturnType<typeof useCustomStudio>;
