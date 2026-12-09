// What the charts' tests share (`charts.test.ts`, `isolation.test.ts`, `bounceWalks.test.ts`,
// `drive.test.ts`): a headless world, its ticks standing for its frames, bare or dressed by a chart
// with the families a page imports, its panel told; the colour bounce's charts; the colour a mover
// shows its hue in, and the hue it carries.
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { headless } from '../../../packages/sdk-browser/src/api/headlessFamily.ts'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import { buffer } from '../../../packages/sdk-core/src/world/buffer/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { dotVector3Xyz } from '../../../packages/math/src/vector/vector.ts'
import type {
  Chart,
  ChartEngine,
  ChartMover,
  ChartPaint,
  ChartWorld,
  Dressed,
  Vec3,
} from './chart.ts'
import { CHARTS } from './index.ts'
import { controls, pressControl } from '../controls.ts'
import { freshPanels } from '../controls.fixture.ts'

/** The families a headless world has: a page's five, and the vertex lists built by hand. Neither the
 *  pictures made by code nor the compiler run in a page (`ChartEngine`). */
export const ENGINE: ChartEngine = { geometry, light, material, math, object, buffer }
/** The colour bounce's charts (`bounceChart.ts`), a situation each, in the index's order. */
export const COLOUR_BOUNCES = CHARTS.filter(({ id }) => id.startsWith('colour-bounce-'))
/** The step a headless world ticks by, ms: 12 images a second. */
export const STEP_MS = 1000 / 12

/** A headless world at its quality preset, nothing in it, let go after the test. */
export async function headlessWorld(t: TestContext) {
  const world = (await headless()).createWorld(null, {
    fixedTimeStep: STEP_MS,
    interactive: false,
  })
  t.after(() => world.dispose())
  return world
}

/** A headless world dressed by `chart` (`Dressed`), let go after the test. */
export async function dressed<D extends Dressed>(t: TestContext, chart: Chart<D>) {
  const world = await headlessWorld(t)
  return { world, dressed: chart.dress(world, ENGINE) }
}

/** A headless world dressed by `chart` with `engine`'s families (a page's, by default), the page's
 *  panels emptied for the test and told of the chart's settings, as a page's panel is; `before` told
 *  the world first, before the chart dresses it. */
export async function panelled<D extends Dressed>(
  t: TestContext,
  chart: Chart<D>,
  engine: ChartEngine = ENGINE,
  before?: (world: Awaited<ReturnType<typeof headlessWorld>>) => void,
) {
  freshPanels(t)
  const world = await headlessWorld(t)
  before?.(world)
  const chartDressed = chart.dress(world, engine)
  controls(chart.controls!, chartDressed.onChange)
  return { world, dressed: chartDressed }
}

/** `look` read on `world` before and after six images, every value of it moved, then on a paused
 *  clock: six images more move none. The first reading. */
export function movesOnItsClock<T>(world: Pick<ChartWorld, 'render'>, look: () => readonly T[]) {
  world.render()
  const first = look()
  for (let tick = 0; tick < 6; tick++) world.render()
  const moved = look()
  assert.ok(
    moved.every((value, k) => value !== first[k]),
    'every mover moved',
  )
  pressControl('pause', true)
  world.render()
  const paused = look()
  for (let tick = 0; tick < 6; tick++) world.render()
  assert.deepEqual(look(), paused, 'paused, nothing moves')
  return first
}

/** The colour `mover` shows its signature in (`GhostDressed.signature`): a light's own; a mesh's
 *  material's emissive one where it gives off light, else the material's own. */
export function colourOf(mover: ChartMover): ChartPaint {
  if ('color' in mover) return mover.color
  const { material } = mover as unknown as { material: Record<'color' | 'emissive', ChartPaint> }
  const { emissive } = material
  return emissive.r + emissive.g + emissive.b > 0 ? emissive : material.color
}

/** The hue `paint` carries along `signature` (`GhostDressed.signature`), linear: a dot product. */
export const hueOf = ({ r, g, b }: ChartPaint, signature: Vec3) => dotVector3Xyz(signature, r, g, b)
