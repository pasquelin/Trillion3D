// The first move of a session into the blend pass (`classMove.ts`), in a session that never held a
// blended drawable: what the image it lands in binds and a frame would only start once it landed —
// the front stage, here — is compiled before it lands, no frame waiting (`prepareJoiningStages`,
// `layersCompiled`), and so are the programs of the translucency targets the session is granted for
// it (`prepareGrantedTranslucency`), the grant made once they are: the frame that makes those
// targets asks them made; the programs a layer that marks its responsiveness reaches are compiled
// responsive (`joinsResponsive`). The old class is drawn every image meanwhile, and the swap
// happens in one image, the stage found made. Before, the stage was started at the entry of the image the move
// landed in and asked by that same image, the next one held on it; then the targets were granted
// before their compositions were compiled, and the frame that made them was held on those.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import {
  census,
  imagesUntil,
  movingSession,
  rowSource,
  still,
  surfaceOf,
  writeMode,
} from './classMove.fixture.ts'
import { renderWebgpuPages } from '../../frame/render/render.ts'
import { flushWebgpuPages } from '../../frame/render/flush.ts'
import { camera } from '../../frame/backend/testScenes.fixture.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'

/** The images the main view held on compiles so far (`heldEmptyByAnswer`). */
const heldOnPipelines = (rt: WebgpuPagesRuntime) => rt.run.heldEmptyByAnswer.pipelines ?? 0

/** One image drawn as the page draws it, what landed meanwhile joining at its entry. */
async function image(rt: WebgpuPagesRuntime) {
  renderWebgpuPages(rt, camera())
  await rt.growth?.making
  await flushWebgpuPages(rt)
}

/** Whether a pipeline of the module `label` compiles only when the test lets it: the front stages
 *  and the translucency's compositions. */
const gated = (label = '') =>
  label.includes('front stage') || label.includes('translucency compose')

/** `surface`'s drawable moved into the blend pass of a session opened opaque with `options`, its
 *  front stage and the compositions of its translucency targets compiling until the test lets them:
 *  no image held before the swap nor at it. */
async function firstMove(surface: PageSurface, options: Partial<EngineContext> = {}) {
  const source = rowSource(surface)
  // A view whose depth pyramid folds the transparents in: the front pass runs once one is drawn.
  const { rt, gpu } = await movingSession(
    [source],
    { hizFoldTransparents: true, ...options },
    { ...BACKEND, asyncPipelines: true },
  )
  // From now on those compile when the test lets them (`gated`); every other pipeline as asked.
  const late: (() => void)[] = []
  const compile = gpu.device.createRenderPipelineAsync.bind(gpu.device)
  gpu.device.createRenderPipelineAsync = (descriptor) =>
    gated(descriptor.fragment?.module.label)
      ? new Promise<GPURenderPipeline>((made) => late.push(() => made(compile(descriptor))))
      : compile(descriptor)
  const held = heldOnPipelines(rt)
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined, 'taken')
  for (let at = 0; at < 40 && !late.length; at++) await image(rt)
  assert.ok(late.length > 0, 'the front stage the move reaches is compiled')
  assert.equal(census(rt).blended, 0, 'compiled before the move lands: the old class drawn')
  for (let at = 0; at < 8; at++) {
    await image(rt)
    assert.deepEqual([census(rt).live, census(rt).blended], [1, 0], 'the old class, every image')
  }
  assert.equal(heldOnPipelines(rt), held, 'no image held while it compiles')
  for (const land of late.splice(0)) land()
  await imagesUntil(rt, () => still(rt) && census(rt).blended === 1)
  assert.equal(heldOnPipelines(rt), held, 'none held at the swap: the stage found made')
}

test('the first move into the blend pass holds no image: the old class is drawn until the front stage it binds is compiled, then swapped in one image', async () => {
  await firstMove(surfaceOf())
})

test('the first move into the blend pass of a session whose translucency is drawn smaller than the image holds no image: the programs of the smaller targets are compiled before they are made', async () => {
  await firstMove(surfaceOf(), { translucencyScreenPercentage: 50 })
})

test('the first move into the blend pass of a layer drawn after the motion blur holds no image: the late composition is compiled before the targets add its set', async () => {
  const late = { color: 0x00ff00, side: G.DOUBLE_SIDE, translucencyPass: 'afterMotionBlur' }
  await firstMove(G.basicSurface(late))
})

test('the first move into the blend pass of a layer that marks its responsiveness, on a view the temporal pass draws, holds no image: the programs it reaches are compiled responsive before it joins', async () => {
  const marking = {
    ...{ color: 0x00ff00, side: G.DOUBLE_SIDE },
    ...{ translucencyPass: 'beforeDepthOfField', responsive: 'full' },
  }
  await firstMove(G.basicSurface(marking), { temporalAntialiasing: true })
})
