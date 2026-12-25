import assert from "node:assert/strict";
import test from "node:test";
import { dataCardSnapshotFilename, snapshotDimensions, snapshotSizeError } from "./data-card-snapshot";

test("snapshot dimensions include the selected pixel ratio", () => {
  assert.deepEqual(snapshotDimensions(1200, 4000, 3), { cssWidth: 1200, cssHeight: 4000, pixelRatio: 3, width: 3600, height: 12000 });
});

test("oversized snapshots fail with an actionable error instead of cropping", () => {
  assert.match(snapshotSizeError(snapshotDimensions(1200, 6000, 3)) ?? "", /Pixel ratio/);
});

test("snapshot filenames are portable", () => {
  assert.equal(dataCardSnapshotFilename("감초 / Glycyrrhiza: test", "png"), "HerbOverflow-감초 - Glycyrrhiza- test-DataCard.png");
});
