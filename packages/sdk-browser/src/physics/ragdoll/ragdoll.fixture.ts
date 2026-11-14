import '../../wasm/sdkWasm.fixture.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  DEFAULT_PHYSICS_BUDGET,
  GRAVITY_PRESETS,
  PHYSICS_STEP,
} from '../../../../sdk-core/src/physics/options.ts'
import { createSessionHost } from '../session/sessionHost.ts'
import { createPendingPushes } from '../session/sessionPushes.ts'
import type {
  RagdollAsset,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_STATE_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { LoadedModel, placeModel } from '../../session/world/models/loadedModel.ts'
import type { Joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import type { Vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { createPhysicsBodies } from '../bodies/bodies.ts'
import { createNodeFollower } from '../followNode.ts'
import { createPhysicsJoints } from '../joints/joints.ts'
import { startModule } from '../module.fixture.ts'
import { physicsLink } from '../physicsLink.ts'
import { createPhysicsPoses } from '../poses.ts'
import { createPhysicsVehicles } from '../vehicles/vehicles.ts'
import { createWaterStep } from '../water/water.ts'
import { makeRagdoll } from './ragdollCode.ts'
import { capsulePart, modelOf, treeOf, type Limits } from './ragdollModel.fixture.ts'
import { createSessionRagdolls } from './ragdollSession.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** A humanoid's bones: name, parent, place in its parent's frame — standing, its arms out (a
 *  T pose), every bone unturned —, and its part: role, side, the way it points, its radius and
 *  mass. `null`: a bone no part moves (the hands, the feet). */
type Part = [RagdollRole, -1 | 0 | 1, 'up' | 'down' | 'left' | 'right', number, number]
const BONES: [string, string | null, [number, number, number], Part | null][] = [
  ['hips', null, [0, 1, 0], ['pelvis', 0, 'up', 0.12, 12]],
  ['spine', 'hips', [0, 0.15, 0], ['spine', 0, 'up', 0.11, 8]],
  ['chest', 'spine', [0, 0.2, 0], ['chest', 0, 'up', 0.13, 12]],
  ['head', 'chest', [0, 0.3, 0], ['head', 0, 'up', 0.1, 5]],
  ['upperArmL', 'chest', [-0.18, 0.2, 0], ['upperArm', -1, 'left', 0.05, 2.2]],
  ['lowerArmL', 'upperArmL', [-0.28, 0, 0], ['lowerArm', -1, 'left', 0.04, 1.5]],
  ['handL', 'lowerArmL', [-0.25, 0, 0], null],
  ['upperArmR', 'chest', [0.18, 0.2, 0], ['upperArm', 1, 'right', 0.05, 2.2]],
  ['lowerArmR', 'upperArmR', [0.28, 0, 0], ['lowerArm', 1, 'right', 0.04, 1.5]],
  ['handR', 'lowerArmR', [0.25, 0, 0], null],
  ['thighL', 'hips', [-0.1, -0.05, 0], ['thigh', -1, 'down', 0.07, 8]],
  ['calfL', 'thighL', [0, -0.45, 0], ['calf', -1, 'down', 0.05, 4]],
  ['thighR', 'hips', [0.1, -0.05, 0], ['thigh', 1, 'down', 0.07, 8]],
  ['calfR', 'thighR', [0, -0.45, 0], ['calf', 1, 'down', 0.05, 4]],
  ['footL', 'calfL', [0, -0.45, 0], null],
  ['footR', 'calfR', [0, -0.45, 0], null],
]
/** The length of a part along the way it points: to its child bone, or a calf's foot. */
const LENGTH: Record<string, number> = { head: 0.2, calfL: 0.45, calfR: 0.45, hips: 0.15 }
/** Each of its joints' limits: 45° every way, 0.4 rad of twist each way. */
const JOINT: Limits = {
  normalHalfCone: HALF_PI / 2,
  planeHalfCone: HALF_PI / 2,
  twistMin: -0.4,
  twistMax: 0.4,
}

/** A humanoid compiled model, its graph as its loader builds it (`modelOf`): the bones of `BONES`
 *  and a body mesh skinned by them; its ragdoll asset fitted to it, a part a bone but the hands and
 *  the feet. Given `turn`, its hips hang under a bone `root` (the last rank) turned so, as
 *  Blender's armature, the hips turned back: it stands as without. */
export function humanoid(turn?: readonly [number, number, number, number]) {
  const { root, nodes } = treeOf(BONES)
  if (turn) {
    const top = new Object3D(),
      hips = nodes.get('hips')!
    top.name = 'root'
    top.quaternion.set(turn[0], turn[1], turn[2], turn[3])
    hips.quaternion.copy(top.quaternion).invert()
    hips.position.applyQuaternion(hips.quaternion)
    top.add(hips)
    root.add(top)
    nodes.set('root', top)
  }
  const asset = humanoidAsset()
  return { model: modelOf('humanoid', root, [...nodes.values()], asset), asset }
}

/** The ragdoll of `humanoid`: its parts in `BONES`' order, parents first. */
function humanoidAsset(): RagdollAsset {
  const ranks = new Map(BONES.map(([name], rank) => [name, rank]))
  const parted = BONES.filter(([, , , part]) => part)
  const parts = parted.map(([name, parent, , part]) => {
    const [role, side, way, radius, mass] = part!
    const child = BONES.find(([, p]) => p === name)
    const length = LENGTH[name] ?? Math.hypot(...child![2])
    const at = [ranks.get(name)!, parent ? parted.findIndex(([n]) => n === parent) : -1] as const
    return capsulePart(at, [role, side], [way, length, radius, mass], JOINT)
  })
  return { parts }
}

/** `asset` without its part `gone`: each part after it a rank up, its children hung from its
 *  parent. */
export function withoutPart(asset: RagdollAsset, gone: number): RagdollAsset {
  const above = asset.parts[gone].parent
  const rank = (k: number) => (k > gone ? k - 1 : k)
  const parts = asset.parts
    .filter((_, k) => k !== gone)
    .map((part) => {
      const parent = part.parent === gone ? above : part.parent
      return { ...part, parent: parent < 0 ? -1 : rank(parent) }
    })
  return { ...asset, parts }
}

/** `asset`'s arm on `side` alone: its upper arm the root, its forearm hanging from it. */
export function armAlone({ parts }: RagdollAsset, side: -1 | 1): RagdollAsset {
  const of = (role: RagdollRole) => parts.find((p) => p.role === role && p.side === side)!
  return {
    parts: [
      { ...of('upperArm'), parent: -1 },
      { ...of('lowerArm'), parent: 0 },
    ],
  }
}

/** The page side of a world of ragdolls, joints and vehicles, as a session keeps them, with no
 *  module: a frame reconciles what changed — the bodies, the vehicles, the ragdolls, then the
 *  joints, the session's order — and writes the commands a worker takes (`writer`). What fails is
 *  thrown, or told to `failed`. */
export function ragdollPage(
  budget: { ragdolls?: number; bodies?: number } = {},
  failed: (error: unknown) => void = (error) => {
    throw error
  },
) {
  const scene = new Group()
  let dirty = true
  // A node the page moved: its body follows as the session's does (`createNodeFollower`) — a
  // kinematic one driven there over a step, any other placed there.
  let follow: ((node: Object3D) => void) | null = null
  scene._link = physicsLink(null, {
    pose: (node) => follow?.(node),
    posed() {},
    structure: () => void (dirty = true),
    content() {},
    collision: () => void (dirty = true),
  })
  const writer = new CommandWriter()
  const full = { ...DEFAULT_PHYSICS_BUDGET, bodies: 256, ...budget }
  const state = createPhysicsPoses(full.bodies, scene).state
  // A body's page writes — a velocity, an impulse, a wake — sent as a session's host sends them.
  const host = createSessionHost(
    writer,
    () => bodies.meshes,
    () => void (dirty = true),
    () => {},
    createPendingPushes(),
  )
  const bodies = createPhysicsBodies(writer, full, host, scene, state, {
    fixedStep: PHYSICS_STEP,
  })
  follow = createNodeFollower(bodies, writer, { moved() {} }, () => {}, failed)
  const joints = createPhysicsJoints(writer, bodies, () => {})
  const vehicles = createPhysicsVehicles(writer, bodies, () => {})
  // The page's waking messages sent (`SessionState.wakes`): each frame's commands one.
  const s = { wakes: 0 }
  const ragdolls = createSessionRagdolls({
    writer,
    bodies,
    root: scene,
    budget: full,
    invalidate() {},
    failed,
    s,
  })
  const view = { eye: [0, 1.5, 6], reach: 1000 }
  /** The joints and the vehicles held, as `world.physics.add` holds them. */
  const wanted = new Set<Joint>()
  const driven = new Set<Vehicle>()
  return {
    scene,
    bodies,
    writer,
    ragdolls,
    wanted,
    vehicles,
    driven,
    budget: full,
    view,
    s,
    /** A humanoid placed at `x, z` — another placement of `of`'s model, when given —, and its
     *  ragdoll (`asset`, its own by default). */
    place(x = 0, z = 0, of?: LoadedModel) {
      const { model, asset } = of
        ? { model: placeModel(of), asset: of.record.ragdoll! }
        : humanoid()
      model.position.set(x, 0, z)
      scene.add(model)
      return { model, asset, ragdoll: makeRagdoll(model) as Ragdoll }
    },
    /** A frame's page side: the scene reconciled when it changed, the frame's ragdolls, its
     *  commands sent in a waking message (`s.wakes`). */
    frame(seconds = PHYSICS_STEP) {
      if (dirty) {
        bodies.reconcile(new Set(), failed)
        vehicles.reconcile(driven)
        ragdolls.reconcile()
        joints.reconcile(wanted)
        dirty = false
      }
      ragdolls.frame(1, false, 1, seconds, view.eye, view.reach)
      s.wakes++
    },
    /** The scene changed: reconciled at the next frame. */
    touch: () => void (dirty = true),
    /** A tick of the ragdoll made under `id`, as the worker hands it: `status`, its parts `torn`
     *  off (a bit a part by its rank), and each part's body where `ragdoll`'s part stands, moved by
     *  `by` (world, metres), the tick having `heard` the first waking messages — every one sent by
     *  default. */
    tick(
      id: number,
      ragdoll: Ragdoll,
      status: number,
      by: readonly number[] = [0, 0, 0],
      torn = 0,
      heard = s.wakes,
    ) {
      const count = ragdoll.parts.length
      const words = new Uint32Array(RAGDOLL_STATE_WORDS + count * PART_POSE_WORDS)
      const floats = new Float32Array(words.buffer)
      words.set([id, count, status, 0, torn])
      ragdoll.parts.forEach(({ position, quaternion }, k) => {
        const o = RAGDOLL_STATE_WORDS + k * PART_POSE_WORDS
        for (let i = 0; i < 3; i++) floats[o + i] = position.elements[i] + by[i]
        floats.set(quaternion.elements, o + 3)
      })
      ragdolls.receive({ words, befores: null }, 1, heard)
    },
  }
}

/** The test world's ground's size, m: 40 wide, 1 deep. */
export const GROUND = [40, 1, 40] as const

/** A world of ground and ragdolls, as a session keeps them, stepped on the committed module in
 *  place of the worker: a frame, then one fixed step, then its tick. */
export async function ragdollWorld(budget: { ragdolls?: number; bodies?: number } = {}) {
  const page = ragdollPage(budget)
  const { scene, writer, ragdolls, vehicles, driven } = page
  const jolt = await startModule(page.budget)
  const ground = new Mesh(box(...GROUND), new Material('meshStandard'))
  ground.position.y = -0.5
  ground.physics = 'static'
  scene.add(ground)
  writer.gravity([0, -GRAVITY_PRESETS.earth, 0])
  const water = createWaterStep()
  let steps = 0
  return {
    ...page,
    jolt,
    /** Its ground: a static box 40 m wide and 1 m deep, its top at 0. */
    ground,
    /** Its water (`world.physics.water`), stepped as the worker steps it: none until `water.set`. */
    water,
    /** One fixed step of the module, the frame's commands first — its water's buoyancy before
     *  them, as the worker runs it. */
    step: () => water.step(jolt, writer.length ? writer.take() : null, PHYSICS_STEP, steps++),
    /** The step's tick, as the worker hands it: its ragdolls', and its vehicles' while one is held
     *  (their speed, engine and gear). */
    receive() {
      ragdolls.receive({ words: jolt.ragdolls().slice(), befores: null }, 1, page.s.wakes)
      if (driven.size) vehicles.receive({ words: jolt.vehicles().slice(), befores: null }, 1)
    },
    /** `frames` frames of one fixed step each (`frame`, `step`, `receive`); `animate(frame)` writes
     *  the animation first, as a clip does. */
    run(frames: number, animate?: (frame: number) => void) {
      for (let f = 0; f < frames; f++) {
        animate?.(f)
        this.frame()
        this.step()
        this.receive()
      }
      // The last tick drawn, as the next frame draws it.
      this.frame(0)
    },
    /** A frame of a paused world: its commands reach the bodies in place, no step taken, as the
     *  worker runs an advance of no step (`physicsWorker.ts`). */
    hold() {
      this.frame(0)
      jolt.step(writer.length ? writer.take() : null, 0)
      ragdolls.receive({ words: jolt.ragdolls().slice(), befores: null }, 0, page.s.wakes)
      this.frame(0)
    },
    /** The ragdolls made, with their parts' engine ids (`SessionRagdolls.made`). */
    made: () => ragdolls.made(),
  }
}

/** The local place and turn of `node`, as numbers. */
export const localOf = (node: Object3D) => [...node.position.elements, ...node.quaternion.elements]

/** The distance between two points. */
export const gap = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
