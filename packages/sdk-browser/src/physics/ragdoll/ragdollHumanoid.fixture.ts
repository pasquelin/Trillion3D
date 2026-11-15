/**
 * The test humanoid: its bones standing in a T pose, its compiled model as its loader builds it
 * (`modelOf`) and its ragdoll asset fitted to it, and assets cut from one — a part taken out, an arm
 * alone. What the page of `ragdoll.fixture.ts` places. Metres, kilograms, radians.
 */
import '../../wasm/sdkWasm.fixture.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'
import type {
  RagdollAsset,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { capsulePart, modelOf, treeOf, type Limits } from './ragdollModel.fixture.ts'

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
