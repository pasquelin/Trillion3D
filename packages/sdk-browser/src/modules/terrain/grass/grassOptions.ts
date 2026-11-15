import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import { isLoadedModel } from '../../../../../sdk-core/src/world/object/instances.ts'
import type { LoadedModel } from '../../../session/world/models/loadedModel.ts'
import { sourceRecord } from '../../../session/world/models/modelInstances.ts'
import type { TerrainLayer } from '../layers.ts'

/** One kind of grass a terrain's grass grows (the reference's `FGrassVariety`). */
export type GrassVariety = {
  /** The compiled model each copy draws (`GrassMesh`): copies of it, a model's instances a part of
   *  the terrain each (`object.instances`). */
  model: LoadedModel
  /** Copies per 100 m² — a square 10 m a side, the reference's "instances per 10 square metres" —
   *  where the layer weighs 1, 0 to 1000 (`GrassDensity`). @defaultValue 400 */
  density?: number
  /** Copies on a jittered grid (`bUseGrid`); `false`, on the points of a Halton sequence.
   *  @defaultValue true */
  useGrid?: boolean
  /** How far a copy may stand off its grid point, 0 to 1 of half a cell, held below 0.99
   *  (`PlacementJitter`). @defaultValue 1 */
  placementJitter?: number
  /** Metres from the eye at which a copy's fade begins (`StartCullDistance`), which a graph reads
   *  (`perInstanceFadeAmount`). @defaultValue 100 */
  startCullDistance?: number
  /** Metres from the eye past which a copy is not drawn (`EndCullDistance`); copies are grown
   *  within 1.3 times it of an eye and let go past 1.4 times, the reference's guard bands; 0 grows
   *  none. @defaultValue 100 */
  endCullDistance?: number
  /** The layer weights a copy grows at: above the first, up to the second
   *  (`AllowedDensityRange`). @defaultValue [0, 1] */
  allowedDensityRange?: readonly [number, number]
  /** How a copy's scale is drawn (`Scaling`): `'uniform'` every axis from `scaleX`; `'free'` each
   *  axis from its own range; `'lockXZ'` x and z alike from `scaleX`, y — up — from `scaleY`, the
   *  reference's `LockXY` (its z is up). @defaultValue "uniform" */
  scaling?: 'uniform' | 'free' | 'lockXZ'
  /** The range each axis's scale is drawn within, y up (`ScaleX`, `ScaleZ`, `ScaleY`): a range of
   *  no width above 0 is that scale, none drawn. @defaultValue [1, 1] */
  scaleX?: readonly [number, number]
  scaleY?: readonly [number, number]
  scaleZ?: readonly [number, number]
  /** Each copy turned about its up by an angle of its own (`RandomRotation`). @defaultValue true */
  randomRotation?: boolean
  /** Each copy's up along the normal of the triangle it stands on (`AlignToSurface`).
   *  @defaultValue true */
  alignToSurface?: boolean
  /** Whether its copies cast shadows (`bCastDynamicShadow`). @defaultValue true */
  castShadow?: boolean
}

/** What `terrain.grass` grows on a terrain (the reference's `ULandscapeGrassType`, which a
 *  landscape material's grass output feeds from a layer's weight). */
export type TerrainGrassOptions = {
  /** The painted layer whose weight grows it, by its name or its rank (`TerrainOptions.layers`). */
  layer: string | number
  /** Its varieties, each grown on its own. */
  varieties: readonly GrassVariety[]
  /** Its name, which seeds each copy's place with its component's, as the reference seeds a grass
   *  component by its grass type's name. Left out, the layer's name. */
  name?: string
  /** Whether its density follows the world's (`world.foliage.grassDensityScale`, the reference's
   *  `bEnableDensityScaling` and `grass.DensityScale`): a new density grows it again.
   *  @defaultValue true */
  enableDensityScaling?: boolean
}

/** A variety checked, every field given. */
export type CheckedVariety = Required<Omit<GrassVariety, 'model'>> & { model: LoadedModel }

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

/** `value`, refused by name unless `true` or `false`; `fallback` where it is left out. */
function checkedFlag(name: string, value: unknown, fallback: boolean) {
  if (value === undefined) return fallback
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

/** `variety` checked, its defaults the reference's, every field refused by name before it is read:
 *  a model that cannot be copied — none, or one streamed by cells — refused as `object.instances`
 *  refuses it (`INVALID_INSTANCES`). One record of every field, whatever the page wrote. */
function checkedVariety(variety: GrassVariety): CheckedVariety {
  if (!variety?.model || !isLoadedModel(variety.model))
    throw refusal('a variety draws a compiled model', { model: variety?.model })
  sourceRecord(variety.model, 0)
  const scaling = variety.scaling ?? 'uniform'
  if (scaling !== 'uniform' && scaling !== 'free' && scaling !== 'lockXZ')
    throw refusal("`scaling` is 'uniform', 'free' or 'lockXZ'", { scaling })
  return {
    model: variety.model,
    density: checkedWithin('density', variety.density ?? 400, 1000),
    useGrid: checkedFlag('useGrid', variety.useGrid, true),
    placementJitter: checkedWithin('placementJitter', variety.placementJitter ?? 1, 1),
    startCullDistance: checkedWithin('startCullDistance', variety.startCullDistance ?? 100),
    endCullDistance: checkedWithin('endCullDistance', variety.endCullDistance ?? 100),
    allowedDensityRange: checkedRange('allowedDensityRange', variety.allowedDensityRange ?? [0, 1]),
    scaling,
    scaleX: checkedRange('scaleX', variety.scaleX ?? [1, 1]),
    scaleY: checkedRange('scaleY', variety.scaleY ?? [1, 1]),
    scaleZ: checkedRange('scaleZ', variety.scaleZ ?? [1, 1]),
    randomRotation: checkedFlag('randomRotation', variety.randomRotation, true),
    alignToSurface: checkedFlag('alignToSurface', variety.alignToSurface, true),
    castShadow: checkedFlag('castShadow', variety.castShadow, true),
  }
}

/** `options` checked against the terrain's `layers`: its layer's rank, its name — a text —, its
 *  varieties, whether it follows the world's density; refused by name (`INVALID_GRASS`) before
 *  anything grows. */
export function checkedGrass(options: TerrainGrassOptions, layers: readonly TerrainLayer[]) {
  const layer =
    typeof options?.layer === 'string'
      ? layers.findIndex((l) => l.name === options.layer)
      : options?.layer
  if (!Number.isInteger(layer) || layer < 0 || layer >= layers.length)
    throw refusal('`layer` names one of the terrain’s layers', { layer: options?.layer })
  if (!Array.isArray(options.varieties))
    throw refusal('`varieties` is a list', { varieties: options.varieties })
  const name: unknown = options.name ?? layers[layer].name
  if (typeof name !== 'string') throw refusal('`name` is a text', { name })
  return {
    layer,
    name,
    varieties: options.varieties.map(checkedVariety),
    enableDensityScaling: checkedFlag('enableDensityScaling', options.enableDensityScaling, true),
  }
}

/** A terrain's grass checked (`checkedGrass`). */
export type CheckedGrass = ReturnType<typeof checkedGrass>
