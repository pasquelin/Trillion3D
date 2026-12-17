import { isFiniteNumber, isShare } from '../../../../../math/src/scalar/reals.ts'
import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import { isRecord } from '../../../../../sdk-core/src/contracts/nameMatch.ts'
import { isLoadedModel } from '../../../../../sdk-core/src/world/object/instances.ts'
import type { LoadedModel } from '../../../session/world/models/loadedModel.ts'
import { sourceRecord } from '../../../session/world/models/modelInstances.ts'
import type { TerrainLayer } from '../layers.ts'
import {
  GRASS_BLADE_DEFAULTS as BD,
  GRASS_MODEL_DEFAULTS as MD,
  GRASS_MODEL_DENSITY_MOST,
  GRASS_TRAMPLE_MOST_SECONDS,
  type GrassBladeDefaults,
} from './varietyDefaults.ts'

/** One kind of grass a terrain's grass grows: copies of a compiled model (`model`), or blades the
 *  GPU draws (`blades`). A field of the one kind given to the other is refused by its name. */
export type GrassVariety =
  | {
      /** The compiled model each copy draws: copies of it, a model's instances a part of
       *  the terrain each (`object.instances`). */
      model: LoadedModel
      /** Copies per 100 m² — a square 10 m a side — where the layer weighs 1, 0 to 1000
       *  @defaultValue 400 */
      density?: number
      /** Copies on a jittered grid; `false`, on the points of a Halton sequence.
       *  @defaultValue true */
      useGrid?: boolean
      /** How far a copy may stand off its grid point, 0 to 1 of half a cell, held below 0.99
       *  @defaultValue 1 */
      placementJitter?: number
      /** Metres from the eye at which a copy's fade begins, which a graph reads
       *  (`perInstanceFadeAmount`); one past `endCullDistance` is read as it, a sharp cut there.
       *  @defaultValue 100 */
      startCullDistance?: number
      /** Metres from the eye past which a copy is not drawn; copies are grown within 1.3 times
       *  it of an eye and let go past 1.4 times; 0 grows none. @defaultValue 100 */
      endCullDistance?: number
      /** The layer weights a copy grows at: above the first, up to the second
       *  @defaultValue [0, 1] */
      allowedDensityRange?: readonly [number, number]
      /** How a copy's scale is drawn (`Scaling`): `'uniform'` every axis from `scaleX`; `'free'`
       *  each axis from its own range; `'lockXZ'` x and z alike from `scaleX`, y — up — from
       *  `scaleY`. @defaultValue "uniform" */
      scaling?: 'uniform' | 'free' | 'lockXZ'
      /** The range each axis's scale is drawn within, y up: a range of
       *  no width above 0 is that scale, none drawn. @defaultValue [1, 1] */
      scaleX?: readonly [number, number]
      /** The range the y — up — scale is drawn within (`scaling`); 1 by default. */
      scaleY?: readonly [number, number]
      /** The range the z scale is drawn within (`scaling`); 1 by default. */
      scaleZ?: readonly [number, number]
      /** Each copy turned about its up by an angle of its own. @defaultValue true */
      randomRotation?: boolean
      /** Each copy's up along the normal of the triangle it stands on.
       *  @defaultValue true */
      alignToSurface?: boolean
      /** Whether its copies cast shadows. @defaultValue true */
      castShadow?: boolean
    }
  | {
      /** The blades the GPU draws where the layer is painted, each a curved strip rooted on the
       *  terrain: their shape, their colours and how they take the light. */
      blades: {
        /** The range a blade's height is drawn within, in metres: a mown lawn stands 0.03 to
         *  0.08 m, a meadow 0.2 to 0.8 m. Never moved by the distance or the quality.
         *  @defaultValue [0.25, 0.6] */
        height?: readonly [number, number]
        /** The range a blade's width at its root is drawn within, in metres. Never moved by the
         *  distance or the quality. @defaultValue [0.004, 0.009] */
        width?: readonly [number, number]
        /** How sharp a blade's tip is, 0 a round end to 1 a sharp point. @defaultValue 0.8 */
        tipTaper?: number
        /** How far a blade at rest bends over, 0 upright to 1 laid down. @defaultValue 0.35 */
        bend?: number
        /** How far a blade at rest leans off upright from its root, 0 to 1. @defaultValue 0.15 */
        lean?: number
        /** How far a blade twists along its length, 0 to 1. @defaultValue 0.2 */
        twist?: number
        /** How hard a blade stands against the wind and what pushes it, 0 to 1.
         *  @defaultValue 0.5 */
        stiffness?: number
        /** Seconds a blade trodden down stays laid before it begins to stand back up, 0 to
         *  `GRASS_TRAMPLE_MOST_SECONDS` (8). @defaultValue 2.5 */
        trampleHold?: number
        /** Seconds after a step its wake is gone, the blades standing again — sooner as they are
         *  stiffer, later as they are softer —, 0 to `GRASS_TRAMPLE_MOST_SECONDS` (8); one under
         *  `trampleHold` is read as it. @defaultValue 5 */
        trampleDuration?: number
        /** How far a blade trodden down lies over, 0 upright to 1 flat on the ground: by default
         *  half, some 45°, a path read by the grass bent and ruffled, never a strip flattened.
         *  @defaultValue 0.5 */
        trampleDepth?: number
        /** How much the blades gather in clumps, 0 spread evenly to 1, the blades of a clump
         *  sharing their height, their facing and their colour. @defaultValue 0.5 */
        clumping?: number
        /** Slow swells of the blades' height over wide stretches: their size in metres (`scale`),
         *  above 0, and how much of the height they take away, 0 to 1 (`amount`).
         *  @defaultValue {"scale": 25, "amount": 0.3} */
        heightVariation?: { readonly scale: number; readonly amount: number }
        /** A painted layer of the terrain, by its name or its rank, whose weight multiplies the
         *  blades' height: a mown strip, a path, a roadside. None by default, or `null`. */
        heightLayer?: string | number | null
        /** The colour at a blade's root, linear red, green and blue from 0 to 1.
         *  @defaultValue [0.03, 0.08, 0.012] */
        rootColor?: readonly [number, number, number]
        /** The colour at a blade's tip, linear red, green and blue from 0 to 1.
         *  @defaultValue [0.22, 0.35, 0.045] */
        tipColor?: readonly [number, number, number]
        /** The colour of a dry blade, straw, linear red, green and blue from 0 to 1.
         *  @defaultValue [0.45, 0.36, 0.13] */
        dryColor?: readonly [number, number, number]
        /** How dry the blades are on the whole, 0 green to 1 straw. @defaultValue 0.1 */
        dryness?: number
        /** How far the dryness strays in patches, 0 to 1. @defaultValue 0.3 */
        drynessVariation?: number
        /** How far a blade's colour strays from blade to blade, 0 to 1. @defaultValue 0.15 */
        colorVariation?: number
        /** How much of the ground's colour under a blade's root tints it, 0 to 1.
         *  @defaultValue 0.6 */
        groundTint?: number
        /** The roughness of a blade's surface, 0 to 1. @defaultValue 0.7 */
        roughness?: number
        /** How much light passes through a blade to its other side, 0 to 1. @defaultValue 0.5 */
        transmission?: number
        /** How much of the light behind a blade it stops, 0 to 1. @defaultValue 0.6 */
        opacity?: number
        /** Metres from the eye past which the blades cast no shadow. @defaultValue 30 */
        shadowDistance?: number
      }
      /** Blades per 100 m² — a square 10 m a side — where the layer weighs 1, 0 to 500 000;
       *  the quality changes only this number. @defaultValue 2500 */
      density?: number
      /** Metres from the eye at which the blades begin to thin out — the same ones always taken
       *  first, never shrunk —, their colour going to the ground's; one past `endCullDistance` is
       *  read as it, a sharp cut there. @defaultValue 60 */
      startCullDistance?: number
      /** Metres from the eye past which every blade is thinned out; 0 draws none.
       *  @defaultValue 100 */
      endCullDistance?: number
      /** The layer weights a blade grows at: above the first, up to the second
       *  @defaultValue [0, 1] */
      allowedDensityRange?: readonly [number, number]
      /** Whether its blades cast shadows. @defaultValue true */
      castShadow?: boolean
      /** Whether the objects standing over its blades clear them where they come lower than a
       *  blade's tip — those fixed and opaque that leave it so (`grassUnder: 'auto'`) —: a rock,
       *  a floor, a slab; a high table keeps the grass under it. An object set `clear` clears it
       *  whatever this says, one set `keep` never does. @defaultValue true */
      clearUnderObjects?: boolean
      /** How much of the ground under its blades a fine grass hides, 0 to 1, at every distance:
       *  where its layer weighs, the ground reads as the bottom of a meadow, never bare soil,
       *  near the eye as far off. Farther, where the image draws fewer blades, the colour and
       *  roughness of the blades not drawn are laid on it too, so the meadow keeps its look at
       *  every distance. 0 lays only those: the terrain's own material shows between the blades
       *  near the eye, where every blade is drawn, while far off, the whole canopy laid past the
       *  fade, the ground still reads as the meadow. @defaultValue 0.85 */
      groundCover?: number
      /** How much of the ground its blades hide near the eye, 0 to 1: the density rises toward
       *  the eye until they hide this share, back to `density` by where a blade narrows to a
       *  pixel; 0 adds none. @defaultValue 0.6 */
      nearCover?: number
      /** Whether its farthest blades are drawn as tufts: past where a blade stands a few
       *  pixels tall, one card facing the eye in four takes the place of four blades, their
       *  silhouettes drawn on it — the same colour, wind and push, the same coverage on average,
       *  the change spread over a band of distances blade by blade. Fewer things drawn far off,
       *  for a coarser grain there; set by hand alone, never by the quality nor any automatic
       *  setting. @defaultValue false */
      tuftCards?: boolean
      /** Whether its density follows the world's (`world.foliage.grassDensityScale`); left out,
       *  its grass's `enableDensityScaling`. */
      enableDensityScaling?: boolean
    }

/** A variety of copies of a compiled model, and one of blades the GPU draws (`GrassVariety`). */
export type ModelVariety = Extract<GrassVariety, { model: LoadedModel }>
/** A variety of blades as the page wrote it (`GrassVariety`). */
export type BladesVariety = Extract<GrassVariety, { blades: object }>

/** What `TerrainGrass.setVariety` changes of a variety of blades: any of its fields, `blades` one
 *  of its fields at a time — those left out keep their value, one given as `undefined` goes back to
 *  its default. */
export type GrassBladesChanges = Partial<Omit<BladesVariety, 'blades'>> & {
  blades?: BladesVariety['blades']
}

/** What `terrain.grass` grows on a terrain. */
export type TerrainGrassOptions = {
  /** The painted layer whose weight grows it, by its name or its rank (`TerrainOptions.layers`). */
  layer: string | number
  /** Its varieties, each grown on its own. */
  varieties: readonly GrassVariety[]
  /** Its name, which seeds each copy's place with its component's. Left out, the layer's name. */
  name?: string
  /** Whether its density follows the world's: a new density grows it again. @defaultValue true */
  enableDensityScaling?: boolean
}

/** A variety of copies checked, every field given, and its rank among the varieties the page
 *  wrote. */
export type CheckedVariety = Required<Omit<ModelVariety, 'model'>> & {
  model: LoadedModel
  rank: number
}

/** A variety of blades checked, every field given — `enableDensityScaling` its grass's where it
 *  gives none —, its rank among the varieties the page wrote; frozen, its lists too. */
export type CheckedBlades = Readonly<
  Omit<GrassBladeDefaults, 'blades'> & {
    blades: GrassBladeDefaults['blades'] &
      Readonly<{
        /** The rank of the layer whose weight multiplies the height, `null` for none. */
        heightLayer: number | null
      }>
    rank: number
  }
>

/** The fields a variety of copies alone takes, and those a variety of blades alone takes: either
 *  given to the other kind is refused by its name. */
const MODEL_FIELDS = [
  'model',
  'useGrid',
  'placementJitter',
  'scaling',
  'scaleX',
  'scaleY',
  'scaleZ',
  'randomRotation',
  'alignToSurface',
] as const
const BLADES_FIELDS = [
  'blades',
  'enableDensityScaling',
  'clearUnderObjects',
  'groundCover',
  'nearCover',
  'tuftCards',
] as const

/** A refusal of a terrain's grass, by name. */
const refusal = (what: string, details: Record<string, unknown>) =>
  new EngineError('INVALID_GRASS', `Terrain grass: ${what}`, details)

/** `range`, refused by name unless a list of two finite numbers, the first not above the second —
 *  checked before it is read —; a list of its own, whatever the page holds. */
function checkedRange(name: string, range: unknown): readonly [number, number] {
  if (
    !Array.isArray(range) ||
    range.length !== 2 ||
    !(Number.isFinite(range[0]) && Number.isFinite(range[1]) && range[0] <= range[1])
  )
    throw refusal(`\`${name}\` is two numbers, the first not above the second`, { [name]: range })
  return [range[0], range[1]]
}

/** `value`, refused by name unless `true` or `false`; `fallback` where it is left out or `null`,
 *  as a page's JSON writes it. */
function checkedFlag(name: string, value: unknown, fallback: boolean) {
  if (value == null) return fallback
  if (typeof value !== 'boolean') throw refusal(`\`${name}\` is true or false`, { [name]: value })
  return value
}

/** `value`, refused by name unless a number from 0 to `top`, or finite, 0 or more, for none. */
function checkedWithin(name: string, value: number, top?: number) {
  const within = top === undefined ? Number.isFinite(value) : value <= top
  if (typeof value !== 'number' || !(value >= 0) || !within)
    throw refusal(
      top === undefined
        ? `\`${name}\` is a finite number, 0 or more`
        : `\`${name}\` is from 0 to ${top}`,
      { [name]: value },
    )
  return value
}

/** A variety's `startCullDistance` and `endCullDistance`, each finite, 0 or more (`checkedWithin`),
 *  those of `defaults` unless the page gives them; a start past the end — given or default — read
 *  as the end, a sharp cut there: two settings a form moves apart, never
 *  refused for their order. */
function checkedCull(
  variety: { readonly startCullDistance?: number; readonly endCullDistance?: number },
  defaults: { readonly startCullDistance: number; readonly endCullDistance: number },
) {
  const endCullDistance = checkedWithin(
    'endCullDistance',
    variety.endCullDistance ?? defaults.endCullDistance,
  )
  const start = checkedWithin(
    'startCullDistance',
    variety.startCullDistance ?? defaults.startCullDistance,
  )
  return { startCullDistance: Math.min(start, endCullDistance), endCullDistance }
}

/** The rank of the layer of `layers` that `value` names, by its name or its rank, refused by name
 *  (`name`) unless it names one. */
function layerRank(name: string, value: unknown, layers: readonly TerrainLayer[]) {
  const rank = typeof value === 'string' ? layers.findIndex((l) => l.name === value) : value
  if (typeof rank !== 'number' || !Number.isInteger(rank) || rank < 0 || rank >= layers.length)
    throw refusal(`\`${name}\` names one of the terrain’s layers`, { [name]: value })
  return rank
}

/** `variation`, refused by name unless a record of a `scale` in metres, a finite number above 0,
 *  and an `amount` from 0 to 1; a record of its own, frozen. */
function checkedVariation(variation: unknown) {
  const { scale, amount } = (variation ?? {}) as { scale?: unknown; amount?: unknown }
  if (
    typeof variation !== 'object' ||
    variation === null ||
    !(isFiniteNumber(scale) && scale > 0) ||
    !isShare(amount)
  )
    throw refusal(
      '`heightVariation` is a `scale` in metres, a finite number above 0, and an `amount` from 0 to 1',
      { heightVariation: variation },
    )
  return Object.freeze({ scale, amount })
}

/** `range`, refused by name unless two numbers 0 or more, the first not above the second
 *  (`checkedRange`); a list of its own, frozen. */
function checkedSpan(name: string, range: unknown) {
  const span = checkedRange(name, range)
  if (span[0] < 0)
    throw refusal(`\`${name}\` is two numbers 0 or more, the first not above the second`, {
      [name]: range,
    })
  return Object.freeze(span)
}

/** `color`, refused by name unless a list of three numbers from 0 to 1 — linear red, green and
 *  blue —, checked before it is read; a list of its own. */
function checkedColor(name: string, color: unknown): readonly [number, number, number] {
  if (!Array.isArray(color) || color.length !== 3 || !color.every(isShare))
    throw refusal(`\`${name}\` is three numbers from 0 to 1`, { [name]: color })
  return Object.freeze([color[0], color[1], color[2]] as const)
}

/** `variety`'s fields `fields` refused by name where the page gave one: each a field of a `kind`
 *  variety, never of a `not` one — the kind `variety` is. */
function refuseFields(variety: object, fields: readonly string[], kind: string, not: string) {
  for (const field of fields) {
    const value = (variety as Record<string, unknown>)[field]
    if (value !== undefined)
      throw refusal(`\`${field}\` is a ${kind} variety's field, never a ${not} variety's`, {
        [field]: value,
      })
  }
}

/**
 * `variety`, the `rank`-th the page wrote, checked, its defaults, every field refused by name
 * before it is read — a field of blades among them (`BLADES_FIELDS`) —: a model that cannot be
 * copied — none, or one streamed by cells — refused as `object.instances` refuses it
 * (`INVALID_INSTANCES`). One record of every field, whatever the page wrote.
 */
function checkedVariety(variety: ModelVariety, rank: number): CheckedVariety {
  if (!variety?.model || !isLoadedModel(variety.model))
    throw refusal('a variety draws a compiled model or blades', { model: variety?.model })
  refuseFields(variety, BLADES_FIELDS, 'blades', 'model')
  sourceRecord(variety.model, 0)
  const scaling = variety.scaling ?? MD.scaling
  if (scaling !== 'uniform' && scaling !== 'free' && scaling !== 'lockXZ')
    throw refusal("`scaling` is 'uniform', 'free' or 'lockXZ'", { scaling })
  return {
    model: variety.model,
    density: checkedWithin('density', variety.density ?? MD.density, GRASS_MODEL_DENSITY_MOST),
    useGrid: checkedFlag('useGrid', variety.useGrid, MD.useGrid),
    placementJitter: checkedWithin(
      'placementJitter',
      variety.placementJitter ?? MD.placementJitter,
      1,
    ),
    ...checkedCull(variety, MD),
    allowedDensityRange: checkedRange(
      'allowedDensityRange',
      variety.allowedDensityRange ?? MD.allowedDensityRange,
    ),
    scaling,
    scaleX: checkedRange('scaleX', variety.scaleX ?? MD.scaleX),
    scaleY: checkedRange('scaleY', variety.scaleY ?? MD.scaleY),
    scaleZ: checkedRange('scaleZ', variety.scaleZ ?? MD.scaleZ),
    randomRotation: checkedFlag('randomRotation', variety.randomRotation, MD.randomRotation),
    alignToSurface: checkedFlag('alignToSurface', variety.alignToSurface, MD.alignToSurface),
    castShadow: checkedFlag('castShadow', variety.castShadow, MD.castShadow),
    rank,
  }
}

/** The fields of a variety's blades from 0 to 1. */
type UnitField =
  | 'tipTaper'
  | 'bend'
  | 'lean'
  | 'twist'
  | 'stiffness'
  | 'dryness'
  | 'drynessVariation'
  | 'colorVariation'
  | 'groundTint'
  | 'roughness'
  | 'transmission'
  | 'opacity'
  | 'clumping'
  | 'trampleDepth'

/** The fields of `blades` checked, their defaults (`GrassVariety`), each refused by name before
 *  it is read — its `heightLayer` one of `layers`, kept by its rank —; frozen, its ranges, colours
 *  and height variation of its own. */
function checkedBladeFields(blades: BladesVariety['blades'], layers: readonly TerrainLayer[]) {
  refuseNoRecord(blades)
  const D = BD.blades
  const unit = (name: UnitField) => checkedWithin(name, blades[name] ?? D[name], 1)
  const trampleSeconds = (name: 'trampleHold' | 'trampleDuration') =>
    checkedWithin(name, blades[name] ?? D[name], GRASS_TRAMPLE_MOST_SECONDS)
  return Object.freeze({
    height: checkedSpan('height', blades.height ?? D.height),
    width: checkedSpan('width', blades.width ?? D.width),
    tipTaper: unit('tipTaper'),
    bend: unit('bend'),
    lean: unit('lean'),
    twist: unit('twist'),
    stiffness: unit('stiffness'),
    trampleHold: trampleSeconds('trampleHold'),
    trampleDuration: trampleSeconds('trampleDuration'),
    trampleDepth: unit('trampleDepth'),
    clumping: unit('clumping'),
    heightVariation: checkedVariation(blades.heightVariation ?? D.heightVariation),
    // `null` is none, as the variety checked says it: a page's JSON gives it back so.
    heightLayer:
      blades.heightLayer == null ? null : layerRank('heightLayer', blades.heightLayer, layers),
    rootColor: checkedColor('rootColor', blades.rootColor ?? D.rootColor),
    tipColor: checkedColor('tipColor', blades.tipColor ?? D.tipColor),
    dryColor: checkedColor('dryColor', blades.dryColor ?? D.dryColor),
    dryness: unit('dryness'),
    drynessVariation: unit('drynessVariation'),
    colorVariation: unit('colorVariation'),
    groundTint: unit('groundTint'),
    roughness: unit('roughness'),
    transmission: unit('transmission'),
    opacity: unit('opacity'),
    shadowDistance: checkedWithin('shadowDistance', blades.shadowDistance ?? D.shadowDistance),
  })
}

/** `variety`, the `rank`-th the page wrote, a variety of blades checked, its defaults — its density
 *  following the world's as its grass's does (`scaled`) unless it says —, every field refused by
 *  name before it is read, a field of copies among them (`MODEL_FIELDS`). Frozen: what the GPU's
 *  code reads of it never moves. */
function checkedBlades(
  variety: BladesVariety,
  rank: number,
  scaled: boolean,
  layers: readonly TerrainLayer[],
): CheckedBlades {
  refuseFields(variety, MODEL_FIELDS, 'model', 'blades')
  return Object.freeze({
    blades: checkedBladeFields(variety.blades, layers),
    density: checkedWithin('density', variety.density ?? BD.density, 500000),
    ...checkedCull(variety, BD),
    allowedDensityRange: Object.freeze(
      checkedRange('allowedDensityRange', variety.allowedDensityRange ?? BD.allowedDensityRange),
    ),
    castShadow: checkedFlag('castShadow', variety.castShadow, BD.castShadow),
    clearUnderObjects: checkedFlag(
      'clearUnderObjects',
      variety.clearUnderObjects,
      BD.clearUnderObjects,
    ),
    groundCover: checkedWithin('groundCover', variety.groundCover ?? BD.groundCover, 1),
    nearCover: checkedWithin('nearCover', variety.nearCover ?? BD.nearCover, 1),
    tuftCards: checkedFlag('tuftCards', variety.tuftCards, BD.tuftCards),
    enableDensityScaling: checkedFlag('enableDensityScaling', variety.enableDensityScaling, scaled),
    rank,
  })
}

/** Whether `variety` is one of blades: it gives `blades`, whatever else it gives. */
const isBlades = (variety: GrassVariety): variety is BladesVariety =>
  (variety as { blades?: unknown } | undefined)?.blades !== undefined

/** `value` a list of its own where it is one, kept as it is otherwise: a range or a colour checked. */
const ownList = <T>(value: T): T => (Array.isArray(value) ? ([...value] as T) : value)

/** `variety`, checked (`checkedBlades`), as the page wrote it, its own: its fields alone — one it
 *  does not know left, never walked —, each list a copy, its height variation a record of the
 *  values of its `scale` and `amount`, so a page writing into what it gave later changes none. */
function ownBlades(variety: BladesVariety): BladesVariety {
  const { blades: b } = variety
  const variation = b.heightVariation
  return {
    density: variety.density,
    startCullDistance: variety.startCullDistance,
    endCullDistance: variety.endCullDistance,
    allowedDensityRange: ownList(variety.allowedDensityRange),
    castShadow: variety.castShadow,
    enableDensityScaling: variety.enableDensityScaling,
    clearUnderObjects: variety.clearUnderObjects,
    groundCover: variety.groundCover,
    nearCover: variety.nearCover,
    tuftCards: variety.tuftCards,
    blades: {
      tipTaper: b.tipTaper,
      bend: b.bend,
      lean: b.lean,
      twist: b.twist,
      stiffness: b.stiffness,
      trampleHold: b.trampleHold,
      trampleDuration: b.trampleDuration,
      trampleDepth: b.trampleDepth,
      clumping: b.clumping,
      heightLayer: b.heightLayer,
      dryness: b.dryness,
      drynessVariation: b.drynessVariation,
      colorVariation: b.colorVariation,
      groundTint: b.groundTint,
      roughness: b.roughness,
      transmission: b.transmission,
      opacity: b.opacity,
      shadowDistance: b.shadowDistance,
      height: ownList(b.height),
      width: ownList(b.width),
      rootColor: ownList(b.rootColor),
      tipColor: ownList(b.tipColor),
      dryColor: ownList(b.dryColor),
      heightVariation:
        // A `null` a page's JSON writes is read as the default (`checkedBlades`): kept as none.
        variation == null ? undefined : { scale: variation.scale, amount: variation.amount },
    } satisfies Required<{ [K in keyof BladesVariety['blades']]: unknown }>,
  } satisfies Required<{ [K in keyof BladesVariety]: unknown }>
}

/** The varieties of blades of `varieties` as the page wrote them, each by its rank, its own
 *  (`ownBlades`); `undefined` at a variety of copies. Read after `checkedGrass` accepted them. */
export const writtenBlades = (varieties: readonly GrassVariety[]) =>
  varieties.map((v) => (isBlades(v) ? ownBlades(v) : undefined))

/** The variety of blades of `written` (`writtenBlades`) at `index`, the rank the page wrote it at:
 *  refused by name unless `index` names one of its varieties, and one of blades — a variety of
 *  copies changes by its grass grown again. */
export function bladesAt(index: number, written: readonly (BladesVariety | undefined)[]) {
  if (!Number.isInteger(index) || index < 0 || index >= written.length)
    throw refusal('`index` names one of its varieties, by the rank the page wrote it at', { index })
  const variety = written[index]
  if (!variety)
    throw refusal('`setVariety` changes a variety of blades: one of copies is grown again', {
      index,
    })
  return variety
}

/** `blades`, refused by name unless a record of the blades' fields. */
function refuseNoRecord(blades: unknown) {
  if (!isRecord(blades)) throw refusal('`blades` is a record of the blades’ fields', { blades })
}

/**
 * The variety of blades `written`, the `rank`-th its grass's page wrote, with `changes` laid over
 * it (`GrassBladesChanges`) as if the page had written it so: the variety written (`written`, a
 * copy of its own, the next change's start) and checked (`checked`, `checkedBlades`) — every field
 * refused by name as at its grass's making, before anything changes; `layer`, its grass's, refused
 * by name too: a grass on another layer is grown again (`terrain.grass`).
 */
export function changedBlades(
  written: BladesVariety,
  changes: GrassBladesChanges,
  rank: number,
  scaled: boolean,
  layers: readonly TerrainLayer[],
) {
  if (!isRecord(changes))
    throw refusal('a variety’s changes are a record of its fields', { changes })
  const layer = (changes as { layer?: unknown }).layer
  if (layer !== undefined)
    throw refusal('`layer` is its grass’s, never a variety’s: grow the grass again', { layer })
  if (changes.blades !== undefined) refuseNoRecord(changes.blades)
  // Checked as the page gave it, then made its own (`ownBlades`): a field refused — a model, a
  // scene — is never walked.
  const next = { ...written, ...changes, blades: { ...written.blades, ...changes.blades } }
  const checked = checkedBlades(next, rank, scaled, layers)
  return { written: ownBlades(next), checked }
}

/** `options` checked against the terrain's `layers`: its layer's rank, its name — a text —, its
 *  varieties of copies (`varieties`) and of blades (`blades`), each knowing its rank among those
 *  the page wrote, whether it follows the world's density; refused by name (`INVALID_GRASS`)
 *  before anything grows. */
export function checkedGrass(options: TerrainGrassOptions, layers: readonly TerrainLayer[]) {
  const layer = layerRank('layer', options?.layer, layers)
  if (!Array.isArray(options.varieties))
    throw refusal('`varieties` is a list', { varieties: options.varieties })
  const name: unknown = options.name ?? layers[layer].name
  if (typeof name !== 'string') throw refusal('`name` is a text', { name })
  const scaled = checkedFlag(
    'enableDensityScaling',
    options.enableDensityScaling,
    BD.enableDensityScaling,
  )
  const varieties: CheckedVariety[] = [],
    blades: CheckedBlades[] = []
  options.varieties.forEach((variety, rank) => {
    if (isBlades(variety)) blades.push(checkedBlades(variety, rank, scaled, layers))
    else varieties.push(checkedVariety(variety, rank))
  })
  return { layer, name, varieties, blades, enableDensityScaling: scaled }
}

/** A terrain's grass checked (`checkedGrass`). */
export type CheckedGrass = ReturnType<typeof checkedGrass>
