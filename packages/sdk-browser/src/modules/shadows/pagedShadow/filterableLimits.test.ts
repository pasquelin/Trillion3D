// The prefiltered distant shadow's kernels as a pipeline holds them: each fits WebGPU's default
// stage limits (the history blend's pass at the eighth storage buffer), they are registered with the page
// management's kernels only where the set holds the feature, and the chain is encoded in order
// from the filters' indirect arguments, the merged pool cleared between its two uses.
import test from 'node:test'
import assert from 'node:assert/strict'
import { COMPUTE } from '../../../gpu/core/computeBindings.ts'
import { storageBufferCount, withinDefaults } from '../../../gpu/core/stageLimits.fixture.ts'
import { wgslComputeLayout } from '../../../gpu/core/wgslBindings.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { limitOf } from '../../../../../../tests/kit/fakeDevice/limitRules.ts'
import { dispatchedEntries } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { PAGED_SHADOW_PASS_PREFIX } from '../../../diagnostic/time/stage/passLabels.ts'
import { pagedShadowFilterableKernels } from './filterableWgsl.ts'
import { pagedShadowPageManagementKernels } from './pageManagementWgsl.ts'
import { pagedShadowPageManagementPipes } from './pageManagementPass.ts'
import { pagedShadowPoolPageKernels } from './poolPagesWgsl.ts'
import { afterRasterTwice } from './afterRaster.fixture.ts'
import { pagedShadowBindGroupLayoutEntries } from '../../../lighting/shadows/pagedShadow/resources.ts'
import {
  PAGED_SHADOW_FILTER_ARGS_BORDER,
  PAGED_SHADOW_FILTER_ARGS_MERGE,
  PAGED_SHADOW_FILTER_ARGS_SEPARABLE,
  PAGED_SHADOW_FILTER_ARGS_SET_WORDS,
} from '../../../lighting/shadows/pagedShadow/prefilteredConstants.ts'

import { MAPS, OFF, ON } from './prefiltered.fixture.ts'

/** The storage buffers a kernel's group 0 binds, by the entries its pipeline is made of. */
const storageBuffers = (specs: Parameters<typeof pagedShadowBindGroupLayoutEntries>[0]) =>
  storageBufferCount({
    bindGroupLayouts: [{ entries: pagedShadowBindGroupLayoutEntries(specs, COMPUTE) }] as never,
  })

test('each kernel binds at most the eight storage buffers a stage holds: the Y pass with its history is the eighth', () => {
  const kernels = pagedShadowFilterableKernels(ON)
  const counts: Record<string, number | undefined> = Object.fromEntries(
    Object.entries(kernels).map(([name, kernel]) => [name, storageBuffers(kernel.specs)]),
  )
  assert.deepEqual(counts, {
    propagateFilterable: 3,
    filterableX: 6,
    filterableY: 8,
    filterableBorder: 5,
    filterableMergeDown: 6,
    filterableBorderMerged: 5,
  })
  for (const [name, kernel] of Object.entries(kernels)) {
    assert.ok(
      counts[name as keyof typeof counts] <= limitOf('maxStorageBuffersPerShaderStage'),
      name,
    )
    // The module declares no binding the layout lacks: the text's own count is the same.
    withinDefaults([wgslComputeLayout(kernel.code)], name)
  }
})

test('the filters are registered with the page management’s kernels only in a set that holds the feature', () => {
  const { device } = fakeDevice()
  const names = (layout: typeof ON) =>
    Object.keys(pagedShadowPageManagementPipes(device, layout, false))
  const others = (layout: typeof ON) =>
    Object.keys({
      ...pagedShadowPoolPageKernels(layout, { stats: false }),
      ...pagedShadowPageManagementKernels(layout),
    })
  assert.deepEqual(names(OFF), others(OFF), 'off: the kernels it always had')
  assert.ok(!names(OFF).some((name) => name.startsWith('filterable')))
  assert.deepEqual(names(ON), [...others(ON), ...Object.keys(pagedShadowFilterableKernels(ON))])
  assert.ok(Object.keys(pagedShadowFilterableKernels(ON)).includes('propagateFilterable'))
})

test('the chain: X, Y, the border, the merge down, the merged border, each by its arguments', async () => {
  const { fake, res } = await afterRasterTwice(
    { ...MAPS, prefilteredDistant: true },
    3,
    (made) => void (made.filterable!.active = true),
  )
  // The kit’s untimed encoder runs the steps in one pass, ended for the clear and begun again.
  assert.deepEqual(fake.commands.slice(-3), [
    `compute ${PAGED_SHADOW_PASS_PREFIX}afterRaster`,
    'clear',
    `compute ${PAGED_SHADOW_PASS_PREFIX}filterable`,
  ])
  assert.equal(fake.clears.at(-1)?.buffer, res.filterable!.merged)
  const chain = fake.dispatches.slice(-5)
  assert.deepEqual(dispatchedEntries(chain), [
    ...['pagedShadowFilterableX', 'pagedShadowFilterableY', 'pagedShadowFilterableBorder'],
    ...['pagedShadowFilterableMergeDown', 'pagedShadowFilterableBorder'],
  ])
  const set = (k: number) => 4 * PAGED_SHADOW_FILTER_ARGS_SET_WORDS * k
  assert.deepEqual(
    chain.map(({ offset }) => offset),
    [
      ...[
        PAGED_SHADOW_FILTER_ARGS_SEPARABLE,
        PAGED_SHADOW_FILTER_ARGS_SEPARABLE,
        PAGED_SHADOW_FILTER_ARGS_BORDER,
      ],
      ...[PAGED_SHADOW_FILTER_ARGS_MERGE, PAGED_SHADOW_FILTER_ARGS_BORDER],
    ].map(set),
  )
  assert.ok(chain.every(({ buffer }) => buffer === res.filterable!.args))
})
