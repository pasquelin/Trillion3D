// A node's preview with no world (`previewProgram.ts`, `previewRun.ts`): the node's value at each
// pixel of a unit square, its program run here in JavaScript as the shader reads it, and on a
// device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { CallGraph } from '../../../../../sdk-core/src/world/material/graph/calls.ts'
import type { Pin } from '../../../../../sdk-core/src/world/material/graph/graph.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { collectUntil } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { shaderRun } from '../../texture/shaderRun.fixture.ts'
import { texture } from '../../live/index.ts'
import { PREVIEW_TEXTURES, previewProgram } from './previewProgram.ts'
import { displayBytes, previewGraphNode } from './previewRun.ts'
import { pipelinesKept } from '../../../gpu/core/pipelineCache.ts'
import { dropCaptureRing } from '../../../gpu/core/heldReadback.ts'
import { ReadbackRefused } from '../../../gpu/core/readbackRing.ts'

/** The colour the preview of `pin` gives at pixel (`x`, `y`) of a `width` × `height` image. */
function pixel(graph: CallGraph, pin: Pin, x: number, y: number, width = 4, height = 2) {
  const { code, values, compiled } = previewProgram(graph, pin)
  const rows = Math.max(compiled.slots.vectors.length, 1)
  const floats = new Float32Array(values)
  const v = Array.from({ length: rows }, (_, at) => [...floats.slice(at * 4, at * 4 + 4)])
  const run = shaderRun<{ previewPixel(id: number[]): number[] }>(code, ['previewPixel'], {
    previewFrame: { size: [width, height], time: 0.5, realTime: 0.5 },
    previewValues: { v, t: [[0, 0, 0, 0]] },
    mgNeighbour: [],
  })
  return run.previewPixel([x, y]).map((c) => Math.round(c * 1e4) / 1e4)
}

test('a preview shows a node’s value at each pixel of a unit square: its coordinate the pixel’s place, v down', () => {
  const g = material.graph('surface')
  const uv = g.texCoord(0)
  assert.deepEqual(pixel(g, uv, 0, 0), [0.125, 0.25, 0, 1])
  assert.deepEqual(pixel(g, uv, 3, 1), [0.875, 0.75, 0, 1])
  const world = g.worldPosition()
  assert.deepEqual(pixel(g, world, 3, 1), [0.875, 0.25, 0, 1], 'its point faces the camera')
  assert.deepEqual(pixel(g, g.time(), 0, 0), [0.5, 0.5, 0.5, 1], 'a scalar is grey')
})

test('a preview reads the graph’s own values, and a function previewed alone its inputs’ previews', () => {
  const g = material.graph('surface')
  const tint = g.vectorParameter('tint', [0.5, 0.5, 0.5, 1])
  g.set('tint', [0.25, 0.5, 0.75, 1])
  assert.deepEqual(pixel(g, tint, 1, 1), [0.25, 0.5, 0.75, 1])
  const fn = material.function('Halve')
  const input = fn.functionInput('v', { type: 'f3', value: [1, 0.5, 0.25] })
  const half = fn.multiply(input, 0.5)
  fn.output('out', half)
  assert.deepEqual(pixel(fn, half, 0, 0), [0.5, 0.25, 0.125, 1])
  const called = material.graph('surface')
  const { out } = called.call(fn, { v: called.constant(0.5, 0.5, 0.5) })
  assert.deepEqual(pixel(called, out, 0, 0), [0.25, 0.25, 0.25, 1], 'through a call')
  assert.throws(() => previewProgram(g, { node: 9, output: 0 }), /names a node of the graph/)
  const scene = material.graph('postProcess')
  assert.throws(
    () => previewProgram(scene, scene.sceneTexture()),
    /sceneTexture has no value in the surface domain/,
    'a preview has no scene',
  )
})

test('the display bytes of a preview are its values encoded sRGB, held to [0, 1], opaque', () => {
  const bytes = displayBytes(new Float32Array([0, 0.5, 1, 1, -1, 2, 0.0031308, 0]))
  assert.deepEqual([...bytes], [0, 188, 255, 255, 0, 255, 10, 255])
})

test('a preview runs on the device it is given, its pipeline once a program, its buffers let go, read back through the capture ring', async () => {
  const { device, computePipelines, destroyed, dispatches, buffers } = fakeDevice()
  const g = material.graph('surface')
  const uv = g.texCoord(0)
  const first = await previewGraphNode(g, uv, { device, width: 3, height: 2 })
  assert.deepEqual(
    [first.width, first.height, first.values.length, first.data.length],
    [3, 2, 24, 24],
  )
  await previewGraphNode(g, uv, { device, width: 3, height: 2, time: 2 })
  assert.equal(computePipelines.length, 1, 'one pipeline for the program')
  assert.deepEqual(
    dispatches.map((d) => d.entryPoint),
    ['previewMain', 'previewMain'],
  )
  assert.equal(destroyed.length, 6, 'three buffers a preview')
  const staging = buffers.filter((made) => made.usage & GPUBufferUsage.MAP_READ)
  assert.equal(staging.length, 1, 'one staging buffer, the device capture ring’s, for both')
  await assert.rejects(previewGraphNode(g, uv, { device, width: 0 }), /1 to 2048 pixels/)
})

// The session's device let its capture ring go while the preview's read mapped: nothing was read,
// and the preview says so by name, never as a field of nothing.
test('a preview whose read its device’s capture ring let go mid-flight is refused by name', async () => {
  const { device } = fakeDevice()
  const make = device.createBuffer.bind(device)
  device.createBuffer = (descriptor) => {
    const made = make(descriptor)
    if (!(descriptor.usage & GPUBufferUsage.MAP_READ)) return made
    const map = made.mapAsync.bind(made)
    made.mapAsync = async (...args) => {
      const mapped = await map(...args)
      dropCaptureRing(device)
      return mapped
    }
    return made
  }
  const g = material.graph('surface')
  await assert.rejects(
    previewGraphNode(g, g.texCoord(0), { device, width: 2, height: 2 }),
    (error) => error instanceof ReadbackRefused && /^READBACK_CUT_SHORT: /.test(error.message),
  )
})

// An editor previews a node at each edit, each edit a program: a preview's pipeline is its program's,
// never the device's for its life (`cachedBuild`'s owner), and is let go once the program is, kept a
// while for the next ask (`lingerPipelines`).
test('a preview’s pipeline goes with its program, kept a while once the program was let go', async () => {
  const { device, computePipelines } = fakeDevice()
  const g = material.graph('surface')
  const shown = g.constant(0.125, 0.25, 0.375)
  await previewGraphNode(g, shown, { device, width: 1, height: 1 })
  const program = new WeakRef(previewProgram(g, shown).compiled)
  await previewGraphNode(g, shown, { device, width: 1, height: 1 })
  assert.equal(computePipelines.length, 1, 'kept while its program is')
  // Other nodes previewed: the programs kept move on, and the first is let go.
  let edits = 0
  while (program.deref() && edits < 4096) {
    for (let k = 0; k < 64; k++, edits++) {
      const h = material.graph('surface')
      previewProgram(h, h.constant(edits / 8192))
    }
    await collectUntil(() => !program.deref(), 3, 1)
  }
  assert.equal(program.deref(), undefined, 'the program let go')
  // The finalizers run in tasks of their own.
  assert.ok(await collectUntil(() => pipelinesKept(device).held === 0, 20, 5), 'let go with it')
  assert.equal(pipelinesKept(device).kept, 1, 'kept a while')
  await previewGraphNode(g, shown, { device, width: 1, height: 1 })
  assert.equal(computePipelines.length, 1, 'previewed again meanwhile, found made')
})

test('a preview that reads a texture binds it with its mips at its rank, a blank texture past it, and lets both go', async () => {
  const { device, bindGroups, textures, destroyed } = fakeDevice()
  const map = texture.data(new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]), 2, 1)
  const g = material.graph('surface')
  const read = g.textureSample(map)
  const preview = await previewGraphNode(g, read, { device, width: 2, height: 2 })
  assert.equal(preview.values.length, 16)
  const group = bindGroups.at(-1)!
  assert.equal([...group.entries].length, 3 + 2 * PREVIEW_TEXTURES)
  assert.equal(textures.length, 2, 'the texture and the blank one')
  assert.ok(
    textures.every((made) => destroyed.includes(made)),
    'both let go',
  )
  assert.deepEqual(previewProgram(g, g.textureObject(map)).textures, [map], 'an object is read')
})

test('a preview’s view is the unit square a unit away, its height its pixels: its focal length', () => {
  const g = material.graph('surface')
  const focal = g.viewFocal()
  assert.deepEqual(pixel(g, focal, 0, 0, 4, 2).slice(0, 3), [2, 2, 2])
  assert.deepEqual(pixel(g, focal, 1, 1, 8, 6).slice(0, 3), [6, 6, 6])
})
