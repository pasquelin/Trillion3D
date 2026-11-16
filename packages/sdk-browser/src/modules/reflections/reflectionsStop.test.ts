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
import { surfaceHitReads } from '../../lighting/surfaceCache/frame.ts'
import { releaseReflections } from './release.ts'
import { GRID, held, type Session, tracedWorld, until } from './tracedWorld.fixture.ts'

/** The reflections' resources by their labels: the view's, the trace's, the see-through surfaces'. */
const REFLECTIONS = /^Trillion3D (reflection|traced translucency)/

/** The textures and buffers of the reflections `session`'s device made and has not destroyed. */
const alive = ({ gpu }: Session) =>
  [...gpu.textures, ...gpu.buffers].filter(
    (made) => REFLECTIONS.test(made.label ?? '') && !gpu.destroyed.includes(made),
  )

test('the stop gives back every resource the trace made, whatever its label: none left once destroyed', async (t) => {
  // What a session holds of the reflections that never traced: its view staged, traced by none.
  const quiet = litSession({ reflectionsGate: { drawn: false } } as never)
  t.after(() => quiet.close())
  await quiet.backend.prepare()
  await draw(quiet.backend, 3)
  // What the device keeps for every session on it, which no module's stop gives back: the stand-ins
  // a ray's hits bind where the session holds no surface cache (`surfaceHitReads`), made once in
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
  const rt = { gpu: share, vis: {}, views } as unknown as WebgpuPagesRuntime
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
