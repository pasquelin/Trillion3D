// The numbers the LLM kit publishes for a form to read, with their meaning and unit
// (`field-units.test.ts`): every field of every schema its entry exports (`llm/index.ts`) but a
// tool's parameters, which stay plain JSON Schema, and a vehicle's machine by its declaration
// (`VehicleSpec`); the words a meaning counts a value of each unit in (`NAMED`); and the numbers
// whose meaning names a unit they are not counted in (`NOT_COUNTED`).
import * as LLM from '../../packages/sdk-core/src/llm/index.ts'
import type { SettingUnit } from '../../packages/sdk-core/src/llm/fieldUnits.ts'
import type { JsonSchemaProperty } from '../../packages/sdk-core/src/llm/types.ts'
import { declaredFields } from './object-fields.ts'

/** A published field: where it stands, whether it holds numbers, its meaning and its unit. */
type Field = {
  readonly at: string
  readonly number: boolean
  readonly description: string
  readonly unit?: SettingUnit
}

/** A schema node, read loosely. */
type Node = { readonly [key: string]: unknown }
const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null

/** The exports that are a tool's parameters, read off the tools themselves
 *  (`getTrillion3dTools`): a tool's `parameters`, a list of tools, or options whose every field is
 *  a tool's (`WORLD_OPTIONS_SCHEMA`, the explorer's but its own). */
export function plainExports(): string[] {
  const tools = LLM.getTrillion3dTools('json-schema')
  const parameters = new Set<unknown>(tools.map((tool) => tool.parameters))
  const fields = new Set<unknown>(
    tools.flatMap((tool) => Object.values(tool.parameters.properties)),
  )
  const isTools = (value: unknown) =>
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((one) => isNode(one) && 'parameters' in one)
  const ofTools = (value: unknown) =>
    isNode(value) &&
    isNode(value.properties) &&
    Object.values(value.properties).every((field) => fields.has(field))
  return Object.entries(LLM)
    .filter(([, value]) => parameters.has(value) || isTools(value) || ofTools(value))
    .map(([name]) => name)
}

/** Whether `node` is a field: a meaning and a kind, or the kinds it may take. */
const isField = (node: Node) =>
  typeof node.description === 'string' &&
  (typeof node.type === 'string' || Array.isArray(node.anyOf))

/** Whether the field `node` holds numbers: one, a list of them, or either. */
const holdsNumbers = (node: Node): boolean =>
  node.type === 'number' ||
  node.type === 'integer' ||
  (node.type === 'array' && isNode(node.items) && holdsNumbers(node.items)) ||
  (Array.isArray(node.anyOf) && node.anyOf.some((one) => isNode(one) && holdsNumbers(one)))

/** The fields under `value`, at `at`: each node that is one, and the fields of an object's
 *  properties, of a list's items and of each shape it may take — a list's numbers and a shape are
 *  not fields of their own, their field's unit counting them. A field one object holds at several
 *  places (a curve's key, in every channel) is read once, where `seen` first met it. */
function fieldsOf(at: string, value: unknown, into: Field[], seen: Set<unknown>, whole = true) {
  if (Array.isArray(value))
    return value.forEach((one, i) => fieldsOf(`${at}.${i}`, one, into, seen))
  if (!isNode(value) || seen.has(value)) return
  seen.add(value)
  if (whole && isField(value)) {
    const { description, unit } = value as { description: string; unit?: SettingUnit }
    into.push({ at, number: holdsNumbers(value), description, ...(unit && { unit }) })
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === 'defaults' || key === 'enum' || key === 'default') continue
    // A list's items and a field's shapes are part of it: their own fields are still fields.
    fieldsOf(`${at}.${key}`, child, into, seen, key !== 'items' && key !== 'anyOf')
  }
}

/** Every published field: each schema's the LLM kit exports for a form, a vehicle's machine's. */
export function publishedFields(): Field[] {
  const fields: Field[] = []
  const plain = new Set(plainExports()),
    seen = new Set<unknown>()
  for (const [name, value] of Object.entries(LLM))
    if (typeof value !== 'function' && !plain.has(name)) fieldsOf(name, value, fields, seen)
  for (const field of declaredFields(
    'packages/sdk-core/src/physics/vehicle/vehicleSpec.ts',
    'VehicleSpec',
  ))
    fields.push({
      at: `VehicleSpec.${field.name}`,
      number: field.kind === 'number' || field.kind === 'numbers',
      description: field.description,
      ...(field.unit && { unit: field.unit }),
    })
  return fields
}

/** A unit's symbol after a number (`4 m`, `0.4 s`), never one glued to a word (`EV100s`) nor a
 *  part of a compound unit (`N·m`, `m/s`, `rad/s`, `kg/m³`). */
const AFTER_NUMBER = '(?<=\\d )'
/** Words that make the next one a rate or an inverse (`a second`, `per metre`), not its unit. */
const NOT_AFTER = '(?<!\\b(?:per|a) )'
const word = (pattern: string) => new RegExp(pattern, 'i')
/** The words a meaning counts a value of each unit in. */
export const NAMED: Readonly<Record<SettingUnit, RegExp>> = {
  millimetres: word(`\\bmillimetres?\\b|${AFTER_NUMBER}mm\\b`),
  centimetres: word(`${NOT_AFTER}\\bcentimetres?\\b|${AFTER_NUMBER}cm\\b`),
  metres: word(
    `${NOT_AFTER}\\b(?:metre|meter)s?\\b(?! (?:a|per) second)|(?<=(?:\\d|,) )m\\b(?![/²³·])`,
  ),
  kilometres: word(`${NOT_AFTER}\\bkilometres?\\b|${AFTER_NUMBER}km\\b`),
  degrees: word(`\\bdegrees?\\b|°`),
  radians: word(`\\bradians?\\b(?! (?:a|per) second)`),
  metresPerSecond: word(`\\bm/s\\b(?!²)|\\bmetres? (?:a|per) second\\b(?! squared)`),
  radiansPerSecond: word(`(?<!\\bper )\\brad/s\\b|\\bradians? (?:a|per) second\\b`),
  metresPerSecondSquared: word(`\\bm/s²|\\bmetres? per second squared\\b`),
  kelvin: word(`\\bkelvins?\\b`),
  kilograms: word(`(?<!\\bper )\\bkilograms?\\b|(?<![/·])\\bkg\\b(?!/)`),
  kilogramsPerCubicMetre: word(`\\bkg/m³`),
  newtons: word(`\\bnewtons?\\b(?![ -]metre)`),
  newtonMetres: new RegExp(`\\bN·m\\b(?![·/])|\\bnewton[ -]metres?\\b`),
  decibels: new RegExp(`\\b[Dd]ecibels?\\b|\\bdB\\b`),
  hertz: new RegExp(`\\b[Hh]ertz\\b|\\bHz\\b`),
  revolutionsPerMinute: word(`\\brpm\\b|\\brevolutions? (?:a|per) minute\\b`),
  bytes: word(`\\bbytes?\\b`),
  megabytes: new RegExp(`\\b[Mm]egabytes?\\b(?! (?:a|per) second)|\\bMB\\b`),
  candela: word(`\\bcandelas?\\b`),
  lux: word(`\\blux\\b`),
  milliseconds: new RegExp(`\\b[Mm]illiseconds?\\b|${AFTER_NUMBER}ms\\b`),
  seconds: word(
    `\\bseconds\\b(?! per\\b)|\\b(?:first|last) second\\b|${AFTER_NUMBER}s\\b(?![/²·])`,
  ),
  percent: word(`\\bper ?cent(?:age)?\\b|%`),
}

/** The values of a ragdoll's tuning or staging (`RAGDOLL_SCHEMA.tuning`, `.staging`) counted in no
 *  unit a form shows — the body's legs, arms or heights, a ratio, a count — whose own sentence
 *  names the measures of a person it stands for (a hop's 5 to 10 cm): found by that rule, by
 *  `group.name` in the table's order, so none outlives its value. */
function bodyMeasured(section: 'tuning' | 'staging') {
  const groups: Readonly<Record<string, JsonSchemaProperty>> = LLM.RAGDOLL_SCHEMA[section]
  const names = (text: string) => Object.values(NAMED).some((unit) => unit.test(text))
  return Object.fromEntries(
    Object.entries(groups).flatMap(([group, { properties = {} }]) =>
      Object.entries(properties)
        .filter(([, field]) => !field.unit && names(field.description))
        .map(([name]) => [
          `RAGDOLL_SCHEMA.${section}.${group}.properties.${name}`,
          "the body's own measure, a ratio or a count, its sentence naming a person's",
        ]),
    ),
  )
}

/** The numbers whose meaning names a unit they are not counted in, and what they are: each held
 *  to standing, to having no unit and to naming one still, so the list cannot outlive a field. */
export const NOT_COUNTED: Readonly<Record<string, string>> = {
  'BLOOM_SCHEMA.convolution.properties.bufferScale':
    "a share of the image's width, its sentence naming the 6.7 % each side",
  'OBJECT_DEFAULTS_SCHEMA.fields.Material.specularIntensity':
    'an input from 0 to 1, its sentence naming the 4 % and 8 % it reflects',
  'OBJECT_DEFAULTS_SCHEMA.fields.Light.intensity':
    "lux for a sun, `intensityUnits`' unit for a lamp: no one unit, as Unreal's local light's",
  'OBJECT_DEFAULTS_SCHEMA.fields.Light.distanceFieldShadowRayStartOffsetDepthScale':
    "a share of a pixel's depth, over a fixed 2 cm",
  'OBJECT_DEFAULTS_SCHEMA.fields.WorldPhysicsOptions.budget.properties.softVertices':
    'a count of vertices, its sentence naming their bytes and milliseconds',
  'OBJECT_DEFAULTS_SCHEMA.fields.PhysicsFields.budget.properties.softVertices':
    'a count of vertices, its sentence naming their bytes and milliseconds',
  'OBJECT_DEFAULTS_SCHEMA.fields.HeadSettings.lookSpeed':
    "radians per pixel, which Unreal's EUnit has no unit for (a look's sensitivity: Unspecified)",
  'PARTICLE_EMITTER_SCHEMA.properties.timeScale': 'seconds of the effect per second: a ratio',
  'RAGDOLL_SCHEMA.reflexes.balance': 'a reflex from 0 to 1, its sentence naming its reach',
  'RAGDOLL_SCHEMA.reflexes.stagger': 'a reflex from 0 to 1, its sentence naming its speeds',
  'RAGDOLL_SCHEMA.reflexes.windmill':
    'a reflex from 0 to 1, its sentence naming the fall it waits for and its rates',
  // In `RAGDOLL_SCHEMA`'s order: its reflexes, then its tuning, its staging and its fit.
  ...bodyMeasured('tuning'),
  ...bodyMeasured('staging'),
  'RAGDOLL_SCHEMA.fit.ragdoll.anyOf.1.properties.humanVolume':
    'cubic metres, a volume no EUnit counts',
  'SEQUENCE_SCHEMA.curve.properties.keys.items.properties.arriveWeight':
    'a length in the plane of seconds and values: no one unit',
  'SKY_SCHEMA.heightFog.falloff': 'per metre, an inverse length no EUnit counts',
  'SKY_SCHEMA.heightFog.secondLayer.properties.falloff':
    'per metre, an inverse length no EUnit counts',
  'SKY_SCHEMA.heightFog.volumetric.properties.glow':
    'light for each metre a ray crosses, a rate no EUnit counts',
  'SKY_SCHEMA.clouds.placement': 'tiles, then a turn about the vertical: no one unit for its four',
  'WORLD_SETTINGS_SCHEMA.streamingMinRequests.property':
    'a count, its sentence naming its 2 % step',
  'WORLD_SETTINGS_SCHEMA.streamingBandwidthLimit.property':
    'megabytes a second, a rate no EUnit counts',
  'WORLD_SETTINGS_SCHEMA.animationBankTimeScale.property': "a scale of the world's seconds",
  'WORLD_SETTINGS_SCHEMA.temporalResurrectionFrames.property': 'a count of frames and their bytes',
  'WORLD_SETTINGS_SCHEMA.shadowDistanceScale.property': "a factor on a light's metres",
  'WORLD_SETTINGS_SCHEMA.contactShadowMaxLights.property': 'a count of lights and their bytes',
  'WORLD_SETTINGS_SCHEMA.shadowClipmapFirstLevel.property':
    'a level, its sentence naming its reach',
  'WORLD_SETTINGS_SCHEMA.shadowClipmapLastLevel.property': 'a level, its sentence naming its reach',
  'WORLD_SETTINGS_SCHEMA.shadowClipmapFirstCoarseLevel.property': 'a level, naming its reach',
  'WORLD_SETTINGS_SCHEMA.shadowClipmapLastCoarseLevel.property': 'a level, naming its reach',
  'WORLD_SETTINGS_SCHEMA.lightMinScreenRadius.property': "a share of the screen, naming a lamp's",
  'WORLD_SETTINGS_SCHEMA.screenProbeGatherDebugProbePlacement.property': 'a view mode',
  'WORLD_SETTINGS_SCHEMA.radianceCacheVisualizeRadiusScale.property': 'a multiple of 5 % of a cell',
  'WORLD_SETTINGS_SCHEMA.volumetricFogLampSoftening.property': "a scale of a cell's size",
  'WORLD_SETTINGS_SCHEMA.hairDeepShadowKernelType.property':
    "a filter's kind, its sentence naming its aperture's degrees",
  'WORLD_SETTINGS_SCHEMA.lutSize.property': 'a count of texels and their bytes',
}
