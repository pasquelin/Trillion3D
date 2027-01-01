import { joined } from '../../runtime/joined.ts'
import { EngineError } from '../../contracts/cache.ts'
import { isFiniteNumber } from '../../../../math/src/scalar/reals.ts'
import { grownLength } from '../../../../math/src/sequence/resized.ts'
import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import { SCENE_LIGHT_FLOATS, type SceneLight } from './contracts.ts'
import { LIGHT_FIELD, SIMPLE_WORD, writeLightFields, type LightLanes } from './fields.ts'

/**
 * A simple light: a light the renderer is fed for one image and the scene does not hold — a
 * particle's, an effect's. It is a point light with no shadow, no light pattern, no profile and no
 * source size, in every light group, that lights surfaces (opaque and see-through), the
 * volumetric fog and, if asked, the translucent light volume; it feeds no shadow map, no
 * indirect bounce and no ray traced pass. The host hands the whole list of an image to
 * `setSimpleLights` and the list lasts until it hands another; none of it joins `SceneLightStore`'s
 * lights, so a list that changes at every image stales no cache of theirs.
 */
export interface BasicLightEntry {
  /** Where the light is, in metres. */
  position: [number, number, number]
  /** The radius, in metres, beyond which it lights nothing. */
  radius: number
  /** The light's colour times its strength, linear RGB, three numbers of at least 0. Under the
   *  inverse square (`exponent` 0) a colour of 1 is a strength of 1e-4 candela; with an
   *  `exponent`, it is a brightness scale in no unit. */
  color: [number, number, number]
  /** The exponent of the fall-off: 0, the inverse square windowed by the radius; above 0, one less the
   *  squared distance over the squared radius to that power. Absent, 0. */
  exponent?: number
  /** How much the light's strength is divided by the image's exposure, from 0 to 1
   *  (`SceneLight.inverseExposureBlend`). Absent, 0. */
  inverseExposureBlend?: number
  /** How much of the light the volumetric fog scatters, a factor of at least 0. Absent, 0: a
   *  particle light moves fast and the fog relies on a slow temporal filter. */
  volumetricScatteringIntensity?: number
  /** The factor on the light's specular light, at least 0 and not bounded above. Absent, 1. */
  specularScale?: number
  /** The factor on the light's diffuse light, at least 0 and not bounded above. Absent, 1. */
  diffuseScale?: number
  /** Whether the light is injected into the translucent light volume. Absent, off. */
  affectsTranslucency?: boolean
  /** Whether the sampled lighting may take the light, where a view lights with it and the setting `sampledSimpleLights` is 1. Absent, off: the
   *  classic pass lights it. */
  allowSampledLighting?: boolean
  /** Whether the sampled lighting traces a shadow ray for the light where it takes it (an entry the setting `sampledSimpleLights` hands over): the light holds no
   *  shadow map, so the ray meets the scene's geometry. Absent, off: the light casts nothing. */
  sampledCastsShadow?: boolean
  /** The light's identity from one image to the next, two whole numbers of at least 0 (the host's own: the emitter's number and the light's number in it), distinct in a list.
   *  The sampled lighting follows a light by it, in each view, across the changes of order and of count of the list, reading the history of the same light; a light with none has no history. */
  lightId?: { localId: number; sourcePrimitiveId: number }
}

/** What a light of no size and no range reaches: its smallest radius, 1e-6 m. */
const SMALLEST_RADIUS = 1e-6
/** A colour of 1 under the inverse square, in candelas. */
const CANDELAS_PER_COLOUR = 1e-4

/** The slot a light that holds no shadow map has (`storeTable.ts`). */
const NO_SHADOW_SLICE = -1
/** The setting `sampledSimpleLights` by default: the lights that allow it. */
const DEFAULT_SAMPLED_MODE = 1
/** The slots the first list of lights reserves. */
const MIN_SLOTS = 8

/** The light groups of a simple light: all three. */
const EVERY_CHANNEL = { channel0: true, channel1: true, channel2: true } as const

const isWholeId = (value: unknown) => Number.isInteger(value) && (value as number) >= 0

/** The key a light's identity is looked up by. */
const keyOf = (entry: BasicLightEntry) =>
  entry.lightId && `${entry.lightId.sourcePrimitiveId}:${entry.lightId.localId}`

function check(entry: BasicLightEntry, index: number) {
  const fail = (field: string) => {
    throw new EngineError('INVALID_SCENE_LIGHT', `simple light ${index}: invalid ${field}`, {
      field,
      value: entry?.[field as keyof BasicLightEntry],
    })
  }
  if (entry === null || typeof entry !== 'object') fail('entry')
  const triple = (value: unknown, nonNegative: boolean) =>
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((c) => isFiniteNumber(c) && (!nonNegative || c >= 0))
  if (!triple(entry.position, false)) fail('position')
  if (!triple(entry.color, true)) fail('color')
  if (!isFiniteNumber(entry.radius) || entry.radius < 0) fail('radius')
  for (const field of [
    'exponent',
    'volumetricScatteringIntensity',
    'specularScale',
    'diffuseScale',
  ] as const) {
    const value = entry[field]
    if (value !== undefined && !(isFiniteNumber(value) && value >= 0)) fail(field)
  }
  for (const field of [
    'affectsTranslucency',
    'allowSampledLighting',
    'sampledCastsShadow',
  ] as const)
    if (entry[field] !== undefined && typeof entry[field] !== 'boolean') fail(field)
  const id = entry.lightId
  if (id !== undefined && !(isWholeId(id?.localId) && isWholeId(id?.sourcePrimitiveId)))
    fail('lightId')
  const blend = entry.inverseExposureBlend
  if (blend !== undefined && !(isFiniteNumber(blend) && blend >= 0 && blend <= 1))
    fail('inverseExposureBlend')
}

/** Whether two entries hold the same values, field by field. */
const sameEntry = (a: BasicLightEntry, b: BasicLightEntry) =>
  sameValues(a.position, b.position) &&
  sameValues(a.color, b.color) &&
  a.radius === b.radius &&
  a.exponent === b.exponent &&
  a.inverseExposureBlend === b.inverseExposureBlend &&
  a.volumetricScatteringIntensity === b.volumetricScatteringIntensity &&
  a.specularScale === b.specularScale &&
  a.diffuseScale === b.diffuseScale &&
  a.affectsTranslucency === b.affectsTranslucency &&
  a.allowSampledLighting === b.allowSampledLighting &&
  a.sampledCastsShadow === b.sampledCastsShadow &&
  a.lightId?.localId === b.lightId?.localId &&
  a.lightId?.sourcePrimitiveId === b.lightId?.sourcePrimitiveId

/** A copy the host cannot change behind the list's back. */
const snapshot = (entry: BasicLightEntry): BasicLightEntry => ({
  ...entry,
  position: [...entry.position],
  color: [...entry.color],
  ...(entry.lightId && { lightId: { ...entry.lightId } }),
})

/** The scene light an entry is lit as: a point light with the entry's fall-off, scales and fog share (not validated as a scene
 *  light is: its shares are not bounded above, nor its radius below). */
function recordOf(entry: BasicLightEntry): SceneLight {
  const exponent = entry.exponent ?? 0
  const squared = exponent === 0
  return {
    id: 'simple',
    kind: 'point',
    position: entry.position,
    range: Math.max(entry.radius, SMALLEST_RADIUS),
    color: entry.color,
    intensity: squared ? CANDELAS_PER_COLOUR : 1,
    intensityUnits: 'candelas',
    inverseSquared: squared,
    ...(squared ? {} : { radialExponent: exponent }),
    diffuseShare: entry.diffuseScale ?? 1,
    specularShare: entry.specularScale ?? 1,
    inverseExposureBlend: entry.inverseExposureBlend ?? 0,
    fogScattering: entry.volumetricScatteringIntensity ?? 0,
    lightGroups: EVERY_CHANNEL,
    castsShadow: false,
    mobility: 'movable',
    // Its light reaches no indirect bounce.
    indirectLightingIntensity: 0,
  }
}

/** Whether an entry can light anything: a light whose radius and colour are both nothing is left out. */
const lights = (entry: BasicLightEntry) =>
  entry.radius > 1e-4 || Math.max(entry.color[0], entry.color[1], entry.color[2]) > 1e-4

/**
 * The list `entries` gives after the list `held`: its entries that light anything, copied, or `held`
 * itself where they hold the same values.
 * @throws EngineError `INVALID_SCENE_LIGHT` naming the entry and the field out of its range, or an
 * identity given twice.
 */
export function takeSimpleLights(
  held: readonly BasicLightEntry[],
  entries: readonly BasicLightEntry[],
): readonly BasicLightEntry[] {
  entries.forEach(check)
  const seen = new Set<string>()
  for (const [index, entry] of entries.entries()) {
    const key = keyOf(entry)
    if (key === undefined) continue
    if (seen.has(key))
      throw new EngineError(
        'INVALID_SCENE_LIGHT',
        `simple light ${index}: lightId ${key} is already given to another light`,
        { field: 'lightId', value: entry.lightId },
      )
    seen.add(key)
  }
  const lit = entries.filter(lights)
  return lit.length === held.length && lit.every((entry, slot) => sameEntry(entry, held[slot]!))
    ? held
    : lit.map(snapshot)
}

/** Whether two settings views of the same kind hold the same values. */
function sameView(held: object, view: object) {
  for (const field in held) {
    const name = field as keyof typeof held
    if (held[name] !== view[name]) return false
  }
  return true
}

type Lanes = Pick<LightLanes, 'contactView' | 'shadowView'>

/** What the simple lights hold: the packed table, each slot's record, switches and identity, the
 *  settings they are written under and the views they were last folded with. */
function emptyTable(lanes: Lanes) {
  const packed = new Float32Array(0)
  return {
    packed,
    words: new Uint32Array(packed.buffer),
    records: [] as SceneLight[],
    // The lit entries of the list last handed, copied: the next list is compared with them.
    source: [] as readonly BasicLightEntry[],
    affects: new Uint8Array(0),
    allowsSampled: new Uint8Array(0),
    castsSampled: new Uint8Array(0),
    keys: [] as (string | undefined)[],
    classic: 0,
    epoch: 0,
    allowed: true,
    hairLit: true,
    sampledMode: DEFAULT_SAMPLED_MODE,
    folded: { contactView: { ...lanes.contactView }, shadowView: { ...lanes.shadowView } },
  }
}
type SimpleTable = ReturnType<typeof emptyTable>

/** Gives the table the room of `count` lights, which only grows (`capacity`). */
function reserve(table: SimpleTable, count: number) {
  const floats = count * SCENE_LIGHT_FLOATS,
    { length } = table.packed
  if (floats <= length) return
  table.packed = new Float32Array(
    grownLength(length, Math.max(floats, MIN_SLOTS * SCENE_LIGHT_FLOATS)),
  )
  table.words = new Uint32Array(table.packed.buffer)
  const slots = table.packed.length / SCENE_LIGHT_FLOATS
  table.affects = new Uint8Array(slots)
  table.allowsSampled = new Uint8Array(slots)
  table.castsSampled = new Uint8Array(slots)
}

/** Writes the records into the table under the views' present settings, under a new `epoch`. */
function write(table: SimpleTable, lanes: Lanes) {
  const { packed, words, sampledMode, folded } = table
  const into = { packed, words, contactView: lanes.contactView, shadowView: lanes.shadowView }
  table.classic = 0
  table.records.forEach((record, slot) => {
    const base = slot * SCENE_LIGHT_FLOATS
    writeLightFields(into, base, record)
    // A simple light holds no shadow map: no slice, as a scene light that has none.
    packed[base + LIGHT_FIELD.shadowSlice] = NO_SHADOW_SLICE
    // Which pass lights it where a view lights with the sampled lighting: the classic one unless the setting hands it over.
    const sampledTakes = sampledMode === 2 || (sampledMode === 1 && table.allowsSampled[slot] === 1)
    if (!sampledTakes) table.classic++
    // A whole number held as the float of its value: exact, and no subnormal for a backend to flush.
    packed[base + LIGHT_FIELD.simpleWord] =
      (sampledTakes ? 0 : SIMPLE_WORD.classic) |
      (sampledTakes && table.castsSampled[slot] === 1 ? SIMPLE_WORD.sampledShadow : 0) |
      (table.affects[slot] === 1 ? SIMPLE_WORD.translucency : 0)
  })
  Object.assign(folded.contactView, lanes.contactView)
  Object.assign(folded.shadowView, lanes.shadowView)
  table.epoch++
}

/** What the renderer reads of the table. */
const tableReaders = (table: SimpleTable) => ({
  /** How many simple lights the image lights: none where the renderer does not take them. */
  get count() {
    return table.allowed ? table.source.length : 0
  },
  /** How many of them only the classic pass lights (the sampled lighting takes the others). */
  get classicCount() {
    return table.allowed ? table.classic : 0
  },
  /** The identity of light `slot` (`BasicLightEntry.lightId`), none for a light without one: what a view follows it by from one image to the next. */
  identityOf: (slot: number) => table.keys[slot],
  /** The room the buffer keeps for them: 0 until the host hands any, then the most it has handed
   *  (rounded up), never less, an empty list included — so a program, a buffer or a history keyed on it
   *  changes a few times, not at every image nor each time an effect stops and starts again. */
  get capacity() {
    return table.packed.length / SCENE_LIGHT_FLOATS
  },
  /** The lights, `SCENE_LIGHT_FLOATS` each. */
  get packed() {
    return table.packed
  },
  /** Whether the hair strands are lit by the simple lights. */
  get hairLit() {
    return table.hairLit
  },
  /** Whether light `slot` is injected into the translucent light volume. */
  affectsTranslucency: (slot: number) => table.affects[slot] === 1,
  /** Bumped at every `set` that changes the list, every change of the settings and every change of the views the lights are folded with. */
  get epoch() {
    return table.epoch
  },
})

/**
 * The simple lights of the image as the GPU reads them: `SCENE_LIGHT_FLOATS` a light, packed as the
 * store's lights are, with no header (`SceneLightStore.simple`). `lanes` are the store's views: a simple
 * light's kind and contact lanes are folded with them, and written again when they change (`fold`).
 */
export function createSimpleLights(lanes: Lanes) {
  const table = emptyTable(lanes)
  return joined(tableReaders(table), {
    /** Replaces the image's simple lights; entries that light nothing are left out. A list that holds what the last one did changes nothing; returns whether it did. */
    set(entries: readonly BasicLightEntry[]) {
      const source = takeSimpleLights(table.source, entries)
      if (source === table.source) return false
      table.source = source
      reserve(table, source.length)
      table.records = source.map(recordOf)
      table.keys = source.map(keyOf)
      source.forEach((entry, slot) => {
        table.affects[slot] = entry.affectsTranslucency ? 1 : 0
        table.allowsSampled[slot] = entry.allowSampledLighting ? 1 : 0
        table.castsSampled[slot] = entry.sampledCastsShadow ? 1 : 0
      })
      write(table, lanes)
      return true
    },
    /** Whether the renderer takes them (the setting `allowCheapLights`), whether hair is lit by them
     *  (`hairSimpleLights`) and which of them the sampled lighting takes (`sampledSimpleLights`): a change moves `epoch`. */
    configure(allow: boolean, hair: boolean, sampled = DEFAULT_SAMPLED_MODE) {
      if (table.allowed === allow && table.hairLit === hair && table.sampledMode === sampled) return
      table.allowed = allow
      table.hairLit = hair
      table.sampledMode = sampled
      write(table, lanes)
    },
    /** The store's views (`lanes`) were changed: writes the lights again, under a new `epoch`, if they differ from those the lights were last written under. */
    fold() {
      const { contactView, shadowView } = table.folded
      if (sameView(contactView, lanes.contactView) && sameView(shadowView, lanes.shadowView)) return
      write(table, lanes)
    },
  })
}

/** The lights a store hands to the GPU after its own. */
export type SimpleLights = ReturnType<typeof createSimpleLights>
