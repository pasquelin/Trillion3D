// What the traced reflections module's stop gives back of a view beside the opaque surface's grids:
// the front layer's grids past a texel (`FrontLayer.releaseGrids`: made a texel again, retired, their
// bytes taken off the view's count, made again by the next reflecting pass), each closure's grids
// past the first (`ClosureSide.releaseGrids`), and the meshes' grid the trace's fields stage made of
// its own (`ReflectionTrace.releaseMeshes`) — never one the screen probes' store lends it —, which the
// trace's disposal gives back too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { createClosureSides } from './closureSides.ts'
import { frontLayerRig } from './frontDepth.fixture.ts'
import { gridBytes } from './grids.ts'
import { createReflectionTrace } from './traceState.ts'

installGpuGlobals()

test("the front layer's grids are given back a texel, retired, their bytes taken off; made again by the next reflecting pass", () => {
  const { gpu, device, layer, bytes, front } = frontLayerRig()
  assert.equal(layer.releaseGrids(bytes), false, 'a texel: nothing to give back')
  // A reflecting layer's pass (outputs 1): the grids at the view's size.
  layer.begin(1, front, 1, bytes)
  const grown = layer.grids
  assert.deepEqual(grown.pixels, [8, 4])
  const counted = bytes.targetBytes
  assert.equal(layer.releaseGrids(bytes), true)
  assert.deepEqual(layer.grids.pixels, [1, 1], 'a texel again')
  assert.equal(
    counted - bytes.targetBytes,
    gridBytes(8, 4) - gridBytes(1, 1),
    'its bytes taken off',
  )
  const textures = grown.textures as unknown[]
  assert.equal(
    textures.some((made) => gpu.destroyed.includes(made as never)),
    false,
    'retired',
  )
  destroyRetired(device)
  assert.equal(
    textures.every((made) => gpu.destroyed.includes(made as never)),
    true,
    'destroyed',
  )
  layer.begin(2, front, 1, bytes)
  assert.deepEqual(layer.grids.pixels, [8, 4], 'made again by the next reflecting pass')
})

test("a closure's grids are given back, made again by the next read", () => {
  const { device } = fakeDevice()
  const target = device.createTexture({
    size: [8, 4, 4],
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const [side] = createClosureSides(device, 8, 4, 2, target, 2).sides
  const given: unknown[] = []
  assert.equal(
    side!.releaseGrids((grids) => given.push(grids)),
    false,
    'none made yet',
  )
  const made = side!.grids
  assert.equal(
    side!.releaseGrids((grids) => given.push(grids)),
    true,
  )
  assert.deepEqual([given.length, given[0] === made], [1, true])
  assert.notEqual(side!.grids, made, 'made again by the next read')
})

test("a closure's stop leaves its layers of the target unwritten: the first closure's are copied in again after a start", () => {
  const { device } = fakeDevice()
  const target = device.createTexture({
    size: [8, 4, 4],
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const [side] = createClosureSides(device, 8, 4, 2, target, 2).sides
  void side!.grids
  side!.written = true
  side!.releaseGrids(() => {})
  assert.equal(side!.written, false)
})

test("the meshes' grid the trace made of its own is given back, never one the screen probes lend", () => {
  const { device } = fakeDevice()
  const traced = createReflectionTrace(device, 8, 4, {} as never)
  const disposed: string[] = []
  const view = (name: string) => ({ dispose: () => void disposed.push(name) }) as never
  const given: unknown[] = []
  traced.meshes.grid.view = view('own')
  const before = traced.meshes
  assert.equal(
    traced.releaseMeshes((made) => given.push(made)),
    true,
  )
  assert.equal(given.length, 1)
  assert.notEqual(traced.meshes, before, 'the stage made anew')
  assert.equal(traced.meshes.grid.view, undefined)
  // A view whose screen probes keep a grid reads theirs (`reflectionMeshesOf`): theirs to give back.
  traced.meshes.grid = { view: view('lent'), why: undefined }
  assert.equal(
    traced.releaseMeshes((made) => given.push(made)),
    false,
  )
  traced.meshes.grid.view = view('own again')
  traced.dispose()
  assert.deepEqual(disposed, ['own again'], 'the disposal gives back its own alone')
})
