// The traced reflections module's stop gives back every resource the trace made of a session, by
// whatever label: what a session holds of the reflections once it traced and stopped is what a
// session that never traced holds — the front layer's grids past a texel, each closure's past the
// first and the meshes' grid the trace's fields stage made among them. Retired, they are destroyed
// once no image may name them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { draw, litSession } from '../../frame/slots/passSlot.fixture.ts'
import { destroyAllRetired, destroyRetired } from '../../gpu/core/frameRetire.ts'
import { createScreenReflection } from '../../lighting/reflections/gpu.ts'
import { createViewProbeStore } from '../../lighting/bounce/screen/store.ts'
import { surfaceHitReads } from '../../lighting/surfaceAtlas/frame.ts'
import { releaseReflections } from './release.ts'
import { GRID, held, type Session, tracedWorld, until } from './tracedWorld.fixture.ts'
import { madeAlive } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'

/** The reflections' resources by their labels: the view's, the trace's, the see-through surfaces'. */
const REFLECTIONS = /^Trillion3D (reflection|traced translucency)/

/** The textures and buffers of the reflections `session`'s device made and has not destroyed. */
const alive = ({ gpu }: Session) => madeAlive(gpu, REFLECTIONS, [...gpu.textures, ...gpu.buffers])

test('the stop gives back every resource the trace made, whatever its label: none left once destroyed', async (t) => {
  // What a session holds of the reflections that never traced: its view staged, traced by none.
  const quiet = litSession({ reflectionsGate: { drawn: false } } as never)
  t.after(() => quiet.close())
  await quiet.backend.prepare()
  await draw(quiet.backend, 3)
  // What the device keeps for every session on it, which no module's stop gives back: the stand-ins
  // a ray's hits bind where the session holds no surface atlas (`surfaceHitReads`), made once in
  // the device's tenure (`deviceTenure.ts`) by the first pass that casts rays — the trace here.
  surfaceHitReads(quiet.rt, quiet.rt.gpu.device!)
  const untraced = new Set(alive(quiet).map(({ label }) => label))
  const world = tracedWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await until(session, () => held(session).grids > 0)
  const traced = alive(session).filter(({ label }) => !untraced.has(label))
  assert.ok(
    traced.some(({ label }) => label === GRID),
    'the trace made its grids, and what else it holds',
  )
  world.modules.page.set('reflections', false)
  destroyAllRetired(session.rt.gpu.device!)
  const left = traced.filter((made) => !session.gpu.destroyed.includes(made))
  assert.deepEqual(
    left.map(({ label }) => label),
    [],
    'every one given back',
  )
})

test("the stop gives back a view's front layer's grids past a texel, each closure's grids and the meshes' grid the trace made", () => {
  const gpu = fakeDevice()
  const { device } = gpu
  // A view of transparents and of two closures a pixel.
  const reflection = createScreenReflection(device, 8, 4, true, false, 2)
  const share = { device, reflection, targetBytes: 1 << 20 }
  const main = {}
  const views = { main, active: main, persistent: [] }
  const rt = {
    gpu: share,
    vis: {},
    views,
    context: {},
    bounce: {},
  } as unknown as WebgpuPagesRuntime
  const front = device
    .createTexture({ size: [8, 4], format: 'r32float', usage: GPUTextureUsage.RENDER_ATTACHMENT })
    .createView()
  // A reflecting layer's pass: its grids at the view's size.
  reflection.front.begin(1, front, 1, share)
  const frontGrids = reflection.front.grids
  const closureGrids = reflection.closureSides.sides[0]!.grids
  const disposed: string[] = []
  reflection.traced.meshes.grid.view = { dispose: () => void disposed.push('meshes') } as never
  assert.equal(releaseReflections(rt), true)
  destroyRetired(device)
  const destroyed = (grids: { textures: unknown[] }) =>
    grids.textures.every((made) => gpu.destroyed.includes(made as never))
  assert.deepEqual(reflection.front.grids.pixels, [1, 1], "the front layer's a texel again")
  assert.deepEqual([destroyed(frontGrids), destroyed(closureGrids)], [true, true], 'destroyed')
  assert.deepEqual(disposed, ['meshes'], "the meshes' grid given back")
})

/** A session of one view whose reflections cull the meshes through the view probes' store's grid
 *  (`reflectionMeshesOf`), the bounce module on or off (`bounceGate`), and what was disposed. */
function borrowingSession(bounceOn: boolean) {
  const { device } = fakeDevice()
  const reflection = createScreenReflection(device, 8, 4, false, false, 1)
  const share = { device, reflection, targetBytes: 0 }
  const main = {}
  const views = { main, active: main, persistent: [] }
  const screen = createViewProbeStore()
  const disposed: string[] = []
  screen.meshes.grid.view = { dispose: () => void disposed.push('lent') } as never
  reflection.traced.borrowMeshes(screen.meshes.grid)
  const rt = {
    gpu: share,
    vis: {},
    views,
    context: { bounceGate: { drawn: bounceOn } },
    bounce: { screen },
  } as unknown as WebgpuPagesRuntime
  return { rt, device, screen, disposed }
}

test("the stop gives back the store's grid the reflections culled through once the bounce is off; never while it runs", () => {
  const off = borrowingSession(false)
  assert.equal(releaseReflections(off.rt), true)
  destroyRetired(off.device)
  assert.deepEqual(off.disposed, ['lent'], 'the lender off: given back')
  assert.equal(off.screen.meshes.grid.view, undefined)
  const on = borrowingSession(true)
  releaseReflections(on.rt)
  destroyRetired(on.device)
  assert.deepEqual(on.disposed, [], 'the bounce culls through it still: kept')
  assert.notEqual(on.screen.meshes.grid.view, undefined)
})

test("borrowing the store's grid gives back the one the stage made of its own", () => {
  const { device } = fakeDevice()
  const { traced } = createScreenReflection(device, 8, 4, false, false, 1)
  const disposed: string[] = []
  traced.meshes.grid.view = { dispose: () => void disposed.push('own') } as never
  const screen = createViewProbeStore()
  traced.borrowMeshes(screen.meshes.grid)
  traced.borrowMeshes(screen.meshes.grid)
  assert.equal(traced.meshes.grid, screen.meshes.grid)
  destroyRetired(device)
  assert.deepEqual(disposed, ['own'], 'retired once')
  assert.equal(
    traced.releaseMeshes(() => assert.fail('nothing of its own left')),
    false,
  )
})
