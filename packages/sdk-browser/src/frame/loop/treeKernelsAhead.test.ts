// The kernels of the tree a cut follows are started with what no frame waits for
// (`startProgramsAhead`, `startRootPasses`), never by the roots' asks (`askRootPasses`), which
// prepare's held phase makes: the first image's programs never share the compiler with them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startProgramsAhead } from './framePipelines.ts'
import { armed } from './framePipelines.fixture.ts'
import { askRootPasses } from '../../placement/roots/rootPasses.ts'
import { leafKernel } from '../../placement/tree/treeLeaves.ts'
import { treeRefitKernel } from '../../geometry/dag/tree/treeRefit.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { TREE_LEAVES_PASS, TREE_REFIT_PASS } from '../../diagnostic/time/stage/passLabels.ts'

test('the kernels of the tree a cut follows are started ahead, of its width, never by the roots’ asks, and none without a cut', () => {
  for (const parented of [false, true]) {
    const { rt, device } = armed()
    const kernels = [leafKernel(parented)(device), treeRefitKernel(device, parented)]
    const started = () => kernels.map((kernel) => kernel.pending || kernel.ready)
    Object.assign(rt.layout, { selectionRoots: [{}] })
    startProgramsAhead(rt)
    assert.deepEqual(started(), [false, false], 'no cut: none')
    Object.assign(rt.run, { gpuSelection: { treeFollowed: true, treeParented: parented } })
    askRootPasses(rt, device)
    assert.deepEqual(started(), [false, false], 'the roots’ asks, prepare’s held phase: none')
    startProgramsAhead(rt)
    assert.deepEqual(started(), [true, true], 'started ahead, its leaves’ and its refit’s')
    const tree = heldCompiles(device).filter(
      (label) => label === TREE_LEAVES_PASS || label === TREE_REFIT_PASS,
    )
    assert.deepEqual(tree, [], 'no frame waits for them')
  }
})
