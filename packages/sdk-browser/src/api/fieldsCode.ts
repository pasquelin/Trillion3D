/**
 * THE FIELDS BY NAME, a family of its own (`fields`, loaded once by `fields()`, `fieldsFamily.ts`):
 * the reflection data of the engine's objects — the tables of their fields' names, kinds and
 * bounds, printed from their declarations and rules, and an object's defaults by kind — and the
 * checks a write by name passes before the write a page's code makes, at the call: an object's (a
 * material, a light, a mesh, an effect pass), a world's members' (`world.clock`, `world.listener`),
 * its settings, its running physics', a partitioned model's grid's and a page's streaming source's.
 */
import { refusal } from '../../../sdk-core/src/contracts/nameMatch.ts'
import { FIELD_OWNER_CLASSES } from '../../../sdk-core/src/world/fields/fieldOwners.ts'
import type { FieldOwner } from '../../../sdk-core/src/world/fields/fieldTypes.ts'
import { readField, writeField } from '../../../sdk-core/src/world/fields/fieldWrite.ts'
import { defaultOf } from '../../../sdk-core/src/world/fields/fieldDefaults.ts'
import { getPhysics, setPhysics } from '../physics/physicsByNameCode.ts'
import { getGrid, setGrid } from './gridByNameCode.ts'
import { getSource, setSource } from './sourceByNameCode.ts'
import { getSetting, setSetting } from '../session/world/settingsByNameCode.ts'
import { worldPartsOf } from '../session/world/session.ts'
import { WORLD_CLOCK_RULES, WorldClock } from '../session/world/frames/worldClock.ts'
import { LISTENER_RULES, WorldListener } from '../modules/audio/engine.ts'
import { knownName } from '../../../sdk-core/src/world/fields/fieldWrite.ts'
import { renamed } from '../../../sdk-core/src/contracts/renamedNames.ts'
import { ruleFields } from '../../../sdk-core/src/contracts/settingRules.ts'
import type { Fields } from './fieldsFamily.ts'

/** Each type the table names with its class (`FIELD_OWNER_CLASSES`). */
const OWNERS = Object.entries(FIELD_OWNER_CLASSES) as [FieldOwner, abstract new () => object][]

/** The type whose table names `target`'s fields; any other target refused by name. */
function ownerOf(target: unknown): FieldOwner {
  for (const [type, made] of OWNERS) if (target instanceof made) return type
  return refusal('fields')(
    'a material, a light, a mesh, an effect pass of the effect family, world.clock or ' +
      "world.listener takes fields by name; a world's settings and physics are Fields.settings " +
      'and Fields.physics',
  )
}

/** A world's members whose fields are taken by name through their own members — the same rules,
 *  the same errors as a page's typed write, the setter's own —: each with the fields written, its
 *  rules' (`WORLD_CLOCK_RULES`, `LISTENER_RULES`), and read, the clock's `time` besides, those the
 *  LLM kit publishes of it (`OBJECT_DEFAULTS_SCHEMA.fields`), and what a refusal of a name calls it. */
export const MEMBER_FIELDS = /* @__PURE__ */ (() => {
  const clock = ruleFields(WORLD_CLOCK_RULES),
    listener = ruleFields(LISTENER_RULES)
  return [
    { made: WorldClock, what: 'world.clock', written: clock, read: ['time', ...clock] },
    { made: WorldListener, what: 'world.listener', written: listener, read: listener },
  ] as const
})()

/** The world's member `target` is (`MEMBER_FIELDS`), none for any other target. */
const memberOf = (target: unknown) => MEMBER_FIELDS.find(({ made }) => target instanceof made)

/** Writes `target`'s field `name`: a member's through its setter, its name refused where it takes
 *  none of it; an object's by its table (`writeField`). A field named as it was before it was
 *  renamed is written under its new name. */
function setField(target: object, given: unknown, value: unknown) {
  const name = renamed('key', given)
  const member = memberOf(target)
  if (!member) return writeField(target, ownerOf(target), name, value)
  ;(target as Record<string, unknown>)[knownName(name, member.written, member.what)] = value
}

/** `target`'s field `name`: a member's as its getter reads it, an object's by its table; one named
 *  as it was before it was renamed read under its new name. */
function getField(target: object, given: unknown) {
  const name = renamed('key', given)
  const member = memberOf(target)
  if (!member) return readField(target, ownerOf(target), name)
  return (target as Record<string, unknown>)[knownName(name, member.read, member.what)]
}

/** The parts of `world`, `what` naming the call that refuses anything but a world `createWorld`
 *  made. */
const partsOf = (world: unknown, what: string) =>
  worldPartsOf(world) ?? refusal(what)('no world createWorld made')

/** The fields by name (`Fields`), each call checked and written — or read — at once. */
export const fields = {
  set: setField,
  get: getField,
  defaultOf: (target: object, name: unknown) =>
    defaultOf(target, ownerOf(target), renamed('key', name)),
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
