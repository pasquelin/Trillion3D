import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Skeleton } from '../../../../../sdk-core/src/world/animation/skeleton.ts'
import type { GltfNode, GltfWriter } from './document.ts'

/**
 * Why an export left something out, or wrote it otherwise than the engine draws it:
 * - `loaded-model`: a compiled model's content, which lives in GPU pages and has no vertices on
 *   the CPU; its node is written, empty, with its manifest address (`extras.manifestUrl`), and what
 *   the page placed under it is written as any child;
 * - `sprite`: a sprite, which glTF cannot draw; its node is written without it;
 * - `empty-geometry`: a mesh whose geometry has no position or no triangle to draw;
 * - `morph-targets`: a geometry's morphed list glTF cannot hold (`field` names it): one glTF does
 *   not morph (a skin, a list of the page's own), one whose rest list is not written, or one with
 *   a target of another vertex count or width than its rest list; the other lists' targets are
 *   written;
 * - `skin-outside`: a skinned mesh bent by a bone outside what is exported: written unbent;
 * - `light-kind`: an ambient, sky, probe or rectangle light, which `KHR_lights_punctual` has not;
 * - `material-kind`: a kind or a shading model glTF has not (Phong, normal, depth, matcap, toon…),
 *   written as the metal-rough surface closest to how the engine lights it;
 * - `material-domain`: a volume, light function or post-process material, which draws no surface;
 * - `material-graph`: a material graph, whose outputs glTF cannot carry: its parameters are
 *   written;
 * - `material-map`: a map glTF has no slot for (`field` names it: `alphaMap`, `matcap`…);
 * - `material-side`: a back-faced material, written double-sided;
 * - `material-blending`: a blending other than `normal` (additive…), written as an alpha blend;
 * - `metal-rough-split`: different metalness and roughness maps: glTF holds them in one image, the
 *   roughness map's is written;
 * - `texture-image`: a picture that cannot be read here — a video, a cube, compressed or floating
 *   point texels, or a page without `OffscreenCanvas` — its slot is left empty.
 */
export type GltfSkipReason =
  | 'loaded-model'
  | 'sprite'
  | 'empty-geometry'
  | 'morph-targets'
  | 'skin-outside'
  | 'light-kind'
  | 'material-kind'
  | 'material-domain'
  | 'material-graph'
  | 'material-map'
  | 'material-side'
  | 'material-blending'
  | 'metal-rough-split'
  | 'texture-image'

/** One thing an export left out or wrote approximately (`GltfSkipReason`). */
export interface GltfSkipped {
  /** The node, geometry, material or texture concerned. */
  item: Object3D | Geometry | Material | Texture
  /** Why. */
  reason: GltfSkipReason
  /** The field it concerns, when one does: a material's map, a geometry's morphed list. */
  field?: string
}

/** A geometry's morph targets as written: each target's accessors by semantic, and the targets'
 *  names when one has a name. */
export interface GltfMorphs {
  targets: Record<string, number>[]
  names?: string[]
}

/** What one export holds while it walks: the writer, what each item became, what it skipped. */
export interface ExportContext {
  readonly writer: GltfWriter
  readonly skipped: GltfSkipped[]
  /** The nodes the export writes, known before the walk: a skin is kept only if its bones are. */
  readonly exported: ReadonlySet<Object3D>
  /** The rank each object's node was written at. */
  readonly nodes: Map<Object3D, number>
  /** Each material's rank, `undefined` for one that draws no surface. */
  readonly materials: Map<Material, number | undefined>
  readonly textures: Map<Texture, number | null>
  /** Each picture's image rank, by whether it is written turned (`flipY`). */
  readonly images: Map<unknown, Map<boolean, number>>
  readonly samplers: Map<string, number>
  readonly meshes: Map<string, number>
  /** Each geometry's attribute accessors by glTF semantic, written once however many wear it. */
  readonly attributes: Map<Geometry, Record<string, number>>
  /** Each geometry's skin sets, `JOINTS_n` and `WEIGHTS_n`, written once a bent mesh wears it. */
  readonly skinSets: Map<Geometry, Record<string, number>>
  /** Each geometry's morph targets, written once however many wear it. */
  readonly morphs: Map<Geometry, GltfMorphs>
  readonly ranks: Map<object, number>
  /** What `skipped` holds already, by item rank, reason and field. */
  readonly told: Set<string>
  /** The skins to resolve once every bone has its node. */
  readonly skins: [GltfNode, Skeleton][]
}

/** A fresh context over `writer` for the nodes `exported`. */
export const exportContext = (writer: GltfWriter, exported: ReadonlySet<Object3D>) =>
  ({
    writer,
    skipped: [],
    exported,
    nodes: new Map(),
    materials: new Map(),
    textures: new Map(),
    images: new Map(),
    samplers: new Map(),
    meshes: new Map(),
    attributes: new Map(),
    skinSets: new Map(),
    morphs: new Map(),
    ranks: new Map(),
    told: new Set(),
    skins: [],
  }) satisfies ExportContext as ExportContext

/** Notes `item` left out or approximated for `reason`, once per item, reason and field. */
export function skip(
  context: ExportContext,
  item: GltfSkipped['item'],
  reason: GltfSkipReason,
  field?: string,
) {
  const key = `${rankOf(context, item)} ${reason} ${field ?? ''}`
  if (context.told.has(key)) return
  context.told.add(key)
  context.skipped.push({ item, reason, ...(field && { field }) })
}

/** A small number naming `item` within the export, for keys that combine several items. */
export function rankOf(context: ExportContext, item: object) {
  let rank = context.ranks.get(item)
  if (rank === undefined) context.ranks.set(item, (rank = context.ranks.size))
  return rank
}
