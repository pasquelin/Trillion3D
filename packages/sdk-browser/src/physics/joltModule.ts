import { MIB } from '../../../math/src/constants.ts'
import { alignDown } from '../../../math/src/scalar/integers.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import {
  BODY_INDEX,
  CAST_WORDS,
  CHARACTER_STATE_WORDS,
  EVENT_WORDS,
  HIT_WORDS,
  MODULE_ERROR,
  OVERLAP_HIT_WORDS,
  OVERLAP_WORDS,
  PLANE_WORDS,
  WATER_PIECE_WORDS,
  POSE_WORDS,
} from '../../../sdk-core/src/physics/layout.ts'
import {
  DEFAULT_PENETRATION_SLOP,
  PHYSICS_MODULE_BYTES,
  type PhysicsBudget,
} from '../../../sdk-core/src/physics/options.ts'
import { PHYSICS_LAYOUT_DIGEST, sameLayout } from '../../../sdk-core/src/physics/layoutDigest.ts'
import { WAVE_DOUBLES, WAVE_FIELDS, type Waves } from '../../../sdk-core/src/fluids/waves.ts'
import { joltImports, type SpawnJoltThread } from './joltThreads.ts'
import { compiledUnderPolicy } from '../geometry/cluster/policyRefusals.ts'

/** The flat C API of `joltPhysics.wasm` (`physics-jolt-wasm/drivers/jolt/world/world.cpp`). */
interface JoltExports {
  _initialize(): void
  jolt_init(
    maxBodies: number,
    bodyPairs: number,
    contactConstraints: number,
    tempBytes: number,
    threads: number,
    step: number,
    restitutionThreshold: number,
  ): number
  jolt_buffer(which: number, words: number): number
  jolt_step(commandWords: number, dt: number, frameSteps: number): number
  jolt_event_count(): number
  jolt_dropped_events(): number
  jolt_update_error(): number
  jolt_refused_count(): number
  jolt_refused(i: number): number
  jolt_diverged_count(): number
  jolt_diverged(i: number): number
  /** The kinematic bodies the last step added, and each one's centre of mass. */
  jolt_centred_count(): number
  jolt_centred(i: number): number
  jolt_centre(i: number, axis: number): number
  jolt_error(): number
  /** The digest of the word layouts it was built from (`layoutDigest.ts`); absent before them. */
  jolt_layout_digest?(): number
  jolt_active_count(): number
  jolt_owed_leaves(): number
  jolt_water_query(top: number, sliceLength: number): number
  jolt_water_pieces(): number
  jolt_wave_buffer(count: number): number
  jolt_water_planes(pieces: number, count: number, level: number, sample: number): number
  jolt_cast_buffer(count: number): number
  jolt_cast(count: number): number
  jolt_ignore_set(set: number, count: number): number
  jolt_overlap_buffer(): number
  jolt_overlap(): number
  jolt_overlap_hits(): number
  /** Absent from a module built before the GPU debris met compiled tiles. */
  jolt_shape_triangles?(handle: number): number
  jolt_shape_triangle_buffer(): number
  jolt_shape_triangles_release(): void
  jolt_character(): number
  jolt_broken_count(): number
  jolt_broken(i: number): number
  jolt_vehicles(): number
  jolt_vehicle_words(): number
  jolt_soft(): number
  jolt_soft_words(): number
  jolt_ragdolls(): number
  jolt_ragdoll_words(): number
  jolt_concurrency(count: number): number
  jolt_restitution(restitutionThreshold: number): number
  jolt_penetration_slop(slop: number): number
  jolt_fixed_step(step: number): number
  jolt_carry_ids(bodies: number, vehicles: number): number
  jolt_carry_save(): number
  jolt_carry_buffer(words: number): number
  jolt_carry_load(): void
}

/** Bytes of the physics module's per-step scratch allocator, taken from the memory budget. */
const TEMP_BYTES = 16 * MIB
const PAGE = 65536
/** Pages the module declares as its initial memory (`PHYSICS_MODULE_BYTES`): a budget under them
 *  is refused at its write (`PHYSICS_BUDGET_RULES`), before any session opens on it. */
const INITIAL_PAGES = PHYSICS_MODULE_BYTES / PAGE
/** The budget each bit of `jolt_update_error` names (`EPhysicsUpdateError`: the manifold
 *  cache is sized from both). */
const UPDATE_ERRORS = ['bodyPairs and contactConstraints', 'bodyPairs', 'contactConstraints']
/** The place of a wave's phase among its doubles: the one that changes from step to step. */
const PHASE = WAVE_FIELDS.indexOf('phase')
/** What a step with nothing to report answers: one empty list, read and never written, so the
 *  usual step allocates none. */
const NONE = Object.freeze([]) as never[]
/** The words of a step that wrote no record of a kind: none, and no view made. */
const NO_WORDS = new Uint32Array(0)
/**
 * `count` elements of `memory` at byte `at`, of `Kind`, valid until the next call into the module.
 * The address is an argument, so the call that answers it — which may grow the memory — runs
 * before the buffer is read: a buffer read first is detached by the growth, or, shared, too short
 * for it. Every view of the module's memory is made here.
 */
const viewAt = <T>(
  Kind: new (buffer: ArrayBufferLike, at: number, count: number) => T,
  memory: WebAssembly.Memory,
  at: number,
  count: number,
) => new Kind(memory.buffer, at, count)
/** `count` words of `memory` at byte `at` (`viewAt`), valid until the next step. */
const u32At = (memory: WebAssembly.Memory, at: number, count: number) =>
  viewAt(Uint32Array, memory, at, count)
/**
 * `viewAt` kept from call to call: the view it made last while the memory has not grown — the same
 * buffer — and the call answers the same address and count, else a new one. The records of each
 * kind a step leaves and the character's state stand where they stood step after step: read after
 * every step, they make no view. The address and count are its arguments, answered before the
 * buffer is read (`viewAt`).
 */
function keptView<T extends Uint32Array | Float32Array>(
  Kind: new (buffer: ArrayBufferLike, at: number, count: number) => T,
  memory: WebAssembly.Memory,
) {
  let kept: T | null = null
  return (at: number, count: number) => {
    const buffer = memory.buffer
    if (kept?.buffer === buffer && kept.byteOffset === at && kept.length === count) return kept
    return (kept = viewAt(Kind, memory, at, count))
  }
}

/** The `count` words of a kept view (`keptView`) at byte `at`; none makes no view. */
const wordsOf = (view: (at: number, count: number) => Uint32Array, at: number, count: number) =>
  count ? view(at, count) : NO_WORDS
/** The `count` numbers `at` gives, or `NONE`. */
const listed = (count: number, at: (i: number) => number) =>
  count ? Array.from({ length: count }, (_, i) => at(i)) : NONE

/** The kinematic bodies the last step of `jolt` added, by engine id (`bodies`), and the centre
 *  of mass of the shape the module built each on, three numbers a body, metres in its frame at its
 *  scale (`centres`): what its velocity is read at (`../bodies/kinematicMoves.ts`); null for
 *  none. */
function centredOf(jolt: JoltExports) {
  const count = jolt.jolt_centred_count()
  if (!count) return null
  const bodies: number[] = [],
    centres: number[] = []
  for (let i = 0; i < count; i++) {
    bodies.push(jolt.jolt_centred(i))
    for (let k = 0; k < 3; k++) centres.push(jolt.jolt_centre(i, k))
  }
  return { bodies, centres }
}

/** A module's own exports and memory, before the engine starts it: tools read these. */
export interface OpenedJolt {
  exports: WebAssembly.Exports
  memory: WebAssembly.Memory
}

/**
 * Instantiates the physics module in a memory whose maximum is `memoryBytes`: it cannot grow past
 * it. No emscripten glue: the module imports its memory, a growth notice and a clock, all given
 * here. With `threads`, the bytes are the threaded module's, its memory is shared, and
 * `threads.count` threads step it, this one included, the others started through `threads.spawn`
 * (`joltThreads.ts`).
 */
export async function openJolt(
  bytes: BufferSource,
  memoryBytes: number,
  threads: { count: number; spawn: SpawnJoltThread } | null,
): Promise<OpenedJolt> {
  const maximum = Math.floor(memoryBytes / PAGE)
  if (maximum < INITIAL_PAGES)
    throw new EngineError(
      'PHYSICS_BUDGET',
      `Physics budget "memoryBytes" is below the module's ${INITIAL_PAGES * PAGE} bytes.`,
    )
  const memory = new WebAssembly.Memory({ initial: INITIAL_PAGES, maximum, shared: !!threads })
  const module = await compiledUnderPolicy(
    'The physics module (joltPhysics.wasm)',
    'joltPhysics.wasm',
    () => WebAssembly.compile(bytes),
  )
  let exports: unknown = null
  const imports = joltImports(memory, () => exports as never, threads && { module, ...threads })
  exports = (await WebAssembly.instantiate(module, imports)).exports
  // A module built from another word layout reads the page's words at other places: refused here,
  // by name, before a step writes past one of its buffers.
  const built = (exports as Partial<JoltExports>).jolt_layout_digest?.()
  if (built === undefined || !sameLayout(built))
    throw new EngineError(
      'PHYSICS_FAILED',
      `Physics: the module was built from another word layout (${built === undefined ? 'none' : built >>> 0}, the page's ` +
        `${PHYSICS_LAYOUT_DIGEST}); rebuild it: node scripts/build/build-physics-wasm.ts.`,
    )
  return { exports: exports as WebAssembly.Exports, memory }
}

const outOfMemory = () =>
  new EngineError('PHYSICS_BUDGET', 'Physics budget "memoryBytes" exceeded.')

/** The failure of a command the module ran. */
const commandFailure = (jolt: JoltExports) =>
  new EngineError(
    'PHYSICS_FAILED',
    `Physics: ${MODULE_ERROR[jolt.jolt_error()] ?? 'unknown'} in a command.`,
  )

/** The budgets the last step's collision ran out of, named; empty when none. */
function overflowOf(jolt: JoltExports) {
  const bits = jolt.jolt_update_error()
  return bits ? UPDATE_ERRORS.filter((_, bit) => bits & (1 << bit)) : NONE
}

/** The ignore sets the module keeps for the scene queries that name them (`CAST_AT.ignoredSet`). */
const createIgnoreSets = (jolt: JoltExports, memory: WebAssembly.Memory) => ({
  /** Writes ignore set `set` (1 and above): the engine ids, sorted, a query naming it passes
   *  through. */
  ignoreSet(set: number, ids: Uint32Array) {
    const at = jolt.jolt_ignore_set(set, ids.length)
    if (!at && ids.length) throw outOfMemory()
    u32At(memory, at, ids.length).set(ids)
  },
})

/** The triangles of the restored shape `handle`, nine numbers each in its own frame: a copy, none for
 *  one the module reads none of, or a module that reads none of any. */
function shapeTriangles(jolt: JoltExports, memory: WebAssembly.Memory, handle: number) {
  const count = jolt.jolt_shape_triangles?.(handle)
  if (!count) return new Float32Array(0)
  const at = jolt.jolt_shape_triangle_buffer(),
    corners = viewAt(Float32Array, memory, at, count * 9).slice()
  jolt.jolt_shape_triangles_release()
  return corners
}

/** What a step leaves in the module's memory, read in place or copied: the vehicles, the soft
 *  bodies, the ragdolls, the water, the scene queries and the character. */
function createJoltQueries(jolt: JoltExports, memory: WebAssembly.Memory) {
  /** The waves whose numbers the module's wave buffer holds (`planes`). */
  let waved: Waves | null = null
  /** The views of what each step leaves, kept (`keptView`). */
  const vehicleWords = keptView(Uint32Array, memory),
    softWords = keptView(Uint32Array, memory),
    ragdollWords = keptView(Uint32Array, memory),
    characterState = keptView(Float32Array, memory)
  return {
    /** The vehicles' state after the last step (`vehicleLayout.ts`), valid until the next. */
    vehicles: () => vehicleWords(jolt.jolt_vehicles(), jolt.jolt_vehicle_words()),
    /** The soft bodies the last step moved (`softLayout.ts`), valid until the next. */
    soft: () => softWords(jolt.jolt_soft(), jolt.jolt_soft_words()),
    /** The ragdolls the last step moved (`ragdollLayout.ts`), valid until the next. */
    ragdolls: () => wordsOf(ragdollWords, jolt.jolt_ragdolls(), jolt.jolt_ragdoll_words()),
    /** The pieces of the awake bodies reaching below `top`, cut past `sliceLength`
     *  (`WATER_PIECE_WORDS` each), valid until the next step. */
    water(top: number, sliceLength: number) {
      const count = jolt.jolt_water_query(top, sliceLength)
      return viewAt(Float32Array, memory, jolt.jolt_water_pieces(), count * WATER_PIECE_WORDS)
    },
    /** The planes (`PLANE_WORDS` each) of the `count` pieces at `from` (by default those
     *  `water` listed last), on `waves` at their time over water at `level`, each square at least
     *  `sample` wide (`waterPlanes.cpp`); valid until the next step. */
    planes(waves: Waves, level: number, sample: number, count: number, from?: number) {
      const at = jolt.jolt_wave_buffer(waves.count)
      const out = viewAt(Float64Array, memory, at, waves.count * WAVE_DOUBLES)
      // The waves the module's buffer already holds differ by their phases alone.
      if (waves === waved)
        for (let i = 0; i < waves.count; i++) out[i * WAVE_DOUBLES + PHASE] = waves.phase[i]
      else {
        for (let i = 0, o = 0; i < waves.count; i++)
          for (const field of WAVE_FIELDS) out[o++] = waves[field][i]
        waved = waves
      }
      const planes = jolt.jolt_water_planes(from ?? jolt.jolt_water_pieces(), count, level, sample)
      return u32At(memory, planes, count * PLANE_WORDS)
    },
    /** Answers scene queries (`CAST_WORDS` each) against the last step; a copy of their hits. */
    cast(queries: Uint32Array) {
      const count = queries.length / CAST_WORDS
      const at = jolt.jolt_cast_buffer(count)
      if (!at) throw outOfMemory()
      u32At(memory, at, queries.length).set(queries)
      return u32At(memory, jolt.jolt_cast(count), count * HIT_WORDS).slice()
    },
    shapeTriangles: (handle: number) => shapeTriangles(jolt, memory, handle),
    /** Answers an overlap query (`OVERLAP_WORDS`) against the last step: a copy of the bodies it
     *  meets (`OVERLAP_HIT_WORDS` each). */
    overlap(query: Uint32Array) {
      u32At(memory, jolt.jolt_overlap_buffer(), OVERLAP_WORDS).set(query)
      const count = jolt.jolt_overlap()
      if (!count) return new Uint32Array(0)
      return u32At(memory, jolt.jolt_overlap_hits(), count * OVERLAP_HIT_WORDS).slice()
    },
    /** The character's state after the last step (`CHARACTER_STATE_WORDS`). */
    character: () => characterState(jolt.jolt_character(), CHARACTER_STATE_WORDS),
  }
}

/** The module started for `budget`: its buffers, the command one grown on demand. */
function initJolt(
  jolt: JoltExports,
  budget: PhysicsBudget,
  threads: number,
  steps: { step: number; restitutionThreshold: number },
) {
  if (budget.bodies > BODY_INDEX)
    throw new EngineError('PHYSICS_BUDGET', `Physics budget "bodies" is above ${BODY_INDEX}.`)
  jolt._initialize()
  const { bodies, bodyPairs, contactConstraints } = budget
  if (
    jolt.jolt_init(
      bodies,
      bodyPairs,
      contactConstraints,
      TEMP_BYTES,
      threads,
      steps.step,
      steps.restitutionThreshold,
    ) !== 0
  )
    throw new EngineError('PHYSICS_FAILED', 'Physics: the module did not start.')
  const commands = jolt.jolt_buffer(0, 1024)
  const poses = jolt.jolt_buffer(1, bodies * POSE_WORDS)
  const events = jolt.jolt_buffer(2, budget.contactEvents * EVENT_WORDS)
  if (!commands || !poses || !events) throw outOfMemory()
  return { commands, poses, events }
}

/** The settings a running module takes from its next step on, nothing made again: the
 *  restitution threshold, the penetration slop and the fixed step, each checked by the page first,
 *  so one the module refuses is a fault. */
const liveSettings = (jolt: JoltExports) => ({
  /** The restitution threshold, m/s², from the next step on (`jolt_restitution`); the page checks
   *  it first (`restitutionThresholdOf`), so one the module refuses is a fault. */
  restitution(threshold: number) {
    if (jolt.jolt_restitution(threshold) !== 0)
      throw new EngineError(
        'PHYSICS_FAILED',
        `Physics: restitution threshold ${threshold} refused.`,
      )
  },
  /** The penetration slop, m, from the next step on (`jolt_penetration_slop`); the page checks it
   *  first (`penetrationSlopOf`), so one the module refuses is a fault. */
  penetrationSlop(slop: number) {
    if (jolt.jolt_penetration_slop(slop) !== 0)
      throw new EngineError('PHYSICS_FAILED', `Physics: penetration slop ${slop} refused.`)
  },
  /** The fixed step, s, from the next step on (`jolt_fixed_step`), every body moving on as it
   *  moved; the page checks it first (`physicsStepOf`), so one the module refuses is a fault. */
  restep(seconds: number) {
    if (jolt.jolt_fixed_step(seconds) !== 0)
      throw new EngineError('PHYSICS_FAILED', `Physics: fixed step ${seconds} refused.`)
  },
})

/** What a module hands the one a session opened in its place makes (`carry.cpp`): the run-time
 *  state Jolt keeps of the things the page lists — bodies by engine id, then vehicles by id —, in
 *  words the page carries over unread. */
function createCarry(jolt: JoltExports, memory: WebAssembly.Memory) {
  const list = (bodies: Uint32Array, vehicles: Uint32Array) => {
    const ids = u32At(
      memory,
      jolt.jolt_carry_ids(bodies.length, vehicles.length),
      bodies.length + vehicles.length,
    )
    ids.set(bodies)
    ids.set(vehicles, bodies.length)
  }
  return {
    /** The state of `bodies` and `vehicles` as the last step left them, a copy: one gone holds
     *  none. */
    carryOut(bodies: Uint32Array, vehicles: Uint32Array) {
      list(bodies, vehicles)
      const count = jolt.jolt_carry_save()
      return u32At(memory, jolt.jolt_carry_buffer(count), count).slice()
    },
    /** `words` another module's `carryOut` wrote, read into the same things by their ids here,
     *  in its order (`0xFFFFFFFF`: not made here), after the next step's commands make them and
     *  before it steps; one made otherwise since — another kind, other vertices or wheels — is left
     *  as made. */
    carryIn(words: Uint32Array, bodies: Uint32Array, vehicles: Uint32Array) {
      list(bodies, vehicles)
      u32At(memory, jolt.jolt_carry_buffer(words.length), words.length).set(words)
      jolt.jolt_carry_load()
    },
  }
}

/** What `jolt`'s last step left, read from its `memory`: its `poses` and `events` words, and
 *  what it dropped, refused, added, left diverged and broke (`startJolt`). */
const stepReads = (
  jolt: JoltExports,
  memory: WebAssembly.Memory,
  poses: number,
  events: number,
) => ({
  /** The module's pose words, valid until the next step. */
  poses: (count: number) => u32At(memory, poses, count * POSE_WORDS),
  /** The module's event words for the last step. */
  events: () => u32At(memory, events, jolt.jolt_event_count() * EVENT_WORDS),
  /** Enters the last step dropped past `budget.contactEvents`. */
  dropped: () => jolt.jolt_dropped_events(),
  /** The budgets the last step's collision ran out of, named; empty when none. */
  overflow: () => overflowOf(jolt),
  /** The engine ids of the bodies whose shape the last step refused. */
  refused: () => listed(jolt.jolt_refused_count(), jolt.jolt_refused),
  /** The kinematic bodies the last step added (`centredOf`). */
  centred: () => centredOf(jolt),
  /** The engine ids of the bodies the last step left non-finite: taken out, nothing sent. */
  diverged: () => listed(jolt.jolt_diverged_count(), jolt.jolt_diverged),
  /** The ids of the joints the last step broke. */
  broken: () => listed(jolt.jolt_broken_count(), jolt.jolt_broken),
  active: () => jolt.jolt_active_count(),
  /** Bounds the jobs a step splits its work into (`createThreadTuner`); returns the bound. */
  concurrency: (count: number) => jolt.jolt_concurrency(count),
})

/**
 * Starts an opened module for a budget's bodies, pairs and contacts, stepped by `threads` threads
 * (those it was opened with) in fixed steps of `step` seconds, the page's (`start.step`): what a
 * soft body's bend floor and calm are reckoned with (`soft.cpp`), its contacts letting bodies
 * sink `penetrationSlop` metres into each other (the module's own by default). A step that would
 * need more than `budget.memoryBytes` fails.
 */
export function startJolt(
  { exports, memory }: OpenedJolt,
  budget: PhysicsBudget,
  threads: number,
  step: number,
  restitutionThreshold: number,
  penetrationSlop = DEFAULT_PENETRATION_SLOP,
) {
  const jolt = exports as unknown as JoltExports
  const { poses, events, ...first } = initJolt(jolt, budget, threads, {
    step,
    restitutionThreshold,
  })
  const live = liveSettings(jolt)
  live.penetrationSlop(penetrationSlop)
  let commands = first.commands,
    commandWords = 1024
  const queries = { ...createJoltQueries(jolt, memory), ...createIgnoreSets(jolt, memory) }
  const maximum = alignDown(budget.memoryBytes, PAGE)
  return {
    /** The fixed step it was started at, s. */
    fixedStep: step,
    /** Copies `count` of `words` into the command buffer, runs them, steps `dt` seconds; returns
     *  the pose count. A kinematic move among them reaches the pose it was sent over `frameSteps`
     *  fixed steps, the page's frame's (`jolt_step`), and stops there. */
    step(words: Uint32Array | null, dt: number, count = words?.length ?? 0, frameSteps = 1) {
      if (count > commandWords) {
        commands = jolt.jolt_buffer(0, count)
        if (!commands) throw outOfMemory()
        commandWords = count
      }
      if (words) u32At(memory, commands, count).set(words.subarray(0, count))
      // The module's `uint32_t` comes back as a signed 32-bit number: -1 is its failure.
      const posed = jolt.jolt_step(count, dt, frameSteps) >>> 0
      if (posed === 0xffffffff) throw commandFailure(jolt)
      return posed
    },
    ...stepReads(jolt, memory, poses, events),
    ...live,
    ...createCarry(jolt, memory),
    ...queries,
    /** Leaves a full event buffer held back: the next step sends them first. */
    owedLeaves: () => jolt.jolt_owed_leaves(),
    /** Whether the memory has grown to its budget: a trap then is the budget, not a fault. */
    full: () => memory.buffer.byteLength + 4 * PAGE > maximum,
  }
}

/** One running physics module (`startJolt`). */
export type JoltModule = ReturnType<typeof startJolt>
