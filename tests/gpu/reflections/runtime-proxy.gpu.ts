// A floor reflects what the image does not hold — the hidden side of an emissive body, a thin post between
// two bodies, a blended shell's far wall —, and the run-time proxy (a world made at run time has no cooked
// one) answers where the screen cannot. Proved on a generated FAMILY (`runtimeFamilyCases.ts`): each case is
// a seed's scene — 1 to 50 spheres, boxes, tori, posts, quads, discs and morphed spheres, emitting or dark,
// opaque or blended, still or moving —, over a metal or a dielectric floor of roughness 0 to 0.6, seen from
// grazing to straight down, with the temporal accumulation on or off. The rule is analytic
// (`runtimeFamilyExpect.ts`): at each floor pixel the exact geometry gives the mean radiance of the lobe the engine
// traces (`runtimeFamilyLobe.ts`), and the reflection target the engine wrote — before the resolve weighs it on the
// floor's reflectance — must show the share of it its rays answer (`tracedShare`: all of it under a roughness of 0.3, none from 0.4, the rest the view probes')
// within the declared tolerance — a hit pixel the body's radiance, a miss pixel the (black) environment.
// A case passes at `PASS_RATE` of its decided pixels; the worst pixel of each case is reported, and the
// decided and failing pixels by what their mirror ray meets first (`byFirst`), each hold's frames (`holds`).
//
//   node bench/dawn/proofs.ts tests/gpu/reflections/runtime-proxy.gpu.ts
//   TRILLION3D_CASE=<n> draws that case alone
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { writeFileSync } from 'node:fs'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { FAMILY_SIZE, familyCase } from './runtimeFamilyCases.ts'
import { expectedFloor, judge, TOLERANCE, tracedShare } from './runtimeFamilyExpect.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'

const PASS_RATE = 0.95
/** Cases that must reach the pass rate: all of them. */
const rates: number[] = []

const only = process.env.TRILLION3D_CASE
for (let index = 0; index < FAMILY_SIZE; index++)
  if (only === undefined || Number(only) === index)
    test(
      `case ${index}: the floor shows the shapes' radiance within ${TOLERANCE.relative * 100}%`,
      { timeout: 300_000 },
      async () => {
        const c = familyCase(index)
        // Where a case's time goes, the page's play or the expectation's lobes (`ms`): what a shorter proof would cut.
        const started = performance.now()
        const page = (await loadPage(
          resolve(import.meta.dirname, 'runtimeFamilyPage.ts'),
          'reflectionFamily',
        )) as typeof import('./runtimeFamilyPage.ts')
        const result = await runOnDawn(page.run, {
          index,
          limit: Number(process.env.TRILLION3D_HOLD ?? 400),
        })
        const played = performance.now()
        if (result.error) console.log(`CASE ${index} ERROR ${String(result.error).slice(0, 600)}`)
        assert.equal(result.error, undefined, result.error)
        assert.deepEqual(result.errors, [])
        assert.deepEqual(result.worldErrors, [], "the world's own device raised no error")
        const { width = 0, height = 0, drawn, samples = [], frames = 0, holds = [] } = result
        if (process.env.TRILLION3D_DUMP)
          writeFileSync(
            `${process.env.TRILLION3D_DUMP}-${index}.json`,
            JSON.stringify({ width, height, samples }),
          )
        const loose = holds.filter(([, held]) => !held).length
        const decided = expectedFloor(c, width, height)
        const ms = [played - started, performance.now() - played].map(Math.round)
        const { passed, rate, worst, kinds, byFirst, byShape } = judge(decided, samples, c)
        rates.push(rate)
        console.log(
          JSON.stringify({
            index,
            seed: c.seed,
            shapes: c.shapes.length,
            floor: c.floor,
            traced: tracedShare(c.floor.roughness),
            taa: c.temporal,
            frames,
            drawn,
            target: [width, height],
            holds,
            ms,
            decided: decided.length,
            passed,
            kinds,
            byFirst,
            // Each shape with a failing pixel: its tally, kind, and largest axis distance from the eye, where its move ends.
            lost: Object.entries(byShape)
              .filter(([, [failed]]) => failed > 0)
              .map(([k, tally]) => {
                const s = c.shapes[Number(k)]
                const far = maxOf(s.centre.map((v, m) => Math.abs(v + s.move[m] - c.eye[m])))
                return [Number(k), ...tally, s.kind, Number(far.toFixed(1))]
              }),
            rate: Number(rate.toFixed(3)),
            worst: { ...worst, off: Number(worst.off.toFixed(2)) },
          }),
        )
        assert.equal(loose, 0, `an image not held within its frames: ${JSON.stringify(holds)}`)
        assert.ok(decided.length >= 20, `${decided.length} decided floor pixels`)
        assert.ok(
          rate >= PASS_RATE,
          `${passed} of ${decided.length} decided pixels pass (${rate.toFixed(3)})`,
        )
      },
    )

test('the worst case of the family', () => {
  console.log(JSON.stringify({ worstRate: minOf(rates), cases: rates.length }))
})
