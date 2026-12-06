/**
 * THE MAT (#1598), the world the shadows' charts share (`contact-shadow.ts`, `shadow-cache.ts`): a
 * white mat on the room's floor, a white block that gives off its own white light — so its own image
 * holds no darkness and what it darkens on the mat is its signature —, a grey pillar in the
 * foreground that hides and uncovers the mat under the strafing camera. The block glides from its
 * start to its rest in the walk every ghost chart shares; each chart names where the block rests and
 * starts, its size, the eye, what it darkens on the mat, and what its isolation keeps out. The mat is
 * the floor of the indirect light's chart and, of metal, of the reflections' too (`matOf`).
 */
import type {
  ChartBox,
  ChartEngine,
  ChartPose,
  ChartWorld,
  GhostDressed,
  History,
  Vec3,
} from './chart.ts'
import { ghostDressed } from './ghost.ts'
import { boxOfHalf, isolation, pillar, type Kept, type KeptFrom } from './room.ts'

/** The mat's size, its top at `MAT[1]`; its white, matte paint; the pillar's place. */
export const MAT: Vec3 = [7, 0.02, 4]
const WHITE = { color: '#f2f2f2', roughness: 0.95 }
const PILLAR_AT: Vec3 = [-0.4, 1.5, 2.2]

/** `box` mirrored by the mat's top, grown by `blur` metres each way across the floor: its image in a
 *  polished floor at the mat's height. */
export const mirrored = ({ centre, half }: ChartBox, blur: number): ChartBox => ({
  centre: [centre[0], 2 * MAT[1] - centre[1], centre[2]],
  half: [half[0] + blur, half[1], half[2] + blur],
})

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
 *  darkens the mat — the block's mark (`Isolation`), hidden by its switch —, and what its isolation
 *  keeps out: the passes of its world, what it keeps the block and the pillar from. */
interface MatWalk {
  rest: ChartPose
  from: Vec3
  half: Vec3
  marks(mover: Vec3): readonly ChartBox[]
  history: History
  carrier: 'shadow' | 'contactShadow'
  keeps: { passes: Kept['passes']; block?: KeptFrom; pillar?: KeptFrom }
}

/** The mat, the block and the pillar made in `world`; the block's walk (`ghostDressed`), its
 *  signature darkness, the boxes its image moves — itself, its marks, the pillar —, its isolation's
 *  switch (`isolation`). */
export function matChart(
  world: ChartWorld,
  engine: ChartEngine,
  { rest, from, half, marks, history, carrier, keeps }: MatWalk,
): GhostDressed {
  const { geometry, material, object } = engine
  const mat = matOf(engine)
  const block = object.mesh(
    boxOfHalf(geometry, half),
    material.meshStandard({ color: '#000000', emissive: '#e8e8e8', emissiveIntensity: 1 }),
  )
  const standing = pillar(engine, PILLAR_AT)
  world.scene.add(mat, block, standing.node)
  const nodes: Kept['nodes'] = [
    [block, keeps.block ?? {}],
    [standing.node, keeps.pillar ?? {}],
  ]
  return ghostDressed(world, block, {
    rest,
    from,
    signature: [-1 / 3, -1 / 3, -1 / 3],
    boxes: ({ mover }) => [{ centre: mover, half }, ...marks(mover), standing.box],
    isolates: {
      history,
      carrier,
      mark: (shown) =>
        carrier === 'shadow' ? (block.castShadow = shown) : (block.castContactShadow = shown),
      isolate: isolation(world, { passes: keeps.passes, nodes }),
    },
  })
}
