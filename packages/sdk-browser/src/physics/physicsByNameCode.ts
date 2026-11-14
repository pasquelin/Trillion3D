import { refusal } from '../../../sdk-core/src/contracts/nameMatch.ts'
import { knownName } from '../../../sdk-core/src/world/fields/fieldWrite.ts'
import type { PhysicsFields } from './physicsByName.ts'

/** The kind each field takes, `simulationRange` `null` too; `budget` an object of numbers, refused
 *  by its member where it is no plain one, as its keys are. */
const KINDS = {
  enabled: 'boolean',
  paused: 'boolean',
  timeScale: 'number',
  simulationRange: 'number',
  fixedStep: 'number',
  restitutionThreshold: 'number',
  penetrationSlop: 'number',
  budget: 'object',
} as const satisfies Record<keyof PhysicsFields, 'boolean' | 'number' | 'object'>
const FIELDS = Object.keys(KINDS) as (keyof PhysicsFields)[]

/** The world whose running physics is read and written by name: its liveness, its handle. */
type PhysicsWorld = { live(): unknown; physics: { handle: PhysicsFields } }

/** `Fields.physics.get`: the field of the running physics, through its member; `budget` a copy, as
 *  `set` takes it back. */
export function getPhysics({ physics }: PhysicsWorld, field: unknown): unknown {
  const value = physics.handle[knownName(field, FIELDS, 'physics')]
  return typeof value === 'object' && value !== null ? { ...value } : value
}

/** `Fields.physics.set`: the field written through its member — its bounds, its frame —, a value
 *  of another kind refused by name before, and a disposed world refused as its settings are: no
 *  physics woken for a world gone. */
export function setPhysics(world: PhysicsWorld, field: unknown, value: unknown) {
  const name = knownName(field, FIELDS, 'physics')
  const kind = KINDS[name]
  const nullable = name === 'simulationRange'
  if (typeof value !== kind && !(nullable && value === null))
    refusal(`physics.${name}`)(
      `must be ${kind === 'object' ? 'an' : 'a'} ${kind}${nullable ? ' or null' : ''}, got ${String(value)}`,
    )
  world.live()
  ;(world.physics.handle as unknown as Record<string, unknown>)[name] = value
}
