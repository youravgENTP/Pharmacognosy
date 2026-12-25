"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Star, X } from "lucide-react";
import { StudyContentEditor } from "@/components/study-content-editor";
import type { StudyBlock, StudyItem } from "@/lib/db/schema";
import { MnemonicSaveError, persistMnemonicContent } from "@/lib/mnemonic-save";

type MnemonicVersion = {
  id: string;
  userId: string;
  userName: string;
  items: StudyItem[];
  blocks: StudyBlock[];
  updatedAt: string;
  isMine: boolean;
};

export type MnemonicSnapshotContent = { items: StudyItem[]; blocks: StudyBlock[]; label?: string };
type MnemonicContent = Omit<MnemonicSnapshotContent, "label">;
const NEW_MINE = "__new_mine__";

export function DrugMnemonicVersions({ drugId, onRemove, manualSaveRef, onSaveStatusChange, onSnapshotContentChange }: { drugId: string; onRemove: () => void; manualSaveRef?: React.MutableRefObject<(() => Promise<boolean>) | null>; onSaveStatusChange?: (status: "saved" | "dirty" | "saving" | "error") => void; onSnapshotContentChange?: (content?: MnemonicSnapshotContent) => void }) {
  const [versions, setVersions] = useState<MnemonicVersion[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [preferredMnemonicUserId, setPreferredMnemonicUserId] = useState<string | null>(null);
  const [preferenceSaving, setPreferenceSaving] = useState(false);
  const [preferenceError, setPreferenceError] = useState<string>();
  const [content, setContent] = useState<MnemonicContent>({ items: [], blocks: [] });
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [saveError, setSaveError] = useState<string>();
  const timer = useRef<number | undefined>(undefined);
  const revision = useRef(0);
  const saveQueue = useRef<Promise<boolean>>(Promise.resolve(true));
  const preferenceQueue = useRef<Promise<boolean>>(Promise.resolve(true));
  const contentRef = useRef(content);
  const editableRef = useRef(false);
  const selectedUserIdRef = useRef(selectedUserId);
  contentRef.current = content;
  selectedUserIdRef.current = selectedUserId;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/drugs/${drugId}/mnemonics`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("암기법을 불러오지 못했습니다.");
        return response.json() as Promise<{ currentUserId: string; preferredMnemonicUserId: string | null; resolvedMnemonicUserId: string | null; versions: MnemonicVersion[] }>;
      })
      .then((result) => {
        const selected = result.versions.find((version) => version.userId === result.resolvedMnemonicUserId);
        setVersions(result.versions);
        setCurrentUserId(result.currentUserId);
        setPreferredMnemonicUserId(result.preferredMnemonicUserId);
        setPreferenceError(undefined);
        setSelectedUserId(selected?.userId ?? NEW_MINE);
        setContent(selected ? { items: selected.items, blocks: selected.blocks } : { items: [], blocks: [] });
        setSaveError(undefined);
        setStatus("saved");
        setLoading(false);
      })
      .catch((error: Error) => {
        if (error.name !== "AbortError") { setStatus("error"); setLoading(false); }
      });
    return () => { controller.abort(); window.clearTimeout(timer.current); };
  }, [drugId]);

  const selected = versions.find((version) => version.userId === selectedUserId);
  const editable = selectedUserId === NEW_MINE || selected?.isMine === true;
  editableRef.current = editable;
  const labels = useMemo(() => versionLabels(versions), [versions]);

  useEffect(() => {
    if (loading) return onSnapshotContentChange?.();
    onSnapshotContentChange?.({ ...content, label: selected ? labels.get(selected.userId) : "내 암기법" });
  }, [content, labels, loading, onSnapshotContentChange, selected]);
  useEffect(() => () => onSnapshotContentChange?.(), [onSnapshotContentChange]);

  useEffect(() => {
    if (!manualSaveRef) return;
    manualSaveRef.current = async () => {
      window.clearTimeout(timer.current);
      const contentSaved = editableRef.current ? await save(contentRef.current, revision.current) : true;
      await preferenceQueue.current;
      return contentSaved;
    };
    return () => { manualSaveRef.current = null; };
  // The registered function reads refs and therefore does not need re-registration.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manualSaveRef]);
  useEffect(() => { onSaveStatusChange?.(status); }, [onSaveStatusChange, status]);
  useEffect(() => () => onSaveStatusChange?.("saved"), [onSaveStatusChange]);

  async function selectVersion(userId: string) {
    window.clearTimeout(timer.current);
    if (status !== "saved" && editableRef.current && !await save(contentRef.current, revision.current)) return;
    setStatus("saved");
    setSaveError(undefined);
    if (userId === NEW_MINE) {
      setSelectedUserId(NEW_MINE);
      setContent({ items: [], blocks: [] });
      return;
    }
    const next = versions.find((version) => version.userId === userId);
    if (!next) return;
    setSelectedUserId(next.userId);
    setContent({ items: next.items, blocks: next.blocks });
    setPreferenceError(undefined);
  }

  async function setCanonical() {
    const next = versions.find((version) => version.userId === selectedUserId);
    if (!next || preferenceSaving || preferredMnemonicUserId === next.userId) return;
    const operation = (async () => {
      setPreferenceSaving(true); setPreferenceError(undefined);
      try {
        const response = await fetch(`/api/drugs/${drugId}/mnemonic-preference`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ preferredMnemonicUserId: next.userId }) });
        const body = await response.json().catch(() => ({})) as { preferredMnemonicUserId?: string; error?: string };
        if (!response.ok || body.preferredMnemonicUserId !== next.userId) throw new Error(body.error ?? "대표 암기법을 저장하지 못했습니다.");
        setPreferredMnemonicUserId(next.userId); return true;
      } catch (error) {
        setPreferenceError(error instanceof Error ? error.message : "대표 암기법을 저장하지 못했습니다."); return false;
      } finally { setPreferenceSaving(false); }
    })();
    preferenceQueue.current = operation;
    await operation;
  }

  function change(next: MnemonicContent) {
    if (!editable) return;
    setContent(next);
    setSaveError(undefined);
    setStatus("dirty");
    revision.current += 1;
    const expectedRevision = revision.current;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(next, expectedRevision), 700);
  }

  function save(next: MnemonicContent, expectedRevision: number) {
    const snapshot = structuredClone(next);
    const savingSelection = selectedUserIdRef.current;
    const run = async () => {
      setStatus("saving");
      try {
        const saved = await persistMnemonicContent<MnemonicVersion>(fetch, `/api/drugs/${drugId}/mnemonics/me`, snapshot);
        setVersions((current) => [saved, ...current.filter((version) => version.userId !== saved.userId)]);
        setSelectedUserId((current) => current === savingSelection ? saved.userId : current);
        if (revision.current === expectedRevision) { setSaveError(undefined); setStatus("saved"); }
        return true;
      } catch (error) {
        const failure = error instanceof MnemonicSaveError ? error : new MnemonicSaveError("server", error instanceof Error ? error.message : "암기법을 저장하지 못했습니다.");
        console.error("[MnemonicAutosave] save failed", { kind: failure.kind, status: failure.status, message: failure.message, paths: failure.paths });
        if (revision.current === expectedRevision) { setSaveError(failure.message); setStatus("error"); }
        return false;
      }
    };
    const queued = saveQueue.current.then(run, run);
    saveQueue.current = queued;
    return queued;
  }

  return <section className="profile-field mnemonic-field">
    <div className="profile-field-title mnemonic-title">
      <h2>암기법</h2>
      {!loading && versions.length ? <select className="mnemonic-version-select" aria-label="암기법 작성자" value={selectedUserId} onChange={(event) => void selectVersion(event.target.value)}>
        {versions.map((version) => <option key={version.userId} value={version.userId}>{preferredMnemonicUserId === version.userId ? "★ " : ""}{labels.get(version.userId)}</option>)}
        {!versions.some((version) => version.isMine) ? <option value={NEW_MINE}>+ 내 암기법 만들기</option> : null}
      </select> : null}
      {!loading && selected ? <button className={`mnemonic-canonical ${preferredMnemonicUserId === selected.userId ? "selected" : ""}`} type="button" disabled={preferenceSaving || preferredMnemonicUserId === selected.userId} onClick={() => void setCanonical()}><Star size={13} fill={preferredMnemonicUserId === selected.userId ? "currentColor" : "none"}/>{preferredMnemonicUserId === selected.userId ? "대표" : preferenceSaving ? "저장 중…" : "대표로 지정"}</button> : null}
      {!loading && editable ? status === "error" ? <button type="button" className="mnemonic-save-status error" title={saveError} aria-label={`암기법 저장 실패. ${saveError ?? "다시 시도하세요."}`} onClick={() => void save(contentRef.current, revision.current)}>저장 실패 · 재시도</button> : <span className={`mnemonic-save-status ${status}`}>{status === "saving" ? "저장 중…" : status === "dirty" ? "변경됨" : "저장됨"}</span> : null}
      {!loading && !editable ? <span className="mnemonic-read-only">읽기 전용</span> : null}
      <button className="field-remove" onClick={onRemove} title="이 생약에서 필드 삭제" aria-label="암기법 삭제"><X size={21}/></button>
    </div>
    {preferenceError ? <p className="form-error mnemonic-preference-error" role="alert">{preferenceError}</p> : null}
    {loading ? <p className="mnemonic-loading">암기법을 불러오는 중…</p> : status === "error" && !currentUserId ? <p className="form-error">암기법을 불러오지 못했습니다.</p> : <StudyContentEditor key={selectedUserId} items={content.items} blocks={content.blocks} mode="hierarchy3" mnemonic readOnly={!editable} onChange={change}/>}
  </section>;
}

function versionLabels(versions: MnemonicVersion[]) {
  const totals = new Map<string, number>();
  const seen = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const version of versions) totals.set(version.userName, (totals.get(version.userName) ?? 0) + 1);
  for (const version of versions) {
    const index = (seen.get(version.userName) ?? 0) + 1;
    seen.set(version.userName, index);
    labels.set(version.userId, (totals.get(version.userName) ?? 0) > 1 && index > 1 ? `${version.userName} (${index})` : version.userName);
  }
  return labels;
}
