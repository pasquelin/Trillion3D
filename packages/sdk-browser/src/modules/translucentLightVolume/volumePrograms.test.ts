// The translucent light volume's stages are the device's (`volumePrograms.ts`): the blended
// layers lit from the volume that a session gains compile them before they join
// (`prepareTranslucentLightVolume`), so that the volume the image they join in makes asks none still
// compiling, and no frame is held on it. Before, each volume made its own stages and asked them
// where it was made: the image the first lit glass joined in held the next one. The injection lit
// from the sampled lighting's samples, which the plain one stands in for, holds no frame either; nor,
// after the session's first image, the stages a volume made then binds: they are swapped in.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { askVolumeStages, prepareTranslucentLightVolume } from './volumePrograms.ts'
import {
  compiledOrSwapped,
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
  swapsSettled,
} from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'

/** What a join reads of a session, on a device of its own whose compiles land a turn later, with
 *  the session's `context`. */
function session(context: Record<string, unknown> = {}) {
  installGpuGlobals()
  const { device } = fakeDevice({ asyncPipelines: true })
  return { device, rt: { gpu: { device }, context } as unknown as WebgpuPagesRuntime }
}

/** The blended layers about to join, one wearing `surface`. */
const layers = (surface: PageSurface) => [{ surface }] as never

/** A refusal, which none of these compiles meets. */
const refused = (error: unknown) => assert.fail(`refused: ${String(error)}`)

test('a lit glass about to join compiles the volume’s stages, so the volume made once it joined waits for none', async () => {
  const { device, rt } = session()
  const compiling = prepareTranslucentLightVolume(rt, layers(G.standardSurface()))
  assert.ok(compiling, 'the layer lit from the volume compiles its stages')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them meanwhile')
  await compiling
  askVolumeStages(device, refused)
  assert.equal(pipelinesCompiling(device), false, 'the volume finds them made: no frame held')
})

test('the volume made with nothing compiled before asks its stages, the frames waiting', () => {
  const { device } = session()
  askVolumeStages(device, refused)
  assert.equal(pipelinesCompiling(device), true, 'the stages it binds are asked held')
})

test('a layer that is not lit from the volume, or a session with the volume off, compiles none of it', () => {
  const { rt } = session()
  assert.equal(prepareTranslucentLightVolume(rt, layers(G.basicSurface())), undefined, 'unlit')
  const off = session({ translucentLightVolume: false })
  assert.equal(prepareTranslucentLightVolume(off.rt, layers(G.standardSurface())), undefined, 'off')
})

test('the translucent light volume module switched off while its code was fetched compiles none of it', () => {
  const { device, rt } = session({ translucentLightVolumeGate: { drawn: false } })
  assert.equal(prepareTranslucentLightVolume(rt, layers(G.standardSurface())), undefined)
  askVolumeStages(device, refused)
  assert.equal(pipelinesCompiling(device), true, 'nothing compiled before: the stages asked held')
})

test('the injection lit from the sampled lighting’s samples is started at its first call, no frame held: the plain one serves until it lands', async () => {
  const { device } = session()
  const stages = askVolumeStages(device, refused)
  await pipelinesSettled(device)
  const sampled = stages.sampledInject()
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.ok(sampled.inject.pipeline.pending, 'its compile is started')
})

test('the marked cells’ stages are compiled too where the settings mark them', async () => {
  const { device, rt } = session({ translucentLightVolumeMarkVoxels: true })
  await prepareTranslucentLightVolume(rt, layers(G.standardSurface()))
  const stages = askVolumeStages(device, refused)
  stages.markedPipelines()
  assert.equal(pipelinesCompiling(device), false, 'the marks find their stages made')
})

test('after the session’s first image the volume’s stages are started, no frame held: the set lands as one, told once, the marks’ too unheld', async () => {
  const { device } = session()
  noteFirstImage(device)
  const stages = askVolumeStages(device, refused)
  assert.equal(
    pipelinesCompiling(device),
    false,
    'no frame waits for the injection and the filters',
  )
  let told = 0
  const gate = { resourcesChanged: () => void told++ }
  assert.equal(compiledOrSwapped(device, stages.programs, gate, CAUSE.programLanded), false)
  assert.equal(pipelinesCompiling(device), false, 'swapped in: still none held')
  stages.markedPipelines()
  assert.equal(pipelinesCompiling(device), false, 'nor for the marked cells’ stages')
  await swapsSettled(device)
  await pipelinesSettled(device)
  assert.equal(told, 1, 'the set’s landing told once')
  assert.equal(compiledOrSwapped(device, stages.programs, gate, CAUSE.programLanded), true)
})
