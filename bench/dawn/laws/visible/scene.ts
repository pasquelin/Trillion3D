// The visible law's scenes (#1618): generated from a seed, never hand-made. A canal runs along +z, the
// eye walks or races down it: rows of boxes along both banks sharing three materials — what the
// run-time assemblies merge per material —, footbridges across the view made of seven plain meshes
// each (five flat planks and two rails: the footbridge of the canal dolly, #1604), thin posts
// between the boxes, and boxes added last, mid-path. Every object is drawn by one unlit material
// of its group and wears its identifier as its vertex colour (`idColor`): the engine's image is its
// object-ID view, read back pixel by pixel (`judge.ts`). Pure: `run.ts` builds and plays it.
import { mulberry32 } from '../../../../packages/math/src/sequence/random.ts'
import { TAU } from '../../../../packages/math/src/constants.ts'
import { appendAll } from '../../../../packages/math/src/sequence/lists.ts'

export type Vec3 = [number, number, number]

/** One object: its identifier (1 up; 0 is the background), its box in the world, the material
 *  group it shares, and what it stands for. */
export type SceneBox = {
  id: number
  min: Vec3
  max: Vec3
  material: number
  kind: 'row' | 'plank' | 'rail' | 'post' | 'late'
}

/** The materials the objects share: the assemblies merge each group apart. */
export const MATERIALS = 3

/** The levels an identifier's colour takes on each channel, and their count: 6³ − 1 objects. */
const LEVELS = 6
export const MOST_OBJECTS = LEVELS ** 3 - 1

/** The display colour of identifier `id`, 8-bit sRGB: its base-6 digits as levels 51 apart. */
export function idColor(id: number): Vec3 {
  if (id < 1 || id > MOST_OBJECTS) throw new Error(`VISIBLE_LAW: no colour for object ${id}`)
  const step = 255 / (LEVELS - 1)
  return [id % LEVELS, Math.floor(id / LEVELS) % LEVELS, Math.floor(id / LEVELS ** 2)].map((d) =>
    Math.round(d * step),
  ) as Vec3
}

/** The identifier an 8-bit sRGB pixel shows, or 0: one whose every channel lies within `slack` of
 *  a level — an edge blended by the antialiasing names none. */
export function idOf(r: number, g: number, b: number, slack = 20) {
  const step = 255 / (LEVELS - 1)
  let id = 0
  for (const [k, value] of [r, g, b].entries()) {
    const level = Math.round(value / step)
    if (Math.abs(value - level * step) > slack) return 0
    id += level * LEVELS ** k
  }
  return id
}

/** The linear vertex colour that shows as `srgb` once the image is encoded for the display, with
 *  no display curve (`world.toneMapping = 'none'`). */
export const linearOf = (srgb: Vec3) =>
  srgb.map((c) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as Vec3

/** The scene of `seed`: the objects standing from the start, and those added last. */
export function visibleScene(seed: number) {
  const random = mulberry32(seed)
  const boxes: SceneBox[] = []
  const late: SceneBox[] = []
  const add = (into: SceneBox[], min: Vec3, max: Vec3, material: number, kind: SceneBox['kind']) =>
    into.push({ id: boxes.length + late.length + 1, min, max, material, kind })
  const between = (low: number, high: number) => low + random() * (high - low)
  // The banks: a box every 3 m on each side, its material by its place in the row.
  for (const side of [-1, 1])
    for (let k = 0; k < 24; k++) {
      const [x, z] = [side * between(4.5, 6.5), 6 + 3 * k]
      const [w, h] = [between(0.8, 1.6), between(0.6, 2.5)]
      add(boxes, [x - w / 2, 0, z - w / 2], [x + w / 2, h, z + w / 2], k % MATERIALS, 'row')
      // A thin post beside every other box.
      if (k % 2) add(boxes, [x - 0.025, 0, z + 1.4], [x + 0.025, 1.5, z + 1.45], 0, 'post')
    }
  // The footbridges, overhead across the canal: five planks and two rails, one material.
  for (const z of [between(22, 28), between(46, 54)]) {
    for (let p = 0; p < 5; p++)
      add(boxes, [-6.5, 2.6, z + p * 0.42], [6.5, 2.7, z + p * 0.42 + 0.4], 1, 'plank')
    for (const edge of [z - 0.05, z + 2.1])
      add(boxes, [-6.5, 3.5, edge], [6.5, 3.56, edge + 0.06], 1, 'rail')
  }
  // Added last, mid-path: ahead of the eye on the near banks.
  for (let k = 0; k < 6; k++) {
    const [x, z] = [(k % 2 ? 1 : -1) * between(2, 3.5), between(10, 40)]
    add(late, [x - 0.4, 0, z - 0.4], [x + 0.4, between(0.8, 1.8), z + 0.4], k % MATERIALS, 'late')
  }
  return { boxes, late }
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

/** What happens mid-path, at its frame: a placement nudged (its cell undone, merged again once
 *  quiet — a merge landing mid-path), the late objects added (a cut grown beside the running
 *  one), the page hidden long enough for the session to open again (a reopen). */
export const EVENTS = [
  { frame: 30, kind: 'nudge' },
  { frame: 60, kind: 'grow' },
  { frame: 90, kind: 'reopen' },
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
  const color = linearOf(idColor(box.id))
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
