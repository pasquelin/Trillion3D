// The trace's kernels follow the format the surface atlas's light is stored in
// (`followReflectionLight`) as a program swapped in: after the session's first image no frame waits
// for those of the new format, a page's read does, and their taking draws the view again; before it,
// the first image waits for them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsLanded,
  swapsSettled,
} from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { WORD_LIGHT_FORMAT, type LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { followReflectionLight } from './reflectionStages.ts'

/** The format the surface atlas moved to: another than the one the kernels held are for. */
const MOVED: LightAtlasFormat = 'rgba16float'

/** A session whose kernels were made for the word format while its atlas stores `MOVED`, the
 *  landings its gate is told and the refusals said kept. */
function session() {
  const told: number[] = [],
    refused: unknown[] = []
  const rt = {
    vis: { reflectionPipelines: { light: WORD_LIGHT_FORMAT } },
    surfaceAtlas: { atlases: { light: MOVED } },
    setup: { reflectionStatistics: false },
    run: { gate: { resourcesChanged: (cause: number) => void told.push(cause) } },
    diag: { diagnosticFailure: (_: string, error: unknown) => void refused.push(error) },
  } as unknown as WebgpuPagesRuntime
  return { rt, told, refused }
}

test("the kernels of a format the atlas moved to after the session's first image hold no frame: a page's read waits for them, and their taking draws the view again", async () => {
  const { device } = fakeDevice()
  const { rt, told, refused } = session()
  noteFirstImage(device)
  followReflectionLight(rt, device)
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  const read = swapsSettled(device)
  // Was: compiled off the ledger, a page's read drawn with the stand-ins and a view at rest kept so.
  assert.ok(read, "a page's read waits for them")
  await read
  assert.deepEqual(refused, [])
  assert.equal(rt.vis.reflectionPipelines?.light, MOVED, 'taken')
  assert.deepEqual(told, [CAUSE.programLanded], 'their taking draws the view again, once')
  followReflectionLight(rt, device)
  assert.equal(told.length, 1, 'kernels of the format held: nothing asked')
})

test("the session's first image waits for the kernels of the format its atlas stores", async () => {
  const { device } = fakeDevice()
  const { rt } = session()
  followReflectionLight(rt, device)
  const held = pipelinesCompiling(device)
  assert.equal(held, true, 'the first image traces with them')
  await swapsSettled(device)
  assert.equal(rt.vis.reflectionPipelines?.light, MOVED)
})

// Before the session's first image the frames wait for the kernels, and the first image is drawn
// with them: their taking owes the gate nothing. Before, it told the gate at every taking.
test("the kernels taken before the session's first image tell the gate nothing: that image is drawn with them", async () => {
  const { device } = fakeDevice()
  const { rt, told } = session()
  followReflectionLight(rt, device)
  await swapsSettled(device)
  assert.equal(rt.vis.reflectionPipelines?.light, MOVED, 'taken')
  assert.deepEqual(told, [], 'nothing told')
})

// The ledger follows the compile itself, its refusal handled apart: a refused compile is no landing,
// and a page's read draws no image for it. Before, the ledger was handed the compile with its
// refusal handled, which settled as landed: the barrier drew one image for nothing.
test("refused kernels are no landing: a page's read draws no image for them", async () => {
  const { device } = fakeDevice()
  // The trace's module refused by the compiler: the kernels are refused.
  const make = device.createShaderModule.bind(device)
  device.createShaderModule = (descriptor) =>
    Object.assign(make(descriptor), {
      getCompilationInfo: async () => ({ messages: [{ type: 'error', message: 'refused' }] }),
    }) as GPUShaderModule
  const { rt, told, refused } = session()
  noteFirstImage(device)
  followReflectionLight(rt, device)
  const read = swapsSettled(device)
  assert.ok(read, "a page's read waits for them")
  await read
  assert.equal(refused.length, 1, 'the refusal said')
  assert.equal(rt.vis.reflectionPipelines?.light, WORD_LIGHT_FORMAT, 'the kernels held kept')
  assert.equal(swapsLanded(device), undefined, 'nothing landed: no image owed')
  assert.deepEqual(told, [], 'nothing told')
})
