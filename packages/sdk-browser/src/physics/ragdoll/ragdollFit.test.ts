import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { ragdoll } from '../../api/ragdollFamily.ts'
import type { BrowserListOptions, BrowserSource } from '../../compiler/browserCompile.ts'
import { families } from '../../session/host/families.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'

/** What the compiler's fit was asked, and what it answers: the page's compiler stood in for by
 *  one that answers `fitted`, `run` then given back its own. */
async function withCompiler(
  fitted: (forced: readonly number[]) => RagdollAsset | null,
  run: (
    asked: { source: BrowserSource; job: BrowserListOptions; forced: number[] }[],
  ) => Promise<void>,
) {
  const asked: { source: BrowserSource; job: BrowserListOptions; forced: number[] }[] = []
  const held = families as unknown as Record<string, unknown>
  const own = held.browserCompiler
  const fitRagdollInPage = async (
    source: BrowserSource,
    job: BrowserListOptions,
    forced: readonly number[],
  ) => {
    asked.push({ source, job, forced: [...forced] })
    return { ragdoll: fitted(forced), files: new Map() }
  }
  held.browserCompiler = { load: async () => ({ fitRagdollInPage }) }
  try {
    await run(asked)
  } finally {
    held.browserCompiler = own
  }
}

const source: BrowserSource = {
  files: new Map([['body.gltf', new Uint8Array(1)]]),
  main: 'body.gltf',
}

test('refit hands the compiler the sources and the job, and answers its fit, checked', async () => {
  const world = await ragdollWorld()
  const { model, asset } = world.place()
  await withCompiler(
    () => asset,
    async (asked) => {
      const job = { ragdoll: { mass: 60 }, threads: 2 }
      assert.equal(await ragdoll.refit(model, { source, ...job }), asset)
      assert.deepEqual(asked, [{ source, job, forced: [] }], 'the compile fit, no bone forced')
    },
  )
  await withCompiler(
    () => null,
    async () => assert.equal(await ragdoll.refit(model, { source }), null, 'none: null'),
  )
  // A skin of other bones: the sources are another model's.
  const foreign = { parts: asset.parts.map((p, k) => (k === 1 ? { ...p, bone: 77 } : p)) }
  await withCompiler(
    () => foreign,
    async () => await assert.rejects(ragdoll.refit(model, { source }), /bone 77 is none/),
  )
})

test('fitPart asks the bone made a part, and ranks its parent in the asset it joins', async () => {
  const world = await ragdollWorld()
  const { model, asset } = world.place()
  const hand = model.skeleton.bones.find(({ name }) => name === 'handL')!.index
  const lowerArm = asset.parts.findIndex(({ bone }) => bone === hand - 1)
  // The compile's fit with the hand made a part: last, under the lower arm, its own mass share.
  const handPart = { ...asset.parts[lowerArm], bone: hand, parent: 99, mass: 0.6 }
  const fitted = (forced: readonly number[]) =>
    forced.includes(hand) ? { parts: [...asset.parts, handPart] } : asset
  await withCompiler(fitted, async (asked) => {
    const part = await ragdoll.fitPart(model, 'handL', { source })
    assert.deepEqual(
      asked.map(({ forced }) => forced),
      [[hand]],
      'by name: its rank forced',
    )
    assert.deepEqual({ ...part, parent: 0 }, { ...handPart, parent: 0 }, "the compile's part")
    assert.equal(part.parent, lowerArm, "under the lower arm of the model's own ragdoll")
    // Joining an asset without its forearm, it hangs from the upper arm.
    const armless = { parts: asset.parts.filter((_, k) => k <= lowerArm - 1) }
    const upper = await ragdoll.fitPart(model, hand, { source, asset: armless })
    assert.equal(upper.parent, lowerArm - 1)
    const lone = await ragdoll.fitPart(model, hand, { source, asset: null })
    assert.equal(lone.parent, -1, 'no asset: no part above it')
    // A bone that holds a part already is fitted again (Unreal's RecreateBody): under the part
    // above it, never under itself.
    const again = await ragdoll.fitPart(model, hand - 1, { source })
    assert.equal(again.parent, asset.parts[lowerArm].parent)
    await assert.rejects(ragdoll.fitPart(model, 'nowhere', { source }), /has no bone nowhere/)
    await assert.rejects(ragdoll.fitPart(model, 99, { source }), /has no bone 99/)
    assert.equal(asked.length, 4, 'a bone the model lacks never reaches the compiler')
  })
  // A bone no vertex weighs on: the fit makes none, as Unreal makes no body for it.
  await withCompiler(
    () => asset,
    async () => await assert.rejects(ragdoll.fitPart(model, hand, { source }), /no part fits it/),
  )
})
