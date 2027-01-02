export {
  analyzeFrame,
  compositeIndices,
  diffFrames,
  diffMask,
  type FrameAnalysis,
  type FrameDiff,
  unusedPaletteIndices,
} from "./analyze/analyze";
export { celToRgba, isCelEmpty } from "./compose/cel-pixels";
export { composeFaintFrames, type FaintFrame } from "./compose/faint-frames";
export {
  type FlattenOptions,
  flattenFrame,
  hasReferenceLayers,
  withoutReferenceLayers,
} from "./compose/flatten";
export { MotifError, type MotifErrorCode } from "./errors";
export {
  describeExportTarget,
  exportFrames,
  MAX_EXPORT_SCALE,
  validateExportTarget,
} from "./export/export-target";
export { type Clip, isInClip } from "./geometry/clip";
export { intersectRects, type Point, type Rect } from "./geometry/rect";
export { forcePatch } from "./history/force-patch";
export {
  type RevertOptions,
  type RevertResult,
  revertPatches,
} from "./history/revert";
export {
  type Actor,
  applyOps,
  type Task,
  type Transaction,
} from "./history/transaction";
export {
  adjustPaletteOps,
  adjustPixelOps,
  colorsInRegion,
  type PixelAdjustment,
} from "./ops/adjust-color-ops";
export { type ApplyOptions, applyOp } from "./ops/apply-op";
export { highestIndexInUse } from "./ops/apply-palette-op";
export { MAX_FRAMES, MAX_LAYERS } from "./ops/apply-structure-op";
export { colorModeOps, colorsLostToIndexed } from "./ops/color-mode-ops";
export {
  type MergeOp,
  mergeDownProblem,
  mergeLayerOps,
} from "./ops/merge-layers";
export type {
  CelSnapshot,
  Op,
  PaletteOp,
  PalettePatch,
  Patch,
  PixelGrid,
  PixelOp,
  PixelPatch,
  PixelWrite,
  StructureOp,
  StructurePatch,
} from "./ops/op";
export {
  fitImage,
  type ReferenceImage,
  referenceLayerOps,
} from "./ops/reference-image";
export { adjustColor, type ColorAdjustment } from "./palette/adjust-color";
export { normalizeHexColor, parseHexColor, type Rgba } from "./palette/color";
export {
  formatPaletteFile,
  PALETTE_FILE_EXTENSIONS,
  PALETTE_PRESETS,
  type PaletteFileFormat,
  type PalettePreset,
  paletteFormatOf,
  parsePaletteFile,
} from "./palette/palette-files";
export { rasterEllipse } from "./raster/ellipse";
export { floodFill } from "./raster/flood-fill";
export { rasterLine } from "./raster/line";
export {
  type OutlineOptions,
  type OutlinePlacement,
  outlinePoints,
} from "./raster/outline";
export { rasterRect } from "./raster/rect";
export {
  MAX_TRANSFORM_SCALE,
  type RotateScaleOptions,
  rotateScaleGrid,
  scale2x,
} from "./raster/rotate-scale";
export { base64ToBytes, bytesToBase64 } from "./serialize/base64";
export { base64ToPixels, pixelsToBase64 } from "./serialize/pixel-base64";
export {
  deserializeSprite,
  type SpriteJson,
  serializeSprite,
  serializeSpriteWith,
} from "./serialize/sprite-json";
export {
  linkedKeys,
  linkRoot,
  linkTarget,
  type RestorableCel,
  restoreCels,
} from "./sprite/cel-links";
export {
  blankLike,
  blankPixels,
  COLOR_MODES,
  type ColorMode,
  colorsInUse,
  convertPixels,
  isDirectColor,
  nearestPaletteIndex,
  type PixelData,
  packHex,
  packRgba,
  resolveModeColor,
  rgbaToHex,
  rgbaToPixels,
  toGray,
  unpackRgba,
} from "./sprite/color-mode";
export {
  ancestorsOf,
  isLayerShown,
  layerBlock,
  layerDepth,
  layerStep,
  validateLayerTree,
} from "./sprite/layer-tree";
export { markPixelsChanged, pixelVersion } from "./sprite/pixel-version";
export {
  anchorOffset,
  CANVAS_ANCHORS,
  type CanvasAnchor,
  resizePixels,
} from "./sprite/resize";
export {
  BLEND_MODES,
  type BlendMode,
  blankCelPixels,
  type Cel,
  type CelKey,
  type CelTarget,
  type CreateSpriteOptions,
  celKey,
  compositesSeparately,
  createPalette,
  createSprite,
  DEFAULT_FRAME_DURATION_MS,
  DEFAULT_PALETTE,
  type ExportTarget,
  type Frame,
  getCel,
  type Layer,
  MAX_PALETTE_SIZE,
  MAX_SPRITE_SIZE,
  type Palette,
  playOrder,
  type Slice,
  type Sprite,
  TAG_DIRECTIONS,
  type Tag,
  type TagDirection,
  TRANSPARENT,
  TRANSPARENT_COLOR,
  type UserData,
} from "./sprite/sprite";
export {
  copyTileset,
  deriveTilemap,
  emptyTile,
  MAX_TILE_SIZE,
  MAX_TILES,
  MAX_TILESETS,
  renderTilemap,
  syncTilemaps,
  TILE_FLIP_DIAGONAL,
  TILE_FLIP_X,
  TILE_FLIP_Y,
  TILE_ID_MASK,
  type TileFlips,
  type Tileset,
  tileCell,
  tileFlips,
  tileId,
  tilemapSize,
  tilePixelIndex,
  tilesetOfLayer,
  tilesInUse,
} from "./sprite/tilemap";
export {
  captureStructure,
  restoreStructure,
  type Structure,
  structuresEqual,
} from "./structure/structure";
export {
  COMPACT_ALPHABET,
  type TextGridMode,
  textGridModeFor,
} from "./text-grid/alphabet";
export { decodeRows } from "./text-grid/decode";
export {
  encodeRows,
  formatLegend,
  formatTextGrid,
  readRegion,
} from "./text-grid/encode";
export {
  formatSpriteGrid,
  gridForSprite,
  spriteColor,
} from "./text-grid/sprite-grid";
