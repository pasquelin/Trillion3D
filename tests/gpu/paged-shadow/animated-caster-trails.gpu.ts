// A lamp that moved leaves no trail in the shadow cache: the scene of the `keyframes-by-hand` example
// (a desk, a lamp of three joint groups, a shadow-casting room spot) reaches one final pose four ways,
// in a fresh world each — the mixer plays its clip and stops, a script writes the joints and the
// position frame by frame, the pose is written once after the world opened at the lamp's rest, the
// pose is set before the world's first frame — and after the same settle frames the four images must
// be the same one, to the 8-bit rounding. A pixel that differs is a shadow held from a pose the lamp
// has left. The page (`animatedCasterPage.ts`) prints the counts of differing pixels as JSON — on the
// lamp and off it (`animatedCasterWorld.ts`) — with each world's pose and the lamp's world matrices as
// its view held, the texels of its local lights' shadow mask apart from the fresh world's, word for
// word (none apart, the shadow maps hold no trail), what each world's hold drew for (`tails`), and,
// where any differ, where they lie and what drawing on past the hold and each cut of the engine leave
// of them (`residue`, `animatedCasterResidue.ts`).
//
//   node bench/dawn/proofs.ts tests/gpu/paged-shadow/animated-caster-trails.gpu.ts
//   node --experimental-strip-types --test tests/gpu/paged-shadow/animated-caster-trails.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'

test('a caster that moved and stopped casts the shadow of a caster set there', async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'animatedCasterPage.ts'),
    'pagedShadowAnimatedCaster',
  )) as typeof import('./animatedCasterPage.ts')
  const pageErrors: string[] = []
  const read = await runOnDawn(page.run, undefined, pageErrors)
  console.log(JSON.stringify(read))
  assert.deepEqual([...(read.errors ?? []), ...pageErrors], [])
  assert.ok(
    Object.values(read.drawn).every((drawn) => drawn > 2000),
    `the scene is drawn: ${JSON.stringify(read.drawn)}`,
  )
  assert.notDeepEqual(read.firstPose, read.midPose, 'the clip moved the lamp')
  // On red: the pixels on the lamp and off it, the shadow mask's texels apart, the mixer's mask against the other ways'
  // (none apart: every moved lamp holds one shadow, the fresh lamp another), and each world's pose and matrices as its view
  // held.
  const where = (way: 'mixer' | 'script' | 'jump') =>
    `${JSON.stringify(read.against[way])} masks ${JSON.stringify(read.masks[way])} moved ${JSON.stringify(read.movedMasks)} ${JSON.stringify({ [way]: read.atRead[way], fresh: read.atRead.fresh })}`
  assert.equal(read.against.mixer.differing, 0, `the mixer left no stale shadow: ${where('mixer')}`)
  assert.equal(
    read.against.script.differing,
    0,
    `the script left no stale shadow: ${where('script')}`,
  )
  assert.equal(read.against.jump.differing, 0, `the jump left no stale shadow: ${where('jump')}`)
})
