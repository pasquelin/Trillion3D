// The movers' list a runtime keeps (`moverList.ts`) — the list every reader binds and its
// parameters — goes with the session: its teardown gives it up (`releaseMoverList`), the two
// retired and destroyed with what the session retired, where the runtime's abort alone destroyed
// them and a teardown with no abort before it left them to the handle's sweep; a later ask makes
// them again. The list a runtime made on another device goes at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import { MOVER_LIST_BINDING } from './moverListWgsl.ts'
import { moverListBuffer, moverListRun, releaseMoverList, startMoverList } from './moverList.ts'

const LABELS = ['Trillion3D movers', 'Trillion3D movers parameters']

/** The list and the parameters `gpu` made that it still holds. */
function held(gpu: ReturnType<typeof fakeDevice>) {
  const kept = gpu.buffers.filter((buffer) => !gpu.destroyed.includes(buffer))
  return kept.filter(({ label }) => LABELS.includes(label ?? ''))
}

test("the runtime's movers' list is given up with its session, its parameters with it; a later ask makes them again", () => {
  const gpu = fakeDevice()
  const rt = {} as WebgpuPagesRuntime
  const list = moverListBuffer(rt, gpu.device)
  assert.equal(moverListBuffer(rt, gpu.device), list, 'one a runtime')
  assert.equal(held(gpu).length, 2, 'the list and its parameters')
  releaseMoverList(rt)
  destroyAllRetired(gpu.device)
  assert.deepEqual(held(gpu), [], 'both destroyed')
  assert.notEqual(moverListBuffer(rt, gpu.device), list, 'made again at the next ask')
  assert.equal(held(gpu).length, 2, 'with parameters of its own')
  releaseMoverList(rt)
  destroyAllRetired(gpu.device)
  assert.deepEqual(held(gpu), [], 'let go again')
})

test('the list a runtime made on another device goes at once, no submit waited for', () => {
  const [before, now] = [fakeDevice(), fakeDevice()]
  const rt = {} as WebgpuPagesRuntime
  moverListBuffer(rt, before.device)
  moverListBuffer(rt, now.device)
  assert.deepEqual(held(before), [], 'the device before holds none')
  assert.equal(held(now).length, 2, 'the device now holds its own')
  releaseMoverList(rt)
  destroyAllRetired(now.device)
})

// Review of #1874, #3 (#1867): the listing ran only where a world moved. Red before: no run where a character is animated in place alone.
test('the listing runs where a pose moved in place alone, over the table of the trace made for the image, and not where nothing moved', async () => {
  const { device, bindGroups } = fakeDevice()
  startMoverList(device)
  await new Promise((done) => setTimeout(done))
  const table = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE })
  const [nodes, frames, worlds, tree, previous] = Array.from({ length: 5 }, () =>
    device.createTexture({ size: [4, 4], format: 'rgba32uint', usage: 4 }).createView(),
  )
  const views = { nodes, frames, worlds, tree }
  const pose = { at: undefined as number | undefined }
  const rays = { frame: 3, sceneTrace: { table, movingPoses: () => pose.at } }
  const selection = { posesMoving: false, previous, cutTables: () => ({ views }) }
  const rt = {
    run: { frame: 3, gpuSelection: selection, gate: { cam: { eye: [0, 0, 0] } } },
    layout: { selectionRoots: [{}] },
    surfaceAtlas: { lighting: { rays } },
  } as unknown as WebgpuPagesRuntime
  const boundPoses = () => {
    const entries = bindGroups.at(-1)!.entries as { binding: number; resource: GPUBufferBinding }[]
    return entries.find(({ binding }) => binding === MOVER_LIST_BINDING.poses)!.resource.buffer
  }
  assert.equal(moverListRun(rt, device), undefined, 'nothing moved')
  pose.at = 40
  assert.ok(moverListRun(rt, device), 'a pose moved in place')
  assert.equal(boundPoses(), table)
  // The trace of another image: its marks are not this one's.
  rays.frame = 2
  assert.equal(moverListRun(rt, device), undefined)
  selection.posesMoving = true
  assert.ok(moverListRun(rt, device), 'a world moved')
  assert.notEqual(boundPoses(), table, 'a stand-in no word of is read')
  releaseMoverList(rt)
  destroyAllRetired(device)
})
