import { EngineError } from '../contracts/cache.ts'
import type { CollisionOptions } from './collisionChannels.ts'
import type { SoftBodyOptions } from './soft/soft.ts'
import { MIB } from '../../../math/src/constants.ts'
import {
  countSetting,
  integerSetting,
  rulesOf,
  settingFits,
  settingTakes,
} from '../contracts/settingRules.ts'
import { MATTER_SHARE_RULES } from '../contracts/matterShares.ts'
import { BODY_INDEX } from './layout.ts'

/** How a body moves: never, by the page (`kinematic`, pushing what it meets), or by the simulation. */
export type PhysicsType = 'static' | 'dynamic' | 'kinematic'

/**
 * A collision shape, when the one inferred from the geometry is not wanted. Sizes are in the
 * object's own frame, before its scale.
 */
export type PhysicsShape =
  | PhysicsPrimitive
  | { type: 'triangles' }
  | { type: 'hull' }
  /** Primitives placed in the object's frame, one rigid body: a raft of two pontoons and a deck.
   *  Its scale must be the same positive one on all three axes: never stretched nor mirrored. */
  | { type: 'compound'; parts: readonly PhysicsPart[] }
  | PhysicsHeightField

/**
 * A static height field (Jolt's `HeightFieldShape`): `sampleCount` × `sampleCount` heights, metres
 * in the object's frame, `quad` apart along x and z from its origin, row by row along x; each quad
 * of one of `materials` (`quadMaterials`, a rank each; `HEIGHT_FIELD_HOLE`, 255, a hole no contact,
 * ray nor the character meets — shape casts and overlaps still do). Read where the body is made,
 * and again by region (`writeHeightField`): a page that writes the arrays then names the region.
 * A body that is static alone, its scale positive.
 */
export type PhysicsHeightField = {
  /** The kind of shape: always `'heightField'`. */
  type: 'heightField'
  /** Samples along each side, 3 at least. */
  sampleCount: number
  /** Metres between two neighbouring samples. */
  quad: number
  /** `sampleCount²` heights, metres, finite: `FLOAT32_MAX` is no ground, no quad about it met. */
  heights: ArrayLike<number>
  /** What each rank of `quadMaterials` is made of, at most 254: a friction or a restitution left
   *  out is the body's; the shares of rubber and print a tyre leaves on it (`PhysicsMatter`), each
   *  0 to 1, read by the tyre marks alone, the body's too where left out. Left out, one material:
   *  the body's. */
  materials?: readonly {
    friction?: number
    restitution?: number
    rubber?: number
    print?: number
  }[]
  /** `(sampleCount − 1)²` ranks into `materials`, 255 a hole. Left out, every quad of the first. */
  quadMaterials?: ArrayLike<number>
}

/** An exact primitive: its sizes in the object's own frame (a cylinder tapers from its top's
 *  `radius` to a `radiusBottom` that differs, as `geometry.cylinder` draws one). */
export type PhysicsPrimitive =
  | { type: 'box'; halfExtents: readonly [number, number, number] }
  | { type: 'sphere'; radius: number }
  | { type: 'capsule'; halfHeight: number; radius: number }
  | { type: 'cylinder'; halfHeight: number; radius: number; radiusBottom?: number }

/** One part of a compound shape: a primitive, placed and turned in the object's frame. */
export type PhysicsPart = PhysicsPrimitive & {
  /** @defaultValue [0, 0, 0] */ position?: readonly [number, number, number]
  /** A unit quaternion `[x, y, z, w]`. @defaultValue [0, 0, 0, 1] */
  quaternion?: readonly [number, number, number, number]
}

/** What `obj.physics` accepts beyond its three words. */
export interface PhysicsBodyOptions {
  /** How the body moves. @defaultValue "dynamic" */
  type?: PhysicsType
  /** Mass in kilograms; unset, the material's density times the shape's volume. @defaultValue null
   *  @unit kilograms */
  mass?: number
  /** The collision shape; left out, inferred from the geometry. */
  shape?: PhysicsShape
  /** Multiplies the world's gravity for this body; 0 floats. @defaultValue 1 */
  gravityScale?: number
  /** Reports contacts without colliding: a trigger volume. @defaultValue false */
  sensor?: boolean
  /**
   * What the body is to the others: the channel it is on, a response to each of 64 channels
   * (`ignore`, `sense`, `stop`) and whether it takes part in the simulation, in the scene queries
   * or both. Two bodies collide when each stops the other's channel, pass through each other and
   * report it when the lesser answer is `sense`, and do not meet when either ignores. Left out, a
   * static body is `solid`, a dynamic one `prop`, a kinematic one `movingSolid`, a sensor
   * `movingZone`; debris meets the scenery alone. Set when the body is made.
   * @example obj.physics = { type: 'static', collision: { profile: 'trigger' }, sensor: true }
   * @example crate.physics = { collision: { channel: 'custom1', responses: { avatar: 'sense' } } }
   */
  collision?: CollisionOptions
  /** Continuous collision, for fast small bodies that would pass through thin walls. @defaultValue false */
  ccd?: boolean
  /** Debris: meets the static world only, and is simulated only in range and in view. Capped by
   *  `budget.physics.decorative`. @defaultValue false */
  decorative?: boolean
  /** Overrides the material's friction, 0 and up; unset, the material's, else 0.7.
   *  @defaultValue null */
  friction?: number
  /** Overrides the material's restitution (bounciness), 0 to 1; unset, the material's, else 0.3.
   *  @defaultValue null */
  restitution?: number
  /** Overrides the material's share of a sliding tyre's rubber the body keeps (the tyre marks,
   *  `world.marks`), 0 to 1; unset, the material's, else 1. Read live, by the next step's marks.
   *  @defaultValue null */
  rubber?: number
  /** Overrides the material's share of print a loaded tyre or track presses into the body, 0 to 1;
   *  unset, the material's, else 0. Read live, by the next step's marks. @defaultValue null */
  print?: number
  /** How much of its speed the body loses by itself, per second, as air and rolling do:
   *  `dv/dt = −c·v`, 0 and up, linear and angular apart; 0 keeps every bit. Set when the body is
   *  made: set `obj.physics` again to change it. @defaultValue {"linear": 0.01, "angular": 0} */
  damping?: { linear?: number; angular?: number }
  /** Fastest the body spins, rad/s: a faster spin is cut to it each step; above 0. Set when the
   *  body is made. 20π by default, ten turns a second.
   *  @defaultValue 62.83185307179586 @unit radiansPerSecond */
  maxAngularVelocity?: number
  /**
   * A dynamic body's centre of mass moved off its shape's by this offset, `[x, y, z]` metres in the
   * object's own frame before its scale (as the shape's sizes): a boat's ballast, a car's low engine.
   * The body turns about it, its inertia taken there by the parallel-axis theorem.
   * Set when the body is made. @defaultValue [0, 0, 0]
   * @unit metres
   */
  centerOfMassOffset?: readonly [number, number, number]
  /**
   * A dynamic body's inertia as if its shape were stretched by `[x, y, z]` along the object's axes
   * at the same mass: above 1 the body is harder to turn about the
   * other two axes, below 1 easier; each above 0. Set when the body is made. @defaultValue [1, 1, 1]
   */
  inertiaScale?: readonly [number, number, number]
  /** Whether a dynamic body is simulated from the start; `false` makes it asleep, still in the air
   *  until a body touches it, a push or a spin reaches it or `wake()` is called. Set when the body
   *  is first made: made again for a new scale, mass or parent, it is awake. @defaultValue true */
  startAwake?: boolean
}

/** What `obj.physics` may be set to: a rigid body, or a soft one (`SoftBodyOptions`). */
export type PhysicsOption = PhysicsType | PhysicsBodyOptions | SoftBodyOptions

/** Named gravities, in m/s² along −y. */
export const GRAVITY_PRESETS = {
  /** The Earth's, 9.8: the engine's one gravity. */ earth: 9.8,
  /** The Moon's. */ moon: 1.62,
  /** Mars's. */ mars: 3.71,
  /** No gravity. */ none: 0,
} as const
/** A gravity preset's name. */
export type GravityPreset = keyof typeof GRAVITY_PRESETS

/** The matter a body is made of: density (kg/m³), friction and restitution, and what a tyre leaves
 *  on it (the tyre marks, `world.marks`): the share of a sliding tyre's rubber it keeps, and the
 *  share of print a loaded tyre presses into it — 0 for a hard ground, up to 1 for a soft one. */
export interface PhysicsMatter {
  /** kg/m³, for a body's mass. */ density: number
  /** How much a body grips, 0 and up. */ friction: number
  /** How much a body bounces, 0 to 1. */ restitution: number
  /** The share of a sliding tyre's rubber it keeps, 0 to 1. */ rubber: number
  /** The share of print a loaded tyre presses into it, 0 to 1. */ print: number
}

/** Named matters for `material.physics`, from handbook values rounded; the grounds' friction is a
 *  tyre's on them, their rubber and print what a tyre leaves there. */
export const PHYSICS_MATERIALS = {
  /** Wood. */ wood: { density: 600, friction: 0.5, restitution: 0.3, rubber: 0.6, print: 0 },
  /** Steel. */ metal: { density: 7800, friction: 0.4, restitution: 0.2, rubber: 0.7, print: 0 },
  /** Rubber. */ rubber: { density: 1100, friction: 0.9, restitution: 0.8, rubber: 0.5, print: 0 },
  /** Ice: a tyre polishes it more than it marks it. */
  ice: { density: 917, friction: 0.03, restitution: 0.05, rubber: 0.15, print: 0 },
  /** Stone. */ stone: { density: 2600, friction: 0.7, restitution: 0.1, rubber: 1, print: 0 },
  /** Glass. */ glass: { density: 2500, friction: 0.4, restitution: 0.4, rubber: 0.5, print: 0 },
  /** Dry asphalt: a road, which keeps all of a sliding tyre's rubber. */
  asphalt: { density: 2300, friction: 0.9, restitution: 0.05, rubber: 1, print: 0 },
  /** Dry sand: loose, it takes a tyre's print and almost none of its rubber. */
  sand: { density: 1600, friction: 0.6, restitution: 0.02, rubber: 0.05, print: 0.5 },
  /** Packed snow: slippery, deep prints. */
  snow: { density: 300, friction: 0.3, restitution: 0.02, rubber: 0.05, print: 0.6 },
  /** Grass on soil: its blades flattened by a loaded tyre. */
  grass: { density: 1200, friction: 0.55, restitution: 0.1, rubber: 0.1, print: 0.3 },
  /** Wet mud: the softest ground, the deepest print, no rubber left. */
  mud: { density: 1700, friction: 0.35, restitution: 0.01, rubber: 0, print: 0.8 },
} as const satisfies Record<string, PhysicsMatter>
/** A matter preset's name. */
export type PhysicsMaterialPreset = keyof typeof PHYSICS_MATERIALS

/** Fresh water, kg/m³. */
export const WATER_DENSITY = 1000
/** kg/m³ the physics module weighs a shape by when a body declares no mass, and the compiler
 *  weighs a closed mesh by: printed into `physics-jolt-wasm/drivers/jolt/world/layout.h` and
 *  `physics_cook/rules.rs`, which no TypeScript code reads. */
export const SHAPE_DENSITY = 1000
/** A shape's density, and a surface's friction and restitution: what a material that says nothing is made of, a hard
 *  ground that keeps a sliding tyre's rubber and takes no print; read as the preset of none
 *  (`presetMatterOf(undefined)`). */
const DEFAULT_MATTER: PhysicsMatter = {
  density: SHAPE_DENSITY,
  friction: 0.7,
  restitution: 0.3,
  rubber: MATTER_SHARE_RULES.rubber.default,
  print: MATTER_SHARE_RULES.print.default,
}

/** The matter of `material`'s preset (`material.physics`), the default's where it names none or
 *  there is none: what its own fields stand over, for the physics (`physicsMatterOf`) and the tyre
 *  marks alike. */
export const presetMatterOf = (
  material: { readonly physics?: PhysicsMaterialPreset } | undefined,
): PhysicsMatter => (material?.physics && PHYSICS_MATERIALS[material.physics]) || DEFAULT_MATTER

/** The fixed envelopes of a world's physics; never read from the machine. */
export interface PhysicsBudget {
  /** Bodies of every kind at once. */
  bodies: number
  /** Decorative bodies at once. */
  decorative: number
  /** Ragdolls simulated at once (`'active'` or `'limp'`, `model.ragdoll`): past it the farthest
   *  from the eye are let go — moved by the animation, or asleep where they lie — as are those
   *  beyond `world.physics.simulationRange`, until they are among the nearest again. */
  ragdolls: number
  /**
   * Bytes of the physics module's memory: a hard ceiling, the module cannot grow past it. Half of
   * it holds the static collision at once: a compiled model's tiles stream within it around the
   * eye and the moving bodies, the farthest leaving first; a static triangle mesh past it is refused.
   * @unit bytes
   */
  memoryBytes: number
  /**
   * Pairs of bodies whose bounds overlap in one step. A dense pile holds about four per body; a
   * step that finds more misses contacts and raises `PHYSICS_BUDGET`.
   */
  bodyPairs: number
  /**
   * Touching pairs solved in one step. A settled pile holds about two per body; a step that
   * finds more misses contacts and raises `PHYSICS_BUDGET`.
   */
  contactConstraints: number
  /**
   * Contact events (`enter`, `leave`) one step reports. An `enter` past it is dropped and counted
   * (`world.physics.stats.droppedEvents`), and its `leave` is never sent; a `leave` is only delayed.
   */
  contactEvents: number
  /**
   * Threads that step the simulation, the physics worker's included. Above 1 it needs a
   * cross-origin isolated page (shared memory); elsewhere the simulation steps on one. Never more
   * than the machine's logical cores minus the page's own; a step splits its work over fewer while
   * more are measured to only contend, with the same result.
   */
  threads: number
  /**
   * Vertices of every soft body at once (cloths, ropes, volumes). Each one is solved every step
   * and read back to the page, 12 bytes a step: the worker's step grows with them, linearly
   * (6.5–8.2 ms natively at the default, 2.4–2.8 ms at 4096). A soft body
   * past it is refused, naming it.
   */
  softVertices: number
}

/** Bytes the physics module starts in (`-sINITIAL_MEMORY`, `physics-jolt-wasm/CMakeLists.txt`):
 *  the least `memoryBytes` a session opens in, the bound a write is refused under. */
export const PHYSICS_MODULE_BYTES = 32 * MIB

/** The engine's default physics budgets. */
export const DEFAULT_PHYSICS_BUDGET: Readonly<PhysicsBudget> = Object.freeze({
  bodies: 16384,
  decorative: 1024,
  ragdolls: 8,
  memoryBytes: 128 * MIB,
  bodyPairs: 65536,
  contactConstraints: 32768,
  contactEvents: 4096,
  threads: 8,
  // Declared: four cloths of 64 × 64 vertices; the step's cost grows with it, linearly.
  softVertices: 16384,
})

/** The bounds of each envelope: a whole number — of at
 *  least 1, or of at least 0 for the kinds a world may hold none of (decorative bodies, ragdolls,
 *  soft vertices) —, the bodies under the slots an engine id names (`BODY_INDEX`), the memory's
 *  bytes from the module's own (`PHYSICS_MODULE_BYTES`) within the 4 GiB it addresses. Read by
 *  every write (`physicsBudgetValue`) and published with the field
 *  (`OBJECT_DEFAULTS_SCHEMA.fields.PhysicsFields.budget`). */
export const PHYSICS_BUDGET_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Bodies of every kind at once. Takes a whole number from 1 to 16777215. @defaultValue
     *  16384 */
    bodies: integerSetting('bodies', DEFAULT_PHYSICS_BUDGET.bodies, [1, BODY_INDEX]),
    /** Decorative bodies at once. Takes a whole number of at least 0. @defaultValue 1024 */
    decorative: countSetting('decorative', DEFAULT_PHYSICS_BUDGET.decorative, 0),
    /** Ragdolls simulated at once (`'active'` or `'limp'`, `model.ragdoll`): past it the farthest
     *  from the eye are let go — moved by the animation, or asleep where they lie — as are those
     *  beyond `world.physics.simulationRange`, until they are among the nearest again. Takes a
     *  whole number of at least 0. @defaultValue 8 */
    ragdolls: countSetting('ragdolls', DEFAULT_PHYSICS_BUDGET.ragdolls, 0),
    /** Bytes of the physics module's memory: a hard ceiling, the module cannot grow past it. Takes
     *  a whole number from 33554432 to 4294967296. @defaultValue 134217728 */
    memoryBytes: integerSetting('memoryBytes', DEFAULT_PHYSICS_BUDGET.memoryBytes, [
      PHYSICS_MODULE_BYTES,
      2 ** 32,
    ]),
    /** Pairs of bodies whose bounds overlap in one step. Takes a whole number of at least 1.
     *  @defaultValue 65536 */
    bodyPairs: countSetting('bodyPairs', DEFAULT_PHYSICS_BUDGET.bodyPairs, 1),
    /** Touching pairs solved in one step. Takes a whole number of at least 1. @defaultValue
     *  32768 */
    contactConstraints: countSetting(
      'contactConstraints',
      DEFAULT_PHYSICS_BUDGET.contactConstraints,
      1,
    ),
    /** Contact events (`enter`, `leave`) one step reports. Takes a whole number of at least 1.
     *  @defaultValue 4096 */
    contactEvents: countSetting('contactEvents', DEFAULT_PHYSICS_BUDGET.contactEvents, 1),
    /** Threads that step the simulation, the physics worker's included. Takes a whole number of at
     *  least 1. @defaultValue 8 */
    threads: countSetting('threads', DEFAULT_PHYSICS_BUDGET.threads, 1),
    /** Vertices of every soft body at once (cloths, ropes, volumes). Takes a whole number of at
     *  least 0. @defaultValue 16384 */
    softVertices: countSetting('softVertices', DEFAULT_PHYSICS_BUDGET.softVertices, 0),
  }))()

/** `value` as the budget `key` (`PHYSICS_BUDGET_RULES`), refused by name before anything reads it:
 *  `TypeError` for no number, `RangeError` past its bounds. */
export function physicsBudgetValue(key: keyof PhysicsBudget, value: unknown): number {
  if (typeof value !== 'number')
    throw new TypeError(`Physics budget "${key}" must be a number, not ${String(value)}.`)
  const rule = PHYSICS_BUDGET_RULES[key]
  if (!settingFits(rule, value))
    throw new RangeError(`Physics budget "${key}" must be ${settingTakes(rule)}, not ${value}.`)
  return value
}

/**
 * `budget` over the defaults, sealed: a key that is no budget — one removed, as `triangles` — is
 * refused by name, never ignored, whether passed here or added to `world.budget.physics` later, and
 * a value that is no number too (`physicsBudgetValue`).
 */
export function physicsBudgetOf(budget: Partial<PhysicsBudget> = {}): PhysicsBudget {
  for (const [key, value] of Object.entries(budget)) {
    if (!(key in DEFAULT_PHYSICS_BUDGET))
      throw new EngineError(
        'PHYSICS_BUDGET',
        `Physics budget "${key}" does not exist (world.budget.physics.${key}).`,
        { budget: key },
      )
    physicsBudgetValue(key as keyof PhysicsBudget, value)
  }
  return Object.seal({ ...DEFAULT_PHYSICS_BUDGET, ...budget })
}

/** The share of `memoryBytes` the static collision holds at once. */
const COLLISION_SHARE = 0.5
/** Bytes the module holds a static triangle by: what a cooked tile takes, bounding tree included. */
export const TRIANGLE_BYTES = 16
/** Bytes of static collision `budget` holds at once: tiles and static triangle meshes together. */
export const collisionBytesOf = (budget: Pick<PhysicsBudget, 'memoryBytes'>) =>
  Math.floor(budget.memoryBytes * COLLISION_SHARE)

/** A fixed step of 60 Hz: the simulation's clock, whatever the display's rate; the frames owe it
 *  their time in such steps (`sdk-browser/src/physics/step/stepClock.ts`). */
export const PHYSICS_STEP = 1 / 60
/** The acceleration below which a contact does not bounce, m/s²: a landing slower than this times
 *  the step (`PHYSICS_STEP`) rebounds not at all, so a resting body is not set shivering. */
export const DEFAULT_RESTITUTION_THRESHOLD = 10
/** How far bodies sink into each other before their contacts push them apart, m
 *  (`PhysicsSettings::mPenetrationSlop`): the page's, and the physics module's own as made — its
 *  twin in `world.cpp`, which a test holds equal on a world that never writes its slop
 *  (`sdk-browser/src/physics/contacts/restDepth.test.ts`). What stands this deep in what bears
 *  it: a body pressed on another, pushed out down to it alone, and a body moved by a cast — every
 *  ragdoll's part, a `ccd` body once a step carries it past three quarters of its inner radius —,
 *  which lands `min(slop, ¼ inner radius)` deep. A body moved step by step stops at the surface,
 *  its contacts found ahead of it. 5 mm, the least at which every body still comes to rest:
 *  measured with this value alone changed, at 3 mm and at 1 mm a ragdoll lying in one staged case
 *  did not lie at rest within 10 s (`ragdollStageAgain.test.ts`); at 2 cm its hand and its calf
 *  rest 2 cm in the ground and its clip's get-up starts with a 2 cm jump out of it. A ragdoll's
 *  step costs the same at 5 mm as at 2 cm, and so does a frame of 1000 crates collapsing, none
 *  once asleep; that pile came to rest in 11.5 s against 9.5 s at 2 cm. */
export const DEFAULT_PENETRATION_SLOP = 0.005
/** The deepest a penetration slop is set, m: past it a body sinks visibly before anything bears it. */
export const MAX_PENETRATION_SLOP = 0.1
/** Steps one frame may owe; beyond, its time is dropped (slow motion, never a spiral). */
export const MAX_CATCH_UP_STEPS = 4

/** Refuses a request past a budget, naming the budget, its limit and the request. */
function physicsBudgetError(budget: keyof PhysicsBudget, limit: number, requested: number) {
  return new EngineError(
    'PHYSICS_BUDGET',
    `Physics budget "${budget}" exceeded: ${requested} asked, ${limit} allowed (world.budget.physics.${budget}).`,
    { budget, limit, requested },
  )
}

/** Refuses `requested` of `key` past its limit in `budget`; the static collision, in bytes, names
 *  the memory it is a share of. */
export function checkPhysicsBudget(
  budget: Readonly<PhysicsBudget>,
  key: 'bodies' | 'decorative' | 'softVertices' | 'collisionBytes',
  requested: number,
) {
  const collision = key === 'collisionBytes'
  const limit = collision ? collisionBytesOf(budget) : budget[key]
  if (requested > limit) throw physicsBudgetError(collision ? 'memoryBytes' : key, limit, requested)
}
