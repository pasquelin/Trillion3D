// Worlds of bodies drawn from a seed, and the edges of the plane map's cells they can be set on.
import { xorshiftRandom } from '../../../../math/src/sequence/random.ts'
import { flatFaces, type FlatFaces } from './flatFaces.ts'
import { createCoplanarLayers } from './coplanarLayers.ts'
import { boxTriangles, quad } from './coplanar.fixture.ts'

/** A placement of a drawn world (`drawnWorld`): its faces, world, side shown, order, whether it is
 *  hidden, and the serial its last placement gave it (0, not placed). */
export type Body = {
  faces: FlatFaces
  world: Float64Array
  shown: number
  order: number
  hidden: boolean
  serial: number
}

/** Offsets on an edge of the plane map's offset cells, (n − 1/2)/256 metres (`planeKeys`,
 *  `placedFaces.ts`), and the most the offsets of one plane differ by there: near the origin, a
 *  micrometre; past a kilometre, a millimetre. */
export const OFFSET_EDGES = [
  { at: 0.5 / 256, within: 2 ** -20 },
  { at: 2048 + 0.5 / 256, within: 2 ** -10 },
] as const

/** Turns about the up axis: none, or one that brings a component of a box's side normals onto an
 *  edge of the plane map's normal cells, (m − 1/2)/1024, or off it, either side, by less than or
 *  about the most one plane's normals differ by. */
const EDGE_TURNS = [0, ...[-1, -0.4, 0, 0.4, 1].map((k) => Math.acos(512.5 / 1024 + k * 2 ** -18))]

/**
 * A world of `count` bodies drawn from `seed`, none placed, and the detector reading it: quads and
 * boxes of drawn sizes, turns, mirrors and scales, `far` metres from the origin, laid on shared
 * planes or a hair off them, shown on either side or both, ordered or not. On the edges (`edges`),
 * a turn and a height on an edge of the plane map's cells or near it (`EDGE_TURNS`,
 * `OFFSET_EDGES`), half a metre from the origin at most.
 */
export function drawnWorld(seed: number, count: number, far: number, edges = false) {
  const random = xorshiftRandom(seed)
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]
  const box = boxTriangles(1)
  const shapes = [
    quad(0, 0, 2, 1),
    quad(0, 0, 1, 1),
    quad(0, 0, 4, 3),
    quad(0.25, 0, 0.75, 2),
    quad(0, 0, 2, 2, 0, true),
    flatFaces(box.points, box.index),
  ]
  /** A height on an offset edge, a hair either side of it, or the most one plane's offsets differ
   *  by off it. */
  const edgeHeight = () => {
    const edge = pick(OFFSET_EDGES)
    return edge.at + pick([0, 0, -0.4, 0.4, -1, 1]) * edge.within
  }
  /** A turn about the up axis, a mirror or not, a scale, and a step on a half-metre grid at one of
   *  a few heights, a hair off them at times — on the edges, a turn and a height there. */
  const pose = (b: Body) => {
    const turn = edges ? pick(EDGE_TURNS) : pick([0, 0, Math.PI / 2, random() * 2 * Math.PI])
    const mirror = pick([1, 1, 1, -1]),
      scale = pick([1, 1, 2])
    const c = Math.cos(turn) * scale,
      s = Math.sin(turn) * scale
    const height = edges ? edgeHeight() : pick([0, 0, 1, 2]) + pick([0, 0, 0, 1e-7, 3e-4, 2e-3])
    const x = edges ? pick([0, 0, 0.5]) : far + Math.round(random() * 12) / 2,
      z = edges ? pick([0, 0, 0.5]) : Math.round(random() * 12) / 2
    b.world.set([mirror * c, 0, -mirror * s, 0, 0, scale, 0, 0, s, 0, c, 0, x, height, z, 1])
  }
  const bodies: Body[] = Array.from({ length: count }, () => ({
    faces: pick(shapes),
    world: new Float64Array(16),
    shown: pick([1, 1, 1, -1, 0]),
    order: pick([0, 0, 0, 0, 1, -1]),
    hidden: false,
    serial: 0,
  }))
  bodies.forEach(pose)
  const layers = createCoplanarLayers({
    faces: (r) => (bodies[r].hidden ? undefined : bodies[r].faces),
    shown: (r) => bodies[r].shown,
    world: (r) => bodies[r].world,
    order: (r) => bodies[r].order,
    drawnOver: () => false,
  })
  let serials = 0
  return {
    bodies,
    layers,
    pose,
    pick,
    random,
    /** Body `r` placed, or seated anew: the next serial. */
    place(r: number) {
      bodies[r].serial = ++serials
      layers.place(r)
    },
  }
}
