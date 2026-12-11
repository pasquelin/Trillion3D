// A material written into the blend pass while a source's first join is on its way (`classMove.ts`):
// its records may be collected in the class it wore before the write; it moves once its roots
// joined, as any source the session draws, and never stays in the class the write left — written
// while the join still runs, the source among the joining ones alone (`sourcesJoining`), or once
// the join ended and its roots wait, the source among the drawn ones.
import { setTimeout as pause } from 'node:timers/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  census,
  imagesUntil,
  movingSession,
  rowSource,
  still,
  surfaceOf,
  writeMode,
} from './classMove.fixture.ts'
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { primitive } from './appendSession.fixture.ts'
import { joiningOf } from './classMoves.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'

test('a source written blended once its first join collected it opaque draws blended once it joined', async () => {
  const { rt } = await movingSession([])
  const surface = surfaceOf()
  const joined = addWebgpuPlacements(rt, rowSource(surface), primitive(7, 'held'))
  // No image drawn: its join runs until its roots wait to join, collected opaque.
  await stepUntil(() => rt.growth?.roots.length, 200, pause, 0)
  assert.ok(rt.growth?.roots.length, 'its opaque roots wait to join')
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined, 'taken')
  assert.equal(await joined, undefined, 'joined')
  await imagesUntil(rt, () => rt.layout.selectionRoots.length > 0 && still(rt))
  const after = census(rt)
  assert.deepEqual([after.live, after.blended, after.items], [1, 1, 1], 'drawn blended, once')
})

test('a source written blended between two steps of its first join, its records collected opaque and the source not drawn yet, draws blended once it joined', async () => {
  const { rt } = await movingSession([])
  const surface = surfaceOf(),
    source = rowSource(surface),
    { collector } = rt.setup,
    add = collector.add
  // The page writes between two awaits of the join, the step after the one that collected the
  // source's records: opaque, the source neither drawn nor its roots waiting to join.
  let met: { drawn: boolean; waiting: number; refused: string | undefined } | undefined
  collector.add = (draw, into) => {
    collector.add = add
    const collected = add(draw, into)
    queueMicrotask(() => {
      met = {
        drawn: rt.context.draws.includes(draw),
        waiting: rt.growth?.roots.length ?? 0,
        refused: writeMode(rt, [surface], 'blend', 0.5),
      }
    })
    return collected
  }
  try {
    assert.equal(await addWebgpuPlacements(rt, source, primitive(7, 'held')), undefined, 'joined')
  } finally {
    collector.add = add
  }
  assert.deepEqual(met, { drawn: false, waiting: 0, refused: undefined }, 'written as it joined')
  await imagesUntil(rt, () => rt.layout.selectionRoots.length > 0 && still(rt))
  const after = census(rt)
  assert.deepEqual([after.live, after.blended, after.items], [1, 1, 1], 'drawn blended, once')
})

test('a source whose first join ends is among the joining ones until it is among the drawn ones: no write meets neither', async () => {
  const { rt } = await movingSession([])
  const source = rowSource(surfaceOf())
  // What a write would find at the step the source enters what the session draws.
  let joining: boolean | undefined
  const { draws } = rt.context,
    push = draws.push.bind(draws)
  draws.push = (...added) => {
    joining = joiningOf(rt).has(source)
    return push(...added)
  }
  assert.equal(await addWebgpuPlacements(rt, source, primitive(7, 'held')), undefined, 'joined')
  assert.equal(joining, true, 'still among the joining ones as it enters the drawn ones')
  assert.equal(joiningOf(rt).has(source), false, 'and among them no more once there')
})
