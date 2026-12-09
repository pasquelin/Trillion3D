// What the split's frame does (`frontSplit.test.ts` holds what its stages are): on a device of
// WebGPU's default colour bytes an image draws the lit layer in two passes over the same runs, said
// once a session; a device that holds them draws one pass and says nothing; no frame chooses the split.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commandArgs, type FakePass } from '../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { createFrontStages } from './frontStage.ts'
import { encodeFrontRuns } from './frontPass.ts'
import { setLimit } from './frontSplit.fixture.ts'
import { createFrontLayer } from '../lighting/reflections/frontLayer.ts'
import { FRONT_TILE_GROUP } from '../lighting/reflections/frontTiles.ts'
import { HIZ_LEVEL0_FORMAT } from '../visibility/hiz/gpu/level0.ts'
import { TRANSPARENT_FRONT_PASS } from '../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { attachmentUsage } from '../gpu/core/attachmentTexture.ts'

/** A frame's front runs on a kit device holding `bytes` colour bytes a sample: the lit layer's stages and
 *  layer made on it, two runs of the plan (two culls), the items group a stand-in; `image` draws one
 *  image's front runs (`encodeFrontRuns`) and gives the render passes it encoded. */
function frontFrame(bytes: number) {
  const made = fakeDevice({ limits: { maxColorAttachmentBytesPerSample: bytes } })
  const { device } = made
  const stages = createFrontStages(device)
  const front = createFrontLayer(device, 8, 8, true)
  const level0 = device.createTexture({
    size: [8, 8],
    format: HIZ_LEVEL0_FORMAT,
    usage: attachmentUsage(),
  })
  const hiz = level0.createView()
  const args = device.createBuffer({
    size: 64,
    usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
  })
  const told: { phase: string; details: unknown }[] = []
  const rt = {
    gpu: { targetSize: [8, 8] },
    run: { gpuDrawCalls: 0 },
    diag: {
      engineDiagnostic: (phase: string, _: string, details: unknown) =>
        void told.push({ phase, details }),
    },
    // Two own slots of the main view (`slotMayDraw`), of ranks 0 and 1.
    blendState: {
      runCount: 2,
      argsBuffer: args,
      slotPipelines: [0, 1],
      planRegion: { args: 0 },
      maxPlanEntries: 4,
      slotOwns: [0, 1],
      ownSeeds: [0, 1],
      seeds: [0, 0],
      drawsPacked: new Uint32Array(8),
      frameViews: [{ exclude: 1 << 5, require: 0 }],
    },
  } as unknown as WebgpuPagesRuntime
  const image = async () => {
    const set = stages(3)
    await set.prepare()
    const encoder = device.createCommandEncoder()
    const descriptor = front.begin(1, hiz, 3, { targetBytes: 0 }, !!set.base)
    const from = made.passes.length
    encodeFrontRuns(rt, device, encoder, front, descriptor, {
      set,
      cutSet: undefined,
      tiles: front.tiles,
      group: {} as GPUBindGroup,
    })
    return made.passes.slice(from)
  }
  return { device, rt, front, hiz, told, image }
}

const viewsOf = (pass: FakePass) => pass.colors.map((color) => color?.view)
/** The fragment entry of a pipeline a pass set (a kit pipeline is its descriptor). */
const entryOfSet = ([pipeline]: unknown[]) =>
  (pipeline as GPURenderPipelineDescriptor).fragment!.entryPoint
/** The fragment entries a pass drew with, and the indirect arguments it drew, in order. */
const drawnBy = (pass: FakePass) => ({
  entries: [...new Set(commandArgs(pass.commands, 'setPipeline').map(entryOfSet))],
  offsets: commandArgs(pass.commands, 'drawIndirect').map(([, offset]) => offset),
})
const bindsTiles = (pass: FakePass, mask: GPUBindGroup) =>
  commandArgs(pass.commands, 'setBindGroup').some(
    ([index, group]) => index === FRONT_TILE_GROUP && group === mask,
  )

test("on a device of WebGPU's default colour bytes an image draws the lit layer in two passes over the same runs, its five targets all written, said once a session", async () => {
  const { image, front, hiz, told, rt } = frontFrame(32)
  const passes = await image()
  assert.equal(passes.length, 2)
  const [first, second] = passes
  const { flags, normals, lobes, depth } = front.views
  const base = front.surface!.baseView
  assert.deepEqual(viewsOf(first), [hiz, flags, normals, lobes])
  assert.deepEqual(viewsOf(second), [base])
  // The five targets of the one pass, each written by one of the two.
  assert.deepEqual([...viewsOf(first), ...viewsOf(second)], [hiz, flags, normals, lobes, base])
  for (const pass of passes) {
    assert.equal(pass.label, TRANSPARENT_FRONT_PASS, "timed as the front pass's")
    // Over the layer's depth, loaded and kept: the second tests what the first wrote.
    assert.deepEqual(pass.depth, { view: depth, depthLoadOp: 'load', depthStoreOp: 'store' })
    assert.ok(bindsTiles(pass, front.tiles!.maskGroup), "on the first pass's groups")
  }
  const one = drawnBy(first),
    two = drawnBy(second)
  assert.deepEqual(one.entries, ['fsFront'])
  assert.deepEqual(two.entries, ['fsFrontBase'])
  assert.equal(one.offsets.length, 2, 'both runs drawn')
  assert.deepEqual(two.offsets, one.offsets, 'the same runs, in the same order')
  assert.equal(rt.run.gpuDrawCalls, 4)
  assert.deepEqual(told, [
    { phase: 'front-layer-split', details: { kind: 'warning', bytes: 40, limit: 32 } },
  ])
  await image()
  assert.equal(told.length, 1, 'said once a session')
})

test("a device that holds the lit layer's colour bytes draws it in the one pass, as before, and says nothing", async () => {
  const { image, front, hiz, told, rt } = frontFrame(64)
  const passes = await image()
  assert.equal(passes.length, 1)
  const { flags, normals, lobes } = front.views
  assert.deepEqual(viewsOf(passes[0]), [hiz, flags, normals, lobes, front.surface!.baseView])
  assert.deepEqual(drawnBy(passes[0]).entries, ['fsFront'])
  assert.equal(rt.run.gpuDrawCalls, 2)
  assert.deepEqual(told, [])
})

test('an image draws the passes its stages were made for: the split is never chosen by a frame', async () => {
  // The device's limit raised once the stages were made: a frame that read it would draw one pass.
  const { image, device } = frontFrame(32)
  setLimit(device, 64)
  assert.equal((await image()).length, 2)
})
