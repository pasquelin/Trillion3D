// The fields of a schema's properties walked whole, which the tests of the sky's schema and of the
// colour formats share.
import type { JsonSchemaProperty } from './types.ts'

/** Every property of `fields`, nested ones by their path, each path led by `at`. */
export const everyField = (
  fields: Record<string, JsonSchemaProperty>,
  at = '',
): [string, JsonSchemaProperty][] =>
  Object.entries(fields).flatMap(([name, field]) => [
    [`${at}${name}`, field] as [string, JsonSchemaProperty],
    ...everyField(field.properties ?? {}, `${at}${name}.`),
  ])
