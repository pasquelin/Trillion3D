// The turns of the captures redone a face per image (`nextToDraw`, `redoFace`): the capture waiting
// longest goes next, so a change that reaches every capture at every image starves none; a change
// during a redo that fails, or is let go, still asks it again, and a refusal with none since asks
// nothing more; a key that moves, a removal or the cube array made again halfway through a redo
// end it, the capture drawn whole where it stands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { CUBE_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { touch, untouched } from './reach.ts'
import {
  changedAt,
  hall,
  isFace,
  madeCaptures,
  porch,
  run,
  settings,
} from './captureRedo.fixture.ts'

/** A change that reaches every capture. */
function everywhere() {
  const t = untouched()
  touch(t, undefined)
  return t
}

test('a change that reaches every capture at every image starves none: the one waiting longest goes next', async () => {
  const { captures, asked, image } = await madeCaptures()
  for (let at = 0; at < 12; at++) {
    captures.touched(everywhere(), run.captures)
    await image()
  }
  asked.forEach(([camera], at) =>
    assert.ok(isFace(camera, at % 6, at < 6 ? [0, 0, 0] : [10, 0, 0]), `run ${at}`),
  )
  captures.dispose((held) => held.destroy())
})

test('a redo refused for good after a change reached it is asked again; one with no change since asks nothing more', async () => {
  const { captures, failures, asked, image, refuse } = await madeCaptures()
  captures.touched(changedAt(2), run.captures)
  await image()
  captures.touched(changedAt(2), run.captures)
  refuse.next = 'SURFACE_GPU_COVERAGE_INCOMPLETE'
  await image()
  assert.equal(failures.length, 1, 'said once')
  assert.equal(captures.due(run), true, 'the change during the redo is not lost')
  for (let at = 0; at < 6; at++) await image()
  assert.equal(captures.due(run), false, 'made whole, at rest')
  captures.touched(changedAt(2), run.captures)
  await image()
  refuse.next = 'SURFACE_GPU_COVERAGE_INCOMPLETE'
  await image()
  assert.equal(failures.length, 2)
  assert.equal(captures.due(run), false, 'refused for good with no change since: at rest')
  assert.equal(asked.length, 8)
  captures.dispose((held) => held.destroy())
})

test('a redo whose capture moves halfway is drawn whole where it stands', async () => {
  const { captures, asked, written, image } = await madeCaptures()
  const before = written()
  captures.touched(changedAt(2), run.captures)
  for (let at = 0; at < 3; at++) await image()
  const moved = {
    ...run,
    revision: 2,
    captures: [{ ...hall, captureOffset: [0, 1, 0] as const }, porch],
  }
  await image(moved)
  assert.equal(asked.at(-1)!.length, 6, 'whole')
  assert.ok(isFace(asked.at(-1)![0], 0, [0, 1, 0]))
  assert.equal(written(), before + 1)
  assert.equal(captures.due(moved), false, 'at rest: the change came before it was drawn whole')
  captures.dispose((held) => held.destroy())
})

test('a redo whose capture is removed halfway ends; added again, it is drawn whole', async () => {
  const { captures, asked, image } = await madeCaptures()
  captures.touched(changedAt(2), run.captures)
  for (let at = 0; at < 3; at++) await image()
  const gone = { ...run, revision: 2, captures: [porch] }
  assert.equal(captures.due(gone), false, 'nothing due: the porch was not reached')
  await image(gone)
  assert.equal(asked.length, 3)
  const back = { ...run, revision: 3 }
  await image(back)
  assert.equal(asked.at(-1)!.length, 6, 'added again: whole')
  assert.equal(captures.due(back), false)
  captures.dispose((held) => held.destroy())
})

test('a redo whose cube array is made again halfway ends; every capture is drawn whole', async () => {
  const { captures, asked, image } = await madeCaptures()
  captures.touched(changedAt(2), run.captures)
  for (let at = 0; at < 3; at++) await image()
  const side = {
    ...run,
    revision: 2,
    settings: resolveSettings(CUBE_CAPTURE_RULES, { cubeCaptureResolution: 64 }),
  }
  assert.notEqual(side.settings.cubeCaptureResolution, settings.cubeCaptureResolution)
  await image(side)
  await image(side)
  assert.deepEqual(
    asked.slice(3).map((cameras) => cameras.length),
    [6, 6],
    'both whole in the new array',
  )
  assert.equal(captures.due(side), false)
  captures.dispose((held) => held.destroy())
})

test('a capture whose point moves at every image starves no redo: whole and redone runs take turns', async () => {
  const { captures, asked, image } = await madeCaptures()
  captures.touched(changedAt(10), run.captures)
  for (let at = 0; at < 14; at++) {
    const moved = {
      ...run,
      revision: 10 + at,
      captures: [{ ...hall, captureOffset: [0, at * 0.01 + 0.01, 0] as const }, porch],
    }
    await image(moved)
  }
  const single = asked.filter((cameras) => cameras.length === 1)
  assert.equal(single.length, 6, 'the porch redone whole, a face a run')
  single.forEach(([camera], face) => assert.ok(isFace(camera, face, [10, 0, 0]), `face ${face}`))
  assert.ok(
    asked.filter((cameras) => cameras.length === 6).length >= 2,
    'the hall drawn whole between',
  )
  assert.equal(captures.due(run), true, 'the hall still moved')
  captures.dispose((held) => held.destroy())
})
