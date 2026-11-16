import test from 'node:test'
import assert from 'node:assert/strict'
import { ParticleEmitter } from '../../../sdk-core/src/modules/particles/kit.fixture.ts'
import { EffectChain } from '../../../sdk-core/src/world/effect/chain.ts'
import { effect } from '../../../sdk-core/src/world/effect/index.ts'
import { createGuideSet } from '../modules/guides/engine.ts'
import { families } from './host/families.ts'
import { frameQueue } from '../frame/schedule/frameQueue.fixture.ts'
import { frameWaits, sessionFamilies } from './familyUse.ts'
import { frameFamilies } from './frameFamilies.ts'
import { startInteractiveExplorer } from './interactive.ts'
import type { MeasuredWorldOptions } from './options.ts'

const turn = () => new Promise((wake) => setImmediate(wake))

test('a plain frame draws with no family; pools, passes and guides name theirs', () => {
  const guides = createGuideSet()
  const held = { particles: [], effects: new EffectChain(), guides }
  assert.deepEqual(frameFamilies(held), [])
  held.particles = [new ParticleEmitter({ capacity: 4 }).pool] as never
  held.effects.add(effect.bloom())
  const line = guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  assert.deepEqual(frameFamilies(held), ['particles', 'effects', 'guides'])
  line.setVisible(false)
  assert.ok(!frameFamilies(held).includes('guides'), 'a hidden guide draws nothing')
})

test('while a world’s controls wait for what the player drives, its opening loads the avatar family and no frame waits for it', (t) => {
  // The family on its way, never fetched here.
  t.mock.method(families.avatar, 'get', () => undefined)
  t.mock.method(families.avatar, 'settled', () => Promise.resolve())
  const avatars = { waiting: true }
  const options: MeasuredWorldOptions = { manifestUrl: '', avatars }
  assert.deepEqual(frameFamilies(options), [], 'no frame waits for it: each draws on')
  assert.ok(sessionFamilies(options, false), 'an opening loads it with its scene')
  avatars.waiting = false
  assert.equal(sessionFamilies(options, false), undefined, 'no longer waiting: nor does an opening')
})

test("a session's own loop: the frame waits for its pools' code, neither stepped nor drawn", async () => {
  const held = { particles: [new ParticleEmitter({ capacity: 4 }).pool] }
  const frames = frameQueue(),
    done: string[] = []
  const listeners = { addEventListener() {}, removeEventListener() {} }
  const view = {
    ...listeners,
    requestAnimationFrame: frames.request,
    cancelAnimationFrame: frames.cancel,
    matchMedia: () => listeners,
    devicePixelRatio: 1,
  }
  const canvas = { clientWidth: 4, clientHeight: 4, ownerDocument: { defaultView: view } }
  const runtime = {
    canvas,
    options: { width: 4, height: 4, pixelRatio: 1 },
    ownedControls: [],
    state: { disposed: false, drawing: true },
    frameWaits: () => frameWaits(held),
    engine: {
      holdsFrame: () => false,
      skipsFrame: () => false,
      drawsApart: () => false,
    },
    // As the host runtime answers (`sessionRuntime.ts`): the frame that waited draws on arrival.
    pendingFrame: async () => !!(await frameWaits(held)?.then(() => true)),
  }
  const explorer = { render: () => (done.push('draw'), {}), resize() {} }
  const config = {
    manifestUrl: '',
    pixelRatio: 1,
    beforeFrame: () => done.push('step'),
  }
  const events = { emit() {}, diagnose() {} }
  startInteractiveExplorer(explorer as never, runtime as never, config, events)
  assert.deepEqual(done, [], 'the first frame waits')
  assert.ok(frames.run())
  assert.deepEqual(done, [], 'and the next one, the code still on its way')
  await families.particles.settled()
  await turn()
  assert.ok(frames.run(), 'its arrival asks the frame')
  assert.deepEqual(done, ['step', 'draw'], 'stepped from nothing, then drawn with its pools')
})

test("a session opens with its first frame's families, and the provenance only when heard", async () => {
  assert.equal(
    sessionFamilies({ manifestUrl: '' }, false),
    undefined,
    'a plain session waits for nothing',
  )
  await families.measurement.settled()
  assert.equal(families.measurement.arrived, false, 'nothing fetched it')
  await sessionFamilies({ manifestUrl: '' }, true)
  assert.equal(families.measurement.get()?.SDK_BUILD_PROVENANCE.version, 1)
})
