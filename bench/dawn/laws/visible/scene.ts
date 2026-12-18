// The visible law's scenes (#1618): generated from a seed, never hand-made. A canal runs along +z, the
// eye walks or races down it: rows of boxes along both banks sharing three materials — what the
// run-time assemblies merge per material —, footbridges across the view made of seven plain meshes
// each (five flat planks and two rails: the footbridge of the canal dolly, #1604), thin posts
// between the boxes, and boxes added last, mid-path. And what hides them (`occluders`): a gate of two
// walls across the canal, a block on one bank close ahead of the walking eye, a long wall along a
// bank, each with boxes behind it and a thin post right behind its edge, that the eye's path passes
// and comes out from behind; one box added last behind a wall, and one moved mid-path from behind
// the gate into the open (`moved`). Every object is drawn by one unlit material of its group and
// wears its identifier as its vertex colour (`palette.ts`): the engine's image is its object-ID
// view, read back pixel by pixel (`reference.ts`). Pure: `play.ts` builds and plays it.
import { mulberry32 } from '../../../../packages/math/src/sequence/random.ts'
import { TAU } from '../../../../packages/math/src/constants.ts'
import { appendAll } from '../../../../packages/math/src/sequence/lists.ts'
import { idLinear } from './palette.ts'

export type Vec3 = [number, number, number]

/** One object: its identifier (1 up; 0 is the background), its box in the world, the material
 *  group it shares, and what it stands for. */
export type SceneBox = {
  id: number
  min: Vec3
  max: Vec3
  material: number
  kind: 'row' | 'plank' | 'rail' | 'post' | 'late' | 'wall' | 'behind' | 'mover'
}

/** How a scene adds an object: into the boxes standing from the start or those added last. */
type Adder = (
  into: 'boxes' | 'late',
  min: Vec3,
  max: Vec3,
  material: number,
  kind: SceneBox['kind'],
) => SceneBox

/** The materials the objects share: the assemblies merge each group apart. */
export const MATERIALS = 3

/** The scene of `seed`: the objects standing from the start, those added last, and where the one
 *  moved mid-path stands once moved (`moved`, the identifier of a box of `boxes`). */
export function visibleScene(seed: number) {
  const random = mulberry32(seed)
  const boxes: SceneBox[] = []
  const late: SceneBox[] = []
  const add: Adder = (into, min, max, material, kind) => {
    const box = { id: boxes.length + late.length + 1, min, max, material, kind }
    ;(into === 'late' ? late : boxes).push(box)
    return box
  }
  const between = (low: number, high: number) => low + random() * (high - low)
  // The banks: a box every 3 m on each side, its material by its place in the row.
  for (const side of [-1, 1])
    for (let k = 0; k < 24; k++) {
      const [x, z] = [side * between(4.5, 6.5), 6 + 3 * k]
      const [w, h] = [between(0.8, 1.6), between(0.6, 2.5)]
      add('boxes', [x - w / 2, 0, z - w / 2], [x + w / 2, h, z + w / 2], k % MATERIALS, 'row')
      // A thin post beside every other box.
      if (k % 2) add('boxes', [x - 0.025, 0, z + 1.4], [x + 0.025, 1.5, z + 1.45], 0, 'post')
    }
  // The footbridges, overhead across the canal: five planks and two rails, one material.
  for (const z of [between(22, 28), between(46, 54)]) {
    for (let p = 0; p < 5; p++)
      add('boxes', [-6.5, 2.6, z + p * 0.42], [6.5, 2.7, z + p * 0.42 + 0.4], 1, 'plank')
    for (const edge of [z - 0.05, z + 2.1])
      add('boxes', [-6.5, 3.5, edge], [6.5, 3.56, edge + 0.06], 1, 'rail')
  }
  // Added last, mid-path: ahead of the eye on the near banks.
  for (let k = 0; k < 6; k++) {
    const [x, z] = [(k % 2 ? 1 : -1) * between(2, 3.5), between(10, 40)]
    add('late', [x - 0.4, 0, z - 0.4], [x + 0.4, between(0.8, 1.8), z + 0.4], k % MATERIALS, 'late')
  }
  const moved = occluders(add, between, random() < 0.5 ? -1 : 1)
  return { boxes, late, moved }
}

/** A box `w` wide and deep, `h` high, standing on the ground about `x`, `z`. */
const footing = (x: number, z: number, w: number, h: number): [Vec3, Vec3] => [
  [x - w / 2, 0, z - w / 2],
  [x + w / 2, h, z + w / 2],
]

/**
 * What hides the scene's objects, and what each hides, added by `add` with `between` on the side
 * `side` (−1 left, 1 right):
 * - a gate across the canal, far ahead: two walls from the banks to a gap the eye races through,
 *   boxes behind each and a thin post right behind each wall's edge, uncovered as the racing eye
 *   nears and passes it;
 * - a block on one bank close ahead of the walking eye, boxes behind it, a thin post right behind
 *   its edge and a box added last behind it: the walking eye, passing beside it, uncovers them;
 * - a long wall along the other bank, in front of its row of boxes, which the racing eye uncovers
 *   past its end;
 * - a box behind one gate wall, moved mid-path in front of it (`EVENTS`, `reveal`): its new place
 *   returned.
 */
function occluders(add: Adder, between: (low: number, high: number) => number, side: number) {
  const gate = between(34, 38),
    gap = between(0.7, 1)
  for (const s of [-1, 1]) {
    const edge = s * gap
    add(
      'boxes',
      s < 0 ? [-7, 0, gate] : [gap, 0, gate],
      s < 0 ? [-gap, between(3.2, 4), gate + 0.4] : [7, between(3.2, 4), gate + 0.4],
      s < 0 ? 0 : 2,
      'wall',
    )
    add(
      'boxes',
      ...footing(s * between(1.4, 2.6), gate + between(2, 4), 0.8, between(0.9, 1.6)),
      1,
      'behind',
    )
    add('boxes', [edge + s * 0.1, 0, gate + 0.7], [edge + s * 0.15, 1.5, gate + 0.75], 0, 'post')
  }
  const block = between(6.2, 7),
    inner = side * 0.5,
    outer = side * between(2.6, 3.2)
  add(
    'boxes',
    [Math.min(inner, outer), 0, block],
    [Math.max(inner, outer), between(2.6, 3.2), block + 0.6],
    2,
    'wall',
  )
  for (const z of [between(9.5, 10.5), between(12, 14)])
    add(
      'boxes',
      ...footing(side * between(1.2, 1.8), z, 0.8, between(0.8, 1.6)),
      z < 11 ? 0 : 1,
      'behind',
    )
  add(
    'boxes',
    [inner + side * 0.08, 0, block + 1],
    [inner + side * 0.13, 1.5, block + 1.05],
    0,
    'post',
  )
  add('late', ...footing(side * between(1.2, 1.6), between(11, 12), 0.8, 1.2), 2, 'late')
  const bank = between(14, 18),
    x = -side * between(3.2, 3.6)
  add(
    'boxes',
    [Math.min(x, x - side * 0.3), 0, bank],
    [Math.max(x, x - side * 0.3), between(2.2, 2.8), bank + between(6, 10)],
    1,
    'wall',
  )
  const [x0, height] = [-side * between(1.8, 2.8), 1.4]
  const mover = add('boxes', ...footing(x0, gate + 3, 0.8, height), 0, 'mover')
  const [min, max] = footing(x0, gate - between(3, 5), 0.8, height)
  return { ...mover, min, max }
}

/** The objects of `scene` standing at `frame` of a path: those from the start — the moved one where
 *  it stands then —, and those added last that `added` names. */
export function standingAt(
  scene: ReturnType<typeof visibleScene>,
  frame: number,
  added: (id: number) => boolean,
) {
  const moved = frame >= REVEAL_FRAME
  return [
    ...scene.boxes.map((box) => (moved && box.id === scene.moved.id ? scene.moved : box)),
    ...scene.late.filter(({ id }) => added(id)),
  ]
}

/** How the eye moves down the canal: standing, walking, racing and turning. */
export const REGIMES = ['still', 'moving', 'fast'] as const
export type Regime = (typeof REGIMES)[number]

/** The frames a path is judged over, and the world's seconds a frame lives. */
export const PATH_FRAMES = 180
export const FRAME_SECONDS = 1 / 60

/** The eye and the point it looks at, `frame` frames into the path of `regime`. */
export function eyeAt(regime: Regime, frame: number): { eye: Vec3; look: Vec3 } {
  const t = frame * FRAME_SECONDS
  const z = regime === 'still' ? 8 : regime === 'moving' ? 1.5 * t : 25 * t
  const turn = regime === 'fast' ? 0.5 * Math.sin(TAU * t) : 0
  return { eye: [0, 1.7, z], look: [Math.sin(turn), 1.9, z + Math.cos(turn)] }
}

/** The frame the box behind the gate is moved into the open at (`EVENTS`, `reveal`). */
const REVEAL_FRAME = 120

/** What happens mid-path, at its frame: a placement nudged (its cell undone, merged again once
 *  quiet — a merge landing mid-path), the late objects added (a cut grown beside the running
 *  one), the page hidden long enough for the session to open again (a reopen), the box behind the
 *  gate moved in front of it (`moved`: from hidden to seen in one frame, while the pyramid the
 *  occlusion reads is the image before's). */
export const EVENTS = [
  { frame: 30, kind: 'nudge' },
  { frame: 60, kind: 'grow' },
  { frame: 90, kind: 'reopen' },
  { frame: REVEAL_FRAME, kind: 'reveal' },
] as const

/** The centre of box `box`: where its mesh is placed — the assemblies cut their cells by it. */
export const centreOf = ({ min, max }: SceneBox) => min.map((v, k) => (v + max[k]) / 2) as Vec3

/** The positions about its centre (`centreOf`), normals and indices of box `box`, its colour at
 *  every corner; each face wound counter-clockwise seen from outside. */
export function boxMesh(box: SceneBox) {
  const centre = centreOf(box)
  const low = box.min.map((v, k) => v - centre[k]),
    high = box.max.map((v, k) => v - centre[k])
  const positions: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  const color = idLinear(box.id)
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
      const first = positions.length / 3
      for (const [a, b] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        const p: Vec3 = [0, 0, 0]
        p[axis] = sign > 0 ? high[axis] : low[axis]
        p[u] = a ? high[u] : low[u]
        p[v] = b ? high[v] : low[v]
        appendAll(positions, p)
        const n: Vec3 = [0, 0, 0]
        n[axis] = sign
        appendAll(normals, n)
        appendAll(colors, color)
      }
      const turn = sign > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]
      appendAll(
        indices,
        turn.map((k) => first + k),
      )
    }
  return { positions, normals, colors, indices }
}
