// While the global field cannot place a field, an image asks the tracker the fields of the roots cut at run time (`ask`): each such
// root's build starts, nothing is placed, written or named for compositing; a root a class move retired, a compiled mesh's root and
// an HLOD stand-in ask none, as a sync reads them; the same roots at the same epoch are not walked again. Once the field can place
// them, a sync places what was built meanwhile (#1599).
// Mutants, each red: in `objectTracker.ts`, `s/if \(!roots\[rank\]\.retired\) wantedOf/wantedOf/`;
// `s/if \(!runtime \|\| !otherThan(asked, roots, epoch, 0)\) return/if (!runtime) return/`.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { createObjectTracker, type TrackedRoot } from './objectTracker.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { atlas, field, rootAt, type Root } from './objectTracker.fixture.ts'

const atOrigin = () => ({ elements: Float64Array.from(IDENTITY_MATRIX4) })

test('ask starts the build of a root cut at run time and places nothing; a retired root, a compiled one and a stand-in ask none', () => {
  const built = { ...field, mesh: -1 } as MeshField
  const asked: TrackedRoot[] = []
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas, (root) => {
    asked.push(root)
    return built
  })
  const cut: Root = { runtime: true, world: atOrigin() }
  const retired: Root = { runtime: true, retired: true, world: atOrigin() }
  const standIn: Root = { field, world: rootAt(50).world }
  const roots = [cut, retired, rootAt(0), standIn]
  tracker.ask(roots, 0)
  assert.deepEqual(asked, [cut], 'the run-time root alone')
  assert.equal(tracker.objects.length, 0, 'nothing placed, its field built or not')
  assert.equal(tracker.takeUpload().length, 0, 'no record written')
  assert.deepEqual(tracker.takeModified(), [[], []], 'no region named')
  tracker.sync(roots, () => false, 0, 1e9)
  assert.equal(
    tracker.objects.length,
    3,
    'a sync places the built field, the compiled one and the stand-in',
  )
  assert.ok(tracker.objects.some((entry) => entry.field === built))
})

test('the same roots at the same epoch are asked once; another epoch, count or list is asked again', () => {
  let asked = 0
  const tracker = createObjectTracker(new Map(), atlas, () => void asked++)
  const roots: Root[] = [{ runtime: true, world: atOrigin() }]
  tracker.ask(roots, 0)
  tracker.ask(roots, 0)
  assert.equal(asked, 1, 'walked once')
  tracker.ask(roots, 1)
  assert.equal(asked, 2, 'the epoch moved: a build ended, or the setting turned')
  roots.push({ runtime: true, world: atOrigin() })
  tracker.ask(roots, 1)
  assert.equal(asked, 4, 'a root more')
  tracker.ask([...roots], 1)
  assert.equal(asked, 6, 'another list')
})
