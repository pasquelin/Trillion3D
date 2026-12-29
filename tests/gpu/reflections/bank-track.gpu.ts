// A bank's track seen in a reflection (#1867): posts that play a track of an animation bank are posed by the GPU (the bank pass), and
// the scene trace copies that palette into their poses (`copyPoses`), their nodes reaching as far as the track's bounds. Three posts
// over a smooth metal floor play one track whose upper joint bends them by `MOVE` (`bankTrackCases.ts`): still at its last key from
// the first image, moving there over a second, or jumping there in two frames. Once the world holds, the reflection target must show
// the bent posts, as the family's exact geometry gives them (`expectedFloor`, `runtimeFamilyRays.ts`):
// - at least `PASS_RATE` of the decided pixels within the family's tolerance (`TOLERANCE`);
// - on the pixels where the bent posts and the posts at rest differ by more than the tolerance (at least `DISCRIMINATING` of them),
//   at least `PASS_RATE` match the bent posts and at most `REST_RATE` match the posts at rest: the pose is seen, not the rest.
// Mutants, each red (to be run once on a GPU): the palettes the GPU posed left uncopied into the poses (`copyPoses` a no-op: the
// posts' triangles collapse to the origin, nothing reflected); the copy made before the bank pass (the last image's pose, the moving
// and fast regimes caught mid-bend); the poses written once and never again (`posesWriter.write` skipping a pose it has kept whatever
// its words, the moving regime frozen at its first key).
//
//   node bench/dawn/proofs.ts tests/gpu/reflections/bank-track.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { bankCase, MOVE, REGIMES, type Regime } from './bankTrackCases.ts'
import { expectedFloor, judge } from './runtimeFamilyExpect.ts'
import { differ } from './twinCompare.ts'

const PASS_RATE = 0.95
/** The most of the discriminating pixels that may match the posts at rest. */
const REST_RATE = 0.2
/** The fewest pixels that tell the bent posts from the posts at rest. */
const DISCRIMINATING = 20

for (const regime of Object.keys(REGIMES) as Regime[])
  test(
    `${regime}: the reflection shows the posts where the bank's track bends them`,
    { timeout: 300_000 },
    async () => {
      const page = (await loadPage(
        resolve(import.meta.dirname, 'bankTrackPage.ts'),
        'bankTrack',
      )) as typeof import('./bankTrackPage.ts')
      const result = await runOnDawn(page.run, { regime, limit: 600 })
      assert.equal(result.error, undefined, result.error)
      assert.deepEqual(result.errors, [])
      assert.deepEqual(result.worldErrors, [], "the world's own device raised no error")
      const {
        width = 0,
        height = 0,
        samples = [],
        time = 0,
        holds: [hold = [0, false]] = [],
      } = result
      assert.ok(hold[1], `the world held after ${hold[0]} frames, drawn for ${hold[2]}`)
      const bent = expectedFloor(bankCase(MOVE), width, height),
        rest = expectedFloor(bankCase([0, 0, 0]), width, height)
      const all = judge(bent, samples)
      // The pixels decided in both scenes whose colours tell them apart.
      const atRest = new Map(rest.map((d) => [d.index, d]))
      const telling = bent.filter((d) => {
        const other = atRest.get(d.index)
        return other !== undefined && differ(d.expected, other.expected)
      })
      const posed = judge(telling, samples),
        still = judge(
          telling.map((d) => atRest.get(d.index)!),
          samples,
        )
      console.log(
        JSON.stringify({
          regime,
          time,
          hold,
          decided: bent.length,
          rate: Number(all.rate.toFixed(3)),
          kinds: all.kinds,
          telling: telling.length,
          posed: Number(posed.rate.toFixed(3)),
          rest: Number(still.rate.toFixed(3)),
          worst: { ...all.worst, off: Number(all.worst.off.toFixed(2)) },
        }),
      )
      assert.ok(all.rate >= PASS_RATE, `${all.passed} of ${bent.length} decided pixels pass`)
      assert.ok(
        telling.length >= DISCRIMINATING,
        `${telling.length} pixels tell the pose from the rest`,
      )
      assert.ok(posed.rate >= PASS_RATE, `${posed.passed} of ${telling.length} show the bent posts`)
      assert.ok(
        still.rate <= REST_RATE,
        `${still.passed} of ${telling.length} show the posts at rest`,
      )
    },
  )
