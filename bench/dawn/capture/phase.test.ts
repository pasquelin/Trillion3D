// The phase a capture is drawn at, read from the engine's sequences, and the refusal by name of
// live plays that drew a capture at two phases, naming the first index that differs (#1598).
import test from 'node:test'
import assert from 'node:assert/strict'
import { firstDiffering, phaseMismatches, phaseOf, refuseOtherPhases } from './phase.ts'
import type { ImageSequences } from '../../../packages/sdk-browser/src/frame/render/imageSequences.ts'

const world = (read: ImageSequences | null) => ({ diagnostic: { sequences: () => read } })

test("a capture's phase is the engine's indices in its order; none before its session opened", () => {
  const read = {
    pages: 12,
    tiles: 800,
    image: 40,
    real: 4.1666666,
    world: 2,
    noise: 3,
    jitter: 5,
    history: 6,
    feedback: 1,
  }
  assert.equal(
    phaseOf(world(read)),
    'pages=12 tiles=800 image=40 real=4.166667 world=2 noise=3 jitter=5 history=6 feedback=1',
  )
  assert.equal(phaseOf(world(null)), undefined)
  assert.equal(phaseOf({ diagnostic: {} } as never), undefined, 'an engine that reads none')
})

test('the first index that differs is named with both values', () => {
  assert.deepEqual(firstDiffering('pages=1 tiles=800 noise=3', 'pages=1 tiles=768 noise=5'), {
    key: 'tiles',
    value: '800',
    other: '768',
  })
  assert.equal(firstDiffering('pages=1 noise=3', 'pages=1 noise=3'), null)
})

test('live plays drawn at two phases are refused by name, counted by the first index that differs', () => {
  const at = (noise: number, tiles = 800) => `pages=9 tiles=${tiles} noise=${noise}`
  const plays = [
    [
      { shot: 'a', phase: at(0) },
      { shot: 'b', phase: at(1) },
      { shot: 'c', phase: at(2) },
    ],
    [
      { shot: 'a', phase: at(0) },
      { shot: 'b', phase: at(2) },
      { shot: 'c' }, // a run file older than the phase: differs from none
    ],
    [
      { shot: 'a', phase: at(0, 768) },
      { shot: 'b', phase: at(1) },
      { shot: 'c', phase: at(2) },
    ],
  ]
  assert.deepEqual(
    phaseMismatches(plays).map(({ play, shot, key }) => `${play} ${shot} ${key}`),
    ['2 b noise', '3 a tiles'],
  )
  assert.throws(() => refuseOtherPhases(plays), {
    message:
      "BENCH_GHOST_PHASE: 2 captures drawn at another phase than play 1's; the first index that differs: noise (1), tiles (1)\nplay 2, b: noise 2, play 1 1\nplay 3, a: tiles 768, play 1 800",
  })
  assert.doesNotThrow(() => refuseOtherPhases([plays[0], plays[0]]))
})
