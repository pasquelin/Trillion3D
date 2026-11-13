// A capture in several views (#1598): the clock standing, the main view drawn again in each view
// asked but the one the play draws — a frame held on an answer drawn again — and read; the play's
// view and clock given back; a view the engine has not refused by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createClock, type FrameRig } from './frames.ts'
import { readViews, takeViews } from './views.ts'

/** A world whose views are `known`, its first frame in a new view held on an answer, every frame
 *  drawn at a timestamp the test reads (`times`). */
function viewRig(known: readonly string[]) {
  const listeners = new Set<(frame: { metrics: Record<string, unknown> }) => void>()
  const times: number[] = []
  let mode = 'beauty',
    fresh = false
  const world = {
    onFrame: (listener: (frame: { metrics: Record<string, unknown> }) => void) => (
      listeners.add(listener),
      () => listeners.delete(listener)
    ),
    diagnostic: {
      get mode() {
        return mode
      },
      set mode(next: string) {
        if (known.includes(next)) [mode, fresh] = [next, true]
      },
      time: { open: async () => ({ read: () => null, flush: async () => {}, close() {} }) },
    },
  }
  const gpu = {
    held: { device: { queue: { onSubmittedWorkDone: async () => {} } } },
    counts: {},
    take: () => ({}),
    takeAsked: () => [],
    answers: { owed: () => 0 },
    timer: { open() {}, close: async () => null },
  }
  const browser = {
    frame(time: number) {
      times.push(time)
      const heldOn = fresh ? 'lit program' : null
      fresh = false
      listeners.forEach((listener) => listener({ metrics: { heldOn } }))
    },
  }
  return { rig: { browser, gpu, world } as unknown as FrameRig, times, mode: () => mode }
}

test('each view asked is drawn at the standing instant and read; the play’s view and clock given back', async () => {
  const { rig, times, mode } = viewRig(['beauty', 'no-temporal-aa', 'indirect-diffuse'])
  const clock = createClock()
  const read: string[] = []
  const files = await takeViews(
    rig,
    clock,
    readViews('beauty,no-temporal-aa,indirect-diffuse'),
    'run-walk-f00120',
    async (file) => void read.push(`${file} in ${mode()}`),
  )
  assert.deepEqual(read, [
    'run-walk-f00120-no-temporal-aa.png in no-temporal-aa',
    'run-walk-f00120-indirect-diffuse.png in indirect-diffuse',
  ])
  assert.deepEqual(files, ['run-walk-f00120-no-temporal-aa.png', 'run-walk-f00120-indirect-diffuse.png'])
  assert.equal(times.length, 4, 'each view’s first frame held on an answer, drawn again')
  assert.deepEqual(new Set(times), new Set([clock.time]), 'at one standing instant')
  assert.deepEqual([mode(), clock.frozen], ['beauty', false])
})

test('a view the engine has not is refused by name, the play’s view given back', async () => {
  const { rig, mode } = viewRig(['beauty'])
  await assert.rejects(takeViews(rig, createClock(), ['lighting'], 'run', async () => {}), {
    message: 'BENCH_VIEW: the engine draws no view lighting (the mode stays beauty)',
  })
  assert.equal(mode(), 'beauty')
})
