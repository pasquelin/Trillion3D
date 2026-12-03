// A frame a page leads (`world.render`) while `world.awaitPages` draws its images, on the engine's
// own session over the mock device (`engineWorld`): the frame steps the world — its clips, its
// ragdolls, its particles — ahead of its draw; asked while the wait flushes, it waits for the wait's
// images, then is drawn and stepped once. A pose moved under the barrier would keep it drawing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { awaitViewPages } from './session.ts'

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

test('a frame a page asks while the world waits for its pages is stepped and drawn after the wait', async (t) => {
  const world = engineWorld(t)
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  let session = null
  for (let frame = 0; frame < 60 && !session; frame++) {
    session = await world.runtime.drawable()
    if (!(world.runtime.render() as FrameMetrics | null)) await pause(16)
  }
  assert.ok(session, `a session runs: ${world.said.failed}`)
  const engine = session.engine as { flush: (wait?: { image?: boolean }) => Promise<void> }
  const flush = engine.flush.bind(engine)
  let steps = 0,
    asked: unknown = undefined,
    stepsInFlush = -1
  engine.flush = async (wait) => {
    // The page's display ticks while the wait flushes: it asks a frame, stepping the world first.
    if (asked === undefined) asked = world.runtime.render(() => steps++)
    await flush(wait)
    if (stepsInFlush < 0) stepsInFlush = steps
  }
  await awaitViewPages(world.runtime, () => world.runtime.explorer)
  assert.equal(asked, null, 'the frame asked under the barrier is not drawn then')
  assert.equal(stepsInFlush, 0, 'nor stepped')
  await pause(0)
  assert.equal(steps, 1, 'once the wait is through, it is stepped and drawn, once')
})
