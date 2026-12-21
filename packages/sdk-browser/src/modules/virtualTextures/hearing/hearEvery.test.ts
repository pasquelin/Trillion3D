// The image of a session that streams no texture (the virtual textures module off, `texturesStream`)
// hears no pixel: its still hearing is not decided, whatever its view, its pool or its counters say.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createTileCounters } from '../../../materials/virtual/counters.ts'
import { createVirtualTexturesGate } from '../world/engine.ts'
import { texturesHearEvery } from './engine.ts'

test('a session that streams nothing hears no pixel; streaming, its still hearing is decided', () => {
  const gate = createVirtualTexturesGate()
  const told: boolean[] = []
  // A still view whose last passes served nothing and left nothing on its way.
  const counters = createTileCounters()
  const rt = {
    context: { virtualTexturesGate: gate },
    run: { textureConverging: false, frame: 1, gate: { revisions: { scene: 0, view: 0 } } },
    setup: {},
    vis: { textures: { counters, feedback: { hearEvery: (every: boolean) => told.push(every) } } },
  } as unknown as WebgpuPagesRuntime
  gate.drawn = false
  assert.equal(texturesHearEvery(rt), false)
  assert.deepEqual(told, [], 'off: nothing decided, nothing told')
  gate.drawn = true
  texturesHearEvery(rt)
  assert.equal(told.length, 1, 'on: the image decided whether every pixel speaks')
})

test('a still camera over a scene that moves — its pages streaming in — hears every pixel after a landing; a camera that moves hears its speaking pixels alone (#1677)', () => {
  const gate = createVirtualTexturesGate()
  gate.drawn = true
  const counters = createTileCounters()
  const revisions = { scene: 0, view: 0 }
  const rt = {
    context: { virtualTexturesGate: gate },
    run: { textureConverging: false, frame: 1, gate: { revisions } },
    setup: {},
    vis: { textures: { counters, feedback: { hearEvery: () => {} } } },
  } as unknown as WebgpuPagesRuntime
  // The first image sets the revisions it heard; a pass then lands tiles (`sinceLanded` 0).
  texturesHearEvery(rt)
  counters.sinceLanded = 0
  for (let frame = 2; frame < 4; frame++) {
    rt.run.frame = frame
    revisions.scene++
    assert.equal(texturesHearEvery(rt), true, `image ${frame}: the scene moved, the camera stands`)
  }
  rt.run.frame = 4
  revisions.view++
  assert.equal(texturesHearEvery(rt), false, 'the camera moved')
})
