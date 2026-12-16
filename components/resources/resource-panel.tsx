import { label } from "../../client/labels";
import { useEffect, useRef, useState } from "react";
import { request, UnknownMutationOutcome } from "../../client/api";
import type { Resource, ResourceTarget } from "../../shared/resource";
import { Feedback } from "../common/feedback";
import { ResourceForm } from "./resource-form";
import { checkResourceRegistration, registerResource } from "../../client/resource-registration";
import { readResourceList } from "../../client/resource-list";

type Props = { workspaceId: string; target?: ResourceTarget; refresh?: number; onChange?: () => void; showHeading?: boolean; onDraftProtectionChange?: (protectedDraft: boolean) => void };
export const RESOURCE_LIST_TIMEOUT_MS = 20_000;
export const RESOURCE_FETCH_TIMEOUT_MS = 20_000;
export function ResourcePanel(props: Props) {
  // A new scope must never inherit another document/node's pending operations.
  return <ScopedResourcePanel key={`${props.workspaceId}:${props.target?.kind}:${props.target?.id}`} {...props} />;
}
function ScopedResourcePanel({ workspaceId, target, refresh = 0, onChange, showHeading = true, onDraftProtectionChange }: Props) {
  const [items, setItems] = useState<Resource[]>([]);
  const [all, setAll] = useState<Resource[]>([]);
  const [load, setLoad] = useState<"loading" | "ready" | "failed">("loading");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const hasKnownList = useRef(false);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const [formProtected, setFormProtected] = useState(false);
  const protectedDraft = formProtected || !!selected || linkBusy;
  useEffect(() => { onDraftProtectionChange?.(protectedDraft); }, [onDraftProtectionChange, protectedDraft]);
  useEffect(() => () => { onDraftProtectionChange?.(false); }, [onDraftProtectionChange]);
  const [linkMessage, setLinkMessage] = useState({ text: "", error: false });
  const linkPending = useRef(false);
  const suffix = `?workspaceId=${encodeURIComponent(workspaceId)}`;
  const path = target ? `/${target.kind}s/${encodeURIComponent(target.id)}/resources` : "/resources";
  useEffect(() => {
    let active = true;
    setRefreshFailed(false);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RESOURCE_LIST_TIMEOUT_MS);
    Promise.all([request(path + suffix, "GET", undefined, { signal: controller.signal }), target ? request("/resources" + suffix, "GET", undefined, { signal: controller.signal }) : Promise.resolve(null)])
      .then(([linked, available]) => {
        if (!active) return;
        const linkedItems = readResourceList(linked, workspaceId);
        const availableItems = target ? readResourceList(available, workspaceId) : linkedItems;
        hasKnownList.current = true; setItems(linkedItems); setAll(availableItems); setLoad("ready");
        setSelected((current) => linkedItems.some((resource) => resource.id === current) ? "" : current);
      })
      .catch(() => { controller.abort(); if (active) { if (hasKnownList.current) { setLoad("ready"); setRefreshFailed(true); } else setLoad("failed"); } })
      .finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [path, suffix, version, refresh, workspaceId, target?.kind, target?.id]);
  const retry = () => { if (!hasKnownList.current) setLoad("loading"); setRefreshFailed(false); setVersion((v) => v + 1); };
  const added = (resource: Resource) => {
    hasKnownList.current = true;
    setItems((current) => [...current.filter((item) => item.id !== resource.id), resource]);
    setAll((current) => [...current.filter((item) => item.id !== resource.id), resource]);
    setSelected((current) => current === resource.id ? "" : current);
    setLoad("ready"); setRefreshFailed(false); setVersion((v) => v + 1);
    onChange?.();
  };
  return <section className="resource-panel" aria-label="参考資料">{showHeading && <h2>参考資料</h2>}
    {load === "loading" && <Feedback>資料を読み込んでいます…</Feedback>}
    {(load === "failed" || refreshFailed) && <><Feedback error>資料を読み込めませんでした。接続を確認して再試行してください。</Feedback><button className="secondary" onClick={retry}>資料を再読み込み</button></>}
    {load === "ready" && <>
      <ul className="resource-list">{items.map((item) => <ResourceRow key={item.id} item={item} suffix={suffix} unlinkPath={target ? `${path}/${encodeURIComponent(item.id)}${suffix}` : undefined} onUnlink={() => { setItems((current) => current.filter((r) => r.id !== item.id)); setRefreshFailed(false); setVersion((v) => v + 1); setLinkMessage({ text: `「${item.title || item.url}」の関連を外しました。資料は登録済み一覧に残っています。`, error: false }); onChange?.(); }} />)}</ul>
      {!items.length && !refreshFailed && <p className="muted">登録された資料はありません。</p>}
    </>}
    <ResourceForm scope={target?.kind ?? "workspace"} onDraftProtectionChange={setFormProtected} onSave={async (input) => { const resource = await registerResource(path + suffix, workspaceId, input); added(resource); }} onCheck={(input) => checkResourceRegistration(path + suffix, workspaceId, input)} onConfirmed={(resource) => added(resource)} />
    {target && <form aria-busy={linkBusy} onSubmit={(event) => {
      event.preventDefault(); if (linkPending.current || !selected || load !== "ready") return;
      linkPending.current = true; setLinkBusy(true); setLinkMessage({ text: "", error: false });
      const name = all.find((r) => r.id === selected)?.title || all.find((r) => r.id === selected)?.url || "資料";
      void request<{ resource?: unknown }>(path + suffix, "POST", { resourceId: selected }).then((payload) => {
        const [resource] = readResourceList({ resources: [payload?.resource] }, workspaceId);
        added(resource); setSelected(""); setLinkMessage({ text: `「${name}」を関連付けました。`, error: false });
      }).catch(() => setLinkMessage({ text: `「${name}」を関連付けられませんでした。接続を確認して再試行してください。`, error: true })).finally(() => { linkPending.current = false; setLinkBusy(false); });
    }}>
      <label>登録済み資料<select name="resourceId" required value={selected} disabled={linkBusy || load !== "ready"} onChange={(event) => { setSelected(event.target.value); setLinkMessage({ text: "", error: false }); }}><option value="">選択してください</option>{all.filter((r) => !items.some((i) => i.id === r.id)).map((r) => <option key={r.id} value={r.id}>{r.title || r.url}</option>)}</select></label>
      {linkBusy && <Feedback>選択した資料を関連付けています…</Feedback>}
      {linkMessage.text && <Feedback error={linkMessage.error}>{linkMessage.text}</Feedback>}
      <button disabled={linkBusy || load !== "ready" || !selected}>{linkBusy ? "関連付け中…" : "資料を関連付け"}</button>
    </form>}
  </section>;
}
function ResourceRow({ item, suffix, unlinkPath, onUnlink }: { item: Resource; suffix: string; unlinkPath?: string; onUnlink: () => void }) {
  const pending = useRef(false);
  const fetchController = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState<"fetch" | "unlink" | null>(null);
  const [message, setMessage] = useState({ text: "", error: false });
  useEffect(() => () => fetchController.current?.abort(), []);
  async function operate(action: "fetch" | "unlink") {
    if (pending.current) return;
    pending.current = true; setBusy(action); setMessage({ text: "", error: false });
    const controller = action === "fetch" ? new AbortController() : null;
    if (controller) fetchController.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (controller) {
        await Promise.race([
          request(`/resources/${encodeURIComponent(item.id)}/fetch${suffix}`, "POST", undefined, { signal: controller.signal, uncertainMutation: true }),
          new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new UnknownMutationOutcome()); }, RESOURCE_FETCH_TIMEOUT_MS); }),
        ]);
      } else await request(unlinkPath!, "DELETE");
      if (action === "unlink") onUnlink();
      else setMessage({ text: "資料を取得できました。内容の正確性を判定する操作ではありません。", error: false });
    } catch (error) {
      setMessage({ text: action === "fetch" ? error instanceof UnknownMutationOutcome ? "資料の取得結果を確認できませんでした。処理が完了した可能性があります。接続を確認し、必要なら再試行してください。" : "資料を取得できませんでした（UNAVAILABLE）。内容が間違っているという意味ではありません。接続や公開状況を確認し、再試行してください。" : "関連を外せませんでした。接続を確認して再試行してください。", error: true });
    } finally { if (timer) clearTimeout(timer); if (fetchController.current === controller) fetchController.current = null; pending.current = false; setBusy(null); }
  }
  return <li className="resource-item" aria-busy={!!busy}>
    <div className="resource-item-header">
      <div className="resource-item-title">
        <a href={item.url} target="_blank" rel="noreferrer">{item.title || item.url}</a>
        <small className="resource-type-pill">{label(item.type)}</small>
      </div>
      <div className="resource-item-actions">
        <button className="secondary" disabled={!!busy} onClick={() => void operate("fetch")}>{busy === "fetch" ? "取得確認中…" : "取得を確認"}</button>
        {unlinkPath && <button className="secondary" disabled={!!busy} onClick={() => void operate("unlink")}>{busy === "unlink" ? "解除中…" : "関連を外す"}</button>}
      </div>
    </div>
    {busy && <Feedback>{busy === "fetch" ? "この資料の取得を確認しています…" : "この資料の関連を外しています…"}</Feedback>}
    {message.text && <Feedback error={message.error}>{message.text}</Feedback>}
  </li>;
}
