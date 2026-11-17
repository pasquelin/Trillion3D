// What the guide pass holds for each view: the group binding a packing's uniform to a view's depth,
// made once a depth and kept while it lives — views that take turns each image make none again —,
// and the buffers of a camera's own guides, dropped once no view looks through that camera.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { families } from '../../session/host/families.ts'
import { createGuideSet } from './guideSet.ts'
import { createWebgpuGuidePass, type GuideViewer } from './guidePass.ts'

/** A gate no landing is heard by: these images are drawn before the session's first. */
const NO_GATE: LandingGate = { resourcesChanged() {} }

await families.guides.load()

const identity = Float64Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0))
const color = { color: true } as unknown as GPUTextureView

/** A pass and a set on the kit's device, and `encode`, which draws one view's image through its
 *  own `depth`. */
async function rig() {
  const gpu = fakeDevice()
  const encoder = gpu.device.createCommandEncoder()
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(gpu.device, NO_GATE)
  await pipelinesSettled(gpu.device)
  const encode = (viewer: GuideViewer, depth: GPUTextureView) =>
    pass.encode(
      encoder,
      guides,
      color,
      depth,
      { viewProjection: identity },
      [8, 4],
      1,
      [0, 0],
      undefined,
      viewer,
    )
  return { gpu, guides, pass, encode }
}

test('views that take turns each image bind each its own depth once, never again', async () => {
  const { gpu, guides, encode } = await rig()
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  const left = { camera: undefined, key: {} },
    right = { camera: undefined, key: {} }
  const depths = [{ left: true }, { right: true }] as unknown as GPUTextureView[]
  for (let image = 0; image < 3; image++) {
    encode(left, depths[0]!)
    encode(right, depths[1]!)
  }
  assert.equal(gpu.draws.length, 6, 'each view draws the shared segment each image')
  assert.equal(gpu.bindGroups.length, 2, 'one group a depth: the shared packing’s, made once each')
})

test('a camera’s own buffers go once no view looks through it: its views turned away or left', async () => {
  const { gpu, guides, pass, encode } = await rig()
  const a = new Camera('perspective'),
    b = new Camera('perspective')
  const depth = { depth: true } as unknown as GPUTextureView
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  guides.lines({ positions: [0, 1, 0, 1, 1, 0], camera: a })
  guides.lines({ positions: [0, 2, 0, 1, 2, 0], camera: b })
  /** The buffers the pass makes while `run` draws. */
  const madeBy = (run: () => void) => {
    const before = gpu.buffers.length
    run()
    return gpu.buffers.slice(before) as unknown as GPUBuffer[]
  }
  const gone = (made: GPUBuffer[]) => made.every((buffer) => gpu.destroyed.includes(buffer))
  madeBy(() => encode({ camera: undefined, key: {} }, depth))
  const first = { camera: a, key: {} },
    second = { camera: a, key: {} }
  const ofA = madeBy(() => encode(first, depth))
  assert.equal(ofA.length, 2, 'a’s uniform and instances')
  encode(second, depth)
  const ofB = madeBy(() => encode({ camera: b, key: first.key }, depth))
  assert.equal(ofB.length, 2)
  assert.ok(!ofA.some((buffer) => gpu.destroyed.includes(buffer)), 'a view still looks through a')
  pass.releaseView(second.key)
  assert.ok(gone(ofA), 'its last view left: a’s buffers go')
  assert.ok(!gone(ofB))
  pass.releaseView(first.key)
  assert.ok(gone(ofB), 'and b’s with the view through it')
  const third = { camera: a, key: {} }
  const again = madeBy(() => encode(third, depth))
  assert.equal(again.length, 2, 'a view through a again: its buffers made again')
  assert.equal(gpu.draws.at(-1)!.instanceCount, 1, 'and its guide drawn')
  const bound = gpu.bindGroups.at(-1)!.entries as GPUBindGroupEntry[]
  assert.ok(
    again.includes((bound[0]!.resource as GPUBufferBinding).buffer),
    'through the same depth, a group of its new uniform',
  )
  encode({ camera: b, key: third.key }, depth)
  assert.ok(gone(again), 'its one view turned to b: a’s buffers go at once')
})
