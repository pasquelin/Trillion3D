/**
 * A ragdoll drawn as guides (`helper.ragdoll`), as Unreal's Physics Asset editor shows one: each
 * part's capsule, and the cone its joint's swing keeps its twist axis in, on its parent, from the
 * same frames the physics is made from (`ragdollRig.ts`). It follows the ragdoll's bodies, or the
 * model's bones, at each `update()`.
 */
import { TAU } from '../../../../math/src/constants.ts'
import { length2 } from '../../../../math/src/vector/vector.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_PART_AT,
  RAGDOLL_PART_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { ColorInput } from '../../../../sdk-core/src/world/math/color.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { circle, lines } from '../../api/helperLines.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import { rigOf } from './ragdollMake.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The colours of a ragdoll's guides. */
export interface RagdollHelperColours {
  /** The capsules. @defaultValue 0xff8800 */
  capsule?: ColorInput
  /** The joints' cones. @defaultValue 0x00ccff */
  joint?: ColorInput
}

/** Sides of a drawn circle, and a cone's length in multiples of its part's radius. */
const SIDES = 24,
  CONE_RADII = 2

/** A capsule's outline about its own y: its two rims, four sides and its caps' arcs. */
function capsuleLines(radius: number, half: number) {
  const out: number[] = []
  for (const y of [-half, half]) {
    const rim = circle(radius, SIDES, 'xz')
    for (let i = 1; i < rim.length; i += 3) rim[i] = y
    out.push(...rim)
  }
  for (const [x, z] of [
    [radius, 0],
    [-radius, 0],
    [0, radius],
    [0, -radius],
  ])
    out.push(x, -half, z, x, half, z)
  // Each cap's two half circles, across x and across z.
  const arc = (side: number, k: number) => {
    const a = (k / SIDES) * TAU
    return [Math.cos(a) * radius, side * (half + Math.sin(a) * radius)]
  }
  for (const side of [1, -1])
    for (let i = 0; i < SIDES / 2; i++) {
      const [[u0, y0], [u1, y1]] = [arc(side, i), arc(side, i + 1)]
      out.push(u0, y0, 0, u1, y1, 0, 0, y0, u0, 0, y1, u1)
    }
  return out
}

/** The cone a joint keeps its twist axis in: apex at `at`, along `twist`, `normal` and `plane`
 *  the swing's half angles about the plane's normal and the plane axis, `length` long. */
function coneLines(f: Float32Array, o: number, length: number) {
  const at = f.subarray(o, o + 3),
    twist = new Vector3(f[o + 3], f[o + 4], f[o + 5]),
    plane = new Vector3(f[o + 6], f[o + 7], f[o + 8]),
    normal = new Vector3().crossVectors(twist, plane)
  const [normalHalf, planeHalf] = [f[o + 18], f[o + 19]]
  const rim = Array.from({ length: SIDES + 1 }, (_, i) => {
    const phi = (i / SIDES) * TAU,
      c = Math.cos(phi),
      s = Math.sin(phi)
    // The swing's ellipse: toward the plane axis by the normal half cone, toward the normal by the
    // plane half cone.
    const tilt = 1 / length2(c / Math.max(normalHalf, 1e-3), s / Math.max(planeHalf, 1e-3))
    return twist
      .clone()
      .multiplyScalar(Math.cos(tilt))
      .addScaledVector(plane, Math.sin(tilt) * c)
      .addScaledVector(normal, Math.sin(tilt) * s)
      .multiplyScalar(length)
      .add(new Vector3(at[0], at[1], at[2]))
  })
  const out: number[] = []
  rim.forEach((point, i) => {
    if (i < SIDES) out.push(...point.toArray(), ...rim[i + 1].toArray())
    if (i % (SIDES / 4) === 0) out.push(at[0], at[1], at[2], ...point.toArray())
  })
  return out
}

/** Each part's frame now, in the world: its body's, or its bone's without its scale. */
function framesOf(target: LoadedModel | Ragdoll, asset: RagdollAsset) {
  if ('parts' in target)
    return target.parts.map(({ position, quaternion }) => ({ position, quaternion }))
  // Each bone's world, resolved through the pose contract (`worldPoseOf`), copied out of its
  // scratch.
  return asset.parts.map(({ bone }) => {
    const node = target.bone(bone),
      pose = node && worldPoseOf(node)
    return {
      position: new Vector3().fromArray(pose?.position ?? [0, 0, 0]),
      quaternion: new Quaternion().fromArray(pose?.quaternion ?? [0, 0, 0, 1]),
    }
  })
}

/**
 * Fills `group` with the guides of `target` — a ragdoll, or a model's own (`skeleton.ragdoll`) —
 * and makes its `update()` place them where each part stands now.
 */
export function fillRagdollHelper(
  group: Group & { update(): void },
  target: LoadedModel | Ragdoll,
  colours: RagdollHelperColours = {},
) {
  const model = 'parts' in target ? target.model : target
  const asset = 'parts' in target ? target.asset : model.skeleton.ragdoll
  if (!asset) return
  const { scale, rig } = rigOf({ model, asset })
  const parts = asset.parts.length
  const words = rig.words(
    new Array<number>(parts).fill(0),
    new Float32Array(parts * PART_POSE_WORDS),
  )
  const f = new Float32Array(words.buffer)
  const marks: Object3D[] = asset.parts.map((part) => {
    const mark = new Group()
    const capsule = lines(
      capsuleLines(part.radius * scale, part.halfHeight * scale),
      colours.capsule ?? 0xff8800,
    )
    capsule.position.set(...(part.center.map((v) => v * scale) as [number, number, number]))
    capsule.quaternion.set(...part.rotation)
    mark.add(capsule)
    return mark
  })
  asset.parts.forEach((part, k) => {
    if (part.parent < 0) return
    const o = k * RAGDOLL_PART_WORDS + RAGDOLL_PART_AT.jointOnParent
    const cone = lines(coneLines(f, o, CONE_RADII * part.radius * scale), colours.joint ?? 0x00ccff)
    marks[part.parent].add(cone)
  })
  group.add(...marks)
  group.update = () => {
    framesOf(target, asset).forEach(({ position, quaternion }, k) => {
      marks[k].position.copy(position)
      marks[k].quaternion.copy(quaternion)
    })
  }
  group.update()
}
