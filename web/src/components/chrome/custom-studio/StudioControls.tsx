import { Button, type ButtonProps } from "open-design-ui/button";
import type { Item } from "@shared/studio-library";
import type { AssetRef } from "@shared/types";

export function StudioButton({
  primary,
  className,
  variant = "plain",
  type = "button",
  ...props
}: ButtonProps & { primary?: boolean }) {
  const cls = [primary ? "primary" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");
  return (
    <Button
      type={type}
      variant={variant}
      className={cls || undefined}
      {...props}
    />
  );
}

export function FileUploadControl({
  label,
  accept,
  onFile,
}: {
  label: string;
  accept: string;
  onFile: (file: File) => void;
}) {
  return (
    <label className="mc-upload">
      {label}
      <input
        type="file"
        accept={accept}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
    </label>
  );
}

export function RefChooser({
  list,
  options,
  onChange,
  getItem,
  resolveArt,
  resolveName,
  assetUrl,
}: {
  list: string[];
  options: Item[];
  onChange: (next: string[]) => void;
  getItem: (id: string) => Item | undefined;
  resolveArt: (item: Item) => AssetRef | undefined;
  resolveName: (item: Item) => string;
  assetUrl: (asset: AssetRef) => string;
}) {
  return (
    <>
      <div className="mc-line">
        {list.map((id, j) => {
          const a = getItem(id);
          const preview = a && resolveArt(a);
          const label = `${j + 1} · ${a ? resolveName(a) : "失效"}`;
          return (
            <span key={id + j} className="mc-ref-chip">
              {j > 0 && (
                <StudioButton
                  className="mc-ref-move"
                  aria-label={"将第 " + (j + 1) + " 张图前移"}
                  onClick={() => {
                    const next = list.slice();
                    [next[j - 1], next[j]] = [next[j], next[j - 1]];
                    onChange(next);
                  }}
                >
                  ←
                </StudioButton>
              )}
              <StudioButton
                title={"移除此关联 · " + label}
                onClick={() => onChange(list.filter((_, k) => j !== k))}
              >
                {preview && (
                  <img src={assetUrl(preview)} width="28" height="28" alt="" />
                )}
                <span className="mc-ref-label">{label}</span>
                <span aria-hidden="true">×</span>
              </StudioButton>
            </span>
          );
        })}
      </div>
      <select
        aria-label="添加关联"
        value=""
        onChange={(e) => {
          if (e.target.value) onChange([...list, e.target.value]);
        }}
      >
        <option value="">＋ 添加角色、造型、场景或道具…</option>
        {options
          .filter((a) => !list.includes(a.id))
          .map((a) => (
            <option key={a.id} value={a.id}>
              {a.kind} · {resolveName(a)}
            </option>
          ))}
      </select>
    </>
  );
}
