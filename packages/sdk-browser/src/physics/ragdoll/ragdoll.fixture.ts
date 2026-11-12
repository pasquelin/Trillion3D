import '../../wasm/sdkWasm.fixture.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { DEFAULT_PHYSICS_BUDGET, PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import type { PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type {
  RagdollAsset,
  RagdollPart,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_STATE_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Skeleton } from '../../../../sdk-core/src/world/animation/skeleton.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import {
  LoadedModel,
  placeModel,
  type ModelRecord,
} from '../../session/world/models/loadedModel.ts'
import type { Joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { createPhysicsBodies } from '../bodies/bodies.ts'
import { createPhysicsJoints } from '../joints/joints.ts'
import { startModule } from '../module.fixture.ts'
import { physicsLink } from '../physicsLink.ts'
import { createPhysicsPoses } from '../poses.ts'
import { makeRagdoll } from './ragdollCode.ts'
import { createSessionRagdolls } from './ragdollSession.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** A humanoid's bones: name, parent, place in its parent's frame — standing, its arms out (a
 *  T pose), every bone unturned —, and its part: role, side, the way it points, its radius and
 *  mass. `null`: a bone no part moves (the hands, the feet). */
const BONES: [
  string,
  string | null,
  [number, number, number],
  [RagdollRole, -1 | 0 | 1, 'up' | 'down' | 'left' | 'right', number, number] | null,
][] = [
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
/** Each way a part points: its capsule's turn (its y onto that way), its twist axis and plane. */
const WAYS = {
  up: { turn: [0, 0, 0, 1], twist: [0, 1, 0], plane: [1, 0, 0], dir: [0, 1, 0] },
  down: { turn: [1, 0, 0, 0], twist: [0, -1, 0], plane: [1, 0, 0], dir: [0, -1, 0] },
  left: {
    turn: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
    twist: [-1, 0, 0],
    plane: [0, 1, 0],
    dir: [-1, 0, 0],
  },
  right: {
    turn: [0, 0, -Math.SQRT1_2, Math.SQRT1_2],
    twist: [1, 0, 0],
    plane: [0, 1, 0],
    dir: [1, 0, 0],
  },
} as const

/** A humanoid compiled model, its graph as its loader builds it: the bones of `BONES` and a body
 *  mesh skinned by them; its ragdoll asset fitted to it, a part a bone but the hands and the
 *  feet. Given
 *  `turn`, its hips hang under a bone `root` (the last rank) turned so, as Blender's armature,
 *  the hips turned back: it stands as without. */
export function humanoid(turn?: readonly [number, number, number, number]) {
  const root = new Object3D()
  root.name = 'Scene'
  const nodes = new Map<string, Object3D>()
  for (const [name, parent, [x, y, z]] of BONES) {
    const node = new Object3D()
    node.name = name
    node.position.set(x, y, z)
    ;(parent ? nodes.get(parent)! : root).add(node)
    nodes.set(name, node)
  }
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
  const bones = [...nodes.values()]
  const skin = new Mesh(new Geometry(), new Material('meshStandard'))
  skin.skeleton = new Skeleton(bones)
  const body = new Object3D()
  body.name = 'body'
  body.add(skin)
  root.add(body)
  const record = {
    manifestUrl: 'humanoid',
    base: 'https://cache.test/humanoid/',
    scene: { source: root, nodes: [...bones, body], partitions: [] },
  } as unknown as ModelRecord
  const model = new LoadedModel(record)
  const asset = humanoidAsset()
  record.ragdoll = asset
  return { model, asset }
}

/** The ragdoll of `humanoid`: its parts in `BONES`' order, parents first. */
function humanoidAsset(): RagdollAsset {
  const ranks = new Map(BONES.map(([name], rank) => [name, rank]))
  const parted = BONES.filter(([, , , part]) => part)
  const parts = parted.map(([name, parent, , part]): RagdollPart => {
    const [role, side, way, radius, mass] = part!
    const { turn, twist, plane, dir } = WAYS[way]
    const child = BONES.find(([, p]) => p === name)
    const length = LENGTH[name] ?? Math.hypot(...child![2])
    const half = Math.max(0, length / 2 - radius)
    return {
      bone: ranks.get(name)!,
      parent: parent ? parted.findIndex(([n]) => n === parent) : -1,
      role,
      side,
      center: dir.map((v) => (v * length) / 2) as [number, number, number],
      rotation: turn as unknown as [number, number, number, number],
      radius,
      halfHeight: half,
      mass,
      joint: {
        position: [0, 0, 0],
        twistAxis: twist as unknown as [number, number, number],
        planeAxis: plane as unknown as [number, number, number],
        normalHalfCone: HALF_PI / 2,
        planeHalfCone: HALF_PI / 2,
        twistMin: -0.4,
        twistMax: 0.4,
      },
    }
  })
  return { parts }
}

/** The page side of a world of ragdolls and joints, as a session keeps them, with no module: a
 *  frame reconciles what changed — the bodies, the ragdolls, then the joints, the session's order —
 *  and writes the commands a worker takes (`writer`). What fails is thrown, or told to `failed`. */
export function ragdollPage(
  budget: { ragdolls?: number; bodies?: number } = {},
  failed: (error: unknown) => void = (error) => {
    throw error
  },
) {
  const scene = new Group()
  let dirty = true
  scene._link = physicsLink(null, {
    pose() {},
    posed() {},
    structure: () => void (dirty = true),
    content() {},
    collision: () => void (dirty = true),
  })
  const writer = new CommandWriter()
  const full = { ...DEFAULT_PHYSICS_BUDGET, bodies: 256, ...budget }
  const state = createPhysicsPoses(full.bodies, scene).state
  const bodies = createPhysicsBodies(writer, full, {} as PhysicsHost, scene, state, {
    fixedStep: PHYSICS_STEP,
  })
  const joints = createPhysicsJoints(writer, bodies, () => {})
  const ragdolls = createSessionRagdolls({
    writer,
    bodies,
    root: scene,
    budget: full,
    invalidate() {},
    failed,
  })
  const view = { eye: [0, 1.5, 6], reach: 1000 }
  /** The joints held, as `world.physics.add` holds them. */
  const wanted = new Set<Joint>()
  return {
    scene,
    bodies,
    writer,
    ragdolls,
    wanted,
    budget: full,
    view,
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
    /** A frame's page side: the scene reconciled when it changed, the frame's ragdolls. */
    frame(seconds = PHYSICS_STEP) {
      if (dirty) {
        bodies.reconcile(new Set(), failed)
        ragdolls.reconcile()
        joints.reconcile(wanted)
        dirty = false
      }
      ragdolls.frame(1, false, 1, seconds, view.eye, view.reach)
    },
    /** The scene changed: reconciled at the next frame. */
    touch: () => void (dirty = true),
    /** A tick of the ragdoll made under `id`, as the worker hands it: `status`, and each part's
     *  body where `ragdoll`'s part stands, moved by `by` (world, metres). */
    tick(id: number, ragdoll: Ragdoll, status: number, by: readonly number[] = [0, 0, 0]) {
      const count = ragdoll.parts.length
      const words = new Uint32Array(RAGDOLL_STATE_WORDS + count * PART_POSE_WORDS)
      const floats = new Float32Array(words.buffer)
      words.set([id, count, status])
      ragdoll.parts.forEach(({ position, quaternion }, k) => {
        const o = RAGDOLL_STATE_WORDS + k * PART_POSE_WORDS
        for (let i = 0; i < 3; i++) floats[o + i] = position.elements[i] + by[i]
        floats.set(quaternion.elements, o + 3)
      })
      ragdolls.receive({ words, befores: null }, 1)
    },
  }
}

/** A world of ground and ragdolls, as a session keeps them, stepped on the committed module in
 *  place of the worker: a frame, then one fixed step, then its tick. */
export async function ragdollWorld(budget: { ragdolls?: number; bodies?: number } = {}) {
  const page = ragdollPage(budget)
  const { scene, writer, ragdolls } = page
  const jolt = await startModule(page.budget)
  const ground = new Mesh(box(40, 1, 40), new Material('meshStandard'))
  ground.position.y = -0.5
  ground.physics = 'static'
  scene.add(ground)
  writer.gravity([0, -9.81, 0])
  return {
    ...page,
    jolt,
    /** One fixed step of the module, the frame's commands first. */
    step: () => jolt.step(writer.length ? writer.take() : null, PHYSICS_STEP),
    /** The step's tick, as the worker hands it. */
    receive: () => ragdolls.receive({ words: jolt.ragdolls().slice(), befores: null }, 1),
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
      ragdolls.receive({ words: jolt.ragdolls().slice(), befores: null }, 0)
      this.frame(0)
    },
    clear: () => ragdolls.clear(),
    /** The ragdolls made, with their parts' engine ids (`SessionRagdolls.made`). */
    made: () => ragdolls.made(),
  }
}

/** The local place and turn of `node`, as numbers. */
export const localOf = (node: Object3D) => [...node.position.elements, ...node.quaternion.elements]

/** The distance between two points. */
export const gap = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
