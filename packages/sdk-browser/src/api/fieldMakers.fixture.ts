// The makers of the objects whose fields are taken by name, as the tests of the fields read them:
// every member of the light, material and effect families that makes one of no option, the type of
// what one made, and what a call throws.
import { light } from '../../../sdk-core/src/world/light/light.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { effect } from '../../../sdk-core/src/world/effect/index.ts'
import { FIELD_OWNER_CLASSES } from '../../../sdk-core/src/world/fields/fieldOwners.ts'
import type { FieldOwner, FieldTarget } from '../../../sdk-core/src/world/fields/fieldTypes.ts'

/** A maker of an object whose fields are taken by name, given its options. */
export type FieldMaker = (options?: object) => FieldTarget

/** The type whose fields `made` takes by name; none for any other value. */
export const ownerOf = (made: unknown) =>
  Object.entries(FIELD_OWNER_CLASSES).find(([, owner]) => made instanceof owner)?.[0] as
    FieldOwner | undefined

/** Every member of the light, material and effect families that makes, of no option, an object
 *  whose fields are taken by name, by its name and type: a graph's or an instance's needs what it
 *  is made of. */
export function fieldMakers(): [name: string, make: FieldMaker, type: FieldOwner][] {
  const found: [string, FieldMaker, FieldOwner][] = []
  for (const members of [light, material, effect] as Record<string, unknown>[])
    for (const [name, make] of Object.entries(members)) {
      let type: FieldOwner | undefined
      try {
        type = ownerOf((make as FieldMaker)())
      } catch {
        continue
      }
      if (type) found.push([name, make as FieldMaker, type])
    }
  return found
}

/** What `run` throws, its class and message; none where it throws nothing. */
export function thrown(run: () => unknown) {
  try {
    run()
    return undefined
  } catch (error) {
    return `${(error as Error).constructor.name}: ${(error as Error).message}`
  }
}
