import type { BlendGpuItem } from './state.ts'
import { limitOf } from '../materials/closures/closureLimit.ts'
import type { GeometryBlock, MaterialLayers } from '../geometry/rows/page/pageRowMaterial.ts'
import { rowFeatures } from '../geometry/rows/surfaceRow.ts'
import { materialWord, type MaterialTable } from '../materials/table/materialTable.ts'
import { hasPhysicalLobes } from '../materials/surface/physicalLobes.ts'
import { channelsOf } from '../materials/table/materialRecord.ts'
import { altSetOf } from '../materials/graph/uses.ts'
import { isProgram, programOf } from '../materials/graph/surfaceProgram.ts'
import { SURFACE_MAP_FIELDS } from '../visibility/materialType.ts'
import { RESPONSIVE_BITS, RESPONSIVE_MASK, RESPONSIVE_SHIFT } from '../visibility/types.ts'
import type { SessionDeformation } from '../modules/deformation/engine.ts'
import { fieldLayout } from '../gpu/core/fieldLayout.ts'
import { wgslBlock } from '../../../math/src/wgsl/decl.ts'
import { placementCell, rowDrawnAs } from '../geometry/partition/rowCells.ts'
import { drawnAsHlod, HLOD_INDEX } from '../diagnostic/see/colors.ts'
import { objectOffsetRow, writeOffsetWords } from '../geometry/rows/page/offsetRow.ts'
import {
  PLACEMENT_HOLDOUT,
  placementStoredChannelsOf,
} from '../geometry/dag/info/placementInfoLayout.ts'
import { readItemBox } from './worlds.ts'
import { translucencyPassCode } from './translucencyPasses.ts'
import { marksResponsive } from './responsive.ts'
import { maskClipValue } from '../materials/graph/maskProgram.ts'
import type { Geometry } from '../../../sdk-core/src/world/geometry/geometry.ts'
import { rowCopyCentre, rowFadeGroup, rowRandom } from '../placement/rows/rows.ts'

/**
 * Record of a transparent item: what a blend draw reads about IT, and nothing that depends on the
 * frame — its world, its first float vertex, its flags, its deformation word, and its surface's
 * record in the material table (`material`, `../materials/table/materialTable.ts`), which holds every
 * value of its surface: a material's edit writes that one record, and no item.
 *
 * These words move only if the scene moves — a matrix shifted, a surface's flags rewritten. A
 * camera that turns changes none of them. That is why they live in a storage buffer indexed by item
 * rank instead of a dynamically offset uniform: nothing left to write per frame, and no bind group
 * per draw.
 *
 * Its fields in one table, in order: the WGSL struct (`BLEND_ITEM_WGSL`), its size
 * (`BLEND_ITEM_WORDS`) and each field's word (`ITEM`), which the writer reads, are all made of it.
 */
const BLEND_ITEM_FIELDS = [
  ['world', 'mat4x4f'],
  ['vertexBase', 'u32'],
  ['flags', 'u32'],
  ['deform', 'u32'],
  ['material', 'u32'],
  // What the offset of its surface reads of its object (`../geometry/rows/page/offsetRow.ts`): the
  // words a page row carries (`PageInfo.wpo` and the three beside it).
  ['wpo', 'u32'],
  ['wpoDisableSq', 'f32'],
  ['wpoMost', 'f32'],
  // The rank of its root's placement in the cut's worlds and in the poses the last drawn frame drew
  // (`../geometry/dag/previousPoses.ts`), in the word the record left free before its centre; none
  // (`NO_PLACEMENT`) where no root of the cut places it: the layers' motion takes its step there
  // (`layerMotionWgsl.ts`).
  ['placement', 'u32'],
  ['wpoCentre', 'vec3f'],
  // The clip value of its surface's opacity mask: a layer under it marks its pixels responsive
  // (`blendResponsive`).
  ['opacityClip', 'f32'],
] as const
const LAYOUT = fieldLayout('BlendItem', BLEND_ITEM_FIELDS)
/** @internal What the copies' record holds past the plain one's fields: the copy's random number and
 *  its fade group's word (`COPY_LAYOUT`). Read by name by `copyLane.fixture.ts`. */
export const BLEND_COPY_FIELDS = [
  ['random', 'f32'],
  ['fade', 'u32'],
] as const

/** The record of the programs whose graphs read what a copy of a model's instances carries
 *  (`copyLane.ts`): the same fields at the same words, then the copy's random number and its fade
 *  group's word at the view's scale (`copyFades.ts`) past their end — none for any other item. No
 *  word is free for them: the record grows to 32 words, for the programs of a session one of whose
 *  graphs reads them alone (`blendItemWords`). */
const COPY_LAYOUT = fieldLayout('BlendItem', [...BLEND_ITEM_FIELDS, ...BLEND_COPY_FIELDS] as const)

/** Each field's first word in the record: constants, read by the writer as literal offsets were —
 *  the same in both records, the copy's own in the copies' record alone. */
const ITEM = COPY_LAYOUT.at
/** The words of a record (`BLEND_ITEM_FIELDS`). */
export const BLEND_ITEM_WORDS = LAYOUT.words
/** The words of a record the programs read: the copies' record (`COPY_LAYOUT`) where a graph of
 *  theirs reads what a copy carries (`copies`), else the plain record (`BLEND_ITEM_FIELDS`). */
export const blendItemWords = (copies: boolean | undefined) =>
  copies ? COPY_LAYOUT.words : LAYOUT.words
/** The flags' word in a record. */
export const ITEM_FLAGS_WORD = ITEM.flags
/** The material word's place in a record. */
export const ITEM_MATERIAL_WORD = ITEM.material
/** The deformation word's place in a record, none where the item is not deformed. */
export const ITEM_DEFORM_WORD = ITEM.deform
/** The placement word's place in a record (`NO_PLACEMENT`). */
export const ITEM_PLACEMENT_WORD = ITEM.placement
/** The offset word's place in a record, none where no offset moves its vertices. */
export const ITEM_WPO_WORD = ITEM.wpo
/** The placement word of an item no root of the cut places: its motion is none the poses can tell. */
export const NO_PLACEMENT = 0xffffffff

/** Atlas tables the record cites: each texture's slot, per atlas, and the atlases; the session's
 *  GPU deformation, whose record an item of a deformed placement names (#357) and which knows its
 *  root's rank by its world; the material table, whose record of its surface it names
 *  (`../materials/table/materialTable.ts`), and the float pool's blocks, which say whether a float
 *  geometry carries a second UV set. */
type BlendAtlasTables = MaterialLayers & {
  deformation?: Pick<SessionDeformation, 'wordOfWorld' | 'rankOfWorld'>
  materialTable: Pick<MaterialTable, 'surface'>
  geometryBlocks?: ReadonlyMap<Geometry['attributes'], GeometryBlock>
}

/** The flag bits an item's record keeps of a page row's flags of its surface and its geometry
 *  (`rowFeatures`), the bits above them — model, fog, sprite, line — being its record's to read; the
 *  vertex stage keeps the same below the view's (`vertexWgsl.ts`). */
export const ITEM_FLAG_BITS = 0xffff
/** Above them, read by the vertex stage alone, the bits of its surface's responsiveness code
 *  (`RESPONSIVE_SHIFT` of the row's flags): the stage hands them to the fragments
 *  (`TRI_RESPONSIVE_SHIFT`), never into the flags it ORs the view's with. */
export const ITEM_RESPONSIVE_SHIFT = Math.log2(ITEM_FLAG_BITS + 1)
/** Above them, read by the vertex stage alone, one bit: the item's object is held out of the image's alpha
 *  (`Object3D.holdout`), which its layers' holdout reads (`TRI_HOLDOUT_SHIFT`). */
export const ITEM_HOLDOUT = 1 << (ITEM_RESPONSIVE_SHIFT + RESPONSIVE_BITS)
/** Above it, read by the vertex stage alone, the item's object's light groups, three bits, stored
 *  (`storedChannelsOf`, `Object3D.lightGroups`), which its layers' lights are chosen by
 *  (`TRI_LIGHT_GROUPS_SHIFT`). */
export const ITEM_CHANNELS_SHIFT = ITEM_RESPONSIVE_SHIFT + RESPONSIVE_BITS + 1
/** Above them, read by the vertex stage alone, from bit 28: the HLOD index its placement draws as
 *  (`drawnAsHlod`, `none` itself) — its cell's HLOD 0 actor (`RowCell.proxy`), an instanced actor
 *  for a row of it (`RowCell.actor`) —, which the HLOD view colours (`diagnosticDrawnAs`), as a
 *  page row's word says (`pageDiagnosticWord`). Written with the record, and again with the poses
 *  (`sceneRefresh.ts`). */
export const ITEM_HLOD = { shift: 28, mask: 0xf } as const

/** The item's `ITEM_HLOD` bits, as its row's cell says now. */
export const itemHlodBits = ({ placement }: Pick<BlendGpuItem, 'placement'>) => {
  const drawnAs = rowDrawnAs(placementCell(placement))
  return (drawnAsHlod(HLOD_INDEX.none, drawnAs) << ITEM_HLOD.shift) >>> 0
}

/** Whether the floats `item` reads carry a second UV set where `vertUv1` finds it: the float
 *  pool's, for a geometry its pages carry unquantized. A quantized page says so in its own
 *  header. */
const floatSecondUv = (
  item: BlendGpuItem,
  blocks?: ReadonlyMap<Geometry['attributes'], GeometryBlock>,
) => !!blocks?.get(item.sourceGeometry.attributes)?.hasExtraUv

/** What an item's record says of the programs and targets it needs (`writeBlendItemRecord`): the
 *  lobed programs — its surface carries a lobe, or a map reading a UV set past the first —, and the
 *  responsive target — its surface's responsiveness code is not 0 (`blendResponsiveTargets`) —, the lit
 *  programs' test of the light groups — its object's are not the default's —, and from
 *  `passShift` its pass of the image (`translucencyPassCode`). */
export const ITEM_NEEDS = { lobed: 1, responsive: 2, channelled: 4, passShift: 3 } as const

/** Whether the graph a surface wears reads a texture set past the first. */
const readsExtraUv = (mat: BlendGpuItem['surface'], closures?: number) => {
  const program = programOf(mat, undefined, closures)
  return isProgram(program) && altSetOf(program.compiled.uses.sets) !== 0
}

/** The node an item's object is: where its draw source names one, else its placement's. */
export const itemNode = (item: BlendGpuItem) =>
  item.drawSource?.node ?? item.placement?.rows.sources?.[item.placement.index] ?? undefined

const itemBox = new Float64Array(6)
/** The centre and the surface's facts of the item being written, refilled by each: a scene's records
 *  allocate neither. */
const itemCentre: [number, number, number] = [0, 0, 0]
const itemFacts = { most: 0, always: false }

/** The row of an item's object: its node's switches (read once, `objectBits` of them with the offset words'), the centre
 *  of its local box and what its surface asks of the offset; the row's centre and facts are scratch, good until the next
 *  item's. */
function itemOffsetRow(item: BlendGpuItem) {
  const mat = item.surface,
    node = itemNode(item)
  itemCentre[0] = itemCentre[1] = itemCentre[2] = 0
  if (readItemBox(item, itemBox, 0))
    for (let a = 0; a < 3; a++) itemCentre[a] = (itemBox[a]! + itemBox[3 + a]!) / 2
  itemFacts.most = Math.max(mat.maxWorldPositionOffset ?? 0, 0)
  itemFacts.always = mat.alwaysEvaluateWorldPositionOffset === true
  return objectOffsetRow(node, itemCentre, itemFacts)
}

/** Whether the programs that draw a surface are the lobed ones: it carries a lobe, a map that reads a UV set past the first, or a graph that reads one. */
export const lobedSurface = (mat: BlendGpuItem['surface'], closures?: number) =>
  hasPhysicalLobes(mat) || channelsOf(mat, SURFACE_MAP_FIELDS) !== 0 || readsExtraUv(mat, closures)

/** Writes an item's record at its rank, `words` a record (`blendItemWords`). `floats` and `ints` are
 *  two views of the same buffer. Returns what it needs (`ITEM_NEEDS` bits). */
export function writeBlendItemRecord(
  floats: Float32Array,
  ints: Uint32Array,
  index: number,
  item: BlendGpuItem,
  tables: BlendAtlasTables,
  words = BLEND_ITEM_WORDS,
) {
  const base = index * words,
    // Read as its owner wrote it last: a surface rewritten in place is read here (#335).
    mat = item.surface,
    // The lobed programs carry a UV set past the first (`vertexWgsl.ts`): a lobe's maps, every
    // map that reads one (glTF's `texCoord`) and a graph that reads one are read there.
    lobed = lobedSurface(mat, limitOf(tables))
  floats.set(item.matrix.elements, base + ITEM.world)
  // Where the instance reads what it draws, it takes it from the expanded list; the record
  // carries only what belongs to the item — its first vertex, flags.
  ints[base + ITEM.vertexBase] = item.vertexBase ?? 0
  // What the table holds of its surface, written first where it moved: its record and summary.
  const seen = tables.materialTable.surface(mat, tables)
  const { flags } = rowFeatures(seen.row, item.geometry, tables.textures)
  // The code its layers write into the responsive target (`marksResponsive`).
  const responsiveCode = marksResponsive(mat) ? (flags >>> RESPONSIVE_SHIFT) & RESPONSIVE_MASK : 0
  const offset = itemOffsetRow(item)
  const channels = placementStoredChannelsOf(offset.bits)
  ints[base + ITEM.flags] =
    item.flags |
    (flags & ITEM_FLAG_BITS) |
    (responsiveCode << ITEM_RESPONSIVE_SHIFT) |
    (offset.bits & PLACEMENT_HOLDOUT ? ITEM_HOLDOUT : 0) |
    (channels << ITEM_CHANNELS_SHIFT) |
    itemHlodBits(item)
  // The deformation record of its placement (`PageInfo.deform`), in the float pool that holds it.
  ints[base + ITEM.deform] = tables.deformation?.wordOfWorld(item.matrix) ?? 0
  // Its root's placement, at which the poses now and as the last drawn frame drew them are read.
  ints[base + ITEM.placement] =
    tables.deformation?.rankOfWorld(item.matrix, NO_PLACEMENT) ?? NO_PLACEMENT
  // Its surface's record (`../materials/table/materialTable.ts`), the opaque rows' table.
  ints[base + ITEM.material] = materialWord(seen.rank, floatSecondUv(item, tables.geometryBlocks))
  writeOffsetWords(ints, floats, ITEM, base, seen.row, offset)
  for (let a = 0; a < 3; a++) floats[base + ITEM.wpoCentre + a] = offset.centre[a]!
  const pass = translucencyPassCode(mat.translucencyPass)
  floats[base + ITEM.opacityClip] = maskClipValue(mat)
  return (
    (lobed ? ITEM_NEEDS.lobed : 0) |
    (responsiveCode ? ITEM_NEEDS.responsive : 0) |
    (channels ? ITEM_NEEDS.channelled : 0) |
    (pass << ITEM_NEEDS.passShift)
  )
}

/** Scratch: a copy's centre. */
const centre = new Float32Array(3)

/** Writes what a copy of a model's instances gives an item's graph into its copies' record
 *  (`COPY_LAYOUT`) at `base`: its random number, its fade group's word in `fades`, the copies' table
 *  at the view's scale, and for a copy that fades the centre of the whole copy its fade is measured
 *  to (`PlacementRows.instanceData`) — its object's own again once its fade went, as its whole record
 *  and the opaque one write it (`placementInfo.ts`); none for an item of no copy. Returns whether a
 *  word moved. */
export function writeItemCopy(
  floats: Float32Array,
  ints: Uint32Array,
  base: number,
  item: BlendGpuItem,
  fades: Uint32Array,
) {
  const { placement } = item,
    random = Math.fround(rowRandom(placement)),
    fade = fades[rowFadeGroup(placement)] ?? 0,
    faded = ints[base + ITEM.fade] !== 0
  let moved = floats[base + ITEM.random] !== random || ints[base + ITEM.fade] !== fade
  floats[base + ITEM.random] = random
  ints[base + ITEM.fade] = fade
  if (fade) rowCopyCentre(placement, centre)
  else if (faded) centre.set(itemOffsetRow(item).centre)
  else return moved
  for (let a = 0; a < 3; a++) {
    moved ||= floats[base + ITEM.wpoCentre + a] !== centre[a]
    floats[base + ITEM.wpoCentre + a] = centre[a]!
  }
  return moved
}

/** Whether `item` is a copy of a model's instances: its row carries a random number or a fade group
 *  (`PlacementRows.instanceData`). */
export const itemIsCopy = ({ placement }: BlendGpuItem) =>
  rowRandom(placement) !== 0 || rowFadeGroup(placement) !== 0

/** WGSL declaration of the record, made of its table (`BLEND_ITEM_FIELDS`). */
export const BLEND_ITEM_WGSL = wgslBlock('BLEND_ITEM_WGSL', [], LAYOUT.wgsl)

/** WGSL declaration of the copies' record (`COPY_LAYOUT`), in place of `BLEND_ITEM_WGSL` in the
 *  programs whose graphs read what a copy carries. */
export const BLEND_COPY_ITEM_WGSL = wgslBlock('BLEND_COPY_ITEM_WGSL', [], COPY_LAYOUT.wgsl)
