// The virtual textures module's word on a textured session (`EngineContext.virtualTexturesGate`). A
// session opened while it is off draws from its first image with the programs of a scene that wears
// no texture: no feedback target, no reduction. The stop has the open session follow it
// (`Engine.followModule('virtualTextures')`): no feedback reduced from the next image on, the programs that
// write none compiled aside while those in place draw, then swapped in at an image's entry, the
// target given back; the start brings the target and its reduction again the same way.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND, dispatchedEntries } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import type { Engine } from '../../session/engine/types.ts'
import {
  disposeQuadRun,
  flushedImage,
  quadBackend,
} from '../../frame/backend/testScenes.fixture.ts'
import { createVirtualTexturesGate } from './world/engine.ts'

const FEEDBACK_TARGET = 'Trillion3D texture feedback target'
type Gpu = ReturnType<typeof fakeDevice>

/** The quad wearing a colour texture, its session on the kit's device under the world's word
 *  `gate`, its first image drawn. */
async function texturedSession(gate: { drawn: boolean }) {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const surface = G.standardSurface({ map: G.dataTexture(new Uint8Array(16).fill(255), 2, 2) })
  const { fixture, backend } = quadBackend(gpu.device, { virtualTexturesGate: gate }, surface)
  await backend.prepare()
  await flushedImage(backend)
  return { gpu, fixture, backend: backend as Engine }
}

/** The feedback targets the session holds once what was retired is destroyed, the reductions its
 *  images dispatched, and whether every shading program it made writes the feedback. */
function feedbackOf(gpu: Gpu) {
  destroyAllRetired(gpu.device)
  const shade = gpu.computePipelines.filter((desc) =>
    desc.compute.entryPoint?.startsWith('shade_cs'),
  )
  return {
    targets: gpu.textures.filter(
      (texture) => texture.label === FEEDBACK_TARGET && !gpu.destroyed.includes(texture),
    ).length,
    reduced: dispatchedEntries(gpu.dispatches).filter((entry) => entry === 'reduce').length,
    writing: shade.filter((desc) => desc.compute.constants?.FEEDBACK === 1).length,
  }
}

/** Two images around the compile of the programs asked aside, which the second installs. */
async function swapped(backend: Engine) {
  await flushedImage(backend)
  await new Promise((settle) => setTimeout(settle))
  await flushedImage(backend)
}

test('a textured session opened while the module is off makes no feedback target, reduces nothing and writes none', async () => {
  const gate = createVirtualTexturesGate()
  gate.drawn = false
  const { gpu, fixture, backend } = await texturedSession(gate)
  try {
    assert.deepEqual(feedbackOf(gpu), { targets: 0, reduced: 0, writing: 0 })
    assert.equal(
      backend.followModule('virtualTextures'),
      false,
      'told as it opens, it held nothing',
    )
    await flushedImage(backend)
    assert.deepEqual(feedbackOf(gpu), { targets: 0, reduced: 0, writing: 0 })
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

test('the stop reduces no feedback more and gives the target back once the programs that write none land; the start brings both back', async () => {
  const gate = createVirtualTexturesGate()
  const { gpu, fixture, backend } = await texturedSession(gate)
  try {
    const streamed = feedbackOf(gpu)
    assert.equal(streamed.targets, 1)
    assert.ok(streamed.reduced > 0, 'on, each image reduces its feedback')
    gate.drawn = false
    assert.equal(backend.followModule('virtualTextures'), true, 'a target to give back')
    await swapped(backend)
    const off = feedbackOf(gpu)
    assert.deepEqual([off.targets, off.reduced], [0, streamed.reduced], 'given back, none reduced')
    gate.drawn = true
    assert.equal(backend.followModule('virtualTextures'), true, 'the start draws the views again')
    await swapped(backend)
    const on = feedbackOf(gpu)
    assert.equal(on.targets, 1, 'the target again')
    assert.ok(on.reduced > off.reduced, 'and its reduction')
  } finally {
    disposeQuadRun(backend, fixture)
  }
})
