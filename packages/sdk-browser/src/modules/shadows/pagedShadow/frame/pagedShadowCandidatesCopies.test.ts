// The casters' candidates of a session that draws copies of models' instances that fade bind the
// placements' records: a ninth storage buffer in their stage, past the eight WebGPU guarantees. They
// are bound on a device that grants a ninth alone (`pagedShadowNinthStorage`); any other runs the candidates
// within WebGPU's defaults, the text and the layout of a session that draws no copy.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowCandidatesCopies } from './pagedShadowFarShadow.ts'
import {
  pagedShadowCandidatesEntries,
  pagedShadowCandidatesWorldEntries,
} from '../render/renderParams.ts'
import { storageBufferCount, withinDefaults } from '../../../../gpu/core/stageLimits.fixture.ts'

/** The candidates' pipeline layout, of copies or not. */
const layoutOf = (copies: boolean) =>
  ({
    bindGroupLayouts: [
      { entries: pagedShadowCandidatesEntries(copies) },
      { entries: pagedShadowCandidatesWorldEntries() },
    ],
  }) as unknown as GPUPipelineLayoutDescriptor

test('the candidates of copies bind nine storage buffers a stage; the plain ones fit WebGPU’s defaults', () => {
  withinDefaults([layoutOf(false)], 'the casters’ candidates')
  assert.equal(storageBufferCount(layoutOf(false)), 8)
  assert.equal(storageBufferCount(layoutOf(true)), 9)
  assert.throws(() => withinDefaults([layoutOf(true)], 'the candidates of copies'))
})

test('the records are bound in a session that draws copies that fade, on a device that grants a ninth storage buffer alone', () => {
  const records = { label: 'records' } as unknown as GPUBuffer
  const grants = (count: number) =>
    ({ limits: { maxStorageBuffersPerShaderStage: count } }) as unknown as GPUDevice
  const fading = { fadesCopies: true, placementGpu: { buffer: records } }
  assert.equal(
    pagedShadowCandidatesCopies(grants(8), fading),
    undefined,
    'eight: the plain candidates',
  )
  assert.equal(
    pagedShadowCandidatesCopies(grants(10), fading),
    records,
    'ten: the candidates of copies',
  )
  assert.equal(
    pagedShadowCandidatesCopies(grants(10), { ...fading, fadesCopies: false }),
    undefined,
  )
})
