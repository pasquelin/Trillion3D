// A camera's truth (`shot.ts`): a refusal of the engine by a reference's name is that camera's, said in
// the report, no image written, the clock given back and the play going on; any other failure ends it.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { takeTruth, watchTiles } from './shot.ts'
import { truthRefusals } from './truthText.ts'

/** A truth of the camera `still` whose capture the engine fails with `error`. */
function refusedBy(t: TestContext, error: object, older: string[] = []) {
  t.mock.method(console, 'error', () => {})
  const dir = mkdtempSync(join(tmpdir(), 'truth-'))
  for (const name of older) writeFileSync(join(dir, name), 'an older run’s')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const page = globalThis as { benchCapture?: unknown }
  page.benchCapture = { buffer: () => Promise.reject(error) }
  t.after(() => delete page.benchCapture)
  const world = {
    reference: { samples: 16 },
    diagnostic: { why: { open: async () => undefined } },
    // The tiles' watch (`watchTiles`) hears its frames: none come.
    onFrame: () => () => {},
  }
  const clock = { frozen: false }
  const taken = takeTruth(
    world as never,
    { width: 2, height: 2 },
    clock as never,
    { truthDir: dir } as never,
    { segment: 'still', shot: 'still' },
  )
  return { dir, clock, taken }
}

test('a camera the engine refuses by a reference’s name resolves to its refusal, no image written, the clock given back', async (t) => {
  const { dir, clock, taken } = refusedBy(
    t,
    {
      code: 'REFERENCE_SAMPLE_NOT_DRAWN',
      message: 'Sample 3 was not drawn within the samples’ 600 s',
    },
    ['still.png', 'still.json', 'move.png'],
  )
  const { refused } = (await taken) as { refused: string }
  assert.match(refused, /^BENCH_TRUTH: REFERENCE_SAMPLE_NOT_DRAWN at still: Sample 3/)
  assert.deepEqual(
    readdirSync(dir),
    ['move.png'],
    'no image nor record of the camera, an older one’s gone',
  )
  assert.equal(clock.frozen, false)
  assert.deepEqual(
    truthRefusals([{ name: 'still', refused: [{ shot: 'still', refused }] }])
      .at(2)!
      .split('\n')
      .at(-1),
    `| still | still | ${refused} |`,
  )
  assert.deepEqual(
    truthRefusals([{ name: 'still', refused: [] }]),
    [],
    'none said where none was refused',
  )
})

/** What a tile watch (`watchTiles`) says of images whose metrics are `frames`, in turn. */
function watched(frames: readonly object[]) {
  let hook: ((frame: { metrics: object }) => void) | undefined
  const world = { onFrame: (heard: typeof hook) => ((hook = heard), () => (hook = undefined)) }
  const tiles = watchTiles(world as never)
  for (const metrics of frames) hook!({ metrics })
  tiles.off()
  return JSON.parse(tiles.read()) as { missing: string[]; imagesThat: Record<string, number> }
}

test('a tile watch counts what moved between two images that read it, and names a counter none read as missing', () => {
  const none = { textureTilesServed: null, textureTilesEvicted: null, textureTilesRefused: null }
  const still = watched([none, none, none])
  assert.deepEqual(
    still.imagesThat,
    { served: 0, evicted: 0, refused: 0, pending: 0 },
    'a world streaming no texture: nothing moved',
  )
  assert.equal(still.missing.length, 7)
  const read = {
    textureTilesServed: 3,
    textureTilesEvicted: 0,
    textureTilesRefused: 0,
    textureTilesPending: 1,
  }
  const after = { ...read, textureTilesServed: 4, textureTilesEvicted: 1, textureTilesPending: 0 }
  const moving = watched([read, read, after])
  assert.deepEqual(moving.imagesThat, { served: 1, evicted: 1, refused: 0, pending: 2 })
  assert.deepEqual(moving.missing, [
    'textureTilesRequested',
    'textureTilesDeferred',
    'textureTilesResident',
  ])
})

test('any other failure of the capture ends the play, named: a capture busy, a canvas resized, a device lost', async (t) => {
  for (const code of ['REFERENCE_CAPTURE_BUSY', 'REFERENCE_CANVAS_RESIZED', 'WEBGPU_LOST']) {
    const { taken } = refusedBy(t, { code, message: 'no' })
    await assert.rejects(taken, new RegExp(`^Error: BENCH_TRUTH: ${code} at still: no`))
  }
})
