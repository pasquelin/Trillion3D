/**
 * `skinned-figure`: an original figure of 1.82 m on a skeleton of bones (`pelvis`,
 * `spine_01`…`spine_03`, `upperarm_l`, `calf_r`, `ball_l`…), facing +Z, its left +X, standing on a
 * 4 m floor of its own file. Every bone stands unturned at rest, so its inverse bind matrix is the
 * move back from where it stands; each segment of the body is a tube of rings weighted whole to its
 * bone. The floor is drawn as it stands: static ground. The body is drawn through its skin: its
 * collision is the ragdoll the compile fits to it, never its skin at rest.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  crossVector3,
  length3,
  normalizeVector3,
} from '../../../packages/math/src/vector/vector.ts'
import { TAU } from '../../../packages/math/src/constants.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { bufferPacker } from './gltf.ts'
import { translationList } from '../../../packages/math/src/matrix/matrix4.fixture.ts'

type Vec3 = [number, number, number]
/** A bone: its name, its parent's (none for the root), its place from its parent at rest. */
type Bone = [string, string | null, Vec3]

/** The middle bones, then the left ones, mirrored to the right across x = 0. */
const MIDDLE: Bone[] = [
  ['root', null, [0, 0, 0]],
  ['pelvis', 'root', [0, 0.95, 0]],
  ['spine_01', 'pelvis', [0, 0.1, 0]],
  ['spine_02', 'spine_01', [0, 0.14, 0]],
  ['spine_03', 'spine_02', [0, 0.14, 0]],
  ['neck_01', 'spine_03', [0, 0.17, 0]],
  ['head', 'neck_01', [0, 0.1, 0]],
]
const LEFT: Bone[] = [
  ['clavicle_l', 'spine_03', [0.03, 0.13, 0]],
  ['upperarm_l', 'clavicle_l', [0.16, -0.01, 0]],
  ['lowerarm_l', 'upperarm_l', [0.05, -0.28, 0]],
  ['hand_l', 'lowerarm_l', [0.025, -0.25, 0]],
  ['thigh_l', 'pelvis', [0.095, -0.05, 0]],
  ['calf_l', 'thigh_l', [0.005, -0.42, 0]],
  ['foot_l', 'calf_l', [0, -0.4, 0]],
  ['ball_l', 'foot_l', [0, -0.055, 0.13]],
]
/** A tube of the body: the bone it weighs on, its two ends in the model and its radius; a left
 *  one has its mirrored twin. */
type Tube = [string, Vec3, Vec3, number]
const TUBES: Tube[] = [
  ['pelvis', [0, 0.88, 0], [0, 1.05, 0], 0.15],
  ['spine_01', [0, 1.05, 0], [0, 1.19, 0], 0.14],
  ['spine_02', [0, 1.19, 0], [0, 1.33, 0], 0.15],
  ['spine_03', [0, 1.33, 0], [0, 1.48, 0], 0.16],
  ['neck_01', [0, 1.48, 0], [0, 1.6, 0], 0.05],
  ['head', [0, 1.6, 0.01], [0, 1.82, 0.01], 0.09],
  ['clavicle_l', [0.04, 1.46, 0], [0.18, 1.45, 0], 0.05],
  ['upperarm_l', [0.19, 1.45, 0], [0.24, 1.17, 0], 0.05],
  ['lowerarm_l', [0.24, 1.17, 0], [0.265, 0.92, 0], 0.04],
  ['hand_l', [0.265, 0.92, 0], [0.275, 0.82, 0], 0.035],
  ['thigh_l', [0.095, 0.9, 0], [0.1, 0.48, 0], 0.075],
  ['calf_l', [0.1, 0.48, 0], [0.1, 0.08, 0], 0.055],
  ['foot_l', [0.1, 0.06, -0.05], [0.1, 0.05, 0.13], 0.04],
  ['ball_l', [0.1, 0.03, 0.13], [0.1, 0.03, 0.2], 0.03],
]
/** Vertices of a ring, and the most a ring is from the next along a tube, metres. */
const RING = 8,
  RING_GAP = 0.05

const mirrored = (name: string) => name.replace(/_l$/, '_r')
const flip = ([x, y, z]: Vec3): Vec3 => [-x, y, z]

/** Every bone, parents first, and where each stands in the model: unturned, its offsets add up. */
function skeleton() {
  const right = LEFT.map(([n, p, at]): Bone => [mirrored(n), p && mirrored(p), flip(at)])
  const bones = [...MIDDLE, ...LEFT, ...right]
  const places = new Map<string, Vec3>()
  for (const [name, parent, at] of bones) {
    const base = parent ? places.get(parent)! : [0, 0, 0]
    places.set(name, [base[0] + at[0], base[1] + at[1], base[2] + at[2]])
  }
  return { bones, places }
}

/** Tube `[from, to, radius]` written into `out` as rings of `RING` vertices, each of joint `joint`. */
function tube(
  out: { positions: number[]; joints: number[]; indices: number[] },
  [from, to, radius]: [Vec3, Vec3, number],
  joint: number,
) {
  const along: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
  const length = length3(...along)
  const across: Vec3 = Math.abs(along[0]) > 0.9 * length ? [0, 1, 0] : [1, 0, 0]
  const side = crossVector3([0, 0, 0], along, across)
  normalizeVector3(side)
  const up = crossVector3([0, 0, 0], side, along)
  normalizeVector3(up)
  const rings = Math.max(2, ceilDiv(length, RING_GAP) + 1),
    first = out.positions.length / 3
  for (let r = 0; r < rings; r++)
    for (let s = 0; s < RING; s++) {
      const t = r / (rings - 1),
        angle = (TAU * s) / RING
      const c = radius * Math.cos(angle),
        n = radius * Math.sin(angle)
      for (let i = 0; i < 3; i++)
        out.positions.push(from[i] + along[i] * t + side[i] * c + up[i] * n)
      out.joints.push(joint, 0, 0, 0)
    }
  for (let r = 0; r < rings - 1; r++)
    for (let s = 0; s < RING; s++) {
      const p = first + r * RING + s,
        q = first + r * RING + ((s + 1) % RING)
      out.indices.push(p, q, p + RING, q, q + RING, p + RING)
    }
}

/** The body's tubes, each weighing whole on the joint of its bone (`joint`). */
function body(joint: (name: string) => number) {
  const out = { positions: [] as number[], joints: [] as number[], indices: [] as number[] }
  for (const [name, from, to, radius] of TUBES) tube(out, [from, to, radius], joint(name))
  for (const [name, from, to, radius] of TUBES.filter(([n]) => n.endsWith('_l')))
    tube(out, [flip(from), flip(to), radius], joint(mirrored(name)))
  return out
}

/** The nodes: the body drawn through its skin, then each bone (`bones`, from rank 1), then the
 *  floor; and the scene's roots. */
function nodesOf(bones: readonly Bone[]) {
  const below = (name: string) => bones.flatMap(([, parent], k) => (parent === name ? [1 + k] : []))
  const nodes = [
    { name: 'body', mesh: 0, skin: 0 },
    ...bones.map(([name, , translation]) => {
      const children = below(name)
      return { name, translation, ...(children.length > 0 && { children }) }
    }),
    { name: 'floor', mesh: 1 },
  ]
  return { nodes, roots: [0, 1, nodes.length - 1] }
}

/** The figure's glTF document and its one buffer. */
function figure() {
  const { bones, places } = skeleton()
  const { positions, joints, indices } = body((name) => bones.findIndex(([n]) => n === name))
  const { views, accessors, chunks, accessor, byteLength } = bufferPacker(0)
  const weights = joints.map((_, i) => (i % 4 === 0 ? 1 : 0))
  const skinned = {
    attributes: { POSITION: accessor(positions, 3), WEIGHTS_0: accessor(weights, 4) },
    indices: accessor(indices, 1),
  }
  const floor = {
    attributes: { POSITION: accessor([-2, 0, -2, 2, 0, -2, 2, 0, 2, -2, 0, 2], 3) },
    indices: accessor([0, 2, 1, 0, 3, 2], 1),
  }
  const binds = bones.flatMap(([name]) => {
    const [x, y, z] = places.get(name)!
    return translationList(-x, -y, -z)
  })
  // A matrix a joint, no vertex attribute: no target nor bounds.
  const inverseBindMatrices = accessor(binds, 16, true)
  accessors[inverseBindMatrices].type = 'MAT4'
  // The joints, a byte each, past every float and index: a view of their own.
  const jointBytes = Buffer.from(Uint8Array.from(joints))
  views.push({ buffer: 0, byteOffset: byteLength(), byteLength: jointBytes.length, target: 34962 })
  chunks.push(jointBytes)
  accessors.push({
    bufferView: views.length - 1,
    componentType: 5121,
    count: joints.length / 4,
    type: 'VEC4',
  })
  const { nodes, roots } = nodesOf(bones)
  const gltf = {
    asset: { version: '2.0', generator: 'Trillion3D skinned-figure' },
    ...{ scene: 0, scenes: [{ nodes: roots }], nodes },
    meshes: [
      {
        name: 'body',
        primitives: [
          { ...skinned, attributes: { ...skinned.attributes, JOINTS_0: accessors.length - 1 } },
        ],
      },
      { name: 'floor', primitives: [floor] },
    ],
    skins: [{ joints: bones.map((_, k) => 1 + k), inverseBindMatrices }],
    ...{ accessors, bufferViews: views },
    buffers: [{ uri: 'geometry.bin', byteLength: byteLength() + jointBytes.length }],
  }
  return { gltf, bin: Buffer.concat(chunks) }
}

/** Writes the figure's `geometry.gltf` and `geometry.bin` into `directory`. */
export async function writeSkinnedFigure(directory: string) {
  const { gltf, bin } = figure()
  await mkdir(directory, { recursive: true })
  await writeFile(resolve(directory, 'geometry.bin'), bin)
  await writeFile(resolve(directory, 'geometry.gltf'), `${JSON.stringify(gltf, null, 2)}\n`)
}
