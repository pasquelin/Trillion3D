import { readFile } from 'node:fs/promises'
import type { TestContext } from 'node:test'
import { Worker as NodeWorker } from 'node:worker_threads'
import { channelWords, resolveCollision } from '../../../sdk-core/src/physics/collisionChannels.ts'
import {
  BODY_INDEX,
  CAST,
  CAST_AT,
  CAST_WORDS,
  EVENT_WORDS,
  HIT_AT,
  POSE_WORDS,
} from '../../../sdk-core/src/physics/layout.ts'
import {
  DEFAULT_PHYSICS_BUDGET,
  DEFAULT_RESTITUTION_THRESHOLD,
  GRAVITY_PRESETS,
  PHYSICS_STEP,
  type PhysicsBudget,
} from '../../../sdk-core/src/physics/options.ts'
import { HUMAN_BODY } from '../../../sdk-core/src/collision/characterSettings.ts'
import type { Ray } from '../../../sdk-core/src/world/math/volumes.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { createPhysicsBodies } from './bodies/bodies.ts'
import { createCharacterDriver } from './character/characterDriver.ts'
import { openJolt, startJolt } from './joltModule.ts'
import { physicsRaycast, type PhysicsRaycastOptions } from './raycast.ts'
import type { PhysicsSession } from './session/session.ts'
import { engineIdOf } from './simulatedIds.ts'
import type { JoltThreadStart, SpawnJoltThread } from './joltThreads.ts'
import { NO_INDEX } from '../../../math/src/constants.ts'

/** A committed module started for the tests: 64 bodies and 64 MB unless told otherwise, in fixed
 *  steps of `step` seconds, a contact bouncing past `restitutionThreshold` m/s² times the step
 *  (`startJolt`). */
export async function startModule(
  budget: Partial<PhysicsBudget> = {},
  pool: { count: number; spawn: SpawnJoltThread } | null = null,
  step = PHYSICS_STEP,
  restitutionThreshold = DEFAULT_RESTITUTION_THRESHOLD,
) {
  const file = pool ? './joltPhysicsThreads.wasm' : './joltPhysics.wasm'
  const bytes = await readFile(new URL(file, import.meta.url))
  const full = { ...DEFAULT_PHYSICS_BUDGET, bodies: 64, memoryBytes: 64 << 20, ...budget }
  const opened = await openJolt(bytes, full.memoryBytes, pool)
  const jolt = startJolt(opened, full, pool?.count ?? 1, step, restitutionThreshold)
  /** A diagnostic the module answers: a count it keeps since it started, or its heap's bytes. */
  const count = (name: string) => () => (opened.exports[name] as () => number)()
  /** The joints visited by the gear linking, the step's breaking, and the bodies placed against
   *  the view (`jolt_*_visits`). */
  const visits = {
    link: count('jolt_link_visits'),
    break: count('jolt_break_visits'),
    place: count('jolt_place_visits'),
  }
  /** The height fields a write had made again, past what they held in place
   *  (`jolt_field_remakes`). */
  const remakes = count('jolt_field_remakes')
  /** The bytes the module's heap holds now (`jolt_heap_bytes`). */
  const heap = count('jolt_heap_bytes')
  /** The module's own exports and memory, for a test that writes its buffers itself. */
  return { ...jolt, visits, remakes, heap, raw: opened }
}

/** `WebAssembly.instantiate` mocked for `t`: the module the page opens answers its own exports,
 *  `answers` over them — a module built otherwise, or one whose page never wrote a setting. */
export function answering(t: TestContext, answers: Record<string, () => number>) {
  const instantiate = WebAssembly.instantiate
  t.mock.method(
    WebAssembly,
    'instantiate',
    async (module: WebAssembly.Module, imports: WebAssembly.Imports) => {
      const { exports } = (await instantiate(module, imports)) as WebAssembly.Instance
      return { exports: { ...exports, ...answers } }
    },
  )
}

/** One of the threaded module's threads run in a Node worker. */
export function nodeThread(start: JoltThreadStart) {
  const loader = new URL('./joltThreads.ts', import.meta.url).href
  return new NodeWorker(
    `import(${JSON.stringify(loader)}).then((m) => m.runJoltThread(require('node:worker_threads').workerData))`,
    { eval: true, workerData: start },
  )
}

/** The threaded module stepped by `count` threads (Node workers); `close` stops them. */
export async function startThreaded(count: number, budget: Partial<PhysicsBudget> = {}) {
  const threads: NodeWorker[] = []
  const spawn = (start: JoltThreadStart) => threads.push(nodeThread(start))
  const jolt = await startModule(budget, { count, spawn })
  return { jolt, threads, close: () => Promise.all(threads.map((thread) => thread.terminate())) }
}

/** A started test module. */
export type Module = Awaited<ReturnType<typeof startModule>>

/** The last step's events: `[type, a, b, impulse]` each. */
export function events(jolt: Module) {
  const words = jolt.events(),
    floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  return Array.from({ length: words.length / EVENT_WORDS }, (_, r) => {
    const at = r * EVENT_WORDS
    return [words[at], words[at + 1], words[at + 2], floats[at + 3]]
  })
}

/** The query of a ray from `origin` along `travel`, as far as it reaches, on the sight
 *  channel. */
function rayQuery(origin: readonly number[], travel: readonly number[]) {
  const query = new Uint32Array(CAST_WORDS)
  query[CAST_AT.kind] = CAST.ray
  query[CAST_AT.ignored] = NO_INDEX
  new Float32Array(query.buffer).set([...origin, ...travel], CAST_AT.origin)
  query.set(channelWords(resolveCollision({ channel: 'sight' }, 'solid')), CAST_AT.channel)
  return query
}

/** The query of a ray straight down at `x`, from y = 5 for 10 m, on the sight channel. */
export const rayDown = (x: number) => rayQuery([x, 5, 0], [0, -10, 0])

/** A ray down at `x` through the module, straight (`rayDown`): its hit words. */
export const castDown = (jolt: Module, x: number) => jolt.cast(rayDown(x))

/** The coordinate on `axis` — 0 to 2, x to z: its height unless told — of the point where a ray
 *  from `origin` along `travel` (`rayQuery`) meets `jolt`'s bodies; NaN where it meets none. */
export function hitCoordinate(
  jolt: Module,
  origin: readonly number[],
  travel: readonly number[],
  axis = 1,
) {
  const hit = jolt.cast(rayQuery(origin, travel))
  return hit[HIT_AT.body] === NO_INDEX ? NaN : new Float32Array(hit.buffer)[HIT_AT.point + axis]
}

/** The height where a ray straight down at `x`, from y = 5 for 10 m (`rayDown`), meets `jolt`'s
 *  bodies: the top of what stands there; NaN over nothing. */
export const topAt = (jolt: Module, x = 0) => hitCoordinate(jolt, [x, 5, 0], [0, -10, 0])

/** The pose record of body `slot` among the `count` the last step posed (`jolt.poses`), as the
 *  float32s its numbers are written as; `undefined` when the step posed it not. */
export function poseOf(jolt: Module, count: number, slot: number) {
  const words = jolt.poses(count)
  for (let at = 0; at < count * POSE_WORDS; at += POSE_WORDS)
    if ((words[at] & BODY_INDEX) === slot)
      return new Float32Array(words.buffer, words.byteOffset + at * 4, POSE_WORDS)
  return undefined
}

/** Throws what it is handed: a refusal or a failure a fixture is told of fails the test. */
export const thrown = (error: unknown) => {
  throw error
}

/** `world.raycast(ray, options)` asked of `jolt`, its bodies those of `bodies`: the hit named. */
export function moduleRaycast(jolt: Module, bodies: ReturnType<typeof createPhysicsBodies>) {
  const session = {
    cast: async (queries: Uint32Array) => jolt.cast(queries),
    objectOf: bodies.meshOf,
    partOf: () => null,
    engineIdOf: (node: Object3D) => engineIdOf(bodies, node),
    materialOf: () => -1,
  }
  return (ray: Ray, options: PhysicsRaycastOptions) =>
    physicsRaycast(session as unknown as PhysicsSession, ray, options, 1000)
}

/** The character of `settings`, the human one unless told otherwise, made standing at `feet` in
 *  `jolt`, in the one step that adds the bodies `words` writes: its driver, read once. */
export function standCharacter(
  jolt: Module,
  words: Uint32Array,
  feet: number[],
  settings = HUMAN_BODY,
) {
  const driver = createCharacterDriver()
  const made = driver.configure({ ...settings }, GRAVITY_PRESETS.earth, feet)!
  const all = new Uint32Array(words.length + made.length)
  all.set(words)
  all.set(made, words.length)
  jolt.step(all, 0)
  driver.read(jolt.character(), 0)
  return driver
}
