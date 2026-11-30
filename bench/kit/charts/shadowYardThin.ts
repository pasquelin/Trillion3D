/**
 * The shadow yard's thin casters (`shadow-yard.ts`, bay 1): what a shadow map's texel is wider
 * than. A wire grid, a chain-link fence, a picket fence, a row of rods from 2 cm down to 2 mm, and a
 * cloud of small leaves on a stalk, each standing broadside to the low sun in one line, so that
 * their shadows lie side by side on the ground to the east. A texel wider than a wire breaks its
 * shadow into dashes or loses it; a filter wider than the mesh's gaps greys the fence's shadow into
 * a flat band; the leaves, at every angle, cast a dapple that crawls when the maps' texels do.
 */
import { mulberry32 } from '../../../packages/math/src/sequence/random.ts'
import { TAU } from '../../../packages/math/src/constants.ts'
import type { Vec3 } from './chart.ts'
import { shadowYardDiamonds, type Placement, type YardKit } from './shadowYardKit.ts'

/** The line the thin casters stand on, facing the sun: its x, metres. */
export const THIN_X = -34
/** The rods' diameters, metres: two centimetres down to two millimetres. */
export const ROD_DIAMETERS = [0.02, 0.012, 0.008, 0.005, 0.003, 0.002] as const
/** The leaves of the cloud. */
export const LEAVES = 1200

const STEEL = '#8a8f94',
  WOOD = '#b9a58a',
  LEAF = '#6f8f4e'

/** A wire of `thickness` metres, `length` long along its own y, at `at`, turned about x by `tilt`. */
const wire = (at: Vec3, length: number, thickness: number, tilt = 0): Placement => ({
  at,
  turn: [tilt, 0, 0],
  size: [thickness, length, thickness],
})

/** A welded grid of 3 mm wires, 5 cm apart, 3 m along z by 1.5 m tall, its foot 30 cm up. */
function wireGrid(kit: YardKit, z0: number) {
  const step = 0.05,
    width = 3,
    height = 1.5,
    foot = 0.3,
    wires: Placement[] = []
  for (let u = 0; u <= width + 1e-6; u += step)
    wires.push(wire([THIN_X, foot + height / 2, z0 + u], height, 0.003))
  for (let v = 0; v <= height + 1e-6; v += step)
    wires.push(wire([THIN_X, foot + v, z0 + width / 2], width, 0.003, Math.PI / 2))
  const posts = [z0 - 0.03, z0 + width + 0.03].map((z) =>
    wire([THIN_X, (foot + height) / 2, z], foot + height, 0.04),
  )
  kit.crowd(kit.unit, kit.paint(STEEL, 0.5), [...wires, ...posts])
}

/** A chain-link fence of 2.5 mm wires on a 6 cm diamond, 4 m along z by 1.8 m, on two posts and a
 *  top rail. */
function chainLink(kit: YardKit, z0: number) {
  const width = 4,
    height = 1.8,
    foot = 0.05
  const wires = shadowYardDiamonds(width, height, 0.06).map(({ middle: [u, v], length, rising }) =>
    wire([THIN_X, foot + v, z0 + u], length, 0.0025, rising ? Math.PI / 4 : -Math.PI / 4),
  )
  const frame = [
    wire([THIN_X, (foot + height) / 2, z0], foot + height, 0.05),
    wire([THIN_X, (foot + height) / 2, z0 + width], foot + height, 0.05),
    wire([THIN_X, foot + height, z0 + width / 2], width, 0.035, Math.PI / 2),
  ]
  kit.crowd(kit.unit, kit.paint(STEEL, 0.45), [...wires, ...frame])
}

/** A picket fence: 8 cm boards, 2 cm thick, 1 m tall, 5 cm apart, on two rails behind them. */
function picketFence(kit: YardKit, z0: number) {
  const width = 3.5,
    boards: Placement[] = []
  for (let u = 0.04; u <= width; u += 0.13)
    boards.push({ at: [THIN_X, 0.52, z0 + u], size: [0.02, 1, 0.08] })
  for (const y of [0.25, 0.8])
    boards.push({ at: [THIN_X + 0.025, y, z0 + width / 2], size: [0.03, 0.08, width] })
  kit.crowd(kit.unit, kit.paint(WOOD), boards)
}

/** Rods 1.6 m tall from 2 cm across down to 2 mm, 45 cm apart. */
function rods(kit: YardKit, z0: number) {
  const { geometry } = kit.engine
  for (const [k, across] of ROD_DIAMETERS.entries())
    kit.put(geometry.cylinder(across / 2, across / 2, 1.6, 12), kit.paint(STEEL, 0.4), [
      THIN_X,
      0.8,
      z0 + k * 0.45,
    ])
}

/** A cloud of `LEAVES` leaves of 6 by 4 cm at scattered angles, round a stalk, two metres up. */
function leafCloud(kit: YardKit, centre: Vec3) {
  const { geometry, material } = kit.engine
  const draw = mulberry32(1604)
  const leaves: Placement[] = []
  while (leaves.length < LEAVES) {
    const p: Vec3 = [draw() * 2 - 1, draw() * 2 - 1, draw() * 2 - 1]
    if (p[0] ** 2 + p[1] ** 2 + p[2] ** 2 > 1) continue
    leaves.push({
      at: [centre[0] + p[0] * 0.9, centre[1] + p[1] * 0.7, centre[2] + p[2] * 1.4],
      turn: [draw() * TAU, draw() * TAU, draw() * TAU],
    })
  }
  const leaf = material.meshStandard({ color: LEAF, roughness: 0.7, side: 'double' })
  kit.crowd(geometry.plane(0.06, 0.04), leaf, leaves)
  kit.put(geometry.cylinder(0.012, 0.02, centre[1], 8), kit.paint(WOOD), [
    centre[0],
    centre[1] / 2,
    centre[2],
  ])
}

/** The thin casters, in one line along z from the leaves to the chain-link fence. */
export function shadowYardThin(kit: YardKit) {
  leafCloud(kit, [THIN_X, 2.1, 1])
  rods(kit, 4.5)
  wireGrid(kit, 8.5)
  picketFence(kit, 12.5)
  chainLink(kit, 17)
  return {}
}
