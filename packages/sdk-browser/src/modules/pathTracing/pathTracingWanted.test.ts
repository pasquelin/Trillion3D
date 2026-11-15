// The path tracer's row of the pass slots wants every image its code would draw in
// (`PATH_TRACING_SLOT.wanted`, `./engine.ts`): over every combination of what decides it — the
// session's own `pathTracing` setting, and the world's word on the module where a world hands one
// (`PathTracingGate`) —, wherever the code, arrived, traces a view, the row wants the image, so the
// code is fetched for every image it would draw. The row reads the session's context alone, as it
// does while the code is absent; it wants none where the module's word is off, whatever the setting.
import test from 'node:test'
import assert from 'node:assert/strict'
import { running } from '../../session/world/restyle.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { PATH_TRACING_SLOT } from './engine.ts'
import { createPathTracingGate } from './world/worldPathTracing.ts'
import { floorWorld } from './floorWorld.fixture.ts'
import { loadPathTracingCode } from './kit.fixture.ts'

/** The frames a combination is led for before it is said to trace nothing. */
const FRAMES = 40

/** What decides whether a view is path traced: the session's setting, and the world's word on the
 *  module, none where no world hands one. */
interface Combination {
  readonly setting: boolean
  readonly word?: boolean
}

/** A runtime as the row reads it: its context holding `combination`. */
const runtimeOf = ({ setting, word }: Combination) =>
  ({
    context: {
      pathTracing: setting,
      pathTracingGate: word === undefined ? undefined : { drawn: word },
    },
  }) as unknown as WebgpuPagesRuntime

/** Whether the floor world traces a view within `FRAMES` frames, its session's setting written
 *  `setting`. */
async function traces(floor: ReturnType<typeof floorWorld>, setting: boolean) {
  floor.world.runtime.explorer!.setPathTracing('pathTracing', setting)
  const from = floor.world.gpu.computePasses.length
  for (let frame = 0; frame < FRAMES; frame++) {
    await floor.lead()
    if (floor.traced(from)) return true
  }
  return false
}

test("the path tracer's row wants every image its code traces in", async (t) => {
  // The code arrived ahead: what it draws is read where it can draw at every image.
  const served = servedFamily('pathTracing', loadPathTracingCode)
  try {
    served.open()
    await served.demand.load()
    const drawing: Combination[] = []
    const alone = floorWorld(t)
    await running(alone.world, () => true)
    for (const setting of [false, true])
      if (await traces(alone, setting)) drawing.push({ setting })
    const gate = createPathTracingGate()
    const worlds = floorWorld(t, { pathTracingGate: gate })
    await running(worlds.world, () => true)
    for (const word of [false, true])
      for (const setting of [false, true]) {
        gate.drawn = word
        if (await traces(worlds, setting)) drawing.push({ setting, word })
      }
    assert.deepEqual(
      drawing.map(({ setting, word }) => `${setting}/${word}`),
      ['true/undefined', 'false/true', 'true/true'],
      "the code traces where the world's word, else the session's setting, says",
    )
    const missed = drawing.filter(
      (combination) => !PATH_TRACING_SLOT.wanted(runtimeOf(combination)),
    )
    assert.deepEqual(missed, [])
  } finally {
    served.restore()
  }
})

test("the row wants nothing where the world's word is off, whatever the session's setting", () => {
  assert.equal(PATH_TRACING_SLOT.wanted(runtimeOf({ setting: true, word: false })), false)
  assert.equal(PATH_TRACING_SLOT.wanted(runtimeOf({ setting: false, word: false })), false)
  // A session no world opened reads its own setting.
  assert.equal(PATH_TRACING_SLOT.wanted(runtimeOf({ setting: false })), false)
  assert.equal(PATH_TRACING_SLOT.wanted(runtimeOf({ setting: true })), true)
})
