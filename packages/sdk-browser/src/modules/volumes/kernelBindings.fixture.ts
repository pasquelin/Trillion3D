// The layout a volumes kernel's text declares: what the kernels' tests (`voxelGrid/gridBuild.test.ts`,
// `voxelGrid/gridRaster.test.ts`, `sparseVoxels/sparseVoxels.test.ts`,
// `sparseVoxels/boxHierarchy.test.ts`, `volumetricShadow/volumetricShadow.test.ts`) hold it to.
import assert from 'node:assert/strict'
import { wgslBindingNumbers, wgslComputeEntries } from '../../gpu/core/wgslBindings.fixture.ts'

/** A kernel text, the compute entry points it declares, and its group-0 bindings, ascending. */
type KernelText = readonly [text: string, entries: readonly string[], bindings: readonly number[]]

/** Each of `kernels` declares its entry points over its bindings (`wgslBindingNumbers`), and no
 *  backtick: a template left unfilled. */
export function assertKernelTexts(kernels: readonly KernelText[]) {
  for (const [text, entries, bindings] of kernels) {
    const name = entries.join(', ')
    assert.deepEqual(wgslComputeEntries(text), entries, name)
    assert.deepEqual(wgslBindingNumbers(text), bindings, name)
    assert.equal(text.includes('`'), false, name)
  }
}
