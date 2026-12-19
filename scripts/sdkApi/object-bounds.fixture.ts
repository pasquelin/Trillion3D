// How a published bound of an object's numbers (`OBJECT_DEFAULTS_SCHEMA.fields`) is tried against
// the engine's own check of it (`object-bounds.test.ts`, `world-bounds.test.ts`): each closed end
// taken and refused just past, each open end refused and taken just inside, a whole number refused
// between two.
import type { ObjectFieldSchema } from '../../packages/sdk-core/src/llm/types.ts'
import { OBJECT_DEFAULTS_SCHEMA } from '../../packages/sdk-core/src/llm/objectDefaultsSchema.ts'
import { fieldPasses } from '../../packages/sdk-core/src/world/fields/fieldOwners.ts'

/** Each effect pass, by the type its table names, made of no option. */
export const PASSES = fieldPasses()

/** A type whose bounds are tried. */
export type Bounded =
  | 'Light'
  | 'Mesh'
  | 'Material'
  | 'WorldPhysicsOptions'
  | 'PhysicsFields'
  | 'WorldClock'
  | 'WorldListener'
  | 'ArmCameraSettings'
  | keyof typeof PASSES

/** What a value is tried as, and whether the check should take it. */
type Probe = readonly [value: number, takes: boolean]

/** The values that try `schema`'s bounds: each closed end taken and refused just past, each open
 *  end refused and taken just inside, a whole number refused between two. */
export function probes(schema: ObjectFieldSchema): Probe[] {
  const whole = schema.type === 'integer'
  const step = (at: number) => (whole ? 1 : Math.max(Math.abs(at) * 1e-9, 1e-9))
  const { minimum, exclusiveMinimum, maximum, exclusiveMaximum } = schema
  const out: Probe[] = []
  if (minimum !== undefined) out.push([minimum, true], [minimum - step(minimum), false])
  if (exclusiveMinimum !== undefined)
    out.push([exclusiveMinimum, false], [exclusiveMinimum + step(exclusiveMinimum), true])
  if (maximum !== undefined) out.push([maximum, true], [maximum + step(maximum), false])
  if (exclusiveMaximum !== undefined)
    out.push([exclusiveMaximum, false], [exclusiveMaximum - step(exclusiveMaximum), true])
  const low = minimum ?? exclusiveMinimum ?? (maximum ?? exclusiveMaximum)! - 2
  if (whole) out.push([low + 0.5, false])
  return out
}

/** The number `schema` publishes: itself, or the number of the kinds it takes beside its words
 *  (`anyOf`, a load priority's). */
export const numberOf = (schema: ObjectFieldSchema): ObjectFieldSchema =>
  (schema.anyOf?.find((one) => one.type === 'integer' || one.type === 'number') as
    ObjectFieldSchema | undefined) ?? schema

/** The bounded fields `type` publishes, by name, each its number (`numberOf`). */
export const bounded = (type: Bounded) =>
  Object.entries(OBJECT_DEFAULTS_SCHEMA.fields[type])
    .map(([field, schema]) => [field, numberOf(schema)] as const)
    .filter(([, schema]) =>
      [schema.minimum, schema.exclusiveMinimum, schema.maximum, schema.exclusiveMaximum].some(
        (bound) => bound !== undefined,
      ),
    ) as [string, ObjectFieldSchema][]

/** Whether `run` passes, not throwing. */
export function passes(run: () => void) {
  try {
    run()
    return true
  } catch {
    return false
  }
}

/** Whether a node's switch `field` takes `value`, written on a fresh `make()`. */
export const switchTakes = (make: () => object, field: string) => (value: number) =>
  passes(() => void ((make() as Record<string, unknown>)[field] = value))

/** Each wrong probe of `type`'s bounded fields, `takes` the engine's check of a field. */
export function wrongProbes(
  type: Bounded,
  takes: (field: string, schema: ObjectFieldSchema) => (value: number) => boolean,
) {
  const wrong: string[] = []
  for (const [field, schema] of bounded(type)) {
    const check = takes(field, schema)
    for (const [value, expected] of probes(schema))
      if (check(value) !== expected)
        wrong.push(`${type}.${field} ${expected ? 'refuses' : 'takes'} ${value}`)
  }
  return wrong
}
