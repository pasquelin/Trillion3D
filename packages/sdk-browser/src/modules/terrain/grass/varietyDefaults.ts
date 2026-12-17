// The defaults of a terrain's grass varieties, published read-only (`terrain.grassBladeDefaults`,
// `terrain.grassModelDefaults`) and read by the checks that fill a variety's left-out fields
// (`grassOptions.ts`): one record of them, which a page or the editor reads instead of copying the
// guide. Light: no code of the grass's chunk.
import type { BladesVariety, ModelVariety } from './grassOptions.ts'

/** Every field of a variety of blades at its default, frozen to its lists: the record a variety
 *  of `{ blades: {} }` is checked as. `heightLayer` has none (no layer); a `startCullDistance` past
 *  the `endCullDistance` is read as the end, a sharp cut there; `enableDensityScaling` is its
 *  grass's where the variety gives none (`true` by default). */
export type GrassBladeDefaults = Readonly<
  Required<Omit<BladesVariety, 'blades'>> & {
    /** Every field of the blades the GPU draws at its default, but `heightLayer`, which has none:
     *  their shape, their colours and how they take the light. */
    blades: Readonly<Required<Omit<BladesVariety['blades'], 'heightLayer'>>>
  }
>

/** Every field of a variety of copies at its default but its `model`, frozen to its lists; a
 *  `startCullDistance` past the `endCullDistance` is read as the end, a sharp cut there. */
export type GrassModelDefaults = Readonly<Required<Omit<ModelVariety, 'model'>>>

/** Seconds a wake in the grass lasts at most (`trampleHold`, `trampleDuration`): a trodden blade
 *  stands again by then whatever its stiffness. */
export const GRASS_TRAMPLE_MOST_SECONDS = 8

/** Copies per 100 m² a variety of copies grows at most (`density`, published as
 *  `terrain.grassModelDensityMost`): a denser one is refused. */
export const GRASS_MODEL_DENSITY_MOST = 1000

const range = (low: number, high: number) => Object.freeze([low, high] as const)
const colour = (r: number, g: number, b: number) => Object.freeze([r, g, b] as const)

/** The defaults of a variety of blades (`GrassBladeDefaults`). */
export const GRASS_BLADE_DEFAULTS: GrassBladeDefaults = Object.freeze({
  blades: Object.freeze({
    height: range(0.25, 0.6),
    width: range(0.004, 0.009),
    tipTaper: 0.8,
    bend: 0.35,
    lean: 0.15,
    twist: 0.2,
    stiffness: 0.5,
    trampleHold: 2.5,
    trampleDuration: 5,
    trampleDepth: 0.5,
    clumping: 0.5,
    heightVariation: Object.freeze({ scale: 25, amount: 0.3 }),
    rootColor: colour(0.03, 0.08, 0.012),
    tipColor: colour(0.22, 0.35, 0.045),
    dryColor: colour(0.45, 0.36, 0.13),
    dryness: 0.1,
    drynessVariation: 0.3,
    colorVariation: 0.15,
    groundTint: 0.6,
    roughness: 0.7,
    transmission: 0.5,
    opacity: 0.6,
    shadowDistance: 30,
  }),
  density: 2500,
  startCullDistance: 60,
  endCullDistance: 100,
  allowedDensityRange: range(0, 1),
  castShadow: true,
  clearUnderObjects: true,
  groundCover: 0.85,
  nearCover: 0.6,
  tuftCards: false,
  enableDensityScaling: true,
})

/** The defaults of a variety of copies (`GrassModelDefaults`). */
export const GRASS_MODEL_DEFAULTS: GrassModelDefaults = Object.freeze({
  density: 400,
  useGrid: true,
  placementJitter: 1,
  startCullDistance: 100,
  endCullDistance: 100,
  allowedDensityRange: range(0, 1),
  scaling: 'uniform',
  scaleX: range(1, 1),
  scaleY: range(1, 1),
  scaleZ: range(1, 1),
  randomRotation: true,
  alignToSurface: true,
  castShadow: true,
})
