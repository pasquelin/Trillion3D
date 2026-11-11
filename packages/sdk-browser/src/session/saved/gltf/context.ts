import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Skeleton } from '../../../../../sdk-core/src/world/animation/skeleton.ts'
import type { skinStreams } from '../../../../../sdk-core/src/world/geometry/skin.ts'
import type { Clip } from '../../../../../sdk-core/src/world/animation/clip.ts'
import type { GltfNode, GltfWriter } from './document.ts'

/** A clip and the node whose mixer plays it (`GltfExportOptions.animations`): its tracks bind under
 *  `root` as that mixer binds them, by the same resolver (`Mixer`'s). */
export interface GltfBoundClip {
  /** The clip written. */
  clip: Clip
  /** The root of the mixer that plays it: what its tracks' node names are found under, and what a
   *  track of no node name moves. */
  root: Object3D
}

/**
 * Why an export left something out, or wrote it otherwise than the engine draws it:
 * - `loaded-model`: a compiled model's content, which lives in GPU pages and has no vertices on
 *   the CPU; its node is written, empty, with its manifest address (`extras.manifestUrl`), and what
 *   the page placed under it is written as any child;
 * - `sprite`: a sprite, which glTF cannot draw; its node is written without it;
 * - `empty-geometry`: a mesh whose geometry has no position or no triangle to draw;
 * - `missing-vertices`: a geometry whose index names a vertex it does not hold: the points,
 *   segments or triangles naming one are left out, as the engine draws it, the others written;
 * - `morph-targets`: a geometry's morphed list not written whole (`field` names it): one the
 *   engine does not morph (a UV set, the colours, the tangents, a skin, a list of the page's own:
 *   it draws the positions' targets and their normals alone), one whose rest list is not written,
 *   one with a target of another vertex count or width than its rest list, normals without the
 *   positions' targets or past them; the positions' targets and their normals are written;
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
 * - `metal-rough-split`: a metalness map and a roughness map glTF cannot pack in one picture —
 *   of other sizes, UV sets, placements or samplers —: the roughness map is written alone, the
 *   metalness its factor's;
 * - `normal-scale`: a normal map bent by two strengths of different sizes (`field`: `normalScale`,
 *   `clearcoatNormalScale`), which glTF holds as one: the first is written;
 * - `texture-transform`: a texture turned and stretched unevenly (`rotation` with `repeat.x` ≠
 *   `repeat.y`) that turns first (not `repeatFirst`): glTF turns it after stretching it
 *   (`KHR_texture_transform`); written with its numbers, which every reader stretches first;
 * - `uv-set`: a map reading a UV set (`channel`) the geometry wearing it does not hold (`field`
 *   names it): glTF names no set a primitive lacks, the slot is left empty;
 * - `texture-image`: a picture that cannot be read here — a video, a cube, compressed or floating
 *   point texels, or a page without `OffscreenCanvas` — its slot is left empty;
 * - `animation-track`: a track of a clip (`GltfExportOptions.animations`) glTF has no channel for
 *   (`field` names it): a field other than `position`, `quaternion`, `scale` and
 *   `morphTargetInfluences` of the node its mixer binds it to, a node the export does not write, a
 *   key of another width than the path's (weights: the mesh's written targets, one at least), no
 *   key, a cubic spline of fewer than two, key times not strictly increasing from 0 s or more, a
 *   second track on a node's path already moved; the clip's other tracks are written;
 * - `animation-keys`: a track with keys past its clip's `duration`, which the engine never plays:
 *   cut there, the value it plays at the end a key (`field` names it);
 * - `animation-event`: an event the compiler would leave out (`field`: `events[i]`) — no name, a
 *   time that is not a number of 0 s or more, a duration that is not one —: not written;
 * - `animation-empty`: a clip with no channel and no node to keep its length on (an export of no
 *   node): it is left out, its events with it;
 * - `matrix-shear`: a node a clip moves, posed by a matrix (`matrixAutoUpdate` false) that shears —
 *   a pose no position, rotation and scale hold —: written by the parts read from it, as glTF
 *   animates the parts alone, the shear lost (a mirror is a negative scale, and kept).
 */
export type GltfSkipReason =
  | 'loaded-model'
  | 'sprite'
  | 'empty-geometry'
  | 'missing-vertices'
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
  | 'normal-scale'
  | 'texture-transform'
  | 'uv-set'
  | 'texture-image'
  | 'animation-track'
  | 'animation-keys'
  | 'animation-event'
  | 'animation-empty'
  | 'matrix-shear'

/** One thing an export left out or wrote approximately (`GltfSkipReason`). */
export interface GltfSkipped {
  /** The node, geometry, material, texture or clip concerned. */
  item: Object3D | Geometry | Material | Texture | Clip
  /** Why. */
  reason: GltfSkipReason
  /** The field it concerns, when one does: a material's map, a geometry's morphed list, a clip's
   *  track. */
  field?: string
}

/** A geometry's morph targets as written: each target's accessors by semantic, and the targets'
 *  names when one has a name. */
export interface GltfMorphs {
  targets: Record<string, number>[]
  names?: string[]
}

/** What a material's glTF entry depends on beyond the material: the primitive wearing it. */
export interface Wearer {
  /** The engine's UV set (`Texture.channel`) each glTF set of the primitive is: `sets[n]` is
   *  written as `TEXCOORD_n`. */
  readonly sets: readonly number[]
  /** Whether the primitive carries `TANGENT`: a reader bends its normal maps in that frame, else
   *  in the one it rebuilds from the triangle. */
  readonly tangents: boolean
}

/** A geometry's skin as the meshes its bones bend write it: the skin its lists make (`pairedSkin`)
 *  and, once written (`skinAccessors`), its sets, `JOINTS_n` and `WEIGHTS_n`. */
export type HeldSkin = {
  readonly skin: ReturnType<typeof skinStreams>
  sets?: Record<string, number>
}

/** What one export holds while it walks: the writer, what each item became, what it skipped. */
export interface ExportContext {
  readonly writer: GltfWriter
  readonly skipped: GltfSkipped[]
  /** The nodes the export writes, known before the walk: a skin is kept only if its bones are. */
  readonly exported: ReadonlySet<Object3D>
  /** The children the export writes of each node, the same at each read (`exportedChildren`). */
  readonly children: (o: Object3D) => readonly Object3D[]
  /** The rank each object's node was written at. */
  readonly nodes: Map<Object3D, number>
  /** The nodes a clip's channel moves, known before the walk (`animationTargets.ts`): each is
   *  written by its parts, as glTF animates no matrix. */
  readonly animated: Set<Object3D>
  /** Each material's ranks, by the entry written for its wearers (`Wearer`): one glTF material
   *  per entry they make of it. */
  readonly materials: Map<Material, Map<string, number>>
  /** Each texture's rank by the picture it is written with (`Picture.key`), `null` where that
   *  cannot be read. */
  readonly textures: Map<string, number | null>
  /** Each picture's image rank by its key (`Picture.key`), `null` where it cannot be read. */
  readonly images: Map<string, number | null>
  readonly samplers: Map<string, number>
  readonly meshes: Map<string, number>
  /** Each geometry's attribute accessors by glTF semantic, written once however many wear it. */
  readonly attributes: Map<Geometry, Record<string, number>>
  /** Each geometry's written UV sets (`Wearer.sets`). */
  readonly uvSets: Map<Geometry, readonly number[]>
  /** Each geometry's skin (`HeldSkin`), its lists paired once however many bent meshes wear it,
   *  `null` where they do not pair. */
  readonly geometrySkins: Map<Geometry, HeldSkin | null>
  /** Each geometry's morph targets, written once however many wear it. */
  readonly morphs: Map<Geometry, GltfMorphs>
  readonly ranks: Map<object, number>
  /** What `skipped` holds already, by item rank, reason and field. */
  readonly told: Set<string>
  /** The skins to resolve once every bone has its node. */
  readonly skins: [GltfNode, Skeleton][]
}

/** A fresh context over `writer` for the nodes `exported`, each one's `children`. */
export const exportContext = (
  writer: GltfWriter,
  exported: ReadonlySet<Object3D>,
  children: ExportContext['children'],
) =>
  ({
    writer,
    skipped: [],
    exported,
    children,
    nodes: new Map(),
    animated: new Set(),
    materials: new Map(),
    textures: new Map(),
    images: new Map(),
    samplers: new Map(),
    meshes: new Map(),
    attributes: new Map(),
    uvSets: new Map(),
    geometrySkins: new Map(),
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
