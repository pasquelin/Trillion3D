import test from 'node:test'
import assert from 'node:assert/strict'
import { turns } from '../../../../../tests/kit/turns.ts'
import type {
  DistanceFieldMip,
  DistanceFieldMipData,
} from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { createAtlasState } from './atlasState.ts'

/** A mip read by parts that answers when told, and how many times its reading began. */
const heldMip = () => {
  const held = { begun: 0, answer: undefined as (() => void) | undefined }
  const mip = {
    read: () => {
      held.begun++
      return new Promise<DistanceFieldMipData>((resolve) => {
        held.answer = () => resolve({} as DistanceFieldMipData)
      })
    },
  } as unknown as DistanceFieldMip
  return { held, mip }
}

/** How many reads the state begins at once: asked far more mips than it reads, it begins its bound. */
const readingBound = () => {
  const state = createAtlasState()
  const mips = Array.from({ length: 1024 }, heldMip)
  for (const { mip } of mips) state.fetch(mip)
  return mips.filter(({ held }) => held.begun > 0).length
}

test('the mips read at once hold to their bound, the others starting as those end', async () => {
  const state = createAtlasState()
  const mips = Array.from({ length: 4096 }, heldMip)
  for (const { mip } of mips) state.fetch(mip)
  const begun = () => mips.filter(({ held }) => held.begun > 0).length
  // A few dozen requests at most: a browser refuses them all past some thousands.
  const bound = begun()
  assert.ok(bound > 0 && bound <= 64, `a few dozen reads at once, not ${bound}`)
  mips[0]!.held.answer!()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(state.ready(mips[0]!.mip), true)
  for (const { mip } of mips) state.fetch(mip)
  assert.equal(begun(), bound + 1)
})

test('a mip dropped while it is read holds its place until the read ends, and its failure is nobody’s', async () => {
  const state = createAtlasState()
  const failing = {
    read: () => new Promise<DistanceFieldMipData>((_, refuse) => (refused = refuse)),
  } as unknown as DistanceFieldMip
  let refused = (_: unknown) => {}
  const asset = state.reference({ mips: [failing] } as never)
  const others = Array.from({ length: readingBound() }, heldMip)
  state.fetch(failing)
  for (const { mip } of others.slice(1)) state.fetch(mip)
  state.drop(asset)
  state.fetch(others[0]!.mip)
  assert.equal(others[0]!.held.begun, 0)
  refused(new Error('gone'))
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(state.failure, undefined)
  state.fetch(others[0]!.mip)
  assert.equal(others[0]!.held.begun, 1)
})

test('a read dropped and begun again answers for itself alone', async () => {
  const state = createAtlasState()
  const refused: ((error: unknown) => void)[] = []
  const answered: ((bytes: DistanceFieldMipData) => void)[] = []
  const mip = {
    read: () =>
      new Promise<DistanceFieldMipData>((answer, refuse) => {
        answered.push(answer)
        refused.push(refuse)
      }),
  } as unknown as DistanceFieldMip
  const asset = state.reference({ mips: [mip] } as never)
  state.fetch(mip)
  state.drop(asset)
  state.fetch(mip)
  refused[0]!(new Error('gone'))
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(state.failure, undefined)
  const bytes = {} as DistanceFieldMipData
  answered[1]!(bytes)
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(state.dataOf(mip), bytes)
})

test('a mip is never read twice', () => {
  const state = createAtlasState()
  const { held, mip } = heldMip()
  state.fetch(mip)
  state.fetch(mip)
  assert.equal(held.begun, 1)
})

test('a reference’s fields begun again read nothing twice: a network lost since stops neither the capture nor the play (#1573)', async () => {
  const started: Promise<unknown>[] = []
  const reads = {
    held: new Map(),
    started: (read: Promise<unknown>) => void started.push(read),
  }
  const { held, mip } = heldMip()
  const first = createAtlasState(reads)
  first.fetch(mip)
  assert.equal(started.length, 1, 'its frames are told of the read, to wait for it')
  held.answer!()
  await started[0]
  first.forget(mip)
  const again = createAtlasState(reads)
  again.fetch(mip)
  assert.deepEqual([again.ready(mip), held.begun], [true, 1])
  // A play's bytes go once uploaded.
  const play = createAtlasState(),
    other = heldMip()
  play.fetch(other.mip)
  other.held.answer!()
  await turns(1)
  assert.equal(play.ready(other.mip), true)
  play.forget(other.mip)
  assert.equal(play.ready(other.mip), false)
})
