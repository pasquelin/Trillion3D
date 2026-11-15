// How each type of the objects' defaults table (`objectDefaults.ts`) is made fresh by the engine's
// own code, as Unreal's class default objects are: its kinds, a fresh object of each, and how a field
// is read off it where the object names it its own way. A settings object no class holds — a
// sound's attenuation, a volume's reverb — is read through the engine's own reading of `{}`
// (`audio/defaults.ts`), the one its sounds go through; a character's body, head and arm off the
// tables its controller is made of (`createCharacterCameraControls`); a pawn's spring arm off
// Unreal's (`SPRING_ARM_DEFAULTS`), which a possessed pawn's arm starts from; each effect pass the
// fields by name take (`fieldPasses`) made of no option.
import { Material, material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { heldParameters } from '../../../packages/sdk-core/src/world/material/material.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { camera } from '../../../packages/sdk-core/src/world/camera/index.ts'
import { Mesh, type Primitive } from '../../../packages/sdk-core/src/world/object/mesh.ts'
import { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import { Sound } from '../../../packages/sdk-core/src/world/object/sound.ts'
import { AudioVolume } from '../../../packages/sdk-core/src/world/object/audioVolume.ts'
import { Geometry } from '../../../packages/sdk-core/src/world/geometry/geometry.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { SplineMesh } from '../../../packages/sdk-core/src/world/spline/splineMesh.ts'
import { ObjectPhysics } from '../../../packages/sdk-core/src/physics/objectPhysics.ts'
import { physicsState } from '../../../packages/sdk-browser/src/physics/worldPhysicsState.ts'
import { worldPhysicsAlone } from '../../../packages/sdk-browser/src/physics/worldPhysics.fixture.ts'
import { WORLD_PHYSICS_RULES } from '../../../packages/sdk-browser/src/physics/worldPhysicsOptions.ts'
import { partitionOf } from '../../../packages/sdk-browser/src/api/partitionCode.ts'
import { STREAMING_SOURCE_RULES } from '../../../packages/sdk-core/src/contracts/streamingSourceOptions.ts'
import {
  LISTENER_RULES,
  MIX_RULES,
  WorldListener,
} from '../../../packages/sdk-browser/src/audio/listener.ts'
import {
  WORLD_CLOCK_RULES,
  WorldClock,
} from '../../../packages/sdk-browser/src/session/world/frames/worldClock.ts'
import { PHYSICS_BUDGET_RULES } from '../../../packages/sdk-core/src/physics/options.ts'
import { reverbDistances } from '../../../packages/sdk-browser/src/audio/attenuation.ts'
import { resolvedMobility } from '../../../packages/sdk-browser/src/lighting/shadows/casters/castFlags.ts'
import { nodeCasting } from '../../../packages/sdk-browser/src/visibility/shader/castingMark.ts'
import * as audio from '../../../packages/sdk-browser/src/audio/defaults.ts'
import { SUN_LIGHT_RULES } from '../../../packages/sdk-core/src/modules/sky/sunPart.ts'
import { LIGHT_SHAFT_LIGHT_RULES } from '../../../packages/sdk-core/src/modules/sky/lightShafts.ts'
import { CLOUD_SHADOW_LIGHT_RULES } from '../../../packages/sdk-core/src/modules/sky/cloudShadow.ts'
import type { SettingRule } from '../../../packages/sdk-core/src/contracts/settingRules.ts'
import { FIELD_RANGES } from '../../../packages/sdk-core/src/world/fields/fieldRanges.ts'
import { HUMAN_BODY } from '../../../packages/sdk-core/src/collision/characterSettings.ts'
import { HEAD_DEFAULTS } from '../../../packages/sdk-browser/src/camera/controls/look.ts'
import { ARM_DEFAULTS } from '../../../packages/sdk-browser/src/camera/controls/characterArm.ts'
import {
  SPRING_ARM_DEFAULTS,
  SPRING_ARM_RULES,
} from '../../../packages/sdk-core/src/collision/springArmDefaults.ts'
import { fieldPasses } from '../../../packages/sdk-core/src/world/fields/fieldOwners.ts'
import { classDefault } from '../../../packages/sdk-core/src/world/fields/fieldDefaults.ts'
import type { PassOwner } from '../../../packages/sdk-core/src/world/fields/fieldTypes.ts'
import { declaredLiterals, type ObjectType } from '../../sdkApi/object-fields.ts'

/** A fresh object of a kind, and what gives it back. */
interface Fresh {
  readonly object: object
  release(): void
}

/** How a type's kinds are made fresh and read. */
export interface Maker {
  /** The plain kind, whose values the rows without a kind give; none for a type of one kind. */
  readonly plain: string | null
  /** Its kinds, as the fresh objects name them. */
  kinds(): string[]
  /** A fresh object of `kind`. */
  make(kind: string | null): Fresh
  /** The value of `field` a fresh object holds: the field itself, unless the type says otherwise. */
  read?(object: object, field: string): unknown
  /** What the engine resolves `field` to on a fresh object that leaves it unset, by the function it
   *  resolves it with; `undefined` where the fresh object alone does not determine it. */
  resolve?(object: object, field: string): unknown
  /** The fields a kind holds of its own beyond the plain kind's: a physical material's `ior`. */
  extras?(object: object, plain: object): string[]
  /** The rules a colour field may be declared by, which say what its three numbers are. */
  readonly rules?: readonly Readonly<Record<string, SettingRule>>[]
  /** The rules the object's own code holds a number field to (`FIELD_RANGES`): the bounds its schema
   *  publishes and its `set` by name refuses past. */
  readonly ranges?: readonly Readonly<Record<string, SettingRule>>[]
  /** The rules of each member of a set of named numbers, by its field (`budget`,
   *  `PHYSICS_BUDGET_RULES`): the bounds its schema publishes and its write refuses past. */
  readonly members?: Readonly<Record<string, Readonly<Record<string, SettingRule>>>>
}

/** A material's own fields that are its parameters, never its bookkeeping, and that it holds: a
 *  field it leaves unset, which every material holds from the start, is none of its kind's own. */
const parameters = (object: object) =>
  Array.from(heldParameters(object as Material), ([key]) => key)

/** The members of `material` that, called with nothing, make a material, by the kind they make:
 *  its kinds. A member that needs an argument (`graph`, `instance`, `function`,
 *  `parameterCollection`) makes none. */
let members: Map<string, () => Material> | undefined
function materialMembers() {
  if (members) return members
  members = new Map()
  for (const make of Object.values(material)) {
    let made: unknown
    try {
      made = (make as () => unknown)()
    } catch {
      continue
    }
    if (!(made instanceof Material)) continue
    made.dispose()
    members.set(made.kind, make as () => Material)
  }
  return members
}

/** The mobility the engine gives a fresh node that names none (`resolvedMobility`): its casting mark
 *  alone, no skin or morph deforming it. */
const resolveMobility: Maker['resolve'] = (object, field) =>
  field === 'mobility' ? resolvedMobility({ mark: nodeCasting(object as Object3D) }) : undefined

/** A node of one kind made by `make`, given back by destroying it. */
const node = (make: () => Object3D): Omit<Maker, 'plain'> => ({
  resolve: resolveMobility,
  kinds: () => [],
  make() {
    const made = make()
    return { object: made, release: () => made.destroy() }
  },
})

/** A settings object no class holds, read as the engine reads one that names nothing: each field
 *  its default (`audio.read`); a default the engine works out from other fields (absent from
 *  `defaults`: a reverb's distances, from the attenuation's shape) is unset. */
const settings = <T extends object>(
  defaults: { readonly [P in keyof T]-?: Exclude<T[P], undefined> },
  resolve?: Maker['resolve'],
): Maker => ({
  plain: null,
  resolve,
  kinds: () => [],
  make: () => ({ object: {}, release() {} }),
  read: (object, field) => audio.read(object as T, defaults, field as keyof T),
})

/** Each effect pass the fields by name take, made of no option, its rules the ones its members
 *  hold it to (`FIELD_RANGES`). */
const PASS_MAKERS = Object.fromEntries(
  Object.keys(fieldPasses()).map((type): [string, Maker] => [
    type,
    {
      plain: null,
      kinds: () => [],
      make: () => classDefault(type as PassOwner, type),
      ranges: FIELD_RANGES[type as PassOwner],
    },
  ]),
) as Record<PassOwner, Maker>

/** The settings a controller spreads into itself as it is made, read as they stand. */
const spread = (defaults: object): Maker => ({
  plain: null,
  kinds: () => [],
  make: () => ({ object: defaults, release() {} }),
})

/** The physics world's options, read off its state: the state names them its own way. */
const WORLD_READS: Readonly<Record<string, (s: ReturnType<typeof physicsState>) => unknown>> = {
  simulationRange: (s) => s.range,
  step: (s) => s.timing.step,
  restitutionThreshold: (s) => s.timing.restitutionThreshold,
  penetrationSlop: (s) => s.timing.penetrationSlop,
  budget: (s) => s.budget,
}

export const MAKERS: Readonly<Record<ObjectType, Maker>> = {
  Material: {
    plain: 'meshStandard',
    kinds: () => [...materialMembers().keys()],
    // The class default object `Fields.defaultOf` reads: a material of its kind alone.
    make: (kind) => classDefault('Material', kind!),
    extras: (object, plain) => parameters(object).filter((key) => !parameters(plain).includes(key)),
    ranges: FIELD_RANGES.Material,
  },
  Light: {
    plain: 'point',
    kinds: () => Object.keys(light),
    make: (kind) => classDefault('Light', kind!),
    rules: [SUN_LIGHT_RULES, LIGHT_SHAFT_LIGHT_RULES, CLOUD_SHADOW_LIGHT_RULES],
    ranges: FIELD_RANGES.Light,
  },
  Camera: {
    plain: 'perspective',
    resolve: resolveMobility,
    kinds: () => declaredLiterals('Camera', 'Camera', 'projection'),
    make(kind) {
      const made = camera[kind as 'perspective' | 'orthographic']()
      return { object: made, release: () => made.destroy() }
    },
  },
  Mesh: {
    plain: 'triangles',
    resolve: resolveMobility,
    kinds: () => declaredLiterals('Mesh', 'Primitive'),
    make(kind) {
      const [shape, matter] = [new Geometry(), new Material('meshBasic')]
      const made = new Mesh(shape, matter, kind as Primitive)
      return { object: made, release: () => (made.destroy(), shape.dispose(), matter.dispose()) }
    },
    ranges: FIELD_RANGES.Mesh,
  },
  SplineMesh: {
    plain: null,
    resolve: resolveMobility,
    kinds: () => [],
    make() {
      const [shape, matter] = [geometry.box(1, 1, 1), material.meshStandard()]
      const source = new Mesh(shape, matter)
      const made = new SplineMesh(source)
      const release = () => [made, source].forEach((n) => n.destroy())
      return { object: made, release: () => (release(), shape.dispose(), matter.dispose()) }
    },
  },
  PhysicsBodyOptions: {
    plain: null,
    kinds: () => [],
    make: () => ({ object: new ObjectPhysics({}), release() {} }),
  },
  WorldPhysicsOptions: {
    plain: null,
    kinds: () => [],
    make: () => ({ object: physicsState(() => {}, new Object3D(), {}), release() {} }),
    read(object, field) {
      const reads = WORLD_READS[field]
      if (!reads) throw new Error(`WorldPhysicsOptions.${field}: no reading of the physics state`)
      return reads(object as ReturnType<typeof physicsState>)
    },
    ranges: [WORLD_PHYSICS_RULES],
    members: { budget: PHYSICS_BUDGET_RULES },
  },
  // The running physics' fields by name, off a fresh world's handle.
  PhysicsFields: {
    plain: null,
    kinds: () => [],
    make: () => {
      const runtime = { invalidate() {}, explorer: null }
      const physics = worldPhysicsAlone(runtime, new Object3D(), () => camera.perspective())
      return { object: physics.handle, release: () => physics.dispose() }
    },
    // The option `step` is the member `fixedStep`: the one rule its setter holds it to.
    ranges: [WORLD_PHYSICS_RULES, { fixedStep: WORLD_PHYSICS_RULES.step }],
    members: { budget: PHYSICS_BUDGET_RULES },
  },
  // A page's streaming source's settings by name, off a fresh source of a world holding no model.
  PartitionSourceFields: {
    plain: null,
    kinds: () => [],
    make: () => {
      const runtime = { models: [], explorer: null }
      const owner = { partition: { revision: 0 }, invalidate() {}, runtime }
      const source = partitionOf(owner as never).addSource({ object: new Object3D() })
      return { object: source, release() {} }
    },
    ranges: [STREAMING_SOURCE_RULES],
  },
  Sound: { plain: null, ...node(() => new Sound()) },
  SoundAttenuation: settings(audio.ATTENUATION, (_, field) => {
    const { near, far } = reverbDistances({})
    return field === 'reverbDistanceMin' ? near : field === 'reverbDistanceMax' ? far : undefined
  }),
  SoundConcurrency: settings(audio.CONCURRENCY),
  SoundReverb: settings(audio.REVERB),
  SoundAmbientZone: settings(audio.ZONE),
  AudioVolume: { plain: null, ...node(() => new AudioVolume()) },
  // A listener reads what it is made with only once a sound plays.
  WorldListener: {
    plain: null,
    kinds: () => [],
    make: () => ({ object: new WorldListener({} as never), release() {} }),
    ranges: [LISTENER_RULES],
  },
  // A world's clock before its first frame: no second lived.
  WorldClock: {
    plain: null,
    kinds: () => [],
    make: () => ({ object: new WorldClock(() => 0), release() {} }),
    ranges: [WORLD_CLOCK_RULES],
  },
  // A mix's fields are held to the rules a class's mix is checked by (`mixClass`).
  SoundClassMix: { ...settings(audio.MIX), ranges: [MIX_RULES] },
  CharacterSettings: spread(HUMAN_BODY),
  HeadSettings: spread(HEAD_DEFAULTS),
  CharacterArmSettings: spread(ARM_DEFAULTS),
  // Its numbers bounded as Unreal clamps them (`SPRING_ARM_RULES`).
  SpringArmSettings: { ...spread(SPRING_ARM_DEFAULTS), ranges: [SPRING_ARM_RULES] },
  ...PASS_MAKERS,
}
