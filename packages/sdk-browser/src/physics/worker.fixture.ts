import { readFile } from 'node:fs/promises'
import {
  DEFAULT_PENETRATION_SLOP,
  DEFAULT_PHYSICS_BUDGET,
  DEFAULT_RESTITUTION_THRESHOLD,
  PHYSICS_STEP,
  type PhysicsBudget,
} from '../../../sdk-core/src/physics/options.ts'
import { POSE_WORDS, PHYSICS_LAYOUT_VERSION } from '../../../sdk-core/src/physics/layout.ts'
import { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import { Group } from '../../../sdk-core/src/world/object/object3d.ts'

import { resultWords, type FromPhysics, type PhysicsResults, type ToPhysics } from './protocol.ts'
import { worldPhysicsAlone } from './worldPhysics.fixture.ts'

/** A worker faked in place of `Worker`: it keeps the command words the page sends it. */
interface FakeWorker {
  onmessage(event: { data: unknown }): void
  onerror(event: { message: string; preventDefault(): void }): void
  words: Uint32Array[]
  /** Whether the page ended it (`terminate`). */
  ended: boolean
}

/** Replaces `Worker` with fakes, each listed in `workers` and handing what it is sent to `post`;
 *  `ready` has the last one say it is ready; `restore` puts the real one back. */
export function fakeWorkers(post: (message: unknown) => void = () => {}) {
  const workers: FakeWorker[] = []
  const saved = globalThis.Worker
  globalThis.Worker = class {
    words: Uint32Array[] = []
    ended = false
    onmessage = (_: { data: unknown }) => {}
    onerror = (_: { message: string; preventDefault(): void }) => {}
    constructor() {
      workers.push(this)
    }
    postMessage(message: { type: string; words?: Uint32Array }) {
      if (message.words) this.words.push(message.words)
      post(message)
    }
    terminate() {
      this.ended = true
    }
  } as unknown as typeof Worker
  return {
    workers,
    ready: () => workers.at(-1)!.onmessage({ data: { type: 'ready' } }),
    restore: () => void (globalThis.Worker = saved),
  }
}

/** The session's code, fetched on the first use (`worldPhysics.ts`), has been loaded. */
export const loaded = () =>
  import('./session/session.ts').then(() => new Promise((done) => setTimeout(done, 0)))

/** A tick from the worker that moves nothing; a test spreads what it sends over it. */
export const idleTick: PhysicsResults = {
  ...{ type: 'results', buffer: new ArrayBuffer(0), poses: 0, events: 0, dropped: 0, steps: 0 },
  ...{ step: 0, resting: false, heard: 0, stepMs: 0, stepMaxMs: 0, active: 0 },
  ...{ character: null, feet: null, vehicles: null, soft: null, ragdolls: null, spent: [] },
}

/** One pose record for engine id `id`: position and quaternion, velocities zero. */
export function poseRecord(id: number, pose: number[]) {
  const words = new Uint32Array(POSE_WORDS)
  words[0] = id
  new Float32Array(words.buffer).set(pose, 1)
  return words
}

/** A scene and its world physics on a fake worker, the session loaded and the worker ready, what
 *  the page sends it handed to `post`; `workers` lists it and each worker a session opened again
 *  starts, `ready` has the last one say it is ready; `restore` puts the real `Worker` back. */
export async function fakePhysicsWorld(post?: (message: unknown) => void) {
  const { workers, ready, restore } = fakeWorkers(post)
  const scene = new Group()
  const runtime = { invalidate() {}, explorer: null }
  const physics = worldPhysicsAlone(runtime, scene, () => new Camera('perspective'), true)
  await loaded()
  ready()
  const [worker] = workers
  return { scene, physics, worker, workers, ready, restore }
}

/**
 * The physics worker's own code (`physicsWorker.ts`) run in this thread: its module `file` fetched
 * as `answer` has it, its messages handed to `post`. Returns what hands it the page's messages. The
 * globals it replaces stay replaced; its state lives in its module, once a process.
 */
export async function workerInThread(
  post: (message: FromPhysics) => void,
  file = './joltPhysics.wasm',
  answer = (bytes: Buffer<ArrayBuffer>) => new Response(bytes),
) {
  const scope = globalThis as unknown as Record<string, unknown>
  const bytes = await readFile(new URL(file, import.meta.url))
  scope.fetch = async () => answer(bytes)
  scope.location = { href: import.meta.url }
  scope.postMessage = post
  await import('./physicsWorker.ts')
  return (data: ToPhysics) => (scope.onmessage as (event: { data: ToPhysics }) => void)({ data })
}

/** The physics worker's start on an 8-body budget (over `limits`) for `threads` threads, its module
 *  at `wasm`. */
export function physicsStart(wasm: string, threads = 1, limits: Partial<PhysicsBudget> = {}) {
  const budget = { ...DEFAULT_PHYSICS_BUDGET, bodies: 8, memoryBytes: 64 << 20, ...limits }
  return {
    type: 'start',
    protocol: PHYSICS_LAYOUT_VERSION,
    wasm,
    budget,
    threads,
    step: PHYSICS_STEP,
    restitutionThreshold: DEFAULT_RESTITUTION_THRESHOLD,
    penetrationSlop: DEFAULT_PENETRATION_SLOP,
    buffers: [0, 1].map(() => new ArrayBuffer(resultWords(budget) * 4)),
  } satisfies ToPhysics
}

/**
 * The physics worker's own code run in this thread on `clock` (what it times its steps by), sent
 * its start (`physicsStart`) for `threads` threads, its module fetched as `answer` has it; `ready`
 * resolves when it says so. Its messages are kept in `sent`, each buffer copied as it was sent.
 * The globals it replaces stay replaced.
 */
export async function launchedWorker(
  clock: () => number,
  threads = 1,
  answer?: (bytes: Buffer<ArrayBuffer>) => Response,
  limits: Partial<PhysicsBudget> = {},
) {
  Object.defineProperty(performance, 'now', { value: clock, configurable: true })
  const sent: FromPhysics[] = []
  let onReady = () => {}
  const ready = new Promise<void>((resolve) => (onReady = resolve))
  const receive = await workerInThread(
    (message) => {
      sent.push(
        message.type === 'results' ? { ...message, buffer: message.buffer.slice(0) } : message,
      )
      if (message.type === 'ready') onReady()
    },
    threads > 1 ? './joltPhysicsThreads.wasm' : './joltPhysics.wasm',
    answer,
  )
  const start = physicsStart('x', threads, limits)
  receive(start)
  return { sent, receive, budget: start.budget, ready }
}

/** `launchedWorker` on one thread over `limits`, once ready. */
export async function startedWorker(clock: () => number, limits: Partial<PhysicsBudget> = {}) {
  const { ready, ...worker } = await launchedWorker(clock, 1, undefined, limits)
  await ready
  return worker
}
