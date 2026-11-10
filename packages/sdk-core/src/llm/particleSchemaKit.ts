// The pieces the particle emitter's schema is written with (`particleEmitterSchema.ts`): a number,
// a flag, a vector, a colour, a range, an object and a curve over the life, each with its default and
// its meaning.
import type { JsonSchemaProperty } from './types.ts'

export type Fields = Record<string, JsonSchemaProperty>

export const number = (
  description: string,
  value: number,
  minimum?: number,
): JsonSchemaProperty => ({
  type: 'number',
  default: value,
  ...(minimum === undefined ? {} : { minimum }),
  description,
})
export const flag = (description: string, value = false): JsonSchemaProperty => ({
  type: 'boolean',
  default: value,
  description,
})
export const vector = (
  description: string,
  value?: readonly number[],
  length = 3,
): JsonSchemaProperty => ({
  type: 'array',
  items: { type: 'number', description: 'One component.' },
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
/** A number, or the `[min, max]` range one is drawn from. */
export const range = (
  description: string,
  value: number,
  minimum?: number,
): JsonSchemaProperty => ({
  anyOf: [
    { type: 'number', ...(minimum === undefined ? {} : { minimum }), description: 'One value.' },
    vector('The range `[min, max]` it is drawn from, uniformly.', undefined, 2),
  ],
  default: value,
  description,
})
export const object = (description: string, properties: Fields, required?: string[]) => ({
  type: 'object' as const,
  description,
  properties,
  ...(required ? { required } : {}),
})
/** A curve: keys at shares of the life, linear between, held past the ends. */
export const curve = (description: string, value: JsonSchemaProperty): JsonSchemaProperty => ({
  type: 'array',
  minItems: 1,
  items: object('A key: its share of the life lived, 0 at birth, 1 at death, and its value.', {
    at: number('The share of the life, from 0 to 1, keys in order.', 0, 0),
    ...('format' in value || value.type === 'array' ? { color: value } : { value }),
  }),
  description: `${description} Linear between keys, held before the first and after the last.`,
})
