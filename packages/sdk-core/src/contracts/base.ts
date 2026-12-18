import manifest from '../../../../package.json' with { type: 'json' }

/** The version a manifest names: read in a call marked pure, so that a bundle that never reads
 *  the version drops the manifest with it (`tests/integration/sdk-bundle.test.ts`). */
const versionOf = (read: { version: string }) => read.version

/** The version of this engine's package, read in its manifest, the one place a release writes it;
 *  the build writes it into the emitted module instead (`scripts/build/stamp-version.ts`). */
export const SDK_VERSION: string = /* @__PURE__ */ versionOf(manifest)
/** Cache format this runtime reads. Format 5 added `scene-tables.json`, the node and material
 *  tables the prepared scene is checked against; format 7 carries `selectedNodes` as a count, not
 *  a list (#404); format 9 makes `clusters.json` the fixed-size root of a page tree (#762); format
 *  11 carries no second, self-contained scene beside the pages, nor its manifest field (#1483);
 *  format 13 names the manifest's sections of the mesh imprints and of the baked light volume, and
 *  the settings of the imprints, by their own names (`meshImprints`, `bakedLightVolume`,
 *  `maxMeshImprints`). Formats 11 and 12, which wrote the same sections under their earlier names,
 *  are still read (`PREVIOUS_FORMAT_VERSION`); the earlier ones are refused by their number rather
 *  than half-read. */
export const FORMAT_VERSION = 13
/** Outer cache format required for clustered BLEND (8 before the manifest was paged, 10 before
 *  format 11, 12 before format 13); source manifests keep their own format. */
export const CLUSTERED_BLEND_FORMAT_VERSION = 14
/** The cache format before the sections of the mesh imprints and of the baked light volume were
 *  renamed, still read: its sections are looked up under their earlier names (`RENAMED_SIDECARS`). */
export const PREVIOUS_FORMAT_VERSION = 11
/** The clustered BLEND format before that rename, still read. */
export const PREVIOUS_CLUSTERED_BLEND_FORMAT_VERSION = 12
/**
 * Cache identity for per-cluster DAG errors: the group error, the simplifier's own over
 * positions, normals and texture coordinates, never below the children's; v1 to v3 caches are
 * refused.
 */
export const DAG_ERROR_MODEL = 'dag-group-qem-v4'
/** The scope a model is compiled at when none is named: streamed in pages. */
export const DEFAULT_SCOPE: AssetScope = 'slice'
/** How a model may be compiled: `'slice'` streams it in pages, `'full'` keeps it whole. */
export const ASSET_SCOPES = ['slice', 'full'] as const
/** How a model is compiled, one of `ASSET_SCOPES`. */
export type AssetScope = (typeof ASSET_SCOPES)[number]
/** How far a compilation has got, step by step. */
export interface PreparationProgress {
  /** The step it is in. */
  phase: string
  /** Work done. */
  completed: number
  /** Work in all. */
  total: number
  /** Words for a person to read. */
  message: string
}
/** Where the camera stands and looks, with its optics, as the engine holds it. */
export interface CameraPose {
  /** Where the eye stands. */
  position: [number, number, number]
  /** The point it looks at. */
  target: [number, number, number]
  /** Field of view, in degrees. */
  fov: number
  /** Nearest distance drawn. */
  near: number
  /** Farthest distance drawn. */
  far: number
}
/** One settled image of a view, as pixels, for comparing two renders. */
export interface StablePreview {
  /** The scope the model was read at. */
  scope: AssetScope
  /** Which row comes first. */
  origin: 'bottom-left' | 'top-left'
  /** The pixels, four bytes each. */
  rgba: Uint8Array
  /** Width in pixels. */
  width: number
  /** Height in pixels. */
  height: number
  /** The engine that drew it: `'webgpu-page-raster'` (`WEBGPU_ENGINE_ID`). */
  backend: string
}
