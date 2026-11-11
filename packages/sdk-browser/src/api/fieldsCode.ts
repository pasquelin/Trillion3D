/**
 * THE FIELDS BY NAME, a family of its own (`fields`, loaded once by `fields()`, `fieldsFamily.ts`):
 * the reflection data of the engine's objects — the tables of their fields' names, kinds and
 * bounds, printed from their declarations and rules — and the checks a write by name passes before
 * the write a page's code makes, at the call: an object's (a material, a light, a mesh, an effect
 * pass), a world's settings, its running physics', a partitioned model's grid's and a page's
 * streaming source's. As Unreal keeps
 * a property's editor metadata out of a shipping build: a page that names no field never downloads
 * it.
 */
import { refusal } from '../../../sdk-core/src/contracts/nameMatch.ts'
import { FIELD_OWNER_CLASSES } from '../../../sdk-core/src/world/fields/fieldOwners.ts'
import type { FieldOwner } from '../../../sdk-core/src/world/fields/fieldTypes.ts'
import { readField, writeField } from '../../../sdk-core/src/world/fields/fieldWrite.ts'
import { getPhysics, setPhysics } from '../physics/physicsByNameCode.ts'
import { getGrid, setGrid } from './gridByNameCode.ts'
import { getSource, setSource } from './sourceByNameCode.ts'
import { getSetting, setSetting } from '../session/world/settingsByNameCode.ts'
import { worldPartsOf } from '../session/world/session.ts'
import type { Fields } from './fieldsFamily.ts'

/** Each type the table names with its class (`FIELD_OWNER_CLASSES`). */
const OWNERS = Object.entries(FIELD_OWNER_CLASSES) as [FieldOwner, abstract new () => object][]

/** The type whose table names `target`'s fields; any other target refused by name. */
function ownerOf(target: unknown): FieldOwner {
  for (const [type, made] of OWNERS) if (target instanceof made) return type
  return refusal('fields')(
    'a material, a light, a mesh or an effect pass of the effect family takes fields by name; ' +
      "a world's settings and physics are Fields.settings and Fields.physics",
  )
}

/** The parts of `world`, `what` naming the call that refuses anything but a world `createWorld`
 *  made. */
const partsOf = (world: unknown, what: string) =>
  worldPartsOf(world) ?? refusal(what)('no world createWorld made')

/** The fields by name (`Fields`), each call checked and written — or read — at once. */
export const fields = {
  set: (target: object, name: unknown, value: unknown) =>
    writeField(target, ownerOf(target), name, value),
  get: (target: object, name: unknown) => readField(target, ownerOf(target), name),
  settings: {
    set: (world: object, family: unknown, field: unknown, value: unknown) =>
      setSetting(partsOf(world, 'settings'), family, field, value),
    get: (world: object, family: unknown, field: unknown) =>
      getSetting(partsOf(world, 'settings'), family, field),
  },
  physics: {
    set: (world: object, field: unknown, value: unknown) =>
      setPhysics(partsOf(world, 'physics'), field, value),
    get: (world: object, field: unknown) => getPhysics(partsOf(world, 'physics'), field),
  },
  partitionGrid: { set: setGrid, get: getGrid },
  partitionSource: { set: setSource, get: getSource },
} as Fields
