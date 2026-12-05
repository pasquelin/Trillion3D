// The visible law's scenes hide objects (#1618): each seed's occluders, and objects that come out
// from behind them along every regime's path — what an occlusion test trusting the image before
// would lose. Judged on the brute-force reference (`reference.ts`), which has a depth buffer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EVENTS, PATH_FRAMES, REGIMES, eyeAt, standingAt, visibleScene } from './scene.ts'
import type { Regime, SceneBox } from './scene.ts'
import { referenceIds } from './reference.ts'
import { LEAST_PIXELS, pixelsOf } from './judge.ts'
import { FOV, NEAR } from './stage.ts'

/** The frames of a path sampled, one in `STEP`, and the image they are drawn at: the law's. */
const STEP = 6,
  [WIDTH, HEIGHT] = [640, 360]
/** The frame the late objects are added at. */
const GROW = EVENTS.find(({ kind }) => kind === 'grow')!.frame

/** The objects of the scene of `seed` that come out from behind another along the path of `regime`:
 *  hidden at a sampled frame — standing, in the view on `LEAST_PIXELS` or more drawn alone, on none
 *  in the scene — and shown on `LEAST_PIXELS` or more at a later one. */
function uncovered(seed: number, regime: Regime) {
  const scene = visibleScene(seed)
  const hidden = new Set<number>(),
    out = new Set<number>()
  for (let frame = 0; frame < PATH_FRAMES; frame += STEP) {
    const { eye, look } = eyeAt(regime, frame)
    const view = { eye, look, fov: FOV, near: NEAR, width: WIDTH, height: HEIGHT }
    const standing = standingAt(scene, frame, () => frame >= GROW)
    const shown = pixelsOf(referenceIds(standing, view))
    for (const id of hidden) if ((shown.get(id) ?? 0) >= LEAST_PIXELS) out.add(id)
    for (const box of standing)
      if (!shown.has(box.id) && !out.has(box.id) && !hidden.has(box.id)) {
        const alone = pixelsOf(referenceIds([box], view)).get(box.id) ?? 0
        if (alone >= LEAST_PIXELS) hidden.add(box.id)
      }
  }
  return out
}

test('every seed stands walls across the canal and along its banks, objects behind them', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const { boxes, late, moved } = visibleScene(seed)
    const kinds = (kind: string) => boxes.filter((box) => box.kind === kind).length
    assert.equal(kinds('wall'), 4, `${seed}: the gate's two walls, the block, the bank's wall`)
    assert.ok(kinds('behind') >= 4, `${seed}: boxes behind them`)
    assert.equal(kinds('mover'), 1, `${seed}: one box moved mid-path`)
    assert.ok(moved.max[2] < boxes.find((box) => box.kind === 'mover')!.min[2], 'moved forward')
    assert.equal(late.length, 7, `${seed}: one box added last behind the block`)
  }
})

test('along every regime, objects come out from behind another: as the eye passes, as one moves', () => {
  // Still, the box moved from behind the gate; walking, those the block hid; racing and turning,
  // those of the gate and the walls besides, thin posts among them.
  const least: Record<Regime, number> = { still: 1, moving: 4, fast: 20 }
  const named: Record<Regime, SceneBox['kind'][]> = {
    still: ['mover'],
    moving: ['behind', 'mover'],
    fast: ['behind', 'post', 'row'],
  }
  for (const seed of [1, 4, 7])
    for (const regime of REGIMES) {
      const out = uncovered(seed, regime)
      assert.ok(out.size >= least[regime], `${seed} ${regime}: ${out.size} uncovered`)
      const { boxes, late } = visibleScene(seed)
      const kinds = new Set(
        [...boxes, ...late].filter(({ id }) => out.has(id)).map(({ kind }) => kind),
      )
      for (const kind of named[regime]) assert.ok(kinds.has(kind), `${seed} ${regime}: a ${kind}`)
    }
})
