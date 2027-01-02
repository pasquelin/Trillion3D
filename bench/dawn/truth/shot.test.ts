// A camera's truth (`shot.ts`): a refusal of the engine by a reference's name is that camera's, said in
// the report, no image written, the clock given back and the play going on; any other failure ends it.
// A capture is an instant: a world it moved ends the play by name, its poses said before and after.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { takeTruth } from './shot.ts'
import { truthRefusals } from './truthText.ts'

/** A world in reference mode, its camera its one node: what a capture's poses are read on. */
const referenceWorld = () => ({
  reference: { samples: 16, last: { holdFrames: 1, holdSeconds: 1 } },
  diagnostic: { why: { open: async () => undefined } },
  camera: { matrixWorld: { elements: new Float64Array(16) } },
  scene: { traverse() {} },
})

/** A truth of the camera `still` whose capture the engine answers with `buffer`; what the bench
 *  says meanwhile is kept (`said`). */
function truthOf(
  t: TestContext,
  buffer: (world: ReturnType<typeof referenceWorld>) => Promise<unknown>,
  older: string[] = [],
  incomplete?: () => string | null,
) {
  const said: string[] = []
  t.mock.method(console, 'error', (line: unknown) => void said.push(String(line)))
  const dir = mkdtempSync(join(tmpdir(), 'truth-'))
  for (const name of older) writeFileSync(join(dir, name), 'an older run’s')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const page = globalThis as { benchCapture?: unknown }
  page.benchCapture = { buffer }
  t.after(() => delete page.benchCapture)
  const clock = { frozen: false }
  const taken = takeTruth(
    referenceWorld() as never,
    { width: 2, height: 2 },
    clock as never,
    { truthDir: dir, scenario: { name: 's' }, engine: { commit: 'c' } } as never,
    { segment: 'still', shot: 'still', incomplete },
  )
  return { dir, clock, taken, said }
}

/** A truth of the camera `still` whose capture the engine fails with `error`. */
const refusedBy = (t: TestContext, error: object, older: string[] = []) =>
  truthOf(t, () => Promise.reject(error), older)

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

/** A capture that moves the world's one node, as a frame of the world drawn in it would. */
const moving = (answer: () => Promise<unknown>) => (world: ReturnType<typeof referenceWorld>) => {
  world.camera.matrixWorld.elements[12] = 1
  return answer()
}

test('a capture that moved the world ends the play by name, drawn or refused, its poses said before and after it', async (t) => {
  const drawn = () => Promise.resolve({ data: new Uint8Array(16) })
  const refused = () => Promise.reject({ code: 'REFERENCE_NOT_HELD', message: 'no' })
  for (const answer of [drawn, refused]) {
    const { dir, clock, taken, said } = truthOf(t, moving(answer))
    await assert.rejects(
      taken,
      /^Error: BENCH_TRUTH_MOVED: still: the world moved while its capture was drawn, its poses (0:\w{32}) before it and (?!\1)0:\w{32} after$/,
    )
    assert.ok(
      said.some((line) =>
        /^\[bench\] truth still: poses 0:\w{32} before its capture, 0:\w{32} after$/.test(line),
      ),
      'its poses said before and after it',
    )
    assert.deepEqual(readdirSync(dir), [], 'no image nor record of a world that moved')
    assert.equal(clock.frozen, false)
  }
  // A capture that moved nothing says its poses alike, and goes on.
  const { taken, said } = refusedBy(t, { code: 'REFERENCE_NOT_HELD', message: 'no' })
  assert.ok('refused' in ((await taken) as object))
  assert.ok(said.some((line) => /poses (0:\w{32}) before its capture, \1 after$/.test(line)))
})

test('any other failure of the capture ends the play, named: a capture busy, a canvas resized, a device lost', async (t) => {
  for (const code of ['REFERENCE_CAPTURE_BUSY', 'REFERENCE_CANVAS_RESIZED', 'WEBGPU_LOST']) {
    const { taken } = refusedBy(t, { code, message: 'no' })
    await assert.rejects(taken, new RegExp(`^Error: BENCH_TRUTH: ${code} at still: no`))
  }
})

test('a truth that may miss an object says why in its record and to its play, read as it ends; a whole one says nothing (#1710)', async (t) => {
  for (const why of ['objects still joining', null]) {
    let ended = false
    const drawn = async () => ((ended = true), { data: new Uint8Array(16) })
    const { dir, taken } = truthOf(t, drawn, [], () => (ended ? why : 'read too early'))
    const { incomplete } = (await taken) as { incomplete?: string }
    assert.equal(incomplete, why ?? undefined)
    const record = JSON.parse(readFileSync(join(dir, 'still.json'), 'utf8'))
    assert.equal(record.incomplete, why ?? undefined)
  }
})
