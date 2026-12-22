// A world's loading as one share of its whole opening (`WorldLoading.progress`, `progress.ts`):
// naught at its creation, under one till its first image is shown, one then; never going back;
// each step weighed by its share, a counted step by its count, one that counts nothing only once
// it ends. Each test names the mutant that turns it red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorldLoading } from './state.ts'
import { LOADING_SHARES, OPENING_ORDER } from './progress.ts'
import { drawing } from './state.fixture.ts'

const close = (actual: number, expected: number, message?: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ''} ${actual} ≠ ${expected}`)

/** The share of the opening's steps before `step`, in the order they come (`OPENING_ORDER`). */
const before = (step: (typeof OPENING_ORDER)[number]) =>
  OPENING_ORDER.slice(0, OPENING_ORDER.indexOf(step)).reduce((sum, s) => sum + LOADING_SHARES[s], 0)
const EARLY = LOADING_SHARES.device + LOADING_SHARES.models + LOADING_SHARES.meshes

test('the shares of the steps make the whole opening, the first image last', () => {
  // Mutant: a step left out of the shares — the opening never reaches one, or passes it.
  const sum = Object.values(LOADING_SHARES).reduce((a, b) => a + b, 0)
  close(sum, 1, 'the shares add up to the whole')
  assert.equal(OPENING_ORDER.at(-1), 'image', 'the first image is the last step')
  assert.ok(Object.values(LOADING_SHARES).every((share) => share > 0))
})

test('the opening is naught at the world’s creation, under one till its first image is shown, one at it', () => {
  // Mutant: `progress` read one once the last step is noted, before the image is shown.
  const { loading, frame } = drawing()
  assert.equal(loading.read().progress, 0, 'naught at creation')
  loading.granted()
  for (const step of ['textures', 'programs of the first image'])
    loading.noted('engine-preparation-step', step)
  loading.noted('preparation', 'ready', { phase: 'ready' })
  frame('withheld')
  assert.equal(loading.read().step, 'image')
  assert.ok(loading.read().progress < 1, 'the image drawn and not shown is not the whole')
  frame('drawn')
  assert.equal(loading.read().progress, 1, 'one at the first image shown')
  loading.started()
  assert.equal(loading.read().progress, 1, 'a later load takes nothing back')
})

test('each step weighs its share: a count by its count, the device, the models and the meshes side by side', () => {
  // Mutant: the models' bytes read as a share of their own band only once the device is granted.
  const { loading, frame } = drawing()
  const load = loading.started()
  load.progress({ phase: 'bytes', completed: 25, total: 100 })
  close(loading.read().progress, LOADING_SHARES.models / 4, 'a quarter of the models’ bytes')
  loading.noted('contents', 'Preparing the meshes', { completed: 1, total: 2 })
  close(loading.read().progress, LOADING_SHARES.models / 4 + LOADING_SHARES.meshes / 2)
  loading.granted()
  close(
    loading.read().progress,
    LOADING_SHARES.device + LOADING_SHARES.models / 4 + LOADING_SHARES.meshes / 2,
  )
  // The session opens with the models still in flight: the meshes are whole, the models not yet.
  loading.noted('preparation', 'Reading the cache', { phase: 'manifest', completed: 1, total: 4 })
  const cache = before('cache') + LOADING_SHARES.cache / 4
  close(
    loading.read().progress,
    cache + LOADING_SHARES.device + LOADING_SHARES.models / 4 + LOADING_SHARES.meshes,
  )
  load.ended()
  close(loading.read().progress, cache + EARLY, 'a load ended is all its bytes')
  loading.noted('preparation', 'pages', { phase: 'pages', completed: 3, total: 4 })
  close(loading.read().progress, EARLY + before('pages') + (3 / 4) * LOADING_SHARES.pages)
  frame('withheld', 2)
  // The frames' pages: those loaded (5) of those loaded and in flight (7) — under what was told.
  close(loading.read().progress, EARLY + before('pages') + (3 / 4) * LOADING_SHARES.pages)
})

test('a step that counts nothing moves the opening only once it ends, never on its own', () => {
  // Mutant: a step that counts nothing weighed whole as it begins.
  const { loading } = drawing()
  loading.granted()
  loading.noted('engine-preparation-step', 'shadow pipelines')
  const at = loading.read().progress
  close(at, EARLY + before('shadowPipelines'), 'the step begun adds nothing of its own')
  loading.noted('engine-preparation-step', 'shadow pipelines')
  assert.equal(loading.read().progress, at, 'said again, it is still under way')
  loading.noted('engine-preparation-step', 'global passes')
  close(loading.read().progress, at + LOADING_SHARES.shadowPipelines, 'ended, it is whole')
})

test('the opening never goes back: a step said again, a fault, a new opening, the page drawing again', () => {
  // Mutant: `progress` read from the step under way alone — a new opening sends it back to naught.
  let draws = true
  const { loading, frame, told } = drawing({ drawing: () => draws })
  loading.granted()
  loading.noted('engine-preparation-step', 'GPU cut')
  loading.noted('preparation', 'pages', { phase: 'pages', completed: 6, total: 8 })
  loading.noted('preparation', 'ready', { phase: 'ready' })
  frame('withheld', 30)
  loading.failed({ code: 'WEBGPU_LOST', message: 'The device was lost' })
  loading.noted('opening', 'The session opens')
  loading.noted('engine-preparation-step', 'textures')
  draws = false
  loading.drawingChanged()
  draws = true
  loading.drawingChanged()
  const said = [0, ...told.map((state) => state.progress)]
  assert.ok(
    said.every((share, i) => i === 0 || share >= said[i - 1]),
    `never back: ${said.join(', ')}`,
  )
  assert.ok(said.every((share) => share < 1))
  frame('drawn')
  assert.equal(loading.read().progress, 1)
})

test('a world that draws nothing waits for nothing: its opening is whole; a world closed keeps where it stood', () => {
  // Mutant: a headless world says naught for ever.
  assert.equal(createWorldLoading({ draws: false }).read().progress, 1)
  const { loading } = drawing()
  loading.granted()
  const at = loading.read().progress
  loading.close()
  assert.equal(loading.read().progress, at)
})
