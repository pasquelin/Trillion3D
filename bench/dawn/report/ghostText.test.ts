// The ghost section of a report: none for a run that is no ghost run; what it was held to, whether
// its plays reached one world, its thresholds, every number with its plays, median and spread, each
// path's frames and windows, the still views, the kept pictures and the A/A floor — its size, and
// the captures that differ most.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ghostSection } from './ghostText.ts'
import type { GhostBlock } from './ghostRun.ts'

const frame = (at: number, mean: number, inMask: number | null = null) => ({
  frame: at,
  error: { mean, p95: 2 * mean, worst: 4 * mean, inMask, settledMean: null },
})
const windows = { windows: [{ frame: 11, pixels: 9, errors: [] }], mean: [0.2, 0.1], worst: [0.3] }
/** The thresholds of a run: held to `t.json`, with `failures`, or `set` by it. */
const held = (failures: string[] = [], set = false) => ({
  file: 't.json',
  set,
  tightened: false,
  failures,
})

const block = (more: Partial<GhostBlock> = {}): GhostBlock => ({
  mode: 'judged',
  reference: { dir: '.mesure/ghost/x', commit: '0123456789abcdef', samples: 64, quality: 'fine' },
  paths: [
    {
      segment: 'forwardRun',
      plays: [{ frames: [frame(11, 0.05, 0.2), frame(12, 0.01)], path: {} as never, windows }],
      kept: ['kept/forwardRun-1-frame11-live.png'],
    },
  ],
  stills: [{ segment: 'end', plays: [{ frames: 64, over3: 0.01, over10: 0.001, over25: 0 }] }],
  numbers: { 'forwardRun.frame.mean.mean': { plays: [0.03, 0.04], median: 0.035, spread: 0.01 } },
  aa: [{ shot: 'forwardRun-f00011', differing: [0, 12], mean: [0, 0.02], p95: [0, 0.05] }],
  floor: {
    captures: 2,
    differing: 1,
    pixels: 12,
    mean: { mean: 0.01, worst: 0.02, shot: 'forwardRun-f00011', play: 3 },
    p95: { mean: 0.025, worst: 0.05, shot: 'forwardRun-f00011', play: 3 },
  },
  poses: [],
  thresholds: held(),
  ...more,
})

test('a run that is no ghost run has no ghost section', () => {
  assert.deepEqual(ghostSection(null), [])
})

test('the section says what the run was held to, its numbers, frames, windows, still views and floor', () => {
  const text = ghostSection(block()).join('\n')
  assert.match(text, /^## Ghost$/m)
  assert.match(
    text,
    /references of `\.mesure\/ghost\/x` \(commit 0123456789, 64 samples a pixel, quality fine\)/,
  )
  assert.match(text, /same world at every capture/)
  assert.match(text, /Thresholds held \(`t\.json`\)\./)
  assert.match(
    text,
    /\| forwardRun\.frame\.mean\.mean \| 0\.0300 · 0\.0400 \| 0\.0350 \| 0\.0100 \|/,
  )
  assert.match(
    text,
    /\| 11 \| 0\.0500 \| 0\.1000 \| 0\.2000 \| 0\.2000 \|/,
    'a frame: mean, p95, worst, in mask',
  )
  assert.match(text, /\| mean \| 0\.2000 \| 0\.1000 \| — \|/, 'a window’s error, offset by offset')
  assert.match(text, /\| end \| 64 \| 0\.0100 \| 0\.0010 \| 0\.0000 \|/)
  assert.match(text, /- kept\/forwardRun-1-frame11-live\.png/)
  assert.match(
    text,
    /A\/A floor: 1 of 2 captures differ from the first play’s \(0 expected\), 12 pixels at most\. Their image error, the floor every other number stands on: mean 0\.0100 over the captures, 0\.0200 at most \(`forwardRun-f00011`, play 3\); 95th percentile 0\.0250 over them, 0\.0500 at most \(`forwardRun-f00011`, play 3\)\./,
  )
  assert.match(
    text,
    /\| forwardRun-f00011 \| 3 \| 12 \| 0\.0200 \| 0\.0500 \|/,
    'a capture that differs',
  )
  assert.doesNotMatch(text, /\| forwardRun-f00011 \| 2 \|/, 'none for a play equal to the first')
})

test('thresholds passed and plays of another world are said first, by name', () => {
  const poses = ['play 2, forwardRun-f00011: 9:aa, play 1 9:bb']
  const failed = held(['a = 2, above its threshold 1'])
  const text = ghostSection(block({ poses, thresholds: failed })).join('\n')
  assert.match(
    text,
    /\*\*The plays did not reach one world\*\* at 1 captures: play 2, forwardRun-f00011/,
  )
  assert.match(text, /\*\*1 thresholds passed\*\* \(`t\.json`\):\n- a = 2, above its threshold 1/)
  const set = ghostSection(block({ thresholds: held([], true) }))
  assert.ok(set.some((line) => line.startsWith('Thresholds set from this run')))
  const alone = block({ mode: 'aa', reference: null, thresholds: null, aa: [], floor: null })
  const aa = ghostSection(alone).join('\n')
  assert.match(aa, /Two live plays held to each other/)
  assert.match(aa, /A\/A floor: one play, none read/)
})
