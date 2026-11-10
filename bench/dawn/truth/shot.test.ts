// A camera's truth (`shot.ts`): a refusal of the engine by a reference's name is that camera's, said in
// the report, no image written, the clock given back and the play going on; any other failure ends it.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { takeTruth } from './shot.ts'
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
  const world = { reference: { samples: 16 }, diagnostic: { why: { open: async () => undefined } } }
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

test('any other failure of the capture ends the play, named: a capture busy, a canvas resized, a device lost', async (t) => {
  for (const code of ['REFERENCE_CAPTURE_BUSY', 'REFERENCE_CANVAS_RESIZED', 'WEBGPU_LOST']) {
    const { taken } = refusedBy(t, { code, message: 'no' })
    await assert.rejects(taken, new RegExp(`^Error: BENCH_TRUTH: ${code} at still: no`))
  }
})
