/**
 * The reflection hall's bays of the right side and the far middle (`reflection-hall.ts`): the
 * curved reflectors in their checkered corner, the layers — a pool, a glass pane, clear-coated
 * spheres —, the thin and the small — a wire grid over the mirror, beads on a glossy floor.
 */
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import type { Vec3 } from './chart.ts'
import { shownNodes } from './room.ts'
import {
  REFLECTION_HALL_LOAD,
  reflectionHallCopies,
  reflectionHallCounts,
  reflectionHallHash,
  type ReflectionHallKit,
  type ReflectionHallPlacement,
} from './reflectionHallKit.ts'

/** The most of what a load lays (`reflectionHallCounts`). */
const MOST = reflectionHallCounts(REFLECTION_HALL_LOAD[1])
/** Where the three big chrome spheres stand on the checker, x and z, and the knot. */
const BIG = [
  [8.4, -11],
  [10.6, -10],
  [10.2, -12.4],
] as const
const KNOT = [7.4, -13.4] as const

/** The white squares of the corner's checker, on its floor, its right wall and its far wall. */
function checkerSquares() {
  const squares: ReflectionHallPlacement[] = []
  for (let i = 0; i < 7; i++)
    for (let m = 0; m < 7; m++) {
      if (i < 6 && (i + m) % 2 === 0) squares.push([6.5 + i, 0.015, -14.5 + m, [1, 0.01, 1]])
      if (m < 4 && (i + m) % 2 === 0) squares.push([11.975, 0.5 + m, -14.5 + i, [0.01, 1, 1]])
      if (i < 6 && m < 4 && (i + m) % 2 === 1)
        squares.push([6.5 + i, 0.5 + m, -14.975, [1, 1, 0.01]])
    }
  return squares
}

/** Where each chrome sphere stands and its radius, by rank: the three big ones, then small ones
 *  on a grid of the checker kept clear of them and of the knot, in a seeded order. */
function spherePlaces() {
  const places: (readonly [x: number, z: number, radius: number])[] = BIG.map(([x, z]) => [
    x,
    z,
    0.5,
  ])
  const clear = (x: number, z: number, [a, b]: readonly number[], reach: number) =>
    Math.hypot(x - a!, z - b!) > reach
  const cells: (readonly [number, number])[] = []
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 10; j++) {
      const [x, z] = [6.65 + 0.52 * i, -13.45 + 0.52 * j]
      if (BIG.every((big) => clear(x, z, big, 0.85)) && clear(x, z, KNOT, 1)) cells.push([x, z])
    }
  const order = cells
    .map((_, k) => k)
    .sort((a, b) => reflectionHallHash(a, 3) - reflectionHallHash(b, 3))
  for (const [rank, k] of order.entries())
    places.push([...cells[k]!, 0.08 + 0.16 * reflectionHallHash(rank, 4)])
  return places.slice(0, MOST.spheres)
}

/** Bay 6, curved reflectors: chrome spheres, a concave bowl standing on edge, a chrome torus knot,
 *  in a checkered corner whose squares bend in each. A curved mirror turns its rays every way,
 *  past the screen at once, and the bowl's rays meet the bowl again. Returns the spheres a load
 *  shows. */
export function reflectionHallCurved(kit: ReflectionHallKit) {
  const { world, engine, put, slab, paints } = kit
  const { geometry, material } = engine
  slab([6, 12, 0, 0.01, -15, -8], paints.black)
  slab([11.98, 12, 0, 4, -15, -8], paints.black)
  slab([6, 12, 0, 4, -15, -14.98], paints.black)
  reflectionHallCopies(kit, geometry.box(1, 1, 1), paints.white, checkerSquares())
  const bowl = put(
    geometry.lathe(
      [
        [0, 0],
        [0.35, 0.02],
        [0.7, 0.1],
        [1, 0.25],
        [1.2, 0.45],
        [1.35, 0.7],
      ],
      64,
    ),
    material.meshStandard({ color: '#f4f4f4', metalness: 1, roughness: 0.02, side: 'double' }),
    [10, 1.5, -14.75],
  )
  // Its hollow faced to the hall.
  bowl.rotation.x = HALF_PI
  put(geometry.torusKnot(0.45, 0.13, 256, 24), paints.chrome, [KNOT[0], 1.05, KNOT[1]])
  const places = spherePlaces()
  const ball = geometry.sphere(1, 48, 24)
  return shownNodes(world, (k) => {
    const [x, z, radius] = places[k]!
    const node = put(ball, paints.chrome, [x, radius + 0.02, z], false)
    node.scale.set(radius, radius, radius)
    return node
  })
}

/** Bay 9, layers: a still pool of clear water over a striped bottom, a glass pane over an orange
 *  ball, three clear-coated spheres over a rough paint. Each shows a reflection and what lies
 *  behind or under it at once: the coat's sharp lobe over the paint's wide one. */
export function reflectionHallLayers(kit: ReflectionHallKit) {
  const { engine, put, slab, tint } = kit
  const { geometry, material } = engine
  const stone = tint('#9a9284', 0.85)
  slab([1.45, 4.15, 0, 0.3, -6.95, -6.8], stone)
  slab([1.45, 4.15, 0, 0.3, -4.2, -4.05], stone)
  slab([1.45, 1.6, 0, 0.3, -6.8, -4.2], stone)
  slab([4, 4.15, 0, 0.3, -6.8, -4.2], stone)
  slab([1.6, 4, 0.02, 0.04, -6.8, -4.2], tint('#1c4a50', 0.8))
  for (let k = 0; k < 8; k++)
    slab(
      [1.75 + 0.3 * k, 1.9 + 0.3 * k, 0.04, 0.05, -6.6, -4.4],
      tint(k % 2 ? '#e0d040' : '#d04020'),
    )
  const water = material.meshPhysical({
    color: '#d8f0f4',
    transmission: 1,
    ior: 1.33,
    thickness: 0.2,
    roughness: 0,
  })
  put(geometry.box(2.4, 0.02, 2.6), water, [2.8, 0.25, -5.5])
  for (const [k, colour] of ['#c02020', '#2050c0', '#20a040'].entries()) {
    const coat = material.meshPhysical({
      color: colour,
      roughness: 0.7,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
    })
    put(geometry.sphere(0.35, 48, 24), coat, [1.9 + 0.9 * k, 0.37, -3])
  }
  const glass = material.meshPhysical({
    color: '#ffffff',
    transmission: 1,
    ior: 1.5,
    thickness: 0.02,
    roughness: 0.02,
  })
  put(geometry.box(1.2, 0.02, 1), glass, [4.85, 0.85, -3.4])
  const leg = geometry.cylinder(0.02, 0.02, 0.84, 8)
  for (const [dx, dz] of [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ] as const)
    put(leg, tint('#303030'), [4.85 + 0.55 * dx, 0.43, -3.4 + 0.45 * dz])
  put(geometry.sphere(0.28, 32, 16), tint('#ff7a10', 0.4), [4.85, 0.3, -3.4])
}

/** The placements of `count` beads of the kind `salt`, 1 to 5 cm across, scattered on the glossy
 *  floor. */
function beadPlaces(count: number, salt: number): ReflectionHallPlacement[] {
  return Array.from({ length: count }, (_, k) => {
    const radius = 0.005 + 0.02 * reflectionHallHash(k, salt + 2)
    const scale: Vec3 = [radius, radius, radius]
    return [
      6.6 + 4.8 * reflectionHallHash(k, salt),
      0.02 + radius,
      -6.7 + 8.1 * reflectionHallHash(k, salt + 1),
      scale,
    ]
  })
}

/** Bay 10, thin and small: a grid of wires a centimetre thick hung over the mirror, and beads of
 *  light and of chrome on a glossy black floor. What is thinner than the scene's fields melts
 *  there: its reflection must hold it. Returns the beads' nodes, of which a load shows a count. */
export function reflectionHallThin(kit: ReflectionHallKit) {
  const { engine, put, slab } = kit
  const { geometry, material } = engine
  const metal = material.meshStandard({ color: '#d0d0d0', metalness: 1, roughness: 0.25 })
  const wire = geometry.cylinder(0.006, 0.006, 3, 6)
  for (let k = 0; k < 13; k++) {
    put(wire, metal, [-2.5, 1.1, 4 + 0.25 * k]).rotation.z = HALF_PI
    put(wire, metal, [-4 + 0.25 * k, 1.1, 5.5]).rotation.x = HALF_PI
  }
  const post = geometry.cylinder(0.01, 0.01, 1.08, 6)
  for (const [x, z] of [
    [-4, 4],
    [-4, 7],
    [-1, 4],
    [-1, 7],
  ] as const)
    put(post, metal, [x, 0.56, z])
  slab(
    [6.5, 11.5, 0, 0.02, -6.8, 1.5],
    material.meshStandard({ color: '#080808', roughness: 0.06 }),
  )
  const bead = geometry.sphere(1, 12, 8)
  const kinds = [kit.glow('#ffffff', 10), kit.glow('#30e0ff', 8), kit.paints.chrome]
  return kinds.map((paint, salt) =>
    reflectionHallCopies(kit, bead, paint, beadPlaces(MOST.beads, 10 * salt)),
  )
}
