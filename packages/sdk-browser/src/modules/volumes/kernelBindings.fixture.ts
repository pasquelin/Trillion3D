// The bindings a volumes kernel's text declares, read whole: what the kernels' tests
// (`voxelGrid/gridBuild.test.ts`, `voxelGrid/gridRaster.test.ts`, `sparseVoxels/sparseVoxels.test.ts`,
// `sparseVoxels/boxHierarchy.test.ts`, `volumetricShadow/volumetricShadow.test.ts`) hold its layout
// to: every `@binding(n)`, whatever its group, in the order the text declares them — where
// `wgslBindingNumbers` reads one group's, ascending.
import assert from 'node:assert/strict'
import { wgslComputeEntries } from '../../gpu/core/wgslBindings.fixture.ts'

/** Every binding number `text` declares, of any group, in the text's order. */
export const declaredBindings = (text: string) =>
  Array.from(text.matchAll(/@binding\((\d+)\)/g), (m) => Number(m[1]))

/** A kernel text, the compute entry points it declares, and its bindings in its order. */
type KernelText = readonly [text: string, entries: readonly string[], bindings: readonly number[]]

/** Each of `kernels` declares its entry points over its bindings (`declaredBindings`), and no
 *  backtick: a template left unfilled. */
export function assertKernelTexts(kernels: readonly KernelText[]) {
  for (const [text, entries, bindings] of kernels) {
    const name = entries.join(', ')
    assert.deepEqual(wgslComputeEntries(text), entries, name)
    assert.deepEqual(declaredBindings(text), bindings, name)
    assert.equal(text.includes('`'), false, name)
  }
}
