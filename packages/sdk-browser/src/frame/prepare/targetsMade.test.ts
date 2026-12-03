// Targets made in the frame that asks them (`targetGrant.ts`, `askNow`) while the device's verdict
// on them is in flight — frames later in a browser, held here (`slowVerdicts`): the page is
// never told the view is still meanwhile, a release of the view waits for it, and the pyramid alone
// is never asked over it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { awayCamera, drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { renderWebgpuPages } from '../render/render.ts'
import {
  addWebgpuView,
  removeWebgpuView,
  renderWebgpuView,
} from '../backend/state/persistentView.ts'
import { raiseOutOfMemory } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { drawFinalImage } from '../loop/hold.fixture.ts'
import { armed } from '../loop/framePipelines.fixture.ts'
import { holdWebgpuFrame } from '../loop/hold.ts'
import { captureAside } from '../io/captureAside.ts'

const COLOR = 'Trillion3D display color'

/** The width a texture descriptor names, whichever form the engine gave its size. */
const widthOf = (size: GPUExtent3DStrict) =>
  Array.isArray(size) ? size[0] : (size as GPUExtent3DDict).width

/** The quad drawn on a device whose verdicts on the frame targets — the out-of-memory scope that
 *  made the display colour —, from `hold` on, wait until `answer`, as a browser's come a frame or
 *  more after the frame that asked them; every other answer comes. It refuses the display colour
 *  `refused` wide, if any. */
async function slowVerdicts(refused?: number) {
  const quad = await drawnQuad()
  const { gpu } = quad
  const push = gpu.device.pushErrorScope.bind(gpu.device),
    pop = gpu.device.popErrorScope.bind(gpu.device),
    make = gpu.device.createTexture.bind(gpu.device)
  const scopes: { filter: GPUErrorFilter; targets: boolean }[] = [],
    waiting: (() => void)[] = []
  let late = false
  gpu.device.pushErrorScope = (filter) => {
    scopes.push({ filter, targets: false })
    push(filter)
  }
  gpu.device.popErrorScope = () => {
    const targets = !!scopes.pop()?.targets
    return pop().then((error) =>
      targets && late ? new Promise((done) => waiting.push(() => done(error))) : error,
    )
  }
  gpu.device.createTexture = (descriptor: GPUTextureDescriptor) => {
    const made = make(descriptor)
    if (descriptor.label !== COLOR) return made
    const scope = scopes.findLast(({ filter }) => filter === 'out-of-memory')
    if (scope) scope.targets = true
    if (widthOf(descriptor.size) === refused) raiseOutOfMemory(gpu.scopes, 'Out of memory')
    return made
  }
  const hold = () => void (late = true)
  const answer = () => {
    late = false
    for (const give of waiting.splice(0)) give()
  }
  const alive = (width: number) =>
    gpu.textures.filter((t) => t.label === COLOR && t.width === width && !gpu.destroyed.includes(t))
      .length
  return { ...quad, alive, hold, answer }
}

test('the page is never told the view is still while the verdict on its targets is in flight', () => {
  const { rt, device } = armed()
  drawFinalImage(rt, device)
  assert.equal(holdWebgpuFrame(rt, device), true)
  assert.equal(rt.run.frameHeld, true, 'nothing in flight: the still frame')
  // Targets made at once, the device's verdict on them still to come (`askNow`).
  const record = { mode: 'made', settled: false } as unknown as NonNullable<
    typeof rt.gpu.targetGrant
  >
  rt.gpu.targetGrant = record
  assert.equal(holdWebgpuFrame(rt, device), true)
  assert.equal(
    rt.run.frameHeld,
    false,
    'held, never said still: refused, the next frame draws another size',
  )
  record.settled = true
  assert.equal(holdWebgpuFrame(rt, device), true)
  assert.equal(rt.run.frameHeld, true, 'answered: the still frame again')
})

test('a view released waits for the verdict on targets made at once for it, answered on it', async (t) => {
  const { rt, hold, answer } = await slowVerdicts(16)
  const { view: side } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
  hold()
  const own = t.mock.method(side.scale, 'memoryRefused')
  renderWebgpuView(rt, side, awayCamera(), 0)
  assert.equal(side.gpu.targetGrant?.mode, 'made')
  let released = false
  const removing = removeWebgpuView(rt, side).then(() => (released = true))
  await new Promise((done) => setTimeout(done, 10))
  assert.equal(released, false, 'not released before the verdict')
  answer()
  await removing
  assert.equal(own.mock.callCount(), 1, 'refused on the view before it was released')
})

test('a capture begins once the verdict on the main view’s targets made at once came', async () => {
  const { rt, hold, answer } = await slowVerdicts()
  hold()
  rt.setup.viewport[0] = 48
  renderWebgpuPages(rt, camera())
  assert.equal(rt.gpu.targetGrant?.mode, 'made')
  let begun = false
  const capturing = captureAside(rt, { width: 8, height: 8 }, async () => void (begun = true))
  await new Promise((done) => setTimeout(done, 10))
  assert.equal(begun, false, 'not before the verdict: the switch would leave it on another view')
  answer()
  await capturing
  assert.equal(begun, true)
})

test('the pyramid alone is never asked over targets whose verdict is in flight', async () => {
  const { rt, events, alive, hold, answer } = await slowVerdicts(48)
  hold()
  rt.setup.viewport[0] = rt.setup.viewport[1] = 48
  renderWebgpuPages(rt, camera())
  const record = rt.gpu.targetGrant
  assert.equal(record?.mode, 'made')
  // The targets fit, their pyramid no longer does: another one is due.
  rt.vis.gpuHiz!.resize(rt.gpu.device!, 8, 8)
  renderWebgpuPages(rt, camera())
  assert.equal(rt.gpu.targetGrant, record, 'the verdict awaited first')
  answer()
  await record?.done
  const refused = events.filter((event) => event.phase === 'frame-targets-refused')
  assert.equal(refused.length, 1, 'the refusal said')
  assert.equal(alive(48), 0, 'the refused targets released')
})
