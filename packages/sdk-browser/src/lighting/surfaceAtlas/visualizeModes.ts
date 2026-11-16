/**
 * THE MODES OF THE SCENE VIEW (`visualizeMode`, 0 to 24): what the image shows of the surface a camera ray meets. The numbers are the setting's; the surface atlas's read
 * library (`sampleWgsl.ts`) takes the number of the mode a program draws (`scVisualMode`) and substitutes, for the final light of each imprint it reads, the layer the mode
 * names. No GPU here: the table of the modes, the labels written over the image, and the layout of the tiles of the overview.
 */

/** The modes by name; the same numbers the setting `visualizeMode` takes. */
export const VISUALIZE_MODE = {
  none: 0,
  overview: 1,
  performanceOverview: 2,
  scene: 3,
  reflectionView: 4,
  surfaceAtlas: 5,
  geometryNormals: 6,
  dedicatedReflectionRays: 7,
  albedo: 8,
  normals: 9,
  emissive: 10,
  imprintWeights: 11,
  directLighting: 12,
  indirectLighting: 13,
  directLightingUpdates: 16,
  indirectLightingUpdates: 17,
  lastUsedPage: 18,
  lastUsedPageHighRes: 19,
  tileShadowDownsampleFactor: 20,
  imprintSharingId: 21,
  viewProbeFastUpdate: 22,
  viewProbeFramesAccumulated: 23,
  radiosityNumFramesAccumulated: 24,
} as const

const M = VISUALIZE_MODE

/** The modes a imprint's layer is shown for, which the read library substitutes for the final light of each imprint. */
const VISUALIZE_LAYER_MODES = [
  M.albedo,
  M.normals,
  M.emissive,
  M.imprintWeights,
  M.directLighting,
  M.indirectLighting,
  M.directLightingUpdates,
  M.indirectLightingUpdates,
  M.lastUsedPage,
  M.lastUsedPageHighRes,
  M.tileShadowDownsampleFactor,
  M.imprintSharingId,
  M.radiosityNumFramesAccumulated,
] as const

/** The modes that read the surface atlas's last use of its pages (the feedback buffer). */
export const VISUALIZE_LAST_USED_MODES: readonly number[] = [M.lastUsedPage, M.lastUsedPageHighRes]

/** The modes that show a field the view probes' history keeps (a byte: the amount of fast update in its high four bits, the frames held in its low four), not the scene. */
export const VISUALIZE_HISTORY_MODES: readonly number[] = [
  M.viewProbeFastUpdate,
  M.viewProbeFramesAccumulated,
]

/** The numbers of the local position and the velocity, by name: the reference shows them with hardware ray tracing only and gives them no pass of their own, so here they draw as the scene (`VISUALIZE_MODE.scene`) and stay out of `VISUALIZE_MODE`. */
const VISUALIZE_SCENE_ALIAS = { localPosition: 14, velocity: 15 } as const

export const VISUALIZE_SCENE_ALIASES: readonly number[] = Object.values(VISUALIZE_SCENE_ALIAS)

/** Whether the mode `mode` traces the scene from the camera (the others read a surface of the cache only, or the probes' history). */
export const visualizeTracesScene = (mode: number) =>
  mode !== M.dedicatedReflectionRays && !VISUALIZE_HISTORY_MODES.includes(mode)

/**
 * How the colour a mode gives goes to the image: `radiance` a light seen through the composition's table, `colour` a debug colour of the unit range that takes the exposure of the
 * view first (a colour the table then shows as it shows the light), `srgb` the albedo through the display's transfer, `raw` a vector the image shows as it is.
 */
export type VisualizeOutput = 'radiance' | 'colour' | 'srgb' | 'raw'

/** How the colour of mode `mode` goes to the image. */
export function visualizeOutputOf(mode: number): VisualizeOutput {
  switch (mode) {
    case M.albedo:
      return 'srgb'
    case M.normals:
    case M.geometryNormals:
      return 'raw'
    case M.surfaceAtlas:
    case M.imprintWeights:
    case M.directLightingUpdates:
    case M.indirectLightingUpdates:
    case M.lastUsedPage:
    case M.lastUsedPageHighRes:
    case M.tileShadowDownsampleFactor:
    case M.imprintSharingId:
    case M.radiosityNumFramesAccumulated:
      return 'colour'
    default:
      return 'radiance'
  }
}

/** Whether `mode` is a layer mode: a imprint gives the layer the mode names in place of its final light. */
export const isLayerMode = (mode: number | undefined): mode is number =>
  mode !== undefined && (VISUALIZE_LAYER_MODES as readonly number[]).includes(mode)

/** The layers of the atlas, beside the depth, a layer mode reads (`SURFACE_ATLAS_LAYER_AT`); the imprint's own state (page records) is read by every mode. */
export type VisualizeLayer =
  'albedo' | 'normal' | 'emissive' | 'direct' | 'indirect' | 'frames' | 'factors'

/** The layers the layer mode `mode` reads; the final light is read by no layer mode. */
export function visualizeLayersOf(mode: number): readonly VisualizeLayer[] {
  switch (mode) {
    case M.albedo:
    case M.imprintSharingId:
      return ['albedo']
    case M.normals:
      return ['normal']
    case M.emissive:
      return ['emissive']
    case M.directLighting:
      return ['direct']
    case M.indirectLighting:
      return ['indirect']
    case M.tileShadowDownsampleFactor:
      return ['factors']
    case M.radiosityNumFramesAccumulated:
      return ['frames']
    default:
      return []
  }
}

/** Whether the value a hit of mode `mode` gives is a debug colour, not a light: the image shows it in the exposure of the view (`visualizeOutputOf`). */
export const visualizeHitIsColour = (mode: number) =>
  mode === M.geometryNormals || (isLayerMode(mode) && visualizeOutputOf(mode) !== 'radiance')

/** The label written at the foot of a tile, none for the modes that carry none (`reflectionRays` is the performance overview's: the caller fills the roughness). */
export function visualizeLabelOf(mode: number, reflectionRays = ''): string {
  switch (mode) {
    case M.geometryNormals:
      return 'Geometry Normals'
    case M.reflectionView:
      return 'Reflection View, SWRT'
    case M.surfaceAtlas:
      return 'Scene, Pink - missing Surface Atlas coverage, Yellow - culled Surface Atlas'
    case M.albedo:
      return 'Scene Albedo'
    case M.normals:
      return 'Scene Normals'
    case M.radiosityNumFramesAccumulated:
      return 'Radiosity Num Frames Accumulated'
    case M.dedicatedReflectionRays:
      return `Pixels tracing dedicated reflection rays.\nGreen - foliage (subsurface or two sided foliage shading model). Red - other.\n${reflectionRays}`
    default:
      return ''
  }
}

/** The pixels between the tiles of an overview and the display's edge. */
export const OVERVIEW_TILE_MARGIN = 4

/** @internal The tiles the overview modes draw, in order, and how many fit a row. */
export const OVERVIEW_TILES: Readonly<
  Record<number, { modes: readonly number[]; perRow: number }>
> = {
  [M.overview]: {
    modes: [M.geometryNormals, M.reflectionView, M.surfaceAtlas],
    perRow: 3,
  },
  [M.performanceOverview]: { modes: [M.dedicatedReflectionRays], perRow: 3 },
}

/** A rectangle of the display, in pixels. */
export interface TileRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** A rectangle a caller keeps and has written again (`tileRectOf`). */
export type HeldRect = { -readonly [K in keyof TileRect]: TileRect[K] }

/** The rectangle of tile `index` of `perRow` to a row, or, for a negative index, of the whole display of `size` pixels: written into `into`
 *  where it is given — a draw of every image keeps one —, else into a rectangle of its own. */
export function tileRectOf(
  size: readonly [number, number],
  index: number,
  perRow: number,
  into: HeldRect = { x: 0, y: 0, width: 0, height: 0 },
): TileRect {
  if (index < 0) {
    into.x = into.y = 0
    into.width = size[0]
    into.height = size[1]
    return into
  }
  const width = Math.floor((size[0] - OVERVIEW_TILE_MARGIN * (perRow + 1)) / perRow)
  const height = Math.floor((size[1] - OVERVIEW_TILE_MARGIN * (perRow + 1)) / perRow)
  const column = index % perRow
  const row = Math.floor(index / perRow)
  into.x = width * column + OVERVIEW_TILE_MARGIN * (column + 1)
  into.y = height * row + OVERVIEW_TILE_MARGIN * (row + 1)
  into.width = width
  into.height = height
  return into
}

/** The border of the rounded corners of a tile, pixels; a full-screen view has none. */
export const TILE_CORNER = 12

/** A draw of the scene view: its mode, the tile of the overview it fills (-1 the whole view) and the tiles a row holds. */
export interface VisualizeDraw {
  readonly mode: number
  readonly tile: number
  readonly perRow: number
}

/** The draws of each setting, made at its first ask (`visualizeDrawsOf`). */
const drawsOf = new Map<number, readonly VisualizeDraw[]>()

/** The modes a draw makes for the setting `visualizeMode`: the tiles of the overview modes, else the one mode on the whole display. One list a
 *  setting, made once: read at every image the view shows. */
export const visualizeDrawsOf = (mode: number): readonly VisualizeDraw[] =>
  drawsOf.get(mode) ?? madeDraws(mode)

/** The draws of the setting `visualizeMode`, made and held (`visualizeDrawsOf`): a function of its
 *  own, the closure over the overview made only by the ask that makes them, where the ask that found
 *  them made its scope at each image. */
function madeDraws(mode: number) {
  const overview = OVERVIEW_TILES[mode]
  const draws = overview
    ? overview.modes.map((each, tile) => ({ mode: each, tile, perRow: overview.perRow }))
    : [{ mode, tile: -1, perRow: 1 }]
  drawsOf.set(mode, draws)
  return draws
}
