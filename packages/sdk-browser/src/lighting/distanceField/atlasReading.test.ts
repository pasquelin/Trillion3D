import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  DistanceFieldMip,
  DistanceFieldMipData,
} from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { createAtlasState, MOST_MIPS_READING } from './atlasState.ts'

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

test('the mips read at once hold to their bound, the others starting as those end', async () => {
  const state = createAtlasState()
  const mips = Array.from({ length: MOST_MIPS_READING + 3 }, heldMip)
  for (const { mip } of mips) state.fetch(mip)
  const begun = () => mips.filter(({ held }) => held.begun > 0).length
  assert.equal(begun(), MOST_MIPS_READING)
  mips[0]!.held.answer!()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(state.ready(mips[0]!.mip), true)
  for (const { mip } of mips) state.fetch(mip)
  assert.equal(begun(), MOST_MIPS_READING + 1)
})

test('a mip is never read twice', () => {
  const state = createAtlasState()
  const { held, mip } = heldMip()
  state.fetch(mip)
  state.fetch(mip)
  assert.equal(held.begun, 1)
})
