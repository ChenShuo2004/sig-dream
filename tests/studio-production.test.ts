import test from "node:test";
import assert from "node:assert/strict";
import {
  productionNode,
  signature,
  slot,
  type RequestSpec,
} from "../shared/studio-production.ts";
import type { ModelDescriptor } from "../shared/types.ts";
const model = {
  id: "sand-ai/magi-2/reference-to-video",
  providerId: "atlas",
  modality: "video",
} as ModelDescriptor;
const image = {
  kind: "image" as const,
  id: "1",
  relativePath: "one.webp",
  name: "参考",
  createdAt: "",
};
const spec: RequestSpec = {
  action: "video",
  ids: ["shot"],
  prompt: "原对白",
  inputs: [image],
  label: "第一镜",
  duration: 15,
  ratio: "16:9",
  resolution: "1080p",
};
test("独立视频任务只携带本镜输入，保留模型、比例和时长", () => {
  const n = productionNode(spec, model, "a", 0);
  assert.equal(n.data.mode, "reference-to-video");
  assert.equal(n.data.durationSec, 15);
  assert.equal(n.data.model, model.id);
  assert.equal(n.data.outputAssets, undefined);
  assert.throws(() =>
    productionNode({ ...spec, inputs: Array(11).fill(image) }, model, "b", 1),
  );
  assert.throws(() => productionNode({ ...spec, inputs: [] }, model, "b", 1));
});
test("切换照片、对白或时长后旧视频不得自动覆盖", () => {
  for (const change of [
    { prompt: "新对白" },
    { duration: 12 },
    { inputs: [{ ...image, id: "b" }] },
  ])
    assert.notEqual(signature(spec), signature({ ...spec, ...change }));
  assert.notEqual(slot(spec), slot({ ...spec, action: "style" }));
});
test("只有识别任务启用读图，拒绝错误模型及缺图请求", () => {
  const m = { ...model, modality: "text" as const };
  const n = productionNode({ ...spec, action: "detect" }, m, "a", 0);
  assert.equal(n.data.studioReadFrame, true);
  assert.equal(
    productionNode({ ...spec, action: "cast", inputs: [] }, m, "b", 0).data
      .studioReadFrame,
    undefined,
  );
  assert.throws(() =>
    productionNode({ ...spec, action: "detect", inputs: [] }, m, "a", 0),
  );
  assert.throws(() => productionNode(spec, m, "a", 0));
});

import { recoverStyleVersions } from "../shared/studio-production.ts";
test("recover completed style candidates only for their source, preserving decisions", () => {
  const docs = [{ id:"task", nodes:[{id:"node",data:{
    studioSource:"source",studioStyleTarget:"role",status:"completed",
    outputAssets:[{kind:"image",createdAt:"2026-12-20T00:00:00Z"}]
  }}]}] as unknown as import("../shared/types.ts").CanvasDocument[];
  assert.deepEqual(recoverStyleVersions("another", docs, []), []);
  const history = recoverStyleVersions("source", docs, []);
  assert.equal(history[0].state,"待审核");
  assert.deepEqual(history[0].ids,["role"]);
  history[0].state="已应用";
  assert.equal(recoverStyleVersions("source", docs, history), history);
});
