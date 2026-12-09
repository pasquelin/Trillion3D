// A capture redone a face per image (`redoFace`) makes the very cube a capture made whole does
// (`capture`): the same cameras face by face, the same face copies — the colour and the distance
// each face is written to, with the same block —, the same distances copied into the same layer and
// the same passes of mips, filter and diffuse light over the scratch cube once its six faces are
// there. Read on the fake device: the host hands each camera's lit image and depth to the copy.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneCaptureHost } from '../sky/kit.fixture.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { landUntil } from '../../lighting/deferred/swapIn.fixture.ts'
import { createCubeCaptures } from './capture.ts'
import { changedAt, hall, run } from './captureRedo.fixture.ts'
import { touch, untouched } from './reach.ts'
import { attachmentUsage } from '../../gpu/core/attachmentTexture.ts'

const only = { ...run, captures: [hall] }

/** Captures of `hall` alone on a gated device whose host draws each camera — a lit image and a depth
 *  handed to the copy —, and what a run of them encodes from a mark on (`since`). */
async function drawn() {
  const gpu = gatedDevice()
  const captures = createCubeCaptures(gpu.device, {
    failed: (error) => assert.fail(String(error)),
    landed: () => {},
    captured: () => {},
    due: () => {},
  })
  await landUntil(gpu.land, () => !pipelinesCompiling(gpu.device))
  const image = (label: string) =>
    gpu.device
      .createTexture({
        label,
        size: { width: 64, height: 64 },
        format: 'rgba16float',
        usage: attachmentUsage(),
      })
      .createView()
  const lit = image('lit'),
    depth = image('depth')
  const cameras: string[] = []
  const host: SceneCaptureHost = {
    captureHdrViews: async (job) => {
      for (const [at, camera] of job.cameras.entries()) {
        cameras.push([...camera.matrix.elements].join())
        const encoder = gpu.device.createCommandEncoder()
        job.copy(encoder, lit, [64, 64], [64, 64], at, depth)
        gpu.device.queue.submit([encoder.finish()])
      }
    },
  }
  const mark = () => ({
    passes: gpu.passes.length,
    copies: gpu.textureCopies.length,
    computes: gpu.computePasses.length,
    writes: gpu.writes.length,
    cameras: cameras.length,
  })
  /** What was encoded since `from`: each face copy's targets and block offset, the copy blocks
   *  written, the texture copies and the compute passes. */
  const since = (from: ReturnType<typeof mark>) => ({
    cameras: cameras.slice(from.cameras),
    copies: gpu.passes
      .slice(from.passes)
      .filter((p) => p.label === 'Trillion3D cube capture copy')
      .map((p) => ({
        targets: p.colors.map((c) => {
          const view = c!.view as unknown as GPUTextureViewDescriptor & { texture: GPUTexture }
          return `${view.texture.label}@${view.baseArrayLayer}`
        }),
        offsets: p.commands.filter(([name]) => name === 'setBindGroup').map(([, a]) => a[2]),
      })),
    blocks: gpu.writes
      .slice(from.writes)
      .filter((w) => w.buffer.label === 'Trillion3D cube capture copy blocks')
      .map((w) => `${w.offset}:${[...new Float32Array((w.data as Float32Array).buffer)].join()}`),
    distances: gpu.textureCopies
      .slice(from.copies)
      .map((c) => JSON.stringify([c.to.origin, c.size])),
    computes: gpu.computePasses.slice(from.computes).map((p) => p.label),
  })
  return { captures, host, mark, since }
}

test('a capture redone a face per image makes the cube a capture made whole does', async () => {
  const whole = await drawn()
  const wholeFrom = whole.mark()
  assert.equal(whole.captures.due(only), true)
  await whole.captures.run(whole.host)
  const made = whole.since(wholeFrom)

  const redone = await drawn()
  assert.equal(redone.captures.due(only), true)
  await redone.captures.run(redone.host)
  const redoFrom = redone.mark()
  redone.captures.touched(changedAt(2), only.captures)
  for (let face = 0; face < 6; face++) {
    assert.equal(redone.captures.due(only), true)
    await redone.captures.run(redone.host)
  }
  assert.equal(redone.captures.due(only), false)
  const again = redone.since(redoFrom)

  assert.equal(made.cameras.length, 6)
  assert.deepEqual(again.cameras, made.cameras, 'the same camera, face by face')
  assert.equal(made.copies.length, 6)
  assert.deepEqual(again.copies, made.copies, 'the same face copies, colour and distance')
  assert.deepEqual(again.blocks, made.blocks, 'the same copy blocks')
  assert.deepEqual(again.distances, made.distances, 'the distances into the same layer')
  assert.deepEqual(again.computes, made.computes, 'the same mips, filter and diffuse light')
  whole.captures.dispose((held) => held.destroy())
  redone.captures.dispose((held) => held.destroy())
})

test('two captures redone a face per image each make their own cube, into their own layer', async () => {
  const whole = await drawn()
  const wholeFrom = whole.mark()
  for (let made = 0; made < 2; made++) {
    assert.equal(whole.captures.due(run), true)
    await whole.captures.run(whole.host)
  }
  const made = whole.since(wholeFrom)

  const redone = await drawn()
  for (let made = 0; made < 2; made++) {
    redone.captures.due(run)
    await redone.captures.run(redone.host)
  }
  const redoFrom = redone.mark()
  const everywhere = untouched()
  touch(everywhere, undefined)
  redone.captures.touched(everywhere, run.captures)
  for (let face = 0; face < 12; face++) {
    assert.equal(redone.captures.due(run), true)
    await redone.captures.run(redone.host)
  }
  const again = redone.since(redoFrom)
  assert.deepEqual(again.cameras, made.cameras, 'the same cameras, capture by capture')
  assert.deepEqual(again.copies, made.copies)
  assert.deepEqual(again.distances, made.distances, 'each into its own layer')
  assert.deepEqual(again.computes, made.computes)
  whole.captures.dispose((held) => held.destroy())
  redone.captures.dispose((held) => held.destroy())
})
