"use client";
/* eslint-disable @next/next/no-img-element -- study images must preserve source fidelity and use a private media route */

import { ImagePlus, Trash2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { HierarchyEditor, RichStudyInput, type TaxonomyData } from "@/components/hierarchy-editor";
import { useLatexShortcuts } from "@/components/use-latex-shortcuts";
import type { FieldInputMode, StudyBlock, StudyItem } from "@/lib/db/schema";
import { applyLatexShortcuts } from "@/lib/latex-shortcuts";
import { conceptTargetAttributes, type ConceptTarget, useConceptEngine } from "@/components/concept-engine";
import { normalizeStudyBlocks, visibleStudyBlocks } from "@/lib/study-blocks";

type ChangeValue = { items: StudyItem[]; blocks: StudyBlock[] };

type StudyConcept = { ownerType: "drug" | "collection"; ownerId: string; sectionId?: string; blockId?: string };
export function StudyContentEditor({ items, blocks, mode, onChange, taxonomy, concept, readOnly = false, mnemonic = false, imageSource }: { items: StudyItem[]; blocks?: StudyBlock[]; mode: FieldInputMode; onChange: (value: ChangeValue) => void; taxonomy?: TaxonomyData; concept?: StudyConcept; readOnly?: boolean; mnemonic?: boolean; imageSource?: (mediaAssetId: string) => string }) {
  const latexShortcuts = useLatexShortcuts();
  const legacyId = useId(); const fileInput = useRef<HTMLInputElement>(null); const editorRoot = useRef<HTMLDivElement>(null);
  const [uploading, setUploading] = useState(false); const [dragging, setDragging] = useState(false); const [error, setError] = useState<string>();
  const fallback: StudyBlock = { id: `legacy-${legacyId}`, type: "items", items };
  const source = blocks?.length ? blocks : [fallback];
  const rendered = mnemonic ? mnemonicEditorBlocks(source, items, legacyId) : visibleStudyBlocks(source, fallback);
  function commit(next: StudyBlock[]) { const normalized = normalizeStudyBlocks(next); onChange({ blocks: normalized, items: normalized.flatMap((block) => block.type === "items" ? block.items : []) }); }
  function updateText(id: string, nextItems: StudyItem[]) { commit(rendered.map((block) => block.id === id && block.type === "items" ? { ...block, items: nextItems } : block)); }
  function updateRichText(id: string, content: { text: string; html?: string }) { commit(rendered.map((block) => block.id === id && block.type === "text" ? { ...block, content } : block)); }
  function updateImage(id: string, patch: Partial<Extract<StudyBlock, { type: "image" }>>) { commit(rendered.map((block) => block.id === id && block.type === "image" ? { ...block, ...patch } : block)); }

  function collectItemIds(source: StudyItem[]) {
    const ids = new Set<string>();

    const visit = (rows: StudyItem[]) => {
      for (const item of rows) {
        ids.add(item.id);

        if (item.children?.length) {
          visit(item.children);
        }
      }
    };

    visit(source);
    return ids;
  }

  async function upload(file?: File) {
    if (!file || !file.type.startsWith("image/")) return;

    setUploading(true);
    setError(undefined);

    try {
      const prepared = await prepareImage(file);
      const form = new FormData();

      form.append("file", prepared.file);
      form.append("width", String(prepared.width));
      form.append("height", String(prepared.height));

      const response = await fetch("/api/media", {
        method: "POST",
        body: form,
      });

      const asset = response.headers
        .get("content-type")
        ?.includes("application/json")
        ? await response.json()
        : null;

      if (!response.ok) {
        throw new Error(asset?.error ?? "이미지를 업로드하지 못했습니다.");
      }

      if (!asset?.id) {
        throw new Error("이미지 업로드 응답을 확인하지 못했습니다.");
      }

      commit([
        ...rendered,
        {
          id: crypto.randomUUID(),
          type: "image",
          mediaAssetId: asset.id,
          size: "medium",
          widthPercent: 50,
          xPercent: 0,
          align: "left",
        },
      ]);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "이미지를 업로드하지 못했습니다.",
      );
    } finally {
      setUploading(false);

      if (fileInput.current) {
        fileInput.current.value = "";
      }
    }
  }
  function moveImageToAnchor(
    imageId: string,
    anchorItemId: string,
    anchorSide: "before" | "after",
    clientX: number,
  ) {
    const image = rendered.find(
      (block): block is Extract<StudyBlock, { type: "image" }> =>
        block.type === "image" && block.id === imageId,
    );

    if (!image) return;

    const bounds = editorRoot.current?.getBoundingClientRect();
    if (!bounds) return;

    const width = image.widthPercent ?? ({
      small: 25,
      medium: 50,
      large: 75,
      full: 100,
    }[image.size]);

    const xPercent = Math.round(
      Math.max(
        0,
        Math.min(
          100 - width,
          (clientX - bounds.left) / bounds.width * 100 - width / 2,
        ),
      ) * 10,
    ) / 10;

    updateImage(imageId, {
      anchorItemId,
      anchorSide,
      xPercent,
      yPx: undefined,
      align: "left",
    });
  }

  function moveImageHorizontally(
    imageId: string,
    clientX: number,
  ) {
    const image = rendered.find(
      (block): block is Extract<StudyBlock, { type: "image" }> =>
        block.type === "image" && block.id === imageId,
    );

    if (!image) return;

    const bounds = editorRoot.current?.getBoundingClientRect();
    if (!bounds) return;

    const width = image.widthPercent ?? ({
      small: 25,
      medium: 50,
      large: 75,
      full: 100,
    }[image.size]);

    const xPercent = Math.round(
      Math.max(
        0,
        Math.min(
          100 - width,
          (clientX - bounds.left) / bounds.width * 100 - width / 2,
        ),
      ) * 10,
    ) / 10;

    updateImage(imageId, {
      xPercent,
      align: "left",
    });
  }

  let topLevelOffset = 0;

  return <div ref={editorRoot} className={`study-content-editor ${readOnly ? "read-only" : ""} ${dragging ? "dragging" : ""}`} tabIndex={readOnly ? undefined : 0} onPaste={readOnly ? undefined : (event) => { const file = [...event.clipboardData.items].find((item) => item.type.startsWith("image/"))?.getAsFile(); if (file) { event.preventDefault(); void upload(file); } }} onDragOver={readOnly ? undefined : (event) => { if (![...event.dataTransfer.types].includes("Files")) return; event.preventDefault(); setDragging(true); }} onDragLeave={readOnly ? undefined : (event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }} onDrop={readOnly ? undefined : (event) => { if (![...event.dataTransfer.types].includes("Files")) return; event.preventDefault(); setDragging(false); void upload([...event.dataTransfer.files].find((file) => file.type.startsWith("image/"))); }}>
    {rendered.map((block) => {
      if (block.type === "text") return <div className={`study-flow-block ${mnemonic ? "mnemonic-prose-block" : "study-text-block"}`} key={block.id}><RichStudyInput item={{ id: block.id, ...block.content }} shortcuts={latexShortcuts} multiline readOnly={readOnly} onChange={(patch) => updateRichText(block.id, { text: patch.text ?? block.content.text, ...(patch.html !== undefined ? { html: patch.html } : block.content.html !== undefined ? { html: block.content.html } : {}) })}/></div>;
      if (block.type === "image") {
        if (block.anchorItemId) return null;

        return <div className="study-flow-block study-image-flow-block" key={block.id}><ImageBlock readOnly={readOnly} imageSource={imageSource} conceptTarget={concept ? { ownerType: concept.ownerType, ownerId: concept.ownerId, targetType: "image", targetRef: { sectionId: concept.sectionId, blockId: concept.blockId ?? block.id, mediaAssetId: block.mediaAssetId } } : undefined} block={block} onResize={(widthPercent, xPercent) => updateImage(block.id, { widthPercent, xPercent })} onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("application/x-herb-image-block", block.id); }} onDragEnd={(clientX) => { moveImageHorizontally(block.id, clientX); }} onDelete={() => commit(rendered.filter((item) => item.id !== block.id))}/></div>;
      }

      const offset = topLevelOffset;
      topLevelOffset += block.items.length;

      const itemIds = collectItemIds(block.items);

      const renderAnchoredImages = (
        itemId: string,
        side: "before" | "after",
      ) => rendered
        .filter((candidate): candidate is Extract<StudyBlock, { type: "image" }> =>
          candidate.type === "image"
          && candidate.anchorItemId === itemId
          && (candidate.anchorSide ?? "after") === side
        )
        .map((image) => (
          <ImageBlock
            key={image.id}
            readOnly={readOnly}
            imageSource={imageSource}
            block={image}
            conceptTarget={concept ? { ownerType: concept.ownerType, ownerId: concept.ownerId, targetType: "image", targetRef: { sectionId: concept.sectionId, blockId: concept.blockId ?? image.id, mediaAssetId: image.mediaAssetId } } : undefined}
            onResize={(widthPercent, xPercent) =>
              updateImage(image.id, { widthPercent, xPercent })
            }
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData(
                "application/x-herb-image-block",
                image.id,
              );
            }}
            onDragEnd={(clientX) => {
              moveImageHorizontally(image.id, clientX);
            }}
            onDelete={() =>
              commit(rendered.filter((candidate) => candidate.id !== image.id))
            }
          />
        ));

      const itemMode = mnemonic ? "hierarchy3" : mode;
      return <div className={`study-flow-block study-items-block ${mnemonic ? "mnemonic-items-block" : ""}`} key={block.id}>{itemMode === "text" ? <TextEditor readOnly={readOnly} conceptTarget={concept ? { ownerType: concept.ownerType, ownerId: concept.ownerId, targetType: concept.ownerType === "drug" ? "study_item" : "collection_hierarchy_item", targetRef: { sectionId: concept.sectionId, blockId: concept.blockId ?? block.id, itemId: block.items[0]?.id } } : undefined} items={block.items} shortcuts={latexShortcuts} onChange={(next) => updateText(block.id, next)}/> : <HierarchyEditor readOnly={readOnly} concept={concept} items={block.items} mode={itemMode} shortcuts={latexShortcuts} onChange={(next) => updateText(block.id, next)} taxonomy={taxonomy} startIndex={offset} renderAnchoredImages={renderAnchoredImages} onImageDrop={(imageId, anchorItemId, anchorSide, clientX) => { if (!itemIds.has(anchorItemId)) return; moveImageToAnchor(imageId, anchorItemId, anchorSide, clientX); }}/>}</div>;
    })}

    {!readOnly ? <div className="image-insert-row"><button type="button" onClick={() => fileInput.current?.click()} disabled={uploading}><ImagePlus size={14}/>{uploading ? "업로드 중…" : "이미지"}</button><span>파일을 드래그하거나 붙여넣기 ⌘V</span><input ref={fileInput} type="file" accept="image/*" hidden onChange={(event) => void upload(event.target.files?.[0])}/></div> : null}

    {dragging ? <div className="image-drop-overlay"><ImagePlus size={22}/> 이미지를 놓아 삽입</div> : null}
    {error ? <p className="image-upload-error">{error}</p> : null}
  </div>;
}

function mnemonicEditorBlocks(source: StudyBlock[], legacyItems: StudyItem[], suffix: string): StudyBlock[] {
  const text = source.find((block): block is Extract<StudyBlock, { type: "text" }> => block.type === "text") ?? { id: `mnemonic-text-${suffix}`, type: "text" as const, content: { text: "" } };
  const itemBlocks = source.filter((block) => block.type === "items");
  const items = itemBlocks.length ? itemBlocks : [{ id: `mnemonic-items-${suffix}`, type: "items" as const, items: legacyItems }];
  return [text, ...source.filter((block) => block.type === "image"), ...items];
}

function TextEditor({ items, shortcuts, onChange, conceptTarget, readOnly }: { items: StudyItem[]; shortcuts: import("@/lib/latex-shortcuts").LatexShortcut[]; onChange: (items: StudyItem[]) => void; conceptTarget?: ConceptTarget; readOnly: boolean }) {
  const emptyId = useId(); const item = items[0] ?? { id: `empty-${emptyId}`, text: "" };
  const concepts = useConceptEngine();
  if (readOnly) return <div className="plain-field-editor snapshot-static-text">{item.text}</div>;
  return <textarea {...(conceptTarget ? conceptTargetAttributes(conceptTarget) : {})} className="plain-field-editor" value={item.text} readOnly={readOnly} onContextMenu={readOnly ? undefined : (event) => conceptTarget && concepts?.openMenu(event, conceptTarget)} onChange={readOnly ? undefined : (event) => { const value = applyLatexShortcuts(event.target.value, false, shortcuts); if (conceptTarget && concepts?.reconcileText(conceptTarget, item.text, value) === false) return; onChange([{ ...item, text: value }]); }} onBlur={readOnly ? undefined : (event) => onChange([{ ...item, text: applyLatexShortcuts(event.currentTarget.value, true, shortcuts) }])} placeholder="내용을 입력하세요"/>;
}

function ImageBlock({
  block,
  onResize,
  onDragStart,
  onDragEnd,
  onDelete,
  conceptTarget,
  readOnly,
  imageSource,
}: {
  block: Extract<StudyBlock, { type: "image" }>;
  onResize: (widthPercent: number, xPercent: number) => void;
  onDragStart: (event: React.DragEvent<HTMLElement>) => void;
  onDragEnd: (clientX: number) => void;
  onDelete: () => void;
  conceptTarget?: ConceptTarget;
  readOnly: boolean;
  imageSource?: (mediaAssetId: string) => string;
}) {
  const concepts = useConceptEngine();
  const initialWidth = block.widthPercent ?? ({
    small: 25,
    medium: 50,
    large: 75,
    full: 100,
  }[block.size]);

  const initialX = block.xPercent
    ?? (block.align === "center"
      ? (100 - initialWidth) / 2
      : block.align === "right"
        ? 100 - initialWidth
        : 0);

  const [preview, setPreview] = useState({
    width: initialWidth,
    x: initialX,
  });
  const lastDragClientX = useRef(0);
  function beginResize(
    event: React.PointerEvent<HTMLButtonElement>,
    side: "left" | "right",
  ) {
    event.preventDefault();
    event.stopPropagation();

    const figure = event.currentTarget.closest("figure");
    const containerWidth = figure?.parentElement?.clientWidth || 1;
    const startPointerX = event.clientX;
    const start = preview;

    const calculate = (clientX: number) => {
      const pointerDelta = (clientX - startPointerX) / containerWidth * 100;

      if (side === "left") {
        const rightEdge = start.x + start.width;
        const nextX = Math.max(
          0,
          Math.min(
            rightEdge - 15,
            start.x + pointerDelta,
          ),
        );

        return {
          width: rightEdge - nextX,
          x: nextX,
        };
      }

      const nextWidth = Math.max(
        15,
        Math.min(
          100 - start.x,
          start.width + pointerDelta,
        ),
      );

      return {
        width: nextWidth,
        x: start.x,
      };
    };

    const move = (pointer: PointerEvent) => {
      const value = calculate(pointer.clientX);

      setPreview({
        width: value.width,
        x: value.x,
      });
    };

    const end = (pointer: PointerEvent) => {
      const value = calculate(pointer.clientX);
      const width = Math.round(value.width * 10) / 10;
      const x = Math.round(value.x * 10) / 10;

      setPreview({
        width,
        x,
      });

      onResize(width, x);

      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end, { once: true });
  }

  return (
    <figure
      {...(conceptTarget ? conceptTargetAttributes(conceptTarget) : {})}
      draggable={!readOnly}
      className="study-image-block"
      style={{
        width: `${preview.width}%`,
        marginLeft: `${preview.x}%`,
      }}
      onDragStart={readOnly ? undefined : (event) => {
        lastDragClientX.current = event.clientX;
        onDragStart(event);
      }}
      onDrag={readOnly ? undefined : (event) => {
        if (event.clientX > 0) {
          lastDragClientX.current = event.clientX;
        }
      }}
      onDragEnd={readOnly ? undefined : (event) => {
        const clientX = event.clientX > 0
          ? event.clientX
          : lastDragClientX.current;

        if (clientX <= 0) return;

        const container = event.currentTarget.parentElement;
        if (!container) return;

        const bounds = container.getBoundingClientRect();
        const width = preview.width;

        const x = Math.round(
          Math.max(
            0,
            Math.min(
              100 - width,
              (clientX - bounds.left) / bounds.width * 100 - width / 2,
            ),
          ) * 10,
        ) / 10;

        setPreview((current) => ({
          ...current,
          x,
        }));

        onDragEnd(clientX);
      }}
      onContextMenu={(event) => conceptTarget && concepts?.openMenu(event, conceptTarget, undefined, block.mediaAssetId)}
    >
      <img
        src={imageSource?.(block.mediaAssetId) ?? `/api/media/${block.mediaAssetId}/content`}
        alt="학습 자료 이미지"
        draggable={false}
      />

      {!readOnly ? (["top-left", "top-right", "bottom-left", "bottom-right"] as const).map(
        (corner) => (
          <button
            type="button"
            className={`image-resize-handle ${corner}`}
            key={corner}
            draggable={false}
            onPointerDown={(event) =>
              beginResize(
                event,
                corner.endsWith("left") ? "left" : "right",
              )
            }
            aria-label="이미지 크기 조절"
          />
        ),
      ) : null}

      {!readOnly ? <div className="study-image-toolbar">
        <button
          type="button"
          draggable={false}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={() => { if (!conceptTarget) onDelete(); else void concepts?.breakTarget(conceptTarget).then((allowed) => { if (allowed) onDelete(); }); }}
          title="삭제"
        >
          <Trash2 size={14}/>
        </button>
      </div> : null}
    </figure>
  );
}

async function prepareImage(file: File) {
  const dimensions = await imageDimensions(file);
  if (file.size <= 8 * 1024 * 1024 && Math.max(dimensions.width, dimensions.height) <= 4096) return { file, ...dimensions };
  const scale = Math.min(1, 3000 / Math.max(dimensions.width, dimensions.height)); const width = Math.round(dimensions.width * scale); const height = Math.round(dimensions.height * scale);
  const bitmap = await createImageBitmap(file); const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height; canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height); bitmap.close();
  const mime = file.type === "image/png" ? "image/png" : "image/jpeg"; const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("이미지를 처리하지 못했습니다.")), mime, .92));
  return { file: new File([blob], file.name, { type: mime }), width, height };
}

function imageDimensions(file: File) { return new Promise<{ width: number; height: number }>((resolve, reject) => { const image = new Image(); const url = URL.createObjectURL(file); image.onload = () => { URL.revokeObjectURL(url); resolve({ width: image.naturalWidth, height: image.naturalHeight }); }; image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("이미지를 읽을 수 없습니다.")); }; image.src = url; }); }
