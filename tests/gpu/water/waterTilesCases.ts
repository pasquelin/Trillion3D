// What the proof of the water's tiles draws (`water-tiles.gpu.ts`, `waterTilesPage.ts`): each case's waters, what stands
// about them, where the camera is, and the settings it adds.
import type { ThinWaterOptions } from '../../../packages/sdk-core/src/contracts/thinWaterOptions.ts'

type Point = readonly [number, number, number]
type Rgb = readonly [number, number, number]

export const CANVAS = [480, 360] as const
export const FIELD = 50
/** The depth of the bed under the surface at height zero, metres. */
export const DEPTH = 0.6

/** A box of `size` metres centred on `at`, that shows `color`. */
export interface Block {
  size: Point
  at: Point
  color: Rgb
}

export interface TilesCase {
  /** Each water: its width and depth on the ground, the middle of it, its roughness. */
  waters: readonly { size: readonly [number, number]; at: Point; rough?: number }[]
  blocks?: readonly Block[]
  eye: Point
  at: Point
  settings?: ThinWaterOptions
  /** The water covers more than a fifth of the view: the scene is copied whole, whatever the setting. */
  wide?: boolean
  /** The scene's reflections are drawn, which the other cases leave out. */
  reflected?: boolean
  /** The sky over the scene and what fogs it: none unless said. */
  sky?: keyof typeof SKIES
  /** The side of the bed, metres, past which the sky lies behind the water: past the view unless said. */
  bed?: number
}

/** Each sky: its air alone, a height fog, and one whose light is drawn into textures of its own. */
export const SKIES = {
  air: { heightFog: false },
  fog: { heightFog: { baseDensity: 0.02 } },
  scatteredFog: { heightFog: { baseDensity: 0.02, screenSpaceScattering: true } },
} as const

const LOOK = { eye: [0, 1.6, 4], at: [0, 0, 0] } as const satisfies Partial<TilesCase>
/** Water past the end of its bed, a post in it: the sky lies behind the far part of it. */
const OPEN = {
  waters: [{ size: [2.8, 8], at: [0.4, 0, -3.2] }],
  blocks: [{ size: [0.3, 1.6, 0.3], at: [0.3, 0.1, -3.2], color: [0.8, 0.05, 0.02] }],
  eye: [0, 1.8, 5],
  at: [0, 0.2, -2],
  bed: 7,
} as const satisfies TilesCase
const PUDDLE = { size: [1.6, 1], at: [0.13, 0, 0.21] } as const
const POST: Block = { size: [0.12, 1.4, 0.12], at: [0.13, 0.1, 0.1], color: [0.8, 0.05, 0.02] }

export const CASES: Record<string, TilesCase> = {
  puddle: { waters: [PUDDLE], ...LOOK },
  // The bent rays of its rim read the bed and the post beside it, tiles away from the water.
  'puddle seen low': { waters: [PUDDLE], blocks: [POST], eye: [0, 0.5, 3.4], at: [0, 0, 0] },
  'water past the edge of the image': { waters: [{ size: [6, 5], at: [4.1, 0, 1.4] }], ...LOOK },
  'water over the whole image': {
    waters: [{ size: [40, 40], at: [0, 0, 0] }],
    wide: true,
    blocks: [POST],
    ...LOOK,
  },
  'a post at the edge of a tile': { waters: [PUDDLE], blocks: [POST], ...LOOK },
  'a post beside the water': {
    waters: [PUDDLE],
    blocks: [{ ...POST, at: [1.02, 0.1, 0.2] }],
    ...LOOK,
  },
  // The wall hides part of the water, whose depth pass tells it by no depth of the scene.
  'a wall before the water': {
    waters: [{ size: [3.3, 2.3], at: [0, 0, 0] }],
    blocks: [{ size: [1.7, 1.2, 0.2], at: [-0.4, 0.2, 1.35], color: [0.1, 0.1, 0.7] }],
    ...LOOK,
  },
  // The quay's top lies in the plane of the surface, as near as it.
  'a quay as high as the water': {
    waters: [{ size: [2.5, 2.4], at: [0, 0, 0] }],
    blocks: [{ size: [1.3, 0.6, 1.3], at: [0.4, -0.3, 0.3], color: [0.5, 0.45, 0.3] }],
    ...LOOK,
  },
  'a wall and its reflection': {
    waters: [{ size: [3.3, 2.3], at: [0, 0, 0] }],
    blocks: [{ size: [1.7, 1.2, 0.2], at: [-0.4, 0.2, -0.7], color: [0.1, 0.1, 0.7] }],
    ...LOOK,
    reflected: true,
  },
  'one water over another': {
    waters: [PUDDLE, { size: [2.5, 2], at: [-0.3, -0.25, 0] }],
    ...LOOK,
  },
  'rough water, many short reads': {
    waters: [{ ...PUDDLE, rough: 0.5 }],
    blocks: [POST],
    ...LOOK,
    settings: { thinWaterRefractionReads: 32, thinWaterRefractionStride: 1 },
  },
  'few long reads': {
    waters: [PUDDLE],
    blocks: [POST],
    ...LOOK,
    settings: { thinWaterRefractionReads: 2, thinWaterRefractionStride: 40 },
  },
  'the sky behind the water': { ...OPEN, sky: 'air' },
  'a fogged sky behind the water': { ...OPEN, sky: 'fog' },
  'a sky whose fog has textures of its own': { ...OPEN, sky: 'scatteredFog' },
  'the refraction masked': {
    waters: [PUDDLE],
    blocks: [POST],
    ...LOOK,
    settings: { thinWaterRefractionCulling: true, thinWaterRefractionFresnelCulling: 0.12 },
  },
}
