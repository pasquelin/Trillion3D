// A raw skinned figure's ragdoll asset checked and fitted (`ragdoll.check`, `refit`, `fitPart`) as
// its compiled model's is: the same answers for the same figure; its bones bound by their names
// whatever ranks a file saved again gives them, as Unreal binds a physics asset; a name two bones
// or none bear refused by that name. The compiler stands in by its answer (`ragdollFit.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  RagdollAsset,
  RagdollPart,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { ragdoll as ragdolls } from '../../api/ragdollFamily.ts'
import { source, withCompiler } from './ragdollFit.fixture.ts'
import { compiledFigure, rawFigure } from './ragdollRaw.fixture.ts'

/** `asset`'s parts, each changed by `change(part, k)`. */
const changed = (asset: RagdollAsset, change: (part: RagdollPart, k: number) => RagdollPart) => ({
  parts: asset.parts.map(change),
})

/** The compile's fit of `asset` with bone `ball` forced a part too: a part under its foot. */
const fitWithBall = (asset: RagdollAsset, ball: number) => (forced: readonly number[]) => {
  const foot = asset.parts.findIndex(({ role, side }) => role === 'foot' && side === -1)
  const part = { ...asset.parts[foot], bone: ball, boneName: 'ball_l', parent: 99 }
  return forced.includes(ball) ? { parts: [...asset.parts, part] } : asset
}

test('check, refit and fitPart answer on the raw figure as on its compiled model', async (t) => {
  const { model, asset } = await compiledFigure(t)
  const { root } = await rawFigure()
  assert.deepEqual(await ragdolls.check(asset, root), [], "its compile's asset")
  // A bone neither has, and two parts on one bone: told alike.
  const broken = changed(asset, (part, k) =>
    k === 3 ? { ...part, bone: 77 } : k === 5 ? { ...part, bone: 2 } : part,
  )
  const told = await ragdolls.check(broken, root)
  assert.deepEqual(told, await ragdolls.check(broken, model))
  assert.deepEqual(
    told.map(({ part, field }) => `${part} ${field}`),
    ['3 bone', '5 bone'],
  )
  await withCompiler(fitWithBall(asset, 15), async (asked) => {
    const refit = await ragdolls.refit(root, { source })
    assert.deepEqual(refit, await ragdolls.refit(model, { source }))
    assert.equal(refit, asset, "the compile's fit as it answers it")
    const ball = await ragdolls.fitPart(root, 'ball_l', { source, asset })
    assert.deepEqual(ball, await ragdolls.fitPart(model, 'ball_l', { source }))
    assert.deepEqual(await ragdolls.fitPart(root, 15, { source, asset }), ball, 'by its rank')
    assert.equal(
      ball.parent,
      asset.parts.findIndex(({ role, side }) => role === 'foot' && side === -1),
    )
    assert.deepEqual(
      asked.map(({ forced }) => forced),
      [[], [], [15], [15], [15]],
      'the same bones asked of the compiler',
    )
  })
  await assert.rejects(
    ragdolls.fitPart(root, 'floor', { source }),
    /Node "figure" has no bone floor/,
  )
})

test("named, an asset binds by its bones' names whatever ranks a file saved again gives them", async (t) => {
  const { model, asset, named } = await compiledFigure(t)
  // The file saved again: every node ranked a hundred further.
  const saved = await rawFigure((joints) => joints.map((rank) => rank + 100))
  assert.deepEqual(await ragdolls.check(named, saved.root), [], 'bound by name')
  assert.deepEqual(await ragdolls.check(named, model), [], 'on its compiled model too')
  const [first] = await ragdolls.check(asset, saved.root)
  assert.deepEqual([first.part, first.field], [0, 'bone'], 'by rank alone, no bone of it')
  const ragdoll = await ragdolls.make(saved.root, named)
  ragdoll.asset.parts.forEach((part, k) => {
    assert.equal(part.bone, asset.parts[k].bone + 100, `part ${k} on its bone's rank there`)
    assert.equal(part.boneName, named.parts[k].boneName)
    assert.equal(ragdoll.parts[k].bone, part.bone)
  })
  ragdoll.dispose()
  // Fitted on the file saved again, the compiler ranks its parts there.
  const moved = changed(named, (part) => ({ ...part, bone: part.bone + 100 }))
  await withCompiler(fitWithBall(moved, 115), async () => {
    assert.equal(await ragdolls.refit(saved.root, { source }), moved)
    const ball = await ragdolls.fitPart(saved.root, 'ball_l', { source, asset: named })
    assert.equal(ball.bone, 115)
    assert.equal(
      ball.parent,
      named.parts.findIndex(({ boneName }) => boneName === 'foot_l'),
    )
  })
})

test('of bones of one name, its rank tells which; else a name two bones bear, or none, is refused by it', async (t) => {
  const { named } = await compiledFigure(t)
  const [left, right] = ['hand_l', 'hand_r'].map((name) =>
    named.parts.findIndex(({ boneName }) => boneName === name),
  )
  // Its right hand renamed as its left: the left part's rank tells its bone among the two.
  const twins = await rawFigure()
  twins.bone('hand_r').name = 'hand_l'
  assert.deepEqual(await ragdolls.check(named, twins.root), [
    { part: right, field: 'boneName', message: 'no bone of Node "figure" is named hand_r' },
  ])
  await assert.rejects(ragdolls.fitPart(twins.root, 'hand_l', { source }), /two bones named hand_l/)
  // Its file saved again too: no rank tells them apart, and the name is refused.
  const saved = await rawFigure((joints) => joints.map((rank) => rank + 100))
  saved.bone('hand_r').name = 'hand_l'
  const [first] = await ragdolls.check(named, saved.root)
  assert.deepEqual([first.part, first.field], [left, 'boneName'])
  assert.match(first.message, /bones 111 and 119 of Node "figure" are named hand_l/)
  await assert.rejects(ragdolls.make(saved.root, named), /a name binds one bone/)
  await withCompiler(
    () => named,
    async () =>
      await assert.rejects(
        ragdolls.refit(saved.root, { source }),
        /The sources fit bones .* hand_l/,
      ),
  )
  // Its file saved again, its head renamed: told by its name alone, not again by its old rank.
  const renamed = await rawFigure((joints) => joints.map((rank) => rank + 100))
  renamed.bone('head').name = 'skull'
  const head = named.parts.findIndex(({ role }) => role === 'head')
  assert.deepEqual(await ragdolls.check(named, renamed.root), [
    { part: head, field: 'boneName', message: 'no bone of Node "figure" is named head' },
  ])
})
