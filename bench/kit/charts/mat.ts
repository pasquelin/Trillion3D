/**
 * THE MAT (#1598), the world the shadows' charts share (`contact-shadow.ts`, `shadow-cache.ts`): a
 * white mat on the room's floor, a white block that gives off its own white light — so its own image
 * holds no darkness and what it darkens on the mat is its signature —, a grey pillar in the
 * foreground that hides and uncovers the mat under the strafing camera and casts no shadow. The block
 * glides from its start to its rest in the walk every ghost chart shares; each chart names where the
 * block rests and starts, its size, the eye, and what it darkens on the mat. The mat is the floor of
 * the indirect light's chart and, of metal, of the reflections' too (`matOf`).
 */
import type {
  ChartBox,
  ChartEngine,
  ChartNode,
  ChartPose,
  ChartWorld,
  GhostDressed,
  History,
  Vec3,
} from './chart.ts'
import { ghostDressed } from './ghost.ts'
import { boxOfHalf, pillar } from './room.ts'

/** The mat's size, its top at `MAT[1]`; its white, matte paint; the pillar's place. */
export const MAT: Vec3 = [7, 0.02, 4]
const WHITE = { color: '#f2f2f2', roughness: 0.95 }
const PILLAR_AT: Vec3 = [-0.4, 1.5, 2.2]

/** The mat laid on the room's floor, painted `paint`, white and matte where left out. */
export function matOf(
  { geometry, material, object }: ChartEngine,
  paint: Parameters<ChartEngine['material']['meshStandard']>[0] = WHITE,
) {
  const mat = object.mesh(geometry.box(...MAT), material.meshStandard(paint))
  mat.position.y = MAT[1] / 2
  return mat
}

/** What a chart of the mat names: where all rests, where the block starts, its half sizes, the
 *  boxes of the mat it darkens with the block at `mover`, the history it judges and the shadow that
 *  darkens the mat — the block's mark (`Isolation`), hidden by its switch. */
interface MatWalk {
  rest: ChartPose
  from: Vec3
  half: Vec3
  marks(mover: Vec3): readonly ChartBox[]
  history: History
  carrier: 'shadow' | 'contactShadow'
}

/** The mat, the block and the pillar made in `world`; the block's walk (`ghostDressed`), its
 *  signature darkness, the boxes its image moves — itself, its marks, the pillar —; the block and
 *  the pillar, which a chart keeps from what it names. */
export function matChart(
  world: ChartWorld,
  engine: ChartEngine,
  { rest, from, half, marks, history, carrier }: MatWalk,
): { dressed: GhostDressed; block: ChartNode; pillar: ChartNode } {
  const { geometry, material, object } = engine
  const mat = matOf(engine)
  const block = object.mesh(
    boxOfHalf(geometry, half),
    material.meshStandard({ color: '#000000', emissive: '#e8e8e8', emissiveIntensity: 1 }),
  )
  const standing = pillar(engine, PILLAR_AT)
  world.scene.add(mat, block, standing.node)
  const dressed = ghostDressed(world, engine, block, {
    rest,
    from,
    signature: [-1 / 3, -1 / 3, -1 / 3],
    boxes: ({ mover }) => [{ centre: mover, half }, ...marks(mover), standing.box],
    isolates: {
      history,
      carrier,
      mark: (shown) =>
        carrier === 'shadow' ? (block.castShadow = shown) : (block.castContactShadow = shown),
    },
  })
  return { dressed, block, pillar: standing.node }
}
