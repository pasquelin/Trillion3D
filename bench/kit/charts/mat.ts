/**
 * THE MAT (#1598), the world the shadows' charts share (`contact-shadow.ts`, `shadow-cache.ts`): a
 * white mat on the room's floor, a white block that gives off its own white light — so its own image
 * holds no darkness and what it darkens on the mat is its signature —, a grey pillar in the
 * foreground that hides and uncovers the mat under the strafing camera and casts no shadow. The block
 * glides from its start to its rest in the time and the camera's field every ghost chart walks; each
 * chart names where the block rests and starts, its size, the eye, and what it darkens on the mat.
 */
import type {
  Carrier,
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
import { keepFrom } from './room.ts'

/** The mat's size, its top at `MAT[1]`; the pillar's place and half sizes. */
export const MAT: Vec3 = [7, 0.02, 4]
const PILLAR_AT: Vec3 = [-0.4, 1.5, 2.2]
const PILLAR: Vec3 = [0.2, 1.5, 0.2]

/** What a chart of the mat names: where all rests, where the block starts, its half sizes, the
 *  boxes of the mat it darkens with the block at `mover`, the history it judges and the shadow that
 *  darkens the mat — the block's mark (`Isolation`), hidden by its switch. */
interface MatWalk {
  rest: ChartPose
  from: Vec3
  half: Vec3
  marks(mover: Vec3): readonly ChartBox[]
  history: History
  carrier: Exclude<Carrier, 'colour'>
}

/** The mat, the block and the pillar made in `world`; the block's walk (`ghostDressed`), its
 *  signature darkness, the boxes its image moves — itself, its marks, the pillar —; the block and
 *  the pillar, which a chart keeps from what it names. */
export function matChart(
  world: ChartWorld,
  { geometry, material, object, capture }: ChartEngine,
  { rest, from, half, marks, history, carrier }: MatWalk,
): { dressed: GhostDressed; block: ChartNode; pillar: ChartNode } {
  const mat = object.mesh(
    geometry.box(...MAT),
    material.meshStandard({ color: '#f2f2f2', roughness: 0.95 }),
  )
  mat.position.y = MAT[1] / 2
  const block = object.mesh(
    geometry.box(2 * half[0], 2 * half[1], 2 * half[2]),
    material.meshStandard({ color: '#000000', emissive: '#e8e8e8', emissiveIntensity: 1 }),
  )
  const pillar = object.mesh(
    geometry.box(2 * PILLAR[0], 2 * PILLAR[1], 2 * PILLAR[2]),
    material.meshStandard({ color: '#b4b4b4', roughness: 0.8 }),
  )
  keepFrom(pillar, { shadow: true })
  pillar.position.set(...PILLAR_AT)
  world.scene.add(mat, block, pillar)
  const dressed = ghostDressed(world, block, {
    rest,
    from,
    strafe: [-2.2, 0, 0],
    seconds: 1.5,
    fov: 40,
    signature: [-1 / 3, -1 / 3, -1 / 3],
    boxes: ({ mover }) => [
      { centre: mover, half },
      ...marks(mover),
      { centre: PILLAR_AT, half: PILLAR },
    ],
    capture,
    isolates: {
      history,
      carrier,
      mark: (shown) =>
        carrier === 'shadow' ? (block.castShadow = shown) : (block.castContactShadow = shown),
    },
  })
  return { dressed, block, pillar }
}
