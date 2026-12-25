export const SNAPSHOT_WIDTH = 1200;

// 16,384 is the most conservative current maximum dimension among the
// browsers we support. The area guard avoids allocation failures before the
// browser has a chance to return a useful error.
export const MAX_SNAPSHOT_DIMENSION = 16_384;
export const MAX_SNAPSHOT_AREA = 67_108_864;

export type SnapshotDimensions = {
  cssWidth: number;
  cssHeight: number;
  pixelRatio: number;
  width: number;
  height: number;
};

export function snapshotDimensions(cssWidth: number, cssHeight: number, pixelRatio: number): SnapshotDimensions {
  return {
    cssWidth,
    cssHeight,
    pixelRatio,
    width: Math.ceil(cssWidth * pixelRatio),
    height: Math.ceil(cssHeight * pixelRatio),
  };
}

export function snapshotSizeError(dimensions: SnapshotDimensions): string | undefined {
  if (dimensions.width > MAX_SNAPSHOT_DIMENSION || dimensions.height > MAX_SNAPSHOT_DIMENSION) {
    const safeRatio = Math.max(1, Math.floor(MAX_SNAPSHOT_DIMENSION / Math.max(dimensions.cssWidth, dimensions.cssHeight)));
    return `이 Data Card는 ${dimensions.width.toLocaleString()} × ${dimensions.height.toLocaleString()}px로 브라우저의 안전한 이미지 크기 제한(${MAX_SNAPSHOT_DIMENSION.toLocaleString()}px)을 초과합니다. Pixel ratio를 ${safeRatio}x 이하로 낮추거나 빈 필드를 제외한 뒤 다시 시도하세요.`;
  }
  if (dimensions.width * dimensions.height > MAX_SNAPSHOT_AREA) {
    return `이 Data Card는 ${(dimensions.width * dimensions.height / 1_000_000).toFixed(1)} megapixels로 브라우저 메모리 안전 한도를 초과합니다. Pixel ratio를 낮추거나 빈 필드를 제외한 뒤 다시 시도하세요.`;
  }
}

export function dataCardSnapshotFilename(drugName: string, extension: "png" | "pdf") {
  const safeName = drugName.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/\s+/g, " ").slice(0, 120) || "Untitled";
  return `HerbOverflow-${safeName}-DataCard.${extension}`;
}

