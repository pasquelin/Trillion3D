// Each comparison with the image before written by hand on a runtime's count
// (`scripts/lint/lint-image-before.ts`), planted in a module and linted through the repository's
// own configuration: refused in every file; `followsLast` and a count compared otherwise pass.
import test from 'node:test'
import assert from 'node:assert/strict'
import { findings } from './lintText.fixture.ts'

/** The counts a planted module compares, a runtime's run's. */
const RUN = 'type R = { frame: number; images: number; viewFrames: number; viewImages: number }\n'

/** One planted module per comparison, each a declaration the lint has nothing else to say about. */
const BY_HAND: Record<string, string> = {
  'the session frame': `${RUN}export const f = (run: R, last: number) => last === run.frame - 1\n`,
  'the session images': `${RUN}export const f = (run: R, last: number) => last === run.images - 1\n`,
  'a runtime’s run': `${RUN}export const f = (rt: { run: R }, last: number) => last !== rt.run.frame - 1\n`,
  'the count first': `${RUN}export const f = (run: R, last: number) => run.images - 1 === last\n`,
  'the view frames': `${RUN}export const f = (run: R, last: number) => last === run.viewFrames - 1\n`,
}

test('a comparison with the image before by hand on a runtime’s count is refused in a package, a test and a tool', async () => {
  for (const [form, code] of Object.entries(BY_HAND))
    for (const path of [
      'packages/sdk-browser/src/planted.ts',
      'packages/sdk-browser/src/planted.test.ts',
      'scripts/planted.ts',
    ])
      assert.equal((await findings(code, path)).length, 1, `${form} in ${path}`)
})

test('the common test, a count read otherwise and another number before pass', async () => {
  const code = [
    "import { followsLast } from './frame/loop/imageNumber.ts'",
    RUN,
    'export const a = (run: R, last: number) => followsLast(last, run.viewFrames)',
    'export const b = (run: R, last: number) => last === run.frame',
    'export const c = (run: R, last: number) => last === run.frame - 2',
    'export const d = (s: { lastImage: number }, image: number) => s.lastImage + 1 === image',
    'export const e = (o: { frame: number }, last: number) => last === o.frame - 1',
  ].join('\n')
  assert.deepEqual(await findings(code, 'packages/sdk-browser/src/planted.ts'), [])
})
