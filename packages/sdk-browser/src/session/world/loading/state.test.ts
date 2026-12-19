// A world's loading (`state.ts`): each step as its session's opening notes it, never going back,
// the first image awaited past its models and its withheld images' pages, a later load, a headless
// world, and nothing kept once closed. Each test names the mutant that turns it red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorldLoading } from './state.ts'
import { LOADING_WORDS } from './steps.ts'
import { watchOpening } from '../../openWatch.ts'
import { drawing, seeded } from './state.fixture.ts'

test('each step is the one the session notes: the device, the cache, each named GPU step, its cut', () => {
  // Mutant: `stepOfNote` names every note `opening` — the GPU steps read as one.
  const { loading, told } = drawing()
  assert.equal(loading.read().step, 'device')
  assert.deepEqual([loading.read().waiting, loading.read().opening], [true, true])
  loading.granted()
  assert.equal(loading.read().step, 'opening')
  // The session's own watch tells each note, as `diagnose` says it, until it opened.
  const watch = watchOpening('cube', 60_000, loading.noted)
  watch.note('preparation', 'Reading the cache', { phase: 'manifest', completed: 0, total: 1 })
  assert.deepEqual([loading.read().step, loading.read().words], ['cache', 'Reading the cache'])
  watch.note('capability', 'WebGPU device granted')
  assert.equal(loading.read().step, 'cache', 'a note that names no step moves none')
  watch.note('engine-preparation-step', 'shadow pipelines', { kind: 'preparation' })
  assert.equal(loading.read().step, 'shadowPipelines')
  watch.note('engine-preparation-step', 'GPU cut: pack, at 0.0 s')
  assert.equal(loading.read().step, 'gpuCut')
  watch.note('engine-preparation-step', 'programs of the first image')
  assert.equal(loading.read().words, 'Compiling the programs of the first image')
  watch.note('preparation', 'pages', { phase: 'pages', completed: 3, total: 8 })
  assert.deepEqual([loading.read().completed, loading.read().total], [3, 8])
  watch.done()
  watch.note('engine-preparation-step', 'textures')
  assert.equal(loading.read().step, 'pages', 'an opening done tells nothing more')
  assert.ok(told.every(Object.isFrozen), 'each state told is a frozen snapshot')
})

test('the veil is not lifted while a model loads before any frame, nor while the first view’s pages come withheld, and is at the first image shown', () => {
  // Mutant: the first image is taken as shown at any frame, withheld or not.
  const { loading, frame, hooks } = drawing()
  loading.granted()
  const load = loading.started()
  load.progress({ phase: 'bytes', completed: 40, total: 100 })
  assert.deepEqual(
    [loading.read().step, loading.read().completed, loading.read().total],
    ['models', 40, 100],
  )
  load.ended()
  frame('withheld', 3)
  assert.deepEqual([loading.read().step, loading.read().total], ['pages', 8])
  frame('withheld')
  assert.equal(loading.read().step, 'image', 'an image drawn and not shown is still awaited')
  frame('heldOnAnswer', 3)
  assert.equal(loading.read().step, 'image', 'a frame held empty is no image, and withholds none')
  frame('drawn')
  assert.deepEqual(loading.read(), {
    ...{ step: null, words: '', completed: null, total: null, progress: 1 },
    ...{ waiting: false, opening: false, fault: null },
  })
  assert.equal(hooks.size, 0, 'no frame is heard once the first image is shown')
})

test('a load begun after the first image is waited for alone, the image left: no opening', () => {
  // Mutant: `standing` takes every wait for the opening — a later load would raise the veil.
  const { loading, frame } = drawing()
  loading.granted()
  frame('drawn')
  const load = loading.started()
  assert.deepEqual(
    [loading.read().step, loading.read().waiting, loading.read().opening],
    ['models', true, false],
  )
  load.ended()
  assert.equal(loading.read().waiting, false)
})

test('a headless world waits for no image, its loads followed all the same, and hears no frame', () => {
  // Mutant: `draws` is not read — a headless world would wait for a device and an image forever.
  let heard = 0
  const loading = createWorldLoading({ draws: false, onFrame: () => (heard++, () => {}) })
  assert.equal(loading.read().waiting, false)
  const load = loading.started()
  assert.deepEqual([loading.read().step, loading.read().opening], ['models', false])
  load.ended()
  assert.equal(heard, 0)
})

test('closed with its world, it tells it stands idle, then holds no listener and no frame hook', () => {
  // Mutant: `close` leaves the frame hook — a disposed world would keep hearing frames.
  const { loading, told, hooks } = drawing()
  loading.close()
  assert.equal(told.at(-1)?.waiting, false)
  assert.equal(hooks.size, 0)
  loading.granted()
  assert.equal(told.length, 1, 'nothing more is told')
})

test('the meshes a world prepares before its session opens are said with their count, then the opening', () => {
  // Mutant: `stepOfNote` reads no `contents` note — the cut of the meshes made by code stays on
  // "Opening the view", with no count.
  const { loading } = drawing()
  loading.granted()
  loading.noted('contents', 'Preparing the meshes', { completed: 0, total: 300 })
  assert.deepEqual(
    [loading.read().step, loading.read().words, loading.read().completed, loading.read().total],
    ['meshes', LOADING_WORDS.meshes, 0, 300],
  )
  loading.noted('contents', 'Preparing the meshes', { completed: 300, total: 300 })
  assert.deepEqual([loading.read().completed, loading.read().total], [300, 300])
  // The session about to open on them: its code fetched, nothing noted of it yet.
  loading.noted('opening', 'Opening the view')
  assert.deepEqual([loading.read().step, loading.read().total], ['opening', null])
})

test('the run-time fields the first image waits for are said built of waited for, read at a person’s pace, to their total', () => {
  // Mutants: the fields read at each frame; no `fields` step.
  let counts = { built: 0, waited: 3 },
    reads = 0,
    at = 0
  const fields = () => (reads++, counts)
  const { loading, frame, hooks } = drawing({ fields, now: () => at })
  loading.granted()
  const count = () => [loading.read().step, loading.read().completed, loading.read().total]
  frame('withheld')
  assert.deepEqual(count(), ['fields', 0, 3])
  assert.equal(loading.read().words, LOADING_WORDS.fields)
  at = 100
  counts = { built: 2, waited: 3 }
  frame('withheld')
  assert.deepEqual([reads, ...count()], [1, 'fields', 0, 3], 'not read again within its pace')
  at = 300
  frame('withheld')
  assert.deepEqual(count(), ['fields', 2, 3])
  at = 600
  counts = { built: 2, waited: 4 } // a field asked meanwhile
  frame('withheld')
  assert.deepEqual(count(), ['fields', 2, 4])
  at = 900
  frame('withheld', 3)
  assert.deepEqual([reads, loading.read().step], [3, 'pages'], 'pages in flight: no field read')
  at = 1200
  counts = { built: 4, waited: 4 }
  frame('withheld')
  assert.deepEqual(count(), ['fields', 4, 4], 'it ends at its total')
  at = 1500
  frame('withheld')
  assert.deepEqual(count(), ['image', null, null], 'none waited for: the image')
  at = 1800
  frame('drawn')
  assert.equal(hooks.size, 0)
  at = 2100
  frame('drawn')
  assert.equal(reads, 5, 'nothing read at the first image shown, nor after')
})

test('on any sequence of frames, the veil leaves at the first image presented whatever still streams, never before, its frame hook gone there; the pages said only while images are withheld', () => {
  // Mutant: the first image waits for no page in flight in the whole stream (`pagesLoading === 0`)
  // — the veil stays over images presented, the hook heard each frame.
  const VERDICTS = [
    'drawn',
    'still',
    'heldOnAnswer',
    'targetsAwaited',
    'swapped',
    'noiseFinal',
    'withheld',
  ]
  const presented = (verdict: string) =>
    verdict !== 'withheld' && verdict !== 'heldOnAnswer' && verdict !== 'targetsAwaited'
  const random = seeded(1605)
  for (let run = 0; run < 400; run++) {
    const { loading, frame, hooks } = drawing()
    loading.granted()
    const length = 1 + Math.floor(random() * 12)
    let shown = false
    for (let at = 0; at < length; at++) {
      // Withheld and held-empty frames weigh more: a sequence reaches its image late, or never.
      const verdict = VERDICTS[Math.floor(random() ** 0.4 * VERDICTS.length)]
      const flying = random() < 0.6 ? Math.floor(random() * 6) : 0
      frame(verdict, flying)
      const state = loading.read()
      shown ||= presented(verdict)
      const seen = `run ${run}, frame ${at}: ${verdict}, ${flying} pages`
      assert.equal(state.opening, !shown, seen)
      assert.equal(state.waiting, !shown, seen)
      assert.equal(hooks.size, shown ? 0 : 1, seen)
      if (!shown) assert.equal(state.step === 'pages', verdict === 'withheld' && flying > 0, seen)
    }
  }
})

test('a step said never goes back: the meshes landing while the session’s code loads leave “Opening the view”', () => {
  // Mutant: `noted` takes a `contents` note after the opening's.
  const { loading } = drawing()
  loading.granted()
  loading.noted('contents', 'Preparing the meshes', { completed: 2, total: 3 })
  loading.noted('opening', 'Opening the view')
  loading.noted('contents', 'Preparing the meshes', { completed: 3, total: 3 })
  assert.deepEqual([loading.read().step, loading.read().total], ['opening', null])
})

test('the state read at once is frozen, as every one told', () => {
  // Mutant: the first state kept unfrozen — a page that writes it changes what `same` compares.
  assert.ok(Object.isFrozen(drawing().loading.read()))
})

test('a session opened again before the first image counts its own fields from naught: never more than it waits for', () => {
  // The dense chart, its page hidden past `HIDDEN_RELEASE_MS`: `307 / 832` then `838 / 1667`, the
  // first session's builds kept and the second's added on them. Mutant: the fields kept across an
  // opening (`noteStep` resets nothing before the image) and counted on as one wait.
  let counts = { built: 0, waited: 832 },
    at = 0
  const { loading, frame } = drawing({ fields: () => counts, now: () => at })
  loading.granted()
  const seen: number[] = []
  const read = (next: typeof counts) => {
    counts = next
    at += 300
    frame('withheld')
    seen.push(loading.read().total ?? 0)
    return [loading.read().completed, loading.read().total]
  }
  read({ built: 0, waited: 832 })
  assert.deepEqual(read({ built: 307, waited: 832 }), [307, 832])
  // The world's session released and opened anew: its fields asked again.
  loading.noted('opening', 'Opening the view')
  assert.deepEqual(read({ built: 0, waited: 832 }), [0, 832])
  assert.deepEqual(read({ built: 3, waited: 832 }), [3, 832], 'what the second session built')
  assert.ok(
    seen.every((total) => total <= 832),
    `never more than 832 in all: ${seen}`,
  )
})

test('a world told not to draw waits on no image once its session is open, its models still waited for; drawn again, its image is', () => {
  // Mutant: `standing` reads no `drawing` — a world its page told not to draw would wait on an
  // image forever, and its page left hidden would keep its session for good (`pageLeave.ts`).
  let on = false
  const { loading, frame } = drawing({ drawing: () => on })
  loading.granted()
  loading.noted('preparation', 'Reading the cache', { phase: 'manifest', completed: 0, total: 1 })
  assert.deepEqual([loading.read().step, loading.read().waiting], ['cache', true], 'its opening')
  loading.noted('preparation', 'MeasuredWorld ready', { phase: 'ready', completed: 1, total: 1 })
  assert.deepEqual(
    [loading.read().step, loading.read().waiting, loading.read().opening],
    [null, false, true],
    'its session open, its image withheld: still to come, waited for by nobody',
  )
  const load = loading.started()
  assert.deepEqual([loading.read().step, loading.read().waiting], ['models', true], 'a model loads')
  load.ended()
  assert.equal(loading.read().waiting, false)
  on = true
  loading.drawingChanged()
  assert.deepEqual([loading.read().step, loading.read().waiting], ['image', true], 'drawn again')
  frame('drawn')
  assert.deepEqual([loading.read().waiting, loading.read().opening], [false, false])
})

test('a world drawn again after it stopped awaits its image afresh: the pages and fields its last frames counted are not said again', () => {
  // Mutant: `drawingChanged` keeps what the frames before the pause counted — said, stale, until
  // the next frame drawn.
  let on = true
  const fields = () => ({ built: 1, waited: 4 })
  const { loading, frame } = drawing({ drawing: () => on, fields, now: () => 0 })
  const pause = () => {
    on = false
    loading.drawingChanged()
    assert.equal(loading.read().waiting, false, 'its image withheld')
    on = true
    loading.drawingChanged()
    return [loading.read().step, loading.read().completed, loading.read().total]
  }
  loading.granted()
  frame('withheld', 3)
  assert.deepEqual([loading.read().step, loading.read().total], ['pages', 8])
  assert.deepEqual(pause(), ['image', null, null], 'no pages of the frames before')
  frame('withheld')
  assert.deepEqual([loading.read().step, loading.read().total], ['fields', 4])
  assert.deepEqual(pause(), ['image', null, null], 'no fields of the frames before')
})

test('an image drawn for its slot lifts the veil once it is put on the canvas, never at its drawing', () => {
  // Drawn for a slot the frame pace puts it on at (`drawnOwed`), an image may still be dropped
  // before it (`owedDropped`): the first image is the one a later frame tells shown (`owedShown`).
  const { loading, frame } = drawing()
  loading.granted()
  frame('drawnOwed')
  assert.equal(loading.read().opening, true, 'drawn, not shown yet')
  frame('notDrawn')
  assert.equal(loading.read().opening, true, 'dropped before its slot (`owedDropped`)')
  frame('drawnOwed')
  frame('withheld', 0, 2)
  assert.equal(loading.read().opening, false, 'put on the canvas at this frame')
})
