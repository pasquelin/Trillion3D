/**
 * The physics worker: it loads the physics module and takes the fixed steps the page's frames owe it
 * (`advance`, `step/stepClock.ts`), handing their poses and contact events back in a transferable
 * buffer. No clock of its own counts a step: the page's messages run in the order it sent them —
 * commands, keys, character, water, steps —, so the same frames and inputs take the same steps on
 * the same inputs, whatever this worker's speed; an advance of no step, the page's clock standing
 * still, runs the commands sent before it in place. A scene query reads the last step's bodies and
 * changes nothing: the commands queued wait for their step, so queries, at any rate, never stand
 * in for a step nor take the one their commands wake the world for. Two buffers go back and forth,
 * and the steps write straight into a free one; when the page still holds both, the results wait
 * in a staging copy, and once one more step's events might not fit there, that step and every
 * message after it wait, in order, for the next buffer. With every body asleep, no command queued,
 * no leave owed and the character still, the world rests: an advance takes no step (the waves run
 * on by the page's step alone, `water/water.ts`), and the page, told so — by the results of its
 * last steps, at the step they stand at; an advance that found it at rest before they went waits
 * behind them, then tells the step of its frame —, sends no more until something wakes it.
 */
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { PHYSICS_STEP } from '../../../sdk-core/src/physics/options.ts'
import type { JoltModule } from './joltModule.ts'
import { JOLT_THREAD_LOADED, runJoltThread } from './joltThreads.ts'
import type { FromPhysics, ToPhysics } from './protocol.ts'
import type { createTickResults } from './step/tickResults.ts'
import { createCharacterDriver } from './character/characterDriver.ts'
import { createWaterStep } from './water/water.ts'
import type { createThreadTuner } from './threadTuner.ts'
import { createStepTimes } from './step/stepTimes.ts'
import { startPhysics } from './workerStart.ts'
import { joinedWords } from '../../../math/src/sequence/joined.ts'
import type { WorkerScope } from '../session/host/workerScope.ts'
import { appendAll } from '../../../math/src/sequence/lists.ts'

const scope = globalThis as unknown as WorkerScope<
  ToPhysics,
  FromPhysics | typeof JOLT_THREAD_LOADED,
  Transferable
> & {
  location: { href: string }
}

let jolt: JoltModule | null = null,
  results: ReturnType<typeof createTickResults> | null = null,
  tuner: ReturnType<typeof createThreadTuner> | null = null
const buffers: ArrayBuffer[] = []
const water = createWaterStep()
const queued: Uint32Array[] = []
/** The page's command buffers: `received` until a step ran them, then `spent` until the next
 *  results hand them back. The character's own words stay here. */
const received: ArrayBuffer[] = [],
  spent: ArrayBuffer[] = []
const character = createCharacterDriver((x, z) => water.surface(x, z))
const clock = createStepTimes()
/** The page's messages not run yet, in its order: before the module is there, and behind a step
 *  short of room. */
const inbox: ToPhysics[] = []
/** Seconds of a fixed step (`start.step`); the page's step the simulation stands at; the steps of
 *  the advance at the inbox's head not taken yet. */
let step = PHYSICS_STEP,
  at = 0,
  owing = 0
/** The shapes whose triangles the page asked for, their restore among the commands `queued`. */
const reads: number[] = []
let failed = false,
  /** The page's messages that may wake the world run so far, and how many had run when the page
   *  was last told the world rests: told again only after another (`PhysicsResults.heard`). */
  heard = 0,
  told = 0,
  /** An advance found the world at rest while the results of its last steps were not handed to the
   *  page yet: once they have gone, it tells the page the step of its frame (`rest`). */
  behind = false,
  active = 0,
  leaves = false

/** A fatal error stops the simulation: nothing steps again, and later messages are dropped. */
function fail(error: unknown) {
  const code =
    error instanceof EngineError ? error.code : jolt?.full() ? 'PHYSICS_BUDGET' : 'PHYSICS_FAILED'
  const message = String((error as Error)?.message ?? error)
  scope.postMessage({ type: 'error', code, message, fatal: true })
  jolt = results = null
  failed = true
  queued.length = received.length = inbox.length = reads.length = 0
}

/** Whether the world asks for steps: a body awake, a command queued, a leave owed (one held back
 *  by a full event buffer is sent by one more step, even in a world at rest), the character
 *  moving. */
const live = () => active > 0 || leaves || queued.length > 0 || character.moving()

/** Runs the queued commands and one step from the page's step `at`, timed (`step/stepTimes.ts`); each
 *  fixed step's time steers the threads the next ones split over (`createThreadTuner`). The page's
 *  commands run at the first step of the advance they came before: a kinematic move among them
 *  reaches its pose — where its node's move carries it by the time those steps reach
 *  (`createKinematicMoves`) — over the steps still `owing` then, the frame's, and stops there.
 *  Its events are told at the page's step it leaves the world at: the next, or `at` for a run of
 *  no step. */
function run(dt: number) {
  const move = dt > 0 ? character.command(dt, jolt!.active() > 0) : null
  if (move) queued.push(move)
  const words = queued.length ? joinedWords(queued.splice(0)) : null
  clock.start()
  const count = water.step(jolt!, words, dt, at, owing)
  const ms = clock.stop(dt > 0)
  if (dt > 0 && tuner) jolt!.concurrency(tuner.step(ms))
  for (const buffer of received) spent.push(buffer)
  received.length = 0
  character.read(jolt!.character(), dt)
  while (reads.length) tellTriangles(reads.shift()!)
  results!.gather(count, dt > 0, dt > 0 ? at + 1 : at)
  // What the next advance asks of the world: read after every step, whichever message it ran in.
  active = jolt!.active()
  leaves = jolt!.owedLeaves() > 0
}

/** Takes the steps a frame owes (`advance`); false while one more step's events might not fit,
 *  while a step sent `apart` waits for the tick of the step before it to go, or, the world at
 *  rest, while the results of its last steps wait for a buffer. */
function advance({ to, steps: count, apart }: Extract<ToPhysics, { type: 'advance' }>) {
  if (owing === 0) {
    // The frames the page sent nothing for passed at rest: their time is the waves' alone.
    at = to - count
    // The page's clock stands still: the commands reach the bodies in place, no step waited for.
    if (count === 0) {
      if (queued.length && !results!.room()) return false
      if (queued.length) run(0)
      return true
    }
    if (!live()) {
      // Its last steps' results go first, telling the page it rests after them (`post`), at the
      // step they stand at, `count` behind this frame's: stamped at the frame's, a read delayed by
      // steps (`step/stepReads.ts`) would take their state that many steps late. Held for a buffer,
      // this advance waits behind them, in order — told ahead of them, the page would stand its
      // bodies where the results it had read left them, mid-fall, and draw none of those steps —;
      // once they have gone, it tells this frame's step (`behind`).
      behind ||= results!.held()
      post()
      if (results!.held()) return false
      at = to
      if (told !== heard || behind) scope.postMessage({ type: 'rest', step: at, heard })
      told = heard
      behind = false
      return true
    }
    owing = count
  }
  for (; owing > 0; owing--, at++) {
    if (!results!.room(apart)) return false
    run(step)
  }
  return true
}

/** A scene query — casts or an overlap — answered between two steps against the last one's bodies,
 *  as they stand: the commands still queued wait for the step they were sent for. */
function answer({ type, id, query }: Extract<ToPhysics, { type: 'cast' | 'overlap' }>) {
  const hits = type === 'cast' ? jolt!.cast(query) : jolt!.overlap(query)
  scope.postMessage({ type, id, hits }, [hits.buffer])
}

/** The triangles of the shape `handle`, copied out of the module. */
function tellTriangles(handle: number) {
  const corners = jolt!.shapeTriangles(handle)
  scope.postMessage({ type: 'triangles', handle, corners }, [corners.buffer])
}

/** The state the session opened in this one's place takes on, as the steps sent before the ask
 *  left it (`carry.cpp`), the character's drive with it. */
function carryOut({ bodies, vehicles }: Extract<ToPhysics, { type: 'carryOut' }>) {
  const words = jolt!.carryOut(bodies, vehicles)
  scope.postMessage({ type: 'carried', words, character: character.kept() }, [words.buffer])
}

/** Runs one of the page's messages; false when it must wait for room. */
function handle(message: ToPhysics) {
  if (message.type === 'advance') return advance(message)
  if (message.type === 'cast' || message.type === 'overlap') answer(message)
  // Asked behind the restore of its shape, which waits for a step: told once that one ran.
  else if (message.type === 'triangles') {
    if (queued.length) reads.push(message.handle)
    else tellTriangles(message.handle)
  }
  // An ignore set holds for the queries after it, which it is posted before.
  else if (message.type === 'ignore') jolt!.ignoreSet(message.set, message.ids)
  else if (message.type === 'water') water.set(message.water, message.at)
  else if (message.type === 'restitution') jolt!.restitution(message.threshold)
  else if (message.type === 'penetrationSlop') jolt!.penetrationSlop(message.slop)
  else if (message.type === 'carryOut') carryOut(message)
  else if (message.type === 'carry') {
    jolt!.carryIn(message.words, message.bodies, message.vehicles)
    character.carry(message.character)
  } else if (message.type === 'fixedStep') {
    jolt!.restep(message.step)
    water.restep(message.at, step, message.step)
    step = message.step
  } else {
    heard++
    if (message.type === 'commands') {
      queued.push(message.words)
      received.push(message.words.buffer)
    } else if (message.type === 'character') {
      const words = character.configure(message.settings, message.gravity, message.feet)
      if (words) queued.push(words)
    } else if (message.type === 'input') character.press(message.input, message.jumps)
  }
  return true
}

/** Runs the page's messages in its order, until one waits for room, then posts. The commands wait
 *  for the next step, so a kinematic move is a move over the frame's steps (pushing what it
 *  meets), never a teleport. */
function pump() {
  if (!jolt) return
  try {
    while (inbox.length && handle(inbox[0])) inbox.shift()
  } catch (error) {
    return fail(error)
  }
  post()
}

function post() {
  const resting = owing === 0 && !live()
  const after = { active, step: at, resting, heard }
  if (results?.post(clock.times, after, character.report, spent)) {
    clock.clear()
    if (resting) told = heard
  }
}

async function start(message: Extract<ToPhysics, { type: 'start' }>) {
  // The module's threads run in workers of this same script (`thread` messages below); until
  // each has loaded, `jolt` stays unset: nothing steps, the page's messages wait in `inbox`.
  const started = await startPhysics(message, scope, buffers, fail)
  jolt = started.jolt
  tuner = started.tuner
  results = started.results
  step = message.step
  appendAll(buffers, message.buffers)
  scope.postMessage({ type: 'ready' })
  pump()
}

// The work a message leaves that the page's next frames wait on is returned, a promise settled
// once it is done or failed: the start once `ready` is posted, its pool's threads loaded with it
// (`pool.ready`). A browser ignores it; the bench's worker answers its rest ask once it settled
// (`bench/kit/workerBoot.ts`). A pool thread returns nothing: its load, or its failure, is told to
// the worker that steps, whose start waits on it; once loaded, it holds its own worker's loop as
// long as the world lives, and no rest is asked of it.
scope.onmessage = ({ data: message }) => {
  if (message.type === 'start') return start(message).catch(fail)
  if (message.type === 'thread')
    return void runJoltThread(message, () => scope.postMessage(JOLT_THREAD_LOADED)).catch(fail)
  if (failed) return
  if (message.type === 'buffer') {
    buffers.push(message.buffer)
    // Results held back for a buffer go; steps held back for room in them resume.
    post()
    pump()
  } else {
    inbox.push(message)
    pump()
  }
}
