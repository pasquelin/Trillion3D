// The hand-over proofs' judge (`handOverJudge.ts`): a play holds the rule where every frame draws each
// mesh whole — another geometry before its hand-over, its one level, the level its view asks lie
// within a ring of pixels of one another, never a mesh lost — and every frame between two hand-overs
// draws what the last of them draws, the rows drawn last the settled image; a mesh ends the play on
// the row the settled world draws it from, one cut with its levels where its geometry has some.
// Sequences shaped as the device printed them at f6a21ef420, when a static mesh was cut on one level
// first, then refined (before #1606).
import test from 'node:test'
import assert from 'node:assert/strict'
import { brokenRule, endedAwry, firstWhole, handedToLevels, type Played } from './handOverJudge.ts'

/** `count` frames drawing `red` pixels each. */
const frames = (red: number, count: number) => Array.from({ length: count }, () => red)

/** A play of one ball, the settled image `settled`. */
const ball = (reds: number[], handOvers: number[], settled: number): Played => ({
  reds,
  handOvers: [handOvers],
  settled,
  meshes: 1,
})

test('a ball drawn from another geometry before its hand-over and from its one level, a ring of pixels apart from its settled image, is drawn whole', () => {
  // A ball of 32 segments given one of 160, handed over to its one level at 1, its refined levels at 9.
  const played = ball([2922, ...frames(2936, 8), ...frames(2957, 13)], [1, 9], 2957)
  assert.equal(firstWhole(played), 0)
  assert.equal(brokenRule(played, 0), undefined)
  // Eight balls: the one levels and the levels their views ask lie within the ring too.
  const burst: Played = {
    reds: [0, ...frames(23125, 4), ...frames(23180, 13)],
    handOvers: frames(5, 8).map((at) => [at]),
    settled: 23180,
    meshes: 8,
  }
  assert.equal(firstWhole(burst), 1)
  assert.equal(brokenRule(burst, 0), undefined)
})

test('a frame that draws part of a ball at its hand-over breaks the rule, however few its pixels', () => {
  const played = ball([2922, ...frames(2936, 7), 2950, ...frames(2957, 12)], [1, 8], 2957)
  assert.equal(brokenRule(played, 0), 'frame 8 drew 2950 where its rows draw 2957 (frames 8 to 20)')
  // Before it, between its two hand-overs, alike.
  const before = ball([2922, 2930, ...frames(2936, 6), ...frames(2957, 12)], [1, 8], 2957)
  assert.equal(brokenRule(before, 0), 'frame 1 drew 2930 where its rows draw 2936 (frames 1 to 7)')
})

test('a row handed over before the pages its view asks, drawn coarser at its swap and finer as they land, breaks the rule', () => {
  const played = ball([...frames(2922, 5), 2880, 2930, ...frames(2957, 12)], [5], 2957)
  assert.equal(brokenRule(played, 0), 'frame 5 drew 2880 where its rows draw 2957 (frames 5 to 18)')
})

test('a ball of eight lost for the frames of a row breaks the rule', () => {
  const played: Played = {
    reds: [0, ...frames(23125, 4), ...frames(20280, 3), ...frames(23180, 12)],
    handOvers: [[5], [5], [5], [5], [5], [5], [5], [8]],
    settled: 23180,
    meshes: 8,
  }
  assert.equal(brokenRule(played, 0), 'frame 5 drew 20280 of 23180: a mesh lost')
})

test('a play whose hand-overs fall before it draws whole, or that hands a mesh over never, proves nothing', () => {
  assert.equal(
    brokenRule(ball([0, ...frames(2957, 12)], [1], 2957), 0),
    'mesh 0 handed over at [1], drawn whole from 1: the play proves nothing',
  )
  assert.equal(
    brokenRule(ball(frames(2957, 12), [], 2957), 0),
    'mesh 0 handed over at [], drawn whole from 0: the play proves nothing',
  )
  assert.match(brokenRule(ball(frames(0, 12), [3], 2957), 0)!, /^never drawn whole/)
})

test('the rows drawn last draw the settled image', () => {
  const played = ball([2922, ...frames(2950, 12)], [1], 2957)
  assert.equal(brokenRule(played, 0), 'its rows draw 2950 as the play ends, the settled image 2957')
})

test('a camera nudged at each frame moves a pixel or two across an edge: within the slack, not past it', () => {
  const reds = [2922, 2936, 2935, 2936, 2936, 2935, 2958, 2957, ...frames(2958, 10)]
  assert.equal(brokenRule(ball(reds, [1, 6], 2957), 2), undefined)
  assert.equal(
    brokenRule(ball(reds, [1, 6], 2957), 0),
    'frame 1 drew 2936 where its rows draw 2935 (frames 1 to 5)',
  )
})

test('a chunk handed over past its last dab to its refined levels, on its one level first or straight to them, ends where the rule ends it', () => {
  const handOvers = [1, 4, 6, 9, 13, 17, 19, 21, 28]
  // Straight to them, as the device drew it.
  assert.equal(endedAwry({ handOvers, refinedAt: [28], ended: true }, 21, true), undefined)
  // Its one level first.
  const twice = [...handOvers, 33]
  assert.equal(endedAwry({ handOvers: twice, refinedAt: [33], ended: true }, 21, true), undefined)
  assert.equal(handedToLevels({ handOvers: twice, refinedAt: [33] }), true)
  // The levels of an earlier cut, then a last row without them — the judge's words say a row without
  // levels since a static mesh is cut once, with them (#1606).
  assert.equal(
    endedAwry(
      { handOvers: [...handOvers.slice(0, 7), 22, 28], refinedAt: [22], ended: true },
      21,
      true,
    ),
    'handed over at [1,4,6,9,13,17,19,22,28], to its levels at [22]: the play ended on a row without them',
  )
  assert.equal(
    endedAwry({ handOvers: handOvers.slice(0, 8), refinedAt: [21], ended: true }, 21, true),
    'never handed over past frame 21 (at [1,4,6,9,13,17,19,21])',
  )
  assert.equal(
    endedAwry({ handOvers, refinedAt: [28], ended: false }, 21, true),
    'handed over at [1,4,6,9,13,17,19,21,28]: the settled world draws it from another row, handed over after the play',
  )
  // A dynamic geometry has no level: handed over once, to it.
  assert.equal(endedAwry({ handOvers: [2], refinedAt: [], ended: true }, 0, false), undefined)
})
