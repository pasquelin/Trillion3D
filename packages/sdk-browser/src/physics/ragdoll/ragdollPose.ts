/**
 * A made ragdoll's pose, each frame, through the one path every node of a model is posed by: the
 * animation read from its bones' nodes — what a clip or the page wrote there, never what the
 * ragdoll drew itself —, its parts' targets in the world, and the drawn pose: each part's bone
 * between the animation and its body by the part's weight, in its parent's frame, its children
 * following as the animation poses them (Unreal's physics blend). The bones are its placement's
 * own nodes (`LoadedModel.bone`), written quietly and told to the world in one batch
 * (`SceneLink.posed`), which poses that placement with them as it does a clip's
 * (`writeModelNode`): the GPU skinning reads its bones as it reads an animation, another placement
 * of the same model left as it stands. No call allocates.
 */
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { drawOver, type HeldUnder } from '../../../../sdk-core/src/world/animation/blend.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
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
import type { RagdollRig } from './ragdollRig.ts'

/** Whether `frame`'s scale is exactly `s`'s numbers; then copies them. */
function takeScale(frame: Frame, s: ArrayLike<number>) {
  const same = frame.s[0] === s[0] && frame.s[1] === s[1] && frame.s[2] === s[2]
  if (!same) for (let k = 0; k < 3; k++) frame.s[k] = s[k]
  return same
}

/** What a pose keeps: its rig and model; the animation's locals and worlds and the drawn worlds,
 *  by bone of the rig; what each part's bone was last left holding and its recovery snapshot, by
 *  part; the world of the bones' top parent (the model, or its file's root node under it) and a
 *  scratch frame; the parts' bodies at the frame's time (`sim`), their targets, and the bones a
 *  draw wrote, told to the world at its end. */
function createPoseState(rig: RagdollRig, model: LoadedModel) {
  const bones = rig.chain.length,
    parts = rig.partAt.length
  const own = createFrames(2)
  const sim = { position: new Float64Array(parts * 3), quaternion: new Float64Array(parts * 4) }
  return {
    ...{ rig, model, top: rig.nodes[0].parent ?? model },
    anim: createFrames(bones),
    animWorld: createFrames(bones),
    drawWorld: createFrames(bones),
    written: createFrames(parts),
    snapshot: createFrames(parts),
    wrote: new Uint8Array(parts),
    world: own.at[0],
    local: own.at[1],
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

/** Tells the world the bones a draw wrote. */
function tell(st: PoseState) {
  if (st.posed.length) st.model._link?.posed(st.posed)
  st.posed.length = 0
}

/** Reads bone `c`'s node into the animation; whether it moved. A part's bone still holding what
 *  the ragdoll left there is not the animation's: the animation's last stands. One the ragdoll
 *  drew that holds the animation's last again — a clip wrote it over the drawing before the
 *  ragdoll's frame — moved too: the drawing is put back, as Unreal's physics blend runs after the
 *  animation every frame. */
function readBone({ rig, anim, wrote, written }: PoseState, c: number) {
  const node = rig.nodes[c],
    p = node.position.elements,
    q = node.quaternion.elements,
    k = rig.partOf[c]
  const kept = takeScale(anim.at[c], node.scale.elements),
    drawn = k >= 0 && wrote[k] === 1
  if (drawn && samePose(written.at[k], p, q)) return !kept
  if (samePose(anim.at[c], p, q)) return !kept || drawn
  copyPose(anim.at[c], p, q)
  return true
}

/** Reads the animation and the world of the bones' top parent; whether either moved since the last
 *  read. */
function readPose(st: PoseState) {
  const { rig, anim, animWorld, world } = st,
    { chain, parentAt } = rig
  const now = worldPoseOf(st.top)
  let moved = !samePose(world, now.position, now.quaternion)
  if (moved) copyPose(world, now.position, now.quaternion)
  moved = !takeScale(world, now.scale.elements) || moved
  for (let c = 0; c < chain.length; c++) moved = readBone(st, c) || moved
  if (moved)
    for (let c = 0; c < chain.length; c++)
      compose(animWorld.at[c], parentAt[c] < 0 ? world : animWorld.at[parentAt[c]], anim.at[c])
  return moved
}

/** Each part's animated frame in the world into `targets` (`PART_POSE_WORDS` a part, unscaled);
 *  whether any changed. */
function targetPose({ rig, animWorld, targets }: PoseState) {
  let changed = false
  for (let k = 0; k < rig.partAt.length; k++) {
    const { p, q } = animWorld.at[rig.partAt[k]],
      o = k * PART_POSE_WORDS
    for (let i = 0; i < 7; i++) {
      const value = Math.fround(i < 3 ? p[i] : q[i - 3])
      changed ||= targets[o + i] !== value
      targets[o + i] = value
    }
  }
  return changed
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
  local.s.set(anim.at[c].s)
  return local
}

/** Draws each part's bone the fraction `weights[k]` of the way from the animation to its body
 *  (`sim`), or to its snapshot (`fromSnapshot`, a recovery), its children following. */
function drawPose(st: PoseState, weights: Float32Array, fromSnapshot: boolean) {
  const { rig, anim, drawWorld, written, wrote, posed, world } = st,
    { chain, parentAt, partOf, nodes } = rig
  for (let c = 0; c < chain.length; c++) {
    const parent = parentAt[c] < 0 ? world : drawWorld.at[parentAt[c]],
      k = partOf[c]
    const source =
      k >= 0 && weights[k] > 0 ? blendBone(st, c, k, parent, weights[k], fromSnapshot) : anim.at[c]
    if (k >= 0) {
      const node = nodes[c]
      if (!samePose(source, node.position.elements, node.quaternion.elements)) {
        poseQuietly(node, source.p, source.q)
        posed.push(node)
      }
      copyPose(written.at[k], source.p, source.q)
      wrote[k] = 1
    }
    compose(drawWorld.at[c], parent, source)
  }
  tell(st)
}

/** Whether part `k`'s bone still holds what the ragdoll last drew there. */
function holdsDrawing({ rig, wrote, written }: PoseState, k: number) {
  const { position, quaternion } = rig.nodes[rig.partAt[k]]
  return wrote[k] === 1 && samePose(written.at[k], position.elements, quaternion.elements)
}

/** Every part's bone the ragdoll left holding its own pose goes back to the animation. */
function restorePose(st: PoseState) {
  const { rig, anim, wrote, posed } = st
  for (let k = 0; k < rig.partAt.length; k++) {
    const c = rig.partAt[k],
      { position, quaternion } = rig.nodes[c]
    if (!holdsDrawing(st, k)) continue
    if (samePose(anim.at[c], position.elements, quaternion.elements)) continue
    poseQuietly(rig.nodes[c], anim.at[c].p, anim.at[c].q)
    posed.push(rig.nodes[c])
  }
  wrote.fill(0)
  tell(st)
}

/** What the animation holds of each part's bone while it holds the ragdoll's drawing: an action
 *  that binds it then takes that as its rest (`drawOver`). */
function heldUnder(st: PoseState) {
  return Array.from(st.rig.partAt, (c, k): HeldUnder => {
    const { p, q } = st.anim.at[c]
    return (field) =>
      !holdsDrawing(st, k) ? null : field === 'position' ? p : field === 'quaternion' ? q : null
  })
}

/** The pose of `rig` on `model` (`RagdollRig`): read, targeted and drawn each frame. */
export function createRagdollPose(rig: RagdollRig, model: LoadedModel) {
  const st = createPoseState(rig, model)
  const { partAt } = rig,
    { animWorld, simAt, snapshot, written } = st,
    held = heldUnder(st)
  return {
    /** The parts' frames in the world the simulation gives at the frame's time. */
    sim: st.sim,
    /** The parts' animated frames in the world, as `target` left them. */
    targets: st.targets,
    read: () => readPose(st),
    target: () => targetPose(st),
    draw: (weights: Float32Array, fromSnapshot: boolean) => drawPose(st, weights, fromSnapshot),
    restore: () => restorePose(st),
    /** Its bones drawn over their animation from now on (`on`), or no longer: an action binding
     *  one while it holds the drawing blends over the animation's value, never the drawing
     *  (`drawOver`). */
    drawsOver(on: boolean) {
      for (let k = 0; k < partAt.length; k++) drawOver(rig.nodes[partAt[k]], on ? held[k] : null)
    },
    /** Keeps each part's bone as the ragdoll last drew it, whatever a clip wrote over it since:
     *  what a recovery blends back from, the pose shown (Unreal's `SnapshotPose`). */
    snap() {
      for (let k = 0; k < partAt.length; k++)
        copyPose(snapshot.at[k], written.at[k].p, written.at[k].q)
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
