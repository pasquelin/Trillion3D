import test from 'node:test'
import assert from 'node:assert/strict'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  RAGDOLL_DAMPING as DAMPING_AT,
  RAGDOLL_DRIVE_WORDS,
  RAGDOLL_REFLEX,
  RAGDOLL_TUNE_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { RAGDOLL_DAMPING } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import {
  defaultTuning,
  RAGDOLL_TUNING,
  RAGDOLL_TUNING_COUNT,
  RAGDOLL_TUNING_NAMES,
  scaledTuning,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import { ofOp, taken } from './ragdollWords.fixture.ts'
import type { RagdollReflexes } from './ragdollTypes.ts'

/** A ragdoll made on the page, its first frame's words taken. */
function made() {
  const page = ragdollPage()
  const { ragdoll, asset } = page.place()
  page.frame()
  page.writer.take()
  return { page, ragdoll, asset }
}

/** The commands of `op` the page wrote since, taken. */
const written = (page: ReturnType<typeof ragdollPage>, op: number) => ofOp(taken(page.writer), op)

test("the drive carries the module's reflexes at their words, then the damping, then the parts", () => {
  const { page, ragdoll } = made()
  ragdoll.reflexes = { teeter: 0.25, overWall: 0.5, windmill: 0.75, getUp: 0 }
  ragdoll.damping = { linear: 2, angular: 3, tumble: 4, tumbleAbove: 5 }
  page.frame()
  const [drive] = written(page, OP.ragdollDrive)
  const reflexes = ragdoll.reflexes as RagdollReflexes
  for (const [name, word] of Object.entries(RAGDOLL_REFLEX))
    assert.equal(drive.floats[word], reflexes[name as keyof RagdollReflexes], name)
  assert.deepEqual([drive.floats[9], drive.floats[10], drive.floats[11]], [0.25, 0.5, 0.75])
  assert.deepEqual([...drive.floats.subarray(DAMPING_AT, DAMPING_AT + 4)], [2, 3, 4, 5])
  assert.equal(DAMPING_AT + 4, RAGDOLL_DRIVE_WORDS, 'the parts follow the damping')
  assert.equal(drive.words[3], ragdoll.parts.length)
  assert.equal(drive.words.length, RAGDOLL_DRIVE_WORDS + 3 * ragdoll.parts.length)
  // The first part's muscle, hold and kinematic word, an animated ragdoll's.
  assert.deepEqual(
    [...drive.floats.subarray(RAGDOLL_DRIVE_WORDS, RAGDOLL_DRIVE_WORDS + 3)],
    [1, 1, 0],
  )
})

test('the damping: live or set whole, bounded, a name none refused, a write only for a change', () => {
  const { page, ragdoll } = made()
  const { damping } = ragdoll
  assert.deepEqual(
    [damping.linear, damping.angular, damping.tumble, damping.tumbleAbove],
    Object.values(RAGDOLL_DAMPING).map((bound) => bound.default),
  )
  assert.throws(() => (ragdoll.damping = { tumble: 101 }), /tumble damping is a number from 0/)
  assert.throws(() => (ragdoll.damping = { spin: 1 } as never), /has no damping spin/)
  assert.throws(() => (ragdoll.damping.angular = Number.NaN), RangeError)
  ragdoll.damping.linear = RAGDOLL_DAMPING.linear.default
  ragdoll.damping = { tumble: 0 }
  ragdoll.reflexes = { teeter: 1 }
  page.frame()
  assert.deepEqual(written(page, OP.ragdollDrive), [], 'the same values: no drive')
  ragdoll.damping.tumble = 1.5
  page.frame()
  assert.equal(written(page, OP.ragdollDrive)[0].floats[DAMPING_AT + 2], 1.5)
})

test('its mode, strength, hold and a part’s strength and blend set to what they hold: no drive', () => {
  const { page, ragdoll } = made()
  const part = ragdoll.parts[1]
  ragdoll.mode = 'limp'
  ragdoll.strength = 2
  part.blend = 0.3
  page.frame()
  assert.equal(written(page, OP.ragdollDrive).length, 1, 'a change: one drive')
  const [hold, strength] = [ragdoll.hold, part.strength]
  ragdoll.mode = 'limp'
  ragdoll.strength = 2
  ragdoll.hold = hold
  part.blend = 0.3
  part.strength = strength
  page.frame()
  assert.deepEqual(written(page, OP.ragdollDrive), [], 'the same values: no drive')
  part.blend = 0.4
  page.frame()
  assert.equal(written(page, OP.ragdollDrive).length, 1, 'changed again: one drive')
})

test('the tuning is written as it is made, each length for its body, then only when one changes', () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  page.frame()
  const all = taken(page.writer)
  const [tune] = ofOp(all, OP.ragdollTune)
  const order = all.map(({ op }) => op)
  assert.ok(order.indexOf(OP.ragdoll) < order.indexOf(OP.ragdollTune), 'after the ragdoll')
  assert.ok(order.indexOf(OP.ragdollTune) < order.indexOf(OP.ragdollDrive), 'before its drive')
  const id = ofOp(all, OP.ragdoll)[0].words[1]
  assert.deepEqual([...tune.words.subarray(1, 4)], [id, RAGDOLL_TUNING_COUNT, 0])
  const scaled = scaledTuning(defaultTuning(), ragdoll.measures)
  assert.deepEqual([...tune.floats.subarray(RAGDOLL_TUNE_WORDS)], [...scaled])
  ragdoll.tuning = { teeter: { drop: 0.6 } }
  assert.equal(ragdoll.tuning.teeter.drop, 0.6)
  page.frame()
  const [again] = written(page, OP.ragdollTune)
  const drop = RAGDOLL_TUNE_WORDS + RAGDOLL_TUNING_NAMES.indexOf('teeter.drop')
  assert.equal(again.floats[drop], Math.fround(0.6 * ragdoll.measures.leg), 'legs of its own')
  ragdoll.tuning = { teeter: { drop: 0.6 } }
  page.frame()
  assert.deepEqual(written(page, OP.ragdollTune), [], 'nothing changed: none written')
  assert.throws(() => (ragdoll.tuning = { teeter: { drop: 20 } }), /teeter\.drop 20 is not/)
  assert.throws(() => (ragdoll.tuning = { teeter: { lean: 0.1, hop: 1 } } as never), /no value hop/)
  assert.equal(ragdoll.tuning.teeter.lean, RAGDOLL_TUNING.teeter.lean.default, 'none set')
  assert.throws(() => ((ragdoll.tuning.teeter as { drop: number }).drop = 1), TypeError)
})

test("an asset's tuning is over the defaults, the page's over it, kept when the asset is swapped", () => {
  const { page, ragdoll, asset } = made()
  const values = () => [ragdoll.tuning.teeter.drop, ragdoll.tuning.teeter.lean]
  ragdoll.setAsset({ ...asset, tuning: { teeter: { drop: 0.8, lean: 0.2 } } })
  assert.ok(Object.isFrozen(ragdoll.asset.tuning?.teeter), "the asset's tuning frozen")
  ragdoll.tuning = { teeter: { lean: 0.3 } }
  assert.deepEqual(values(), [0.8, 0.3])
  ragdoll.setAsset({ ...asset, tuning: { teeter: { drop: 0.5, lean: 0.1 } } })
  assert.deepEqual(values(), [0.5, 0.3])
  assert.throws(() => ragdoll.setAsset({ ...asset, tuning: { teeter: { drop: 0 } } }), /drop 0/)
  ragdoll.setAsset(asset)
  assert.deepEqual(values(), [RAGDOLL_TUNING.teeter.drop.default, 0.3])
  page.frame()
  const [tune] = written(page, OP.ragdollTune)
  const lean = RAGDOLL_TUNE_WORDS + RAGDOLL_TUNING_NAMES.indexOf('teeter.lean')
  assert.equal(tune.floats[lean], Math.fround(0.3 * ragdoll.measures.leg), 'made again: written')
})
