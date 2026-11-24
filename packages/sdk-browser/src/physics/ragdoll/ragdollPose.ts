/**
 * A made ragdoll's pose, each frame, through the one path every node of a model is posed by: the
 * animation read from its bones' nodes — what a clip or the page wrote there, never what the
 * ragdoll drew itself —, its parts' targets in the world, and the drawn pose: each part's bone
 * between the animation and its body by the part's weight, in its parent's frame, its children
 * following as the animation poses them. The bones are its skeleton's
 * nodes (`RagdollSkeleton.node`) — a compiled model's placement's own, or the joints of skinned
 * meshes —, written quietly and told to the world in one batch (`SceneLink.posed`), which poses
 * them as it does a clip's (`writeModelNode`): the GPU skinning reads its bones as it reads an
 * animation, another placement of the same model left as it stands. No call allocates.
 */
import { decomposeMatrix4 } from '../../../../math/src/matrix/matrix4Trs.ts'
import { sameRange } from '../../../../math/src/matrix/matrixElements.ts'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { drawOver, type HeldUnder } from '../../../../sdk-core/src/world/animation/engine.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { resolveCameraWorld } from '../../camera/world.ts'
import { poseQuietly } from '../nodePose.ts'
import {
  blendFrames,
  compose,
  copyPose,
  createFrames,
  localOf,
  samePose,
  type Frame,
} from './ragdollFrames.ts'
import { layLimbs, limbsOf, limbsOver } from './ragdollLimbs.ts'
import { bitAt } from './ragdollParts.ts'
import type { RagdollRig } from './ragdollRig.ts'

/** Whether the numbers of `a` are exactly `b`'s: a frame's position, or its quaternion. */
const sameNumbers = (a: ArrayLike<number>, b: ArrayLike<number>) => sameRange(a, b, a.length)

/** Whether `frame`'s scale is exactly `s`'s numbers; then copies them. Each number `===`, as
 *  `sameRange` compares (`!==`), read on two views of doubles: what every bone's read does at each
 *  frame, never through the compare every caller in the engine shares. */
function takeScale(frame: Frame, s: Float64Array) {
  const same = frame.s[0] === s[0] && frame.s[1] === s[1] && frame.s[2] === s[2]
  if (!same) for (let k = 0; k < 3; k++) frame.s[k] = s[k]
  return same
}

/** What `heldBy` tells a bone holds of the ragdoll's drawing: its place, its turn, a bit each. */
const PLACE = 1,
  TURN = 2

/** What `node`, a part's bone, still holds of `drawn`, the frame the ragdoll last drew there: its
 *  place (`PLACE`), its turn (`TURN`), each on its own (`holdsDrawn`). Each number `===`, as
 *  `holdsDrawn` compares (`sameRange`'s `!==`), read on the views of doubles alone: every bone's
 *  read at each frame (`readBone`). */
function heldBy(drawn: Frame, node: Object3D) {
  const p = node.position.elements,
    q = node.quaternion.elements,
    { p: place, q: turn } = drawn
  const placed = place[0] === p[0] && place[1] === p[1] && place[2] === p[2],
    turned = turn[0] === q[0] && turn[1] === q[1] && turn[2] === q[2] && turn[3] === q[3]
  return (placed ? PLACE : 0) | (turned ? TURN : 0)
}

/** What a pose keeps: its rig and root; the animation's locals and worlds and the drawn worlds —
 *  each walk's own, those of the pose a recovery blends too (`blendTargets`) —, by bone of the rig;
 *  what each part's bone was last left holding and its recovery snapshot, by part; the world of the
 *  bones' top parent (the root, or a node under it), the count of its recalculations it was read at
 *  (`readTop`; none yet), a scratch frame and the one its matrix is taken apart into; the parts'
 *  bodies at the frame's time (`sim`), their targets, and the bones a draw wrote, told to the world
 *  at its end; its limbs, as a get-up's blend carries them (`ragdollLimbs.ts`). */
function createPoseState(rig: RagdollRig, root: Object3D) {
  const bones = rig.nodes.length,
    parts = rig.partAt.length
  const own = createFrames(3)
  const sim = { position: new Float64Array(parts * 3), quaternion: new Float64Array(parts * 4) }
  return {
    ...{ rig, root, top: rig.top, limbs: limbsOf(rig) },
    anim: createFrames(bones),
    animWorld: createFrames(bones),
    drawWorld: createFrames(bones),
    written: createFrames(parts),
    snapshot: createFrames(parts),
    wrote: new Uint8Array(parts),
    world: own.at[0],
    topVersion: -1,
    local: own.at[1],
    now: own.at[2],
    sim,
    simAt: Array.from({ length: parts }, (_, k) => ({
      p: sim.position.subarray(k * 3, k * 3 + 3),
      q: sim.quaternion.subarray(k * 4, k * 4 + 4),
    })),
    targets: new Float32Array(parts * PART_POSE_WORDS),
    posed: [] as Object3D[],
  }
}
type PoseState = ReturnType<typeof createPoseState>

/** Tells the world the `count` bones a draw wrote, the list written in place cut to them: emptied by
 *  `length = 0`, it gave its store back and the next draw made one, at each frame. */
function tell(st: PoseState, count: number) {
  const { posed } = st
  if (posed.length !== count) posed.length = count
  if (count) st.root._link?.posed(posed)
}

/** Whether part `k`'s bone still holds the position (`p`) or the turn (`q`) the ragdoll last drew
 *  there: each on its own — a clip of turns alone writes over the turn and leaves the place. */
function holdsDrawn({ rig, wrote, written }: PoseState, k: number, field: 'p' | 'q') {
  const { position, quaternion } = rig.nodes[rig.partAt[k]]
  return (
    wrote[k] === 1 &&
    sameNumbers(written.at[k][field], (field === 'p' ? position : quaternion).elements)
  )
}

/** Reads bone `c`'s node into the animation; whether it moved. What a part's bone still holds of
 *  what the ragdoll left there — its place, its turn — is not the animation's: the animation's
 *  last stands, of each. One the ragdoll drew that holds the animation's last again — a clip wrote
 *  it over the drawing before the ragdoll's frame, whole or its turn alone — moved too: the drawing
 *  is put back, the ragdoll's blend running after the animation every frame. */
function readBone(st: PoseState, c: number) {
  const { rig, anim, wrote, written } = st,
    node = rig.nodes[c],
    k = rig.partOf[c],
    last = anim.at[c]
  const kept = takeScale(last, node.scale.elements),
    drawn = k >= 0 && wrote[k] === 1
  const held = drawn ? heldBy(written.at[k], node) : 0
  if (held === (PLACE | TURN)) return !kept
  const p = held & PLACE ? last.p : node.position.elements,
    q = held & TURN ? last.q : node.quaternion.elements
  if (samePose(last, p, q)) return !kept || drawn
  copyPose(last, p, q)
  return true
}

/** Reads the world of the bones' top parent into `world`; whether it moved since the last read.
 *  Its matrix is taken apart only when the tree recalculated it since (`_worldVersion`, the count
 *  it bumps at each recalculation, `world/transform/update.ts`): the same matrix takes apart into
 *  the same numbers, which moved nothing — the count a skin palette holds a bone by. */
function readTop(st: PoseState) {
  const top = resolveCameraWorld(st.top),
    version = top._worldVersion
  if (version === st.topVersion) return false
  st.topVersion = version
  const { world, now } = st
  decomposeMatrix4(top.matrixWorld.elements, now.p, now.q, now.s)
  const moved = !samePose(world, now.p, now.q)
  if (moved) copyPose(world, now.p, now.q)
  return !takeScale(world, now.s) || moved
}

/** Reads the animation and the world of the bones' top parent; whether either moved since the last
 *  read. */
function readPose(st: PoseState) {
  const { rig, anim, animWorld, world } = st,
    { nodes, parentAt } = rig
  let moved = readTop(st)
  for (let c = 0; c < nodes.length; c++) moved = readBone(st, c) || moved
  if (moved)
    for (let c = 0; c < nodes.length; c++)
      compose(animWorld.at[c], parentAt[c] < 0 ? world : animWorld.at[parentAt[c]], anim.at[c])
  return moved
}

/** Each part's frame of `frames` (by bone) in the world into `targets` (`PART_POSE_WORDS` a part,
 *  unscaled); whether any changed. */
function targetFrom({ rig, targets }: PoseState, frames: Frame[]) {
  let changed = false
  for (let k = 0; k < rig.partAt.length; k++) {
    const { p, q } = frames[rig.partAt[k]],
      o = k * PART_POSE_WORDS
    for (let i = 0; i < PART_POSE_WORDS; i++) {
      const value = Math.fround(i < 3 ? p[i] : q[i - 3])
      changed ||= targets[o + i] !== value
      targets[o + i] = value
    }
  }
  return changed
}

/** Each part's frame in the world into `targets`, of the pose a recovery draws the fraction
 *  `weight` of the way from the animation to its snapshot — each part's bone blended in its
 *  parent's frame, its children following (`drawPose`) —, each limb kept over its floors down to
 *  its first part torn off (`torn`, a bit a part by its rank), the blend at `weight` of the
 *  heights where it lay and where the animation holds it, no ground read (`limbsOver`); whether
 *  any changed. A get-up set on its ground sets its bodies on it (`RAGDOLL_GROUNDED`): from where
 *  they lay into its clip, never carried there at once. */
function blendTargets(st: PoseState, weight: number, torn: number) {
  const { rig, anim, drawWorld, world } = st,
    { parentAt, partOf, nodes } = rig
  for (let c = 0; c < nodes.length; c++) {
    const parent = parentAt[c] < 0 ? world : drawWorld.at[parentAt[c]],
      k = partOf[c]
    const source = k >= 0 ? blendBone(st, c, k, parent, weight, true) : anim.at[c]
    compose(drawWorld.at[c], parent, source)
  }
  limbsOver(st.limbs, rig, drawWorld.at, st.animWorld.at, world, weight, torn)
  return targetFrom(st, drawWorld.at)
}

/** Bone `c`'s local pose drawn the fraction `weight` of the way from the animation to part `k`'s
 *  body, or to its snapshot (`fromSnapshot`), in `parent`'s frame. */
function blendBone(
  st: PoseState,
  c: number,
  k: number,
  parent: Frame,
  weight: number,
  fromSnapshot: boolean,
) {
  const { anim, local } = st
  if (fromSnapshot) blendFrames(local, anim.at[c], st.snapshot.at[k], weight)
  else {
    localOf(local, parent, st.simAt[k].p, st.simAt[k].q)
    if (weight < 1) blendFrames(local, anim.at[c], local, weight)
  }
  // Its scale the animation's, its three numbers copied one by one: a typed array's `set` is a
  // built-in's call for each bone drawn at each frame.
  for (let i = 0; i < 3; i++) local.s[i] = anim.at[c].s[i]
  return local
}

/** Draws each part's bone the fraction `weights[k]` of the way from the animation to its body
 *  (`sim`), or to its snapshot (`fromSnapshot`, a recovery) but for the parts of `bodies` (a bit a
 *  part by its rank: those torn off, drawn from their bodies in every mode), its children
 *  following. */
function drawPose(st: PoseState, weights: Float32Array, fromSnapshot: boolean, bodies: number) {
  const { rig, anim, drawWorld, written, wrote, posed, world } = st,
    { parentAt, partOf, nodes } = rig
  let n = 0
  for (let c = 0; c < nodes.length; c++) {
    const parent = parentAt[c] < 0 ? world : drawWorld.at[parentAt[c]],
      k = partOf[c]
    const snapped = fromSnapshot && !bitAt(bodies, k)
    const source =
      k >= 0 && weights[k] > 0 ? blendBone(st, c, k, parent, weights[k], snapped) : anim.at[c]
    if (k >= 0) {
      const node = nodes[c]
      if (!samePose(source, node.position.elements, node.quaternion.elements)) {
        poseQuietly(node, source.p, source.q)
        posed[n++] = node
      }
      copyPose(written.at[k], source.p, source.q)
      wrote[k] = 1
    }
    compose(drawWorld.at[c], parent, source)
  }
  tell(st, n)
}

/** What every part's bone still holds of the ragdoll's own pose — its place, its turn — goes
 *  back to the animation. */
function restorePose(st: PoseState) {
  const { rig, anim, wrote, posed } = st
  let n = 0
  for (let k = 0; k < rig.partAt.length; k++) {
    const c = rig.partAt[k],
      { position, quaternion } = rig.nodes[c]
    const p = holdsDrawn(st, k, 'p') ? anim.at[c].p : position.elements,
      q = holdsDrawn(st, k, 'q') ? anim.at[c].q : quaternion.elements
    if (sameNumbers(p, position.elements) && sameNumbers(q, quaternion.elements)) continue
    poseQuietly(rig.nodes[c], p, q)
    posed[n++] = rig.nodes[c]
  }
  wrote.fill(0)
  tell(st, n)
}

/** What the animation holds of each part's bone — its place, its turn — while that holds the
 *  ragdoll's drawing: an action that binds it then takes that as its rest (`drawOver`). */
function heldUnder(st: PoseState) {
  return Array.from(st.rig.partAt, (c, k): HeldUnder => {
    const { p, q } = st.anim.at[c]
    return (field) =>
      field === 'position'
        ? holdsDrawn(st, k, 'p')
          ? p
          : null
        : field === 'quaternion' && holdsDrawn(st, k, 'q')
          ? q
          : null
  })
}

/** The pose of `rig` on `root` (`RagdollRig`): read, targeted and drawn each frame. */
export function createRagdollPose(rig: RagdollRig, root: Object3D) {
  const st = createPoseState(rig, root)
  const { partAt } = rig,
    { animWorld, simAt, snapshot, written } = st,
    held = heldUnder(st)
  return {
    /** The parts' frames in the world the simulation gives at the frame's time. */
    sim: st.sim,
    /** The parts' targets in the world, as `target` or `blendTargets` left them. */
    targets: st.targets,
    read: () => readPose(st),
    /** Its targets on the animation (`targetFrom`); whether any changed. */
    target: () => targetFrom(st, animWorld.at),
    /** Its targets on the pose its recovery draws at `weight` of its snapshot, its parts `torn` off
     *  as they lie (`blendTargets`); whether any changed. */
    blendTargets: (weight: number, torn: number) => blendTargets(st, weight, torn),
    /** Draws its bones by `weights`, from the snapshot (`fromSnapshot`) but for the parts of
     *  `bodies`, drawn from their bodies (`drawPose`). */
    draw: (weights: Float32Array, fromSnapshot: boolean, bodies = 0) =>
      drawPose(st, weights, fromSnapshot, bodies),
    restore: () => restorePose(st),
    /** Its bones drawn over their animation from now on (`on`), or no longer: an action binding
     *  one while it holds the drawing blends over the animation's value, never the drawing
     *  (`drawOver`). */
    drawsOver(on: boolean) {
      for (let k = 0; k < partAt.length; k++) drawOver(rig.nodes[partAt[k]], on ? held[k] : null)
    },
    /** Keeps each part's bone as the ragdoll last drew it, whatever a clip wrote over it since:
     *  what a recovery blends back from, the pose shown; and its limbs where that draw left them, in
     *  the frame it drew them under, its parts `torn` off where their bodies went (`layLimbs`), a
     *  get-up's draw from its bodies just before. */
    snap(torn: number) {
      for (let k = 0; k < partAt.length; k++)
        copyPose(snapshot.at[k], written.at[k].p, written.at[k].q)
      layLimbs(st.limbs, st.drawWorld.at, animWorld.at, st.world, torn)
    },
    /** Part `k`'s frame in the world: its body's at the frame's time when `simulated`, else the
     *  animation's. */
    part: (k: number, simulated: boolean) => (simulated ? simAt[k] : animWorld.at[partAt[k]]),
    /** Each part's body put on its frame of `frames` (`PART_POSE_WORDS` a part): where a ragdoll
     *  the simulation takes starts. */
    startAt(frames: Float32Array) {
      for (let k = 0; k < partAt.length; k++) {
        simAt[k].p.set(frames.subarray(k * PART_POSE_WORDS, k * PART_POSE_WORDS + 3))
        simAt[k].q.set(frames.subarray(k * PART_POSE_WORDS + 3, (k + 1) * PART_POSE_WORDS))
      }
    },
  }
}

/** A made ragdoll's pose (`createRagdollPose`). */
export type RagdollPose = ReturnType<typeof createRagdollPose>
