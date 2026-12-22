// A page's script that stands is ended by its frames: a wait on its world's own time ends after the
// frames it takes at a running clock, the same count whatever the frames drawn with the clock
// standing, said once; a script that does not end within the bound is refused by name, one that
// threw by its error.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createClock, runFrames, type FrameRig } from '../capture/frames.ts'
import { idleGpu } from '../capture/idleGpu.fixture.ts'
import { startScript, untilStands } from '../page/pageScript.ts'
import { finishScript, loadPage } from './finishScript.ts'

type Hook = (frame: { time: number; metrics: Record<string, unknown> }) => void

/** A world that draws an image at each frame, its frame hooks told the world's time — the
 *  clock's since its first frame, in seconds — as `world.onFrame` tells them; the readers of its
 *  frame time opened and closed, and the frames drawn. */
function scriptRig() {
  const hooks = new Set<Hook>()
  const readers: string[] = []
  let drawn = 0
  const onFrame = (hook: Hook) => (hooks.add(hook), () => void hooks.delete(hook))
  const close = () => void readers.push('close')
  const reader = { read: () => null, flush: async () => {}, close }
  const world = {
    onFrame,
    diagnostic: { time: { open: async () => (readers.push('open'), reader) } },
  }
  const gpu = idleGpu()
  const browser = {
    frame: (time: number) => {
      drawn++
      const frame = { time: (time - 1000) / 1000, metrics: { heldOn: null } }
      for (const hook of [...hooks]) hook(frame)
    },
  }
  const rig = { browser, gpu, world } as unknown as FrameRig
  return { rig, readers, onFrame, drawn: () => drawn }
}

/** The ragdoll pages' wait: `seconds` of the world's own time, counted from the first frame that
 *  tells its hook the time (`after` in `ragdoll-bump-and-sweep.html`). */
const after = (onFrame: (hook: Hook) => () => void, seconds: number) =>
  new Promise<void>((done) => {
    let end: number | undefined
    const stop = onFrame(({ time }) => {
      end ??= time + seconds
      if (time >= end) {
        stop()
        done()
      }
    })
  })

test('a wait on the world’s time ends after the frames it takes at a running clock, the same whatever the frames before at a standing one, said once', async (t) => {
  const said = t.mock.method(console, 'error', () => {})
  const counts: number[] = []
  for (const standing of [0, 3, 17]) {
    const { rig, readers, onFrame } = scriptRig()
    const clock = createClock()
    const script = startScript(() => after(onFrame, 0.04))
    clock.frozen = true
    if (standing) await runFrames(rig, clock, standing)
    clock.frozen = false
    readers.length = 0
    counts.push(await finishScript(rig, clock, script, 'district'))
    assert.equal(script.state, 'ended')
    assert.deepEqual(readers, ['open', 'close'], 'one reader of the frame time across the frames')
  }
  // 0.04 s at 120 Hz: the frames of times 0 to 5/120 s.
  assert.deepEqual(counts, [6, 6, 6])
  assert.deepEqual(
    said.mock.calls.map(({ arguments: [line] }) => line),
    Array(3).fill(
      "[bench] district: its script ended after 6 frames, 0.050 s of its world's time from its loads landed",
    ),
  )
})

test('a script that ended runs no frame and says nothing', async (t) => {
  const said = t.mock.method(console, 'error', () => {})
  const { rig, drawn } = scriptRig()
  const script = startScript(async () => {})
  await untilStands(script, { activity: () => 0, settle: async () => {} })
  assert.equal(await finishScript(rig, createClock(), script, 'district'), 0)
  assert.deepEqual([drawn(), said.mock.callCount()], [0, 0])
})

test('a script not ended within the bound is refused by name with what it waits on; one that threw, by its error', async () => {
  const pending = scriptRig()
  const never = startScript(() => new Promise(() => {}))
  await assert.rejects(finishScript(pending.rig, createClock(), never, 'district', 3), {
    message:
      /^BENCH_PAGE_SCRIPT: district's script has not ended after 3 frames, 0\.025 s of its world's time: it waits on no file nor worker of the page/,
  })
  assert.equal(pending.drawn(), 3)
  const broken = scriptRig()
  const throws = startScript(async () => {
    await after(broken.onFrame, 0.01)
    throw new Error('thrown after its wait')
  })
  await assert.rejects(finishScript(broken.rig, createClock(), throws, 'district'), {
    message: 'thrown after its wait',
  })
})

test('what a script that took frames added is loaded before the play goes on; one that ended at once loads nothing more (#1710)', async (t) => {
  t.mock.method(console, 'error', () => {})
  for (const [seconds, order] of [
    [0.04, ['load', 'script ended', 'load']],
    [0, ['load']],
  ] as const) {
    const { rig, onFrame } = scriptRig()
    const heard: string[] = []
    const script = startScript(async () => {
      if (!seconds) return
      await after(onFrame, seconds)
      heard.push('script ended')
    })
    await untilStands(script)
    await loadPage(rig, createClock(), script, 'p', async () => void heard.push('load'))
    assert.deepEqual(heard, order)
  }
})
