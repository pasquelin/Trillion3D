// Each comparison with the image before written by hand on a runtime's count
// (`scripts/lint/lint-image-before.ts`), planted in a module and linted through the repository's
// own configuration: refused in every file; `followsLast` and a count compared otherwise pass. In
// the engine's browser sources, every comparison with a neighbour on a number named a frame or an
// image is refused too, once; one on a number named otherwise passes there.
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

/** One planted module per neighbour test on a number named a frame or an image, in each form. */
const NAMED: Record<string, string> = {
  'the image after the last': `export const f = (s: { lastImage: number }, image: number) => s.lastImage + 1 === image\n`,
  'one before the frame': `export const f = (o: { frame: number }, last: number) => last === o.frame - 1\n`,
  'the last plus one': `export const f = (frame: number, last: number) => frame === last + 1\n`,
  'one plus the last': `export const f = (s: { lastFrame: number }, now: number) => 1 + s.lastFrame !== now\n`,
  'the number first': `export const f = (viewImages: number, last: number) => viewImages - 1 !== last\n`,
}

test('a neighbour test on a number named a frame or an image is refused once in the engine’s browser sources, a test there too, and passes elsewhere', async () => {
  for (const [form, code] of Object.entries(NAMED)) {
    for (const path of [
      'packages/sdk-browser/src/planted.ts',
      'packages/sdk-browser/src/planted.test.ts',
    ])
      assert.equal((await findings(code, path)).length, 1, `${form} in ${path}`)
    for (const path of ['packages/sdk-core/src/planted.ts', 'scripts/planted.ts'])
      assert.deepEqual(await findings(code, path), [], `${form} in ${path}`)
  }
})

test('the common test, a count read otherwise, another number before and a neighbour named otherwise pass', async () => {
  const code = [
    "import { followsLast } from './frame/loop/imageNumber.ts'",
    RUN,
    'export const a = (run: R, last: number) => followsLast(last, run.viewFrames)',
    'export const b = (run: R, last: number) => last === run.frame',
    'export const c = (run: R, last: number) => last === run.frame - 2',
    'export const d = (list: number[], at: number) => at === list.length - 1',
    'export const e = (s: { stamp: number; next: number }) => s.stamp !== s.next - 1',
    'export const g = (images: number[], at: number) => at + 1 === images.length',
  ].join('\n')
  assert.deepEqual(await findings(code, 'packages/sdk-browser/src/planted.ts'), [])
})
