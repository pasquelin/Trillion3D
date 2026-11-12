// A layer that marks its responsiveness on a view the temporal pass draws (`responsiveTarget.ts`),
// moved out of the blend pass, the blend programs then built again while every blended drawable is
// out — another drawable joining the pass with a fog the programs did not lay (`grantGraphs`) —, and
// moved back: no image is held, and each image that draws it again carries its marks. The programs
// are compiled for the responsiveness of every item the pass holds, one a class move retired
// included (`programsResponsive`), as the stages ahead of the pass are started for it. Built for the
// drawn items alone, they lacked the responsiveness pass: the other drawable's landing asked it, the
// image held on it.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import {
  census,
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
import type { FakeDraw } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** The images the main view held on compiles so far (`heldEmptyByAnswer`). */
const heldOnPipelines = (rt: WebgpuPagesRuntime) => rt.run.heldEmptyByAnswer.pipelines ?? 0

/** The draws of the responsiveness pass among `draws` (`fsBlendResponsive`): the marks. */
const marks = (draws: readonly FakeDraw[]) =>
  draws.filter(({ fragment }) => fragment === 'fsBlendResponsive').length

/** True from the `count`-th time it is asked on. */
const after = (count: number) => () => count-- <= 0

/** Images drawn as the page draws them, what landed joining at each entry, until `done` holds: none
 *  held on a compile, and each that begins with the marking layer drawn blended (`back`) draws its
 *  marks among `draws`. */
async function imagesUntil(
  rt: WebgpuPagesRuntime,
  draws: readonly FakeDraw[],
  done: () => boolean,
  back: () => boolean,
) {
  const held = heldOnPipelines(rt)
  for (let image = 0; image < 40 && !done(); image++) {
    const [marked, before] = [back(), marks(draws)]
    renderWebgpuPages(rt, camera())
    await rt.growth?.making
    await flushWebgpuPages(rt)
    assert.equal(heldOnPipelines(rt), held, 'no image held on a compile')
    if (marked) assert.ok(marks(draws) > before, 'an image that draws it carries its marks')
  }
  assert.ok(done(), 'what the session was handed landed')
}

test('a marking layer moved back after the programs were built again with every blended drawable out holds no image, and each image that draws it carries its marks', async () => {
  const marking = G.basicSurface({
    ...{ color: 0x00ff00, side: G.DOUBLE_SIDE, transparent: true, opacity: 0.5 },
    ...{ translucencyPass: 'beforeDepthOfField', responsive: 'full', fog: false },
  })
  const joining = surfaceOf()
  const { rt, gpu } = await movingSession(
    [rowSource(marking), rowSource(joining)],
    { temporalAntialiasing: true },
    { ...BACKEND, asyncPipelines: true },
  )
  const back = () => census(rt).blended === 2
  const images = (done: () => boolean) => imagesUntil(rt, gpu.draws, done, back)
  assert.equal(census(rt).blended, 1, 'the marking layer drawn blended')
  assert.ok(marks(gpu.draws) > 0, 'its marks drawn')
  assert.equal(writeMode(rt, [marking], 'opaque'), undefined, 'moved out')
  await images(() => still(rt) && census(rt).blended === 0)
  const programs = rt.vis.blendPipelines
  assert.equal(writeMode(rt, [joining], 'blend', 0.5), undefined, 'the other moved in')
  await images(() => still(rt) && census(rt).blended === 1)
  assert.notEqual(rt.vis.blendPipelines, programs, 'built again, every marking item retired')
  assert.equal(writeMode(rt, [marking], 'blend', 0.5), undefined, 'moved back')
  assert.ok(back(), 'drawn again in the write itself')
  await images(after(4))
})
