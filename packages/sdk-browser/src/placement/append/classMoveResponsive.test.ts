// A layer that marks its responsiveness on a view the temporal pass draws (`responsiveTarget.ts`),
// moved out of the blend pass, the blend programs then built again while every blended drawable is
// out — another drawable joining the pass with a fog the programs did not lay (`grantGraphs`), or the
// variant that writes the texture feedback installed (`followFeedback`) —, and moved back: no image
// is held, and each image that draws the layers again carries its marks. The programs are compiled
// for the responsiveness of every item the pass holds, one a class move retired included
// (`programsResponsive`), as the stages ahead of the pass are started for it. Built for the drawn
// items alone, they lacked the responsiveness pass: the move back asked it, the image held on it.
// So for a layer written to mark while it is parked and nothing is drawn: its compile starts at the
// write, no image waiting (`refreshBlendScene`), where it started at the move back, held. An image
// the hold keeps (nothing moved: the image before is this one) draws nothing, and is asked for no
// marks.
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
import { appendWebgpuTexture } from '../../frame/io/appendTexture.ts'
import { refreshWebgpuMaterials } from '../../frame/io/refreshMaterials.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import type { ResponsiveLevel } from '../../../../sdk-core/src/contracts/materialAbi.ts'
import { TRANSPARENTS_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import type { FakeDraw, FakePass } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** The images the main view held on compiles so far (`heldEmptyByAnswer`). */
const heldOnPipelines = (rt: WebgpuPagesRuntime) => rt.run.heldEmptyByAnswer.pipelines ?? 0

/** The draws of the responsiveness pass among `draws` (`fsBlendResponsive`): the marks. */
const marks = (draws: readonly FakeDraw[]) =>
  draws.filter(({ fragment }) => fragment === 'fsBlendResponsive').length

/** The transparents' passes begun among `passes`: one an image that draws the layers. */
const layerPasses = (passes: readonly FakePass[]) =>
  passes.filter(({ label }) => label === TRANSPARENTS_PASS).length

/** True from the `count`-th time it is asked on. */
const after = (count: number) => () => count-- <= 0

/** A session on the mock device, compiling off the thread, under the temporal pass. */
const session = (sources: Parameters<typeof movingSession>[0]) =>
  movingSession(sources, { temporalAntialiasing: true }, { ...BACKEND, asyncPipelines: true })

/** A layer of the pass before the depth of field that marks its pixels responsive at `level`. */
const markingSurface = (level: ResponsiveLevel = 'full') =>
  G.basicSurface({
    ...{ color: 0x00ff00, side: G.DOUBLE_SIDE, transparent: true, opacity: 0.5 },
    ...{ translucencyPass: 'beforeDepthOfField', responsive: level, fog: false },
  })

/** Images drawn as the page draws them (`imagesUntil`) until `done` holds: none held on a compile,
 *  and each that draws the layers while the marking layer is drawn blended (`back`) draws its
 *  marks. Returns how many such images drew. */
async function checkedImages(
  rt: WebgpuPagesRuntime,
  gpu: { draws: readonly FakeDraw[]; passes: readonly FakePass[] },
  done: () => boolean,
  back: () => boolean,
) {
  const held = heldOnPipelines(rt)
  let drawnBack = 0
  await imagesUntil(rt, done, 40, () => {
    const [marked, before, drawn] = [back(), marks(gpu.draws), layerPasses(gpu.passes)]
    return () => {
      assert.equal(heldOnPipelines(rt), held, 'no image held on a compile')
      if (!marked || layerPasses(gpu.passes) === drawn) return
      drawnBack++
      assert.ok(marks(gpu.draws) > before, 'an image that draws it carries its marks')
    }
  })
  return drawnBack
}

test('a marking layer moved back after the programs were built again with every blended drawable out holds no image, and each image that draws it carries its marks', async () => {
  const marking = markingSurface()
  const joining = surfaceOf()
  const { rt, gpu } = await session([rowSource(marking), rowSource(joining)])
  const back = () => census(rt).blended === 2
  const images = (done: () => boolean) => checkedImages(rt, gpu, done, back)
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
  assert.ok((await images(after(4))) > 0, 'drawn again from the image after the move')
})

test('a layer written to mark while parked and nothing is drawn has its marks compiled then, no image waiting: moved back, no image is held and each that draws it carries its marks', async () => {
  // It marks nothing yet: the programs are compiled without the responsiveness pass.
  const marking = markingSurface('off')
  const { rt, gpu } = await session([rowSource(marking)])
  const back = () => census(rt).blended === 1
  assert.equal(writeMode(rt, [marking], 'opaque'), undefined, 'moved out')
  await imagesUntil(rt, () => still(rt) && census(rt).blended === 0)
  // Written to mark while it is parked, no item drawn: its compile is started, no image waiting.
  ;(marking as { responsive?: ResponsiveLevel }).responsive = 'full'
  surfaceWritten(marking)
  refreshWebgpuMaterials(rt)
  await checkedImages(rt, gpu, after(4), back)
  assert.equal(writeMode(rt, [marking], 'blend', 0.5), undefined, 'moved back')
  assert.ok(back(), 'drawn again in the write itself')
  assert.ok((await checkedImages(rt, gpu, after(4), back)) > 0, 'drawn again from the image after')
})

test('a marking layer moved back after the variant that writes the texture feedback was installed with nothing drawn holds no image, and each image that draws it carries its marks', async () => {
  const marking = markingSurface()
  const { rt, gpu } = await session([rowSource(marking)])
  const back = () => census(rt).blended === 1
  assert.equal(writeMode(rt, [marking], 'opaque'), undefined, 'moved out')
  await imagesUntil(rt, () => still(rt) && census(rt).blended === 0)
  const programs = rt.vis.blendPipelines
  // A texture comes into the scene: the variant that writes its requests is built and installed.
  await appendWebgpuTexture(rt, G.dataTexture(new Uint8Array(64), 4, 4), 'color')
  await imagesUntil(rt, () => rt.vis.writesFeedback && !rt.vis.feedbackAside)
  assert.notEqual(rt.vis.blendPipelines, programs, 'built again, every marking item retired')
  assert.equal(writeMode(rt, [marking], 'blend', 0.5), undefined, 'moved back')
  assert.ok(back(), 'drawn again in the write itself')
  assert.ok((await checkedImages(rt, gpu, after(4), back)) > 0, 'drawn again from the image after')
})
