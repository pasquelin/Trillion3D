// The default fraction's guard climbs by measured steps (`scaleGuard.ts` `upFrom`, `steppedBack`):
// where no step taught it a power, a step up goes as far as the area's reading holds or to the
// nearest rung a power is learnt from, read as the side, the further; the new rung's first five
// times teach the power and judge the step — kept where they hold the target, stepped back at once
// else, the rung marked left. Read as the area alone, a cost that barely follows the scale — the
// boss's long street, the scale to the power 0.25 — left the image under a room it held.
import test from 'node:test'
import assert from 'node:assert/strict'
import { judgeGuard } from './scaleGuard.ts'
import { guardOf, steady, STREET, STREET_SEAT } from './scaleGuard.fixture.ts'

/** The scale `rung` sixty-fourths of the street's default fraction under it. */
const at = (rung: number) => STREET * (1 - rung / 64)

/** Whether `value` is `expected` within a rounding. */
const near = (value: number, expected: number) => Math.abs(value - expected) < 1e-9

/** The street at 0.405 of the display, sixteen sixty-fourths under its fraction, at 30 a second:
 *  the target 32.63 ms, the room 32.53. */
const SEAT = { ...STREET_SEAT, rung: 16, aim: 4 }

test('no power learnt: 29.5 ms at 0.405 of the display climbs to the nearest rung its power is learnt from, read as the side, where the area holds two sixty-fourths', () => {
  // Read as the area, two sixty-fourths up draw 32.01 ms, three 33.30; read as the side, the three
  // that take the scale 6 % up — a power learnt from them — 31.34, under the room.
  const g = guardOf(steady(29.5), SEAT)
  g.now = 0
  judgeGuard(g)
  assert.equal(g.rung, 16, 'asked, not yet taken')
  g.now = 4000
  judgeGuard(g)
  assert.equal(g.rung, 13)
  assert.deepEqual([g.climbed, g.before, g.from], [16, 29.5, at(16)], 'judged on its first times')
  // A power learnt: its own reading alone — the side's nearer rung is no step more.
  const learnt = guardOf(steady(29.5), SEAT, { learnt: 2 })
  learnt.now = 0
  judgeGuard(learnt)
  learnt.now = 4000
  judgeGuard(learnt)
  assert.equal(learnt.rung, 14)
})

test('the step judged on its first five times: going as the scale to the power 0.25 it holds and teaches it; one a power read kinder passes the target and is stepped back at once to the rung it left, marked left, the power it taught kept', () => {
  // 29.95 ms three sixty-fourths up from 29.5: the power 0.25, under the target — kept.
  const climb = { climbed: 16, before: 29.5, from: at(16) },
    kept = guardOf(steady(29.5 * (51 / 48) ** 0.25, 5), { ...SEAT, rung: 13 }, climb)
  assert.ok(near(kept.learnt, 0.25), `the power ${kept.learnt}`)
  kept.now = 0
  judgeGuard(kept)
  assert.deepEqual([kept.rung, Number.isNaN(kept.climbed)], [13, true])
  // Twelve sixty-fourths up from 26 ms on a power of 1, drawn as the area, 40.63 ms: past the
  // target, which the rung it left holds — back at once, the area learnt; the sixteenths down
  // would take it to twelve, 30.5 ms, short of the rung it left.
  const ms = 26 * (60 / 48) ** 2,
    far = { climbed: 16, before: 26, from: at(16), learnt: 1 },
    back = guardOf(steady(ms, 5), { ...SEAT, rung: 4 }, far)
  back.now = 0
  judgeGuard(back)
  assert.deepEqual([back.rung, back.left, back.leftAt], [16, 4, ms])
  assert.ok(near(back.learnt, 2), `the power ${back.learnt}`)
  // Under a target the rung it left does not hold either, 24.3 ms: the sixteenths down as ever,
  // to the floor — 23.1 ms read as the area.
  const lower = guardOf(steady(ms, 5), { ...SEAT, rung: 4 }, far)
  lower.target = 24.3
  lower.now = 0
  judgeGuard(lower)
  assert.deepEqual([lower.rung, lower.left], [19, 4])
})

test('a sixty-fourth up on a power that read it kinder than it is: stepped back, and the power forgotten — it taught nothing and would ask the step again four seconds on', () => {
  // One sixty-fourth up on a power of 0.25 learnt before, drawn 32.7 ms: past the 32.63-ms target,
  // which the rung it left holds, 32.53 brought there.
  const g = guardOf(steady(32.7, 5), { ...SEAT, rung: 15 }, { climbed: 16, learnt: 0.25 })
  g.now = 0
  judgeGuard(g)
  assert.deepEqual([g.rung, g.left, Number.isNaN(g.learnt)], [16, 15, true])
})
