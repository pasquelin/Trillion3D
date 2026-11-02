// The tile classification: the lists a class holds, its draws, dispatches and the lists' growth with the image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { pipelinesSettled } from './compileLedger.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { TILE_CLASSIFICATION_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { createTileClassification } from './classify.ts'
import { TILE_ARGS_BYTES, TILE_CLASSES, tileArgsAt, tileListBytes } from './tileClass.ts'
import { drawTileClasses } from './tilePass.ts'

/** The words of one indirect draw, four bytes each. */
const DRAW_BYTES = 16

test('the tile lists hold a word a tile for each class, and each class has the draw of its own', () => {
  assert.equal(tileListBytes(1921, 1081), 3 * 241 * 136 * 4, 'a tile cut by the edge is a tile')
  assert.equal(tileListBytes(1920, 1080), 3 * 240 * 135 * 4)
  assert.deepEqual(TILE_CLASSES.map(tileArgsAt), [0, DRAW_BYTES, 2 * DRAW_BYTES])
  assert.equal(TILE_ARGS_BYTES, 3 * DRAW_BYTES)
  // A class with no pipeline (the program holds nothing for it) is not drawn.
  const calls: [string, unknown, number?][] = []
  const pass = {
    setPipeline: (pipeline: unknown) => calls.push(['pipeline', pipeline]),
    drawIndirect: (_: unknown, offset: number) => calls.push(['draw', undefined, offset]),
  } as unknown as GPURenderPassEncoder
  const [simple, , complex] = [{}, {}, {}] as GPURenderPipeline[]
  assert.equal(drawTileClasses(pass, [simple, undefined, complex], {} as GPUBuffer), 2)
  assert.deepEqual(calls, [
    ['pipeline', simple],
    ['draw', undefined, 0],
    ['pipeline', complex],
    ['draw', undefined, 2 * DRAW_BYTES],
  ])
})

test('the classification clears its draws, dispatches a workgroup a tile and grows its lists for the image, never shrinks them', async () => {
  const gpu = fakeDevice()
  const failures: unknown[] = []
  const classification = createTileClassification(gpu.device, (error) => failures.push(error))
  assert.throws(() => classification.lists, /TILE_LISTS_UNSIZED/)
  classification.ensure(1920, 1080)
  const lists = classification.lists
  assert.equal(lists.size, tileListBytes(1920, 1080))
  classification.ensure(640, 360)
  assert.equal(classification.lists, lists, 'a smaller image keeps the lists')
  classification.ensure(3840, 2160)
  assert.equal(classification.lists.size, tileListBytes(3840, 2160))
  assert.ok(
    !gpu.destroyed.includes(lists),
    'the lists it grew out of live until the frame is submitted',
  )
  destroyRetired(gpu.device)
  assert.ok(gpu.destroyed.includes(lists), 'the lists it grew out of are released after the submit')
  await pipelinesSettled(gpu.device)
  const encoder = gpu.device.createCommandEncoder()
  const view = gpu.device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM })
  classification.encode(encoder, {} as GPUTextureView, view, 3840, 2160)
  assert.deepEqual(failures, [])
  assert.deepEqual(
    gpu.clears.map(({ buffer }) => buffer),
    [classification.draws],
    'the counts of instances start at zero',
  )
  assert.deepEqual(
    gpu.dispatches.map(({ entryPoint, direct, rows }) => [entryPoint, direct, rows]),
    [['classifyMain', 480, 270]],
    'a workgroup of 8 × 8 pixels is a tile',
  )
  assert.equal(gpu.passDescriptors.at(-1)?.label, TILE_CLASSIFICATION_PASS)
  classification.dispose()
})
