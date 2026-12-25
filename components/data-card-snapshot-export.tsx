"use client";

import { Download, LoaderCircle, Plus, X } from "lucide-react";
import { forwardRef, useMemo, useRef, useState, type RefObject } from "react";
import { StudyContentEditor } from "@/components/study-content-editor";
import type { MnemonicSnapshotContent } from "@/components/drug-mnemonic-versions";
import type { TaxonomyData } from "@/components/hierarchy-editor";
import type { FieldInputMode, ImportanceLevel, OriginPlant, StudyBlock, StudyItem } from "@/lib/db/schema";
import { formatDrugIndex } from "@/lib/drug-index";
import { dataCardSnapshotFilename, snapshotDimensions, snapshotSizeError } from "@/lib/export/data-card-snapshot";

type SnapshotFormat = "png" | "pdf";
type Archive = { prefix: string; name: string; originalIndexType?: "catalog" | "reference"; originalIndex: number } | null;
type RelatedDrug = { id: string; catalogIndex: number | null; referenceIndex: number | null; archive?: Archive; name: string };
type SnapshotSection = { id: string; name: string; inputMode: FieldInputMode; items: StudyItem[]; blocks?: StudyBlock[] };

export type DataCardSnapshotData = {
  koreanName: string;
  latinName: string | null;
  importance: ImportanceLevel;
  origins: OriginPlant[];
  legacyOrigin: string | null;
  family: string | null;
  identityTerms: { id: string; name: string }[];
  relatedDrugs: RelatedDrug[];
  similarDrugs: RelatedDrug[];
  sections: SnapshotSection[];
  mnemonic?: MnemonicSnapshotContent;
  archive?: Archive;
  catalogIndex?: number | null;
  referenceIndex?: number | null;
  taxonomy: TaxonomyData;
};

export function DataCardSnapshotExport({ initialFormat, data, sourceCardRef, onClose }: {
  initialFormat: SnapshotFormat;
  data: DataCardSnapshotData;
  sourceCardRef: RefObject<HTMLDivElement | null>;
  onClose: () => void;
}) {
  const renderer = useRef<HTMLDivElement>(null);
  const exportLock = useRef(false);
  const [format, setFormat] = useState<SnapshotFormat>(initialFormat);
  const [pixelRatio, setPixelRatio] = useState<1 | 2 | 3 | 4>(3);
  const [includeControls, setIncludeControls] = useState(false);
  const [theme, setTheme] = useState<"day" | "current">("day");
  const [includeEmpty, setIncludeEmpty] = useState(true);
  const [renderInput, setRenderInput] = useState<{ width: number; mediaSources: Record<string, string> }>();
  const [phase, setPhase] = useState<"idle" | "media" | "render" | "download">("idle");
  const [error, setError] = useState<string>();
  const currentTheme = typeof document === "undefined" || document.documentElement.dataset.theme !== "night" ? "day" : "night";
  const renderTheme = theme === "current" ? currentTheme : "day";
  const mediaIds = useMemo(() => collectMediaIds(data), [data]);
  const busy = phase !== "idle";

  async function exportSnapshot() {
    if (exportLock.current) return;
    exportLock.current = true;
    setError(undefined);
    try {
      const cssWidth = Math.round(sourceCardRef.current?.getBoundingClientRect().width ?? 0);
      if (cssWidth <= 0) throw new Error("현재 Data Card의 폭을 측정하지 못했습니다. 카드를 열고 다시 시도하세요.");
      setPhase("media");
      const mediaSources = await preloadPrivateMedia(mediaIds);
      setRenderInput({ width: cssWidth, mediaSources });
      await nextPaint(2);
      await document.fonts?.ready;
      const node = renderer.current;
      if (!node) throw new Error("Snapshot renderer를 준비하지 못했습니다. 창을 닫고 다시 시도하세요.");
      await waitForImages(node);
      expandTextareas(node);

      const cssHeight = Math.ceil(Math.max(node.scrollHeight, node.getBoundingClientRect().height));
      const dimensions = snapshotDimensions(cssWidth, cssHeight, pixelRatio);
      const sizeError = snapshotSizeError(dimensions);
      if (sizeError) throw new Error(sizeError);

      setPhase("render");
      await nextPaint();
      const { toCanvas } = await import("html-to-image");
      const canvas = await toCanvas(node, {
        width: cssWidth,
        height: cssHeight,
        pixelRatio,
        backgroundColor: renderTheme === "day" ? "#ffffff" : "#171b1f",
        cacheBust: true,
        skipAutoScale: true,
      });
      if (canvas.width !== dimensions.width || canvas.height !== dimensions.height) {
        throw new Error(`브라우저가 Snapshot을 ${canvas.width} × ${canvas.height}px로 축소했습니다. Pixel ratio를 낮춰 다시 시도하세요.`);
      }

      setPhase("download");
      const blob = format === "png" ? await canvasBlob(canvas) : await pdfBlob(canvas, pixelRatio);
      downloadBlob(blob, dataCardSnapshotFilename(data.koreanName, format));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Snapshot을 생성하지 못했습니다. Pixel ratio를 낮춰 다시 시도하세요.");
    } finally {
      exportLock.current = false;
      setPhase("idle");
      setRenderInput(undefined);
    }
  }

  return <>
    <div className="snapshot-export-backdrop" role="presentation" onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onClose(); }}>
      <section className="snapshot-export-dialog" role="dialog" aria-modal="true" aria-labelledby="snapshot-export-title">
        <header><div><h2 id="snapshot-export-title">Data Card Snapshot</h2><p>현재 열린 카드를 한 장의 고해상도 파일로 내보냅니다.</p></div><button onClick={onClose} disabled={busy} aria-label="닫기"><X size={18}/></button></header>
        <div className="snapshot-export-options">
          <label>파일 형식<select value={format} onChange={(event) => setFormat(event.target.value as SnapshotFormat)} disabled={busy}><option value="png">PNG 이미지</option><option value="pdf">Single-page PDF</option></select></label>
          <label>Pixel ratio<select value={pixelRatio} onChange={(event) => setPixelRatio(Number(event.target.value) as 1 | 2 | 3 | 4)} disabled={busy}>{[1, 2, 3, 4].map((value) => <option value={value} key={value}>{value}x{value === 3 ? " (기본)" : ""}</option>)}</select></label>
          <label>테마<select value={theme} onChange={(event) => setTheme(event.target.value as "day" | "current")} disabled={busy}><option value="day">Light theme (기본)</option><option value="current">Current theme ({currentTheme === "day" ? "Light" : "Dark"})</option></select></label>
          <label className="snapshot-check"><input type="checkbox" checked={includeControls} onChange={(event) => setIncludeControls(event.target.checked)} disabled={busy}/><span>편집 컨트롤 포함</span></label>
          <label className="snapshot-check"><input type="checkbox" checked={includeEmpty} onChange={(event) => setIncludeEmpty(event.target.checked)} disabled={busy}/><span>빈 필드 포함</span></label>
        </div>
        <p className="snapshot-export-note">현재 카드의 폭과 글자 크기로 전체 내용을 내보냅니다. 픽셀 배율은 파일 해상도에만 적용됩니다.</p>
        {busy ? <div className="snapshot-export-progress" role="status"><LoaderCircle className="progress-spinner" size={18}/><span>{phase === "media" ? "인증된 이미지와 폰트를 불러오는 중…" : phase === "render" ? "전체 Data Card를 렌더링하는 중…" : "파일 다운로드를 준비하는 중…"}</span></div> : null}
        {error ? <p className="snapshot-export-error" role="alert">{error}</p> : null}
        <footer><button onClick={onClose} disabled={busy}>취소</button><button className="primary" onClick={() => void exportSnapshot()} disabled={busy}><Download size={15}/>{busy ? "내보내는 중…" : `${format.toUpperCase()} 내보내기`}</button></footer>
      </section>
    </div>
    {renderInput ? <div className="snapshot-render-host" style={{ width: renderInput.width }} aria-hidden="true" inert>
      <DataCardSnapshotRenderer ref={renderer} data={data} theme={renderTheme} includeControls={includeControls} includeEmpty={includeEmpty} mediaSources={renderInput.mediaSources}/>
    </div> : null}
  </>;
}

const DataCardSnapshotRenderer = forwardRef<HTMLDivElement, { data: DataCardSnapshotData; theme: "day" | "night"; includeControls: boolean; includeEmpty: boolean; mediaSources: Record<string, string> }>(function DataCardSnapshotRenderer({ data, theme, includeControls, includeEmpty, mediaSources }, ref) {
  const sections = data.sections.filter((section) => includeEmpty || (section.name === "암기법" ? Boolean(data.mnemonic && (data.mnemonic.blocks.some(blockHasContent) || data.mnemonic.items.some(itemHasContent))) : sectionHasContent(section)));
  const origins = data.origins.length ? data.origins : data.legacyOrigin ? [{ nameKo: data.legacyOrigin, scientificName: null }] : [];
  const imageSource = (id: string) => mediaSources[id] ?? `/api/media/${id}/content`;
  const noop = () => undefined;
  return <div ref={ref} className={`data-card-snapshot theme-${theme} ${includeControls ? "include-controls" : ""}`}>
    <div className="drug-profile snapshot-card">
      <section className="profile-identity indicator-field">
        {data.archive ? <div className="data-card-archive-indicator">{formatDrugIndex(null, null, data.archive)} · {data.archive.name}</div> : null}
        <div className="profile-name-row"><div className="profile-name-fields"><div className="profile-korean-name snapshot-name">{data.koreanName || "생약명 없음"}</div>{data.latinName || includeEmpty ? <div className="profile-latin-name snapshot-name">{data.latinName || "Latin name"}</div> : null}</div><span className={`snapshot-importance importance-${importanceClass(data.importance)}`}>{data.importance}</span></div>
        <div className="identity-lines">
          <SnapshotIdentityLine label="기원" visible={includeEmpty || origins.length > 0}>{origins.length ? origins.map((origin, index) => <span className="snapshot-origin" key={index}><span>{origin.nameKo || "한글명 없음"}</span>{origin.scientificName ? <i>{origin.scientificName}</i> : null}</span>) : <span className="snapshot-empty">—</span>}{includeControls ? <button className="inline-add"><Plus size={13}/> 기원식물 추가</button> : null}</SnapshotIdentityLine>
          <SnapshotIdentityLine label="과" visible={includeEmpty || Boolean(data.family)}><span>{data.family || "—"}</span></SnapshotIdentityLine>
          <SnapshotIdentityLine label="연관생약" visible={includeEmpty || data.relatedDrugs.length > 0}><SnapshotRelationships items={data.relatedDrugs}/>{includeControls ? <button className="inline-add"><Plus size={13}/> 연결</button> : null}</SnapshotIdentityLine>
          <SnapshotIdentityLine label="유사생약" visible={includeEmpty || data.similarDrugs.length > 0}><SnapshotRelationships items={data.similarDrugs}/>{includeControls ? <button className="inline-add"><Plus size={13}/> 연결</button> : null}</SnapshotIdentityLine>
          <SnapshotIdentityLine label="가공 및 기타 사항" visible={includeEmpty || data.identityTerms.length > 0}><span className="snapshot-terms">{data.identityTerms.map((term) => <span key={term.id}>{term.name}</span>)}</span>{!data.identityTerms.length ? <span className="snapshot-empty">—</span> : null}{includeControls ? <button className="inline-add"><Plus size={13}/> 추가</button> : null}</SnapshotIdentityLine>
        </div>
      </section>
      <div className="profile-sections">{sections.map((section) => section.name === "암기법" ? <section className="profile-field mnemonic-field" key={section.id}><div className="profile-field-title"><h2>암기법</h2>{data.mnemonic?.label ? <small className="snapshot-mnemonic-label">{data.mnemonic.label}</small> : null}{includeControls ? <button className="field-remove"><X size={18}/></button> : null}</div>{data.mnemonic ? <StudyContentEditor items={data.mnemonic.items} blocks={data.mnemonic.blocks} mode="hierarchy3" mnemonic readOnly={!includeControls} imageSource={imageSource} onChange={noop}/> : <div className="snapshot-empty">저장된 암기법이 없습니다.</div>}</section> : <section className="profile-field" key={section.id}><div className="profile-field-title"><h2>{section.name}</h2>{includeControls ? <button className="field-remove"><X size={18}/></button> : null}</div><StudyContentEditor items={section.items} blocks={section.blocks} mode={section.inputMode} taxonomy={section.name === "성분" ? data.taxonomy : undefined} readOnly={!includeControls} imageSource={imageSource} onChange={noop}/>{includeControls && section.name === "성분" ? <div className="field-add-actions"><button className="add-line"><Plus size={13}/> 새 항목 추가</button></div> : null}</section>)}</div>
      {includeControls ? <div className="add-field-row"><button><Plus size={14}/> Field 수정</button></div> : null}
    </div>
  </div>;
});

function SnapshotIdentityLine({ label, visible, children }: { label: string; visible: boolean; children: React.ReactNode }) {
  if (!visible) return null;
  return <div className="identity-line indicator-line"><strong>{label}</strong><span className="identity-colon">:</span><div className="snapshot-identity-value">{children}</div></div>;
}

function SnapshotRelationships({ items }: { items: RelatedDrug[] }) {
  if (!items.length) return <span className="snapshot-empty">—</span>;
  return <span className="snapshot-relationships">{items.map((item, index) => <span key={item.id}><b>{circledNumber(index + 1)}</b> ({formatDrugIndex(item.catalogIndex, item.referenceIndex, item.archive)}, {item.name})</span>)}</span>;
}

function sectionHasContent(section: SnapshotSection) {
  if (section.name === "암기법") return true;
  return (section.blocks?.some(blockHasContent) ?? false) || section.items.some(itemHasContent);
}
function blockHasContent(block: StudyBlock) { return block.type === "image" || block.type === "text" ? block.type === "image" || Boolean(block.content.text.trim() || block.content.html?.trim()) : block.items.some(itemHasContent); }
function itemHasContent(item: StudyItem): boolean { return Boolean(item.text.trim() || item.html?.trim() || item.children?.some(itemHasContent)); }
function collectMediaIds(data: DataCardSnapshotData) {
  const ids = new Set<string>();
  const visit = (blocks?: StudyBlock[]) => blocks?.forEach((block) => { if (block.type === "image") ids.add(block.mediaAssetId); });
  data.sections.forEach((section) => visit(section.blocks)); visit(data.mnemonic?.blocks);
  return [...ids];
}
async function preloadPrivateMedia(ids: string[]) {
  const entries = await Promise.all(ids.map(async (id) => {
    const response = await fetch(`/api/media/${id}/content`, { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) throw new Error(`이미지 ${id}을(를) 불러오지 못했습니다 (${response.status}). 로그인 상태와 미디어 저장소를 확인한 뒤 다시 시도하세요.`);
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) throw new Error(`이미지 ${id}의 응답 형식이 올바르지 않습니다.`);
    return [id, await blobDataUrl(blob)] as const;
  }));
  return Object.fromEntries(entries);
}
function blobDataUrl(blob: Blob) { return new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error("이미지 데이터를 읽지 못했습니다.")); reader.readAsDataURL(blob); }); }
async function waitForImages(root: HTMLElement) {
  await Promise.all([...root.querySelectorAll("img")].map(async (image) => {
    try {
      await image.decode();
    } catch {
      throw new Error(`이미지 “${image.alt || "학습 자료"}”을(를) 렌더링하지 못했습니다. 미디어를 확인한 뒤 다시 시도하세요.`);
    }
  }));
}
function expandTextareas(root: HTMLElement) { root.querySelectorAll("textarea").forEach((textarea) => { textarea.style.height = "auto"; textarea.style.height = `${textarea.scrollHeight}px`; textarea.style.overflow = "hidden"; textarea.style.resize = "none"; }); }
function canvasBlob(canvas: HTMLCanvasElement) { return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG 인코딩에 실패했습니다. Pixel ratio를 낮춰 다시 시도하세요.")), "image/png")); }
async function pdfBlob(canvas: HTMLCanvasElement, pixelRatio: number) {
  const { jsPDF } = await import("jspdf");
  const widthPt = canvas.width / pixelRatio * .75; const heightPt = canvas.height / pixelRatio * .75;
  const userUnit = Math.max(1, widthPt / 14_400, heightPt / 14_400);
  const pageWidth = widthPt / userUnit; const pageHeight = heightPt / userUnit;
  const pdf = new jsPDF({ orientation: pageWidth > pageHeight ? "landscape" : "portrait", unit: "pt", format: [pageWidth, pageHeight], compress: true, userUnit });
  pdf.addImage(canvas, "PNG", 0, 0, pageWidth, pageHeight, undefined, "FAST");
  return pdf.output("blob");
}
function downloadBlob(blob: Blob, filename: string) { const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.style.display = "none"; document.body.appendChild(anchor); anchor.click(); window.setTimeout(() => { URL.revokeObjectURL(url); anchor.remove(); }, 1_000); }
function nextPaint(count = 1): Promise<void> { return new Promise((resolve) => requestAnimationFrame(() => count > 1 ? void nextPaint(count - 1).then(resolve) : resolve())); }
function importanceClass(value: ImportanceLevel) { return { 중요: "important", 중간: "medium", 비중요: "low" }[value]; }
function circledNumber(index: number) { const chars = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"; return chars[index - 1] ?? `${index}.`; }
