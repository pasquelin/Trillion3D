/**
 * The bordered volumes of the fog's hard chart (`fog-shafts.ts`), in the middle of the hall: fog of
 * a volume material (`material.volume`), each voxelised into the fog's volume where its mesh
 * stands and drawing no surface. A box, a ball and a low sheet over the floor in front, each of its
 * own tint and thickness; behind them, rows of smaller boxes and balls the load adds two at a
 * time. Their edges must stay where they are put — a box's faces flat, a ball round, the sheet's
 * top level —, neither smeared along the depth nor stepped by the volume's cells. A spot overhead
 * lights them all, its cone wide, so that their scattering shows their shape.
 */
import type { ChartEngine, ChartWorld, Vec3 } from './chart.ts'
import { shownNodes } from './room.ts'

/** The volumes the load adds a step; the side of a small box, the radius of a small ball. */
export const FOG_SHAFTS_VOLUMES_A_STEP = 2
const SMALL = 1.1
/** The rows of the small ones: their first x and z, their spacing, how many a row. */
const ROWS = { x: -8, z: 9.6, apart: 2, across: 9, back: 1.6 } as const

/** A ball of fog `radius` metres round its node, of `extinction` per metre and `albedo`: a volume
 *  material's graph that fills the box round it only inside the sphere, its border a few
 *  centimetres thick, measured from the node so it goes where the node goes. */
function ballOf({ material }: ChartEngine, radius: number, extinction: number, albedo: Vec3) {
  const g = material.graph('volume')
  const out = g.length(g.subtract(g.worldPosition(), g.objectPosition()))
  const inside = g.saturate(g.multiply(g.subtract(g.constant(radius), out), 40))
  g.output('subsurfaceColor', g.multiply(inside, extinction))
  g.output('baseColor', g.constant(...albedo, 1))
  return material.volume({ graph: g })
}

/** The volumes, made in `world`: the three of the front, the small ones made as the load first asks
 *  each, and the spot that lights them. `lay` shows `FOG_SHAFTS_VOLUMES_A_STEP` small ones a step of
 *  the load. */
export function fogShaftsVolumes(world: ChartWorld, engine: ChartEngine) {
  const { geometry, light, material, object } = engine
  const box = object.mesh(
    geometry.box(3, 3.2, 3),
    material.volume({ albedo: [1, 0.85, 0.6], extinction: 0.8 }),
  )
  box.position.set(-5.5, 1.6, 3)
  const ball = object.mesh(geometry.box(3.4, 3.4, 3.4), ballOf(engine, 1.6, 2.5, [0.6, 0.8, 1]))
  ball.position.set(0, 1.9, 3)
  const sheet = object.mesh(
    geometry.box(8, 0.6, 6),
    material.volume({ albedo: [0.9, 0.9, 0.9], extinction: 1.5 }),
  )
  sheet.position.set(6, 0.3, 4)
  const lamp = light.spot({
    color: '#ffffff',
    intensity: 2000,
    intensityUnits: 'candelas',
    distance: 18,
    outerConeAngle: 1,
    innerConeAngle: 0.8,
    castShadow: false,
    position: [0, 9.4, 6],
    target: [0, 0, 6.01],
  })
  world.scene.add(box, ball, sheet, lamp)
  const cube = geometry.box(SMALL, SMALL, SMALL)
  const smallBox = material.volume({ albedo: [1, 0.95, 0.9], extinction: 1.2 })
  const smallBall = ballOf(engine, SMALL / 2, 3, [0.9, 1, 0.9])
  const small = shownNodes(world, (k) => {
    const node = object.mesh(cube, k % 2 === 0 ? smallBox : smallBall)
    const column = k % ROWS.across
    const row = Math.floor(k / ROWS.across)
    node.position.set(ROWS.x + column * ROWS.apart, 1.2 + 0.5 * (row % 2), ROWS.z + row * ROWS.back)
    return node
  })
  return { small, lay: (load: number) => small.show(load * FOG_SHAFTS_VOLUMES_A_STEP) }
}
