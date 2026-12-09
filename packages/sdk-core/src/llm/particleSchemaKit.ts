// The pieces the particle emitter's schema is written with (`particleEmitterSchema.ts`): a number,
// a flag, a vector, a colour, a range, an object and a curve over the life, each with its default and
// its meaning. Its vector is the ragdoll's too (`ragdollSchema.ts`).
import type { JsonSchemaProperty } from './types.ts'
import { PARTICLE_FLOORS, PARTICLE_TOPS, type ParticleFloor } from '../modules/particles/llm.ts'

export type Fields = Record<string, JsonSchemaProperty>

/** The bound of a number on its floor (`PARTICLE_FLOORS`): above 0, or 0 or more; none without. */
const floorOf = (floor?: ParticleFloor) =>
  floor === 'above' ? { exclusiveMinimum: 0 } : floor === 'least' ? { minimum: 0 } : {}

/** A number, its default `value` where it has one, on its `floor`, under its `top`. */
export const number = (
  description: string,
  value: number | undefined,
  floor?: ParticleFloor,
  top?: number,
): JsonSchemaProperty => ({
  type: 'number',
  ...(value === undefined ? {} : { default: value }),
  ...floorOf(floor),
  ...(top === undefined ? {} : { maximum: top }),
  description,
})
export const flag = (description: string, value = false): JsonSchemaProperty => ({
  type: 'boolean',
  default: value,
  description,
})
/** `length` numbers, each on its `floor`. */
export const vector = (
  description: string,
  value?: readonly number[],
  length = 3,
  floor?: ParticleFloor,
): JsonSchemaProperty => ({
  type: 'array',
  items: { type: 'number', ...floorOf(floor), description: 'One component.' },
  minItems: length,
  maxItems: length,
  ...(value ? { default: value } : {}),
  description,
})
/** Four linear numbers, red, green, blue and opacity: a colour a person picks (`format: 'color'`),
 *  or a factor on one, a scale per channel no picker holds (`format: 'linear-rgb'`). */
export const color = (
  description: string,
  value: readonly number[],
  format: 'color' | 'linear-rgb' = 'color',
): JsonSchemaProperty => ({
  ...vector(`${description} Linear red, green, blue and opacity.`, value, 4),
  format,
})
/** A number, or the `[min, max]` range one is drawn from, each on its `floor`. */
export const range = (
  description: string,
  value: number,
  floor?: ParticleFloor,
): JsonSchemaProperty => ({
  anyOf: [
    { type: 'number', ...floorOf(floor), description: 'One value.' },
    vector('The range `[min, max]` it is drawn from, uniformly.', undefined, 2, floor),
  ],
  default: value,
  description,
})
export const object = (description: string, properties: Fields, required?: string[]) => ({
  /** The JSON schema type, always `object`. */
  type: 'object' as const,
  /** The description the model reads for it. */
  description,
  properties,
  ...(required
    ? {
        /** The property names that must be set; left out when none are. */
        required,
      }
    : {}),
})
/** A curve: keys at shares of the life, linear between, held past the ends. */
export const curve = (description: string, value: JsonSchemaProperty): JsonSchemaProperty => ({
  type: 'array',
  minItems: 1,
  items: object('A key: its share of the life lived, 0 at birth, 1 at death, and its value.', {
    at: number(
      'The share of the life, from 0 to 1, keys in order.',
      0,
      PARTICLE_FLOORS['curve.at'],
      PARTICLE_TOPS['curve.at'],
    ),
    ...('format' in value || value.type === 'array' ? { color: value } : { value }),
  }),
  description: `${description} Linear between keys, held before the first and after the last.`,
})
