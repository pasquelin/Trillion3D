// The capture's rows: the series' button counts what it took while its images come, says its zip
// is being made once they ended — a press then doing nothing —, wears its face again at the end,
// says a cut apart from a fault; a stop of the viewer's is no fault; the panel going stops a series
// running, and nothing more is said; the snap's button says it runs, tells a load and, pressed
// again while it does, stops it, and says its zip is made once its image is taken.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { SeriesOptions } from './series.ts'
import type { CaptureRun } from './capture.ts'
import type { CaptureCut } from './captureCadence.ts'
import { bindCapture, buildCapture } from './captureRow.ts'
import { installDocument, type FakeElement } from './dom.fixture.ts'
import { panelWords } from './panelWords.ts'

/** A capture the test runs by hand: `held` given what ends and refuses it, then refused with
 *  `run`'s signal's reason once stopped, as a capture is. */
function byHand<T>(
  run: CaptureRun,
  held: (done: (value: T) => void, no: (error: unknown) => void) => void,
) {
  return new Promise<T>((done, no) => {
    held(done, no)
    run.signal?.addEventListener('abort', () => no(run.signal!.reason))
  })
}

/** The capture's rows on a document, bound to a series the test runs by hand (`runs`: refused
 *  with its signal's reason once stopped, as a capture is) and a snap it refuses (`refuse`), what
 *  they say kept (`faults`, `cuts`). */
function boundRows(t: TestContext) {
  const page = installDocument()
  t.after(page.restore)
  const words = panelWords(undefined)
  const rows = buildCapture(words)
  const runs: { run: CaptureRun; done: (cut: CaptureCut | null) => void }[] = []
  const snaps: CaptureRun[] = [],
    snapped: (() => void)[] = []
  const faults: unknown[] = [],
    cuts: CaptureCut[] = []
  let refuse!: (error: Error) => void,
    started = 0
  const stop = bindCapture(
    rows,
    words,
    {
      snap: (_, run) =>
        byHand<void>(run, (done, no) => {
          refuse = no
          snapped.push(done)
          snaps.push(run)
        }),
      series: (_: SeriesOptions, run) =>
        byHand<CaptureCut | null>(run, (done) => void runs.push({ run, done })),
    },
    {
      started: () => void (started += 1),
      failed: (error) => void faults.push(error),
      cut: (cut) => void cuts.push(cut),
    },
  )
  const press = (button: HTMLButtonElement) => (button as unknown as FakeElement).dispatch('click')
  return {
    rows,
    runs,
    snaps,
    snapped,
    faults,
    cuts,
    stop,
    press,
    refuse: (error: Error) => refuse(error),
    started: () => started,
  }
}

/** The capture's rows bound (`boundRows`), `row`'s button and its face at rest (`rest`), then that
 *  button pressed. */
function pressed(t: TestContext, row: 'snap' | 'series') {
  const bound = boundRows(t)
  const button = bound.rows[row] as unknown as FakeElement
  const rest = button.textContent
  bound.press(bound.rows[row])
  return { ...bound, button, rest }
}

const turn = () => new Promise((done) => setTimeout(done, 0))

test("a series' button counts, says its zip is made once its images ended, says a cut, and stops as the panel goes", async (t) => {
  const { rows, runs, cuts, faults, stop, press, started, button, rest } = pressed(t, 'series')
  assert.equal(started(), 1, 'what was said of the last capture no longer stands')
  assert.equal(button.textContent, '⏹︎ 0 · 00:00.000', 'its stop face at once')
  runs[0].run.progress!(3, 1500)
  assert.equal(button.textContent, '⏹︎ 3 · 00:01.500')
  assert.equal(button.getAttribute('aria-label'), 'Series: ⏹︎ 3 · 00:01.500', 'named as it says')
  runs[0].run.ended!()
  assert.equal(button.textContent, '⏳︎ 3 · zip')
  assert.equal(button.getAttribute('aria-disabled'), 'true', 'a press does nothing now')
  press(rows.series)
  assert.equal(runs.length, 1, 'no second series while the zip is made')
  assert.equal(runs[0].run.signal!.aborted, false, 'nothing left to stop')
  const cut = { kept: 240, sinceMs: 120_000, by: 'most' } as const
  runs[0].done(cut)
  await turn()
  assert.deepEqual(cuts, [cut], 'a cut said apart')
  assert.equal(faults.length, 0, 'a cut is no fault')
  assert.equal(button.textContent, rest)
  assert.equal(button.getAttribute('aria-label'), 'Series')
  assert.equal(button.getAttribute('aria-disabled'), 'false')
  press(rows.series)
  assert.equal(runs.length, 2)
  stop()
  assert.equal(runs[1].run.signal!.aborted, true, 'the panel gone, the series stops')
  await turn()
  assert.equal(faults.length, 0, String(faults))
})

test('a series the viewer stops before its first image is no fault; nothing is said once the panel is gone', async (t) => {
  const { rows, runs, faults, stop, press, refuse } = boundRows(t)
  press(rows.series)
  press(rows.series)
  assert.equal(runs[0].run.signal!.aborted, true)
  await turn()
  assert.equal(faults.length, 0, String(faults))
  // A snap that fails after the panel went says nothing.
  press(rows.snap)
  stop()
  refuse(new Error('CAPTURE_NO_IMAGE: no image drawn in 5 s'))
  await turn()
  assert.equal(faults.length, 0, String(faults))
})

test('a snap’s button tells the load its snap waits through, and pressed again stops it, no fault said', async (t) => {
  const { rows, snaps, faults, press, started, button, rest } = pressed(t, 'snap')
  snaps[0].loading!(2000)
  assert.equal(button.textContent, '⏳︎ load · 00:02.000', 'the load told')
  assert.equal(button.getAttribute('aria-label'), 'Snap: ⏳︎ load · 00:02.000', 'named as it says')
  press(rows.snap)
  assert.equal(snaps[0].signal!.aborted, true, 'pressed again, it stops')
  assert.equal(started(), 1, 'no second snap')
  await turn()
  assert.equal(faults.length, 0, String(faults))
  assert.equal(button.textContent, rest, 'at rest again')
  assert.equal(button.getAttribute('aria-label'), 'Snap')
})

test('a snap’s button says its snap runs at once, and a press before a load stops nothing', async (t) => {
  const { rows, snaps, press, started, button } = pressed(t, 'snap')
  assert.equal(button.textContent, '⏳︎ snap', 'its running face at once')
  assert.equal(button.getAttribute('aria-label'), 'Snap: ⏳︎ snap')
  press(rows.snap)
  assert.equal(snaps[0].signal!.aborted, false, 'a double click keeps the snap')
  assert.equal(started(), 1, 'no second snap')
})

test('a snap’s button says its zip is made once its image is taken, a press doing nothing, then rests', async (t) => {
  const { rows, snaps, snapped, faults, press, button, rest } = pressed(t, 'snap')
  snaps[0].loading!(1000)
  snaps[0].ended!()
  assert.equal(button.textContent, '⏳︎ zip', 'no longer the load')
  assert.equal(button.getAttribute('aria-disabled'), 'true', 'a press does nothing now')
  press(rows.snap)
  assert.equal(snaps[0].signal!.aborted, false, 'its image taken: nothing left to stop')
  snapped[0]()
  await turn()
  assert.equal(button.textContent, rest, 'at rest again')
  assert.equal(button.getAttribute('aria-disabled'), 'false')
  assert.equal(faults.length, 0, String(faults))
})

test('a load’s face says how long a capture waits at most, and a snap after one that loaded keeps a double click', async (t) => {
  const { rows, snaps, snapped, press, button } = pressed(t, 'snap')
  snaps[0].loading!(1000)
  assert.match(button.getAttribute('title') ?? '', /60 s at most/, 'the limit in its hint')
  snaps[0].ended!()
  snapped[0]()
  await turn()
  press(rows.snap)
  press(rows.snap)
  assert.equal(snaps[1].signal!.aborted, false, 'its own snap told no load yet')
})
