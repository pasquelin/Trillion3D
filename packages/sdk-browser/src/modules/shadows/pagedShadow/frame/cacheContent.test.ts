// The maps' cache empties itself when what its pages hold changes — a setting of the pages, the tessellation's capacity, the scale of the level of detail, the host's pixel
// error the casters' cut divides by it —, once; a setting that moves no page, the first reading and a streaming quality hovering at the edge of two steps drop nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { followCacheContent } from './cacheContent.ts'
import { loadDisplacementCode } from '../../../displacement/kit.fixture.ts'
import { noteTessellating } from '../../../../visibility/tessellation/wanted.ts'
import { resolveSettingsStamped } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import {
  SHADOW_RULES,
  type ShadowValues,
} from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'

// The displacement's code loaded, as its family loads it: it lends the renderer the tessellation,
// which the image draws from then on (`tessellationArrived`).
await loadDisplacementCode()

/** The settings the plan reads, read from the runtime's context at each image. */
const planned = {} as ShadowValues

function runtime() {
  let dropped = 0
  const rt = {
    context: {} as Record<string, unknown>,
    vis: { materialTable: { displaced: { count: 1, ints: new Uint32Array(0) } } },
    gpu: {},
    services: { residency: { qualityScale: 1 } },
    run: { frame: 0, gate: { pixelError: 1 } },
    lights: { pagedShadow: { state: { cache: { invalidate: () => void dropped++ } } } },
  }
  /** One image: the frame number moves, so the scale of the level of detail is worked out again;
   *  its word on the tessellation on where it holds a displaced surface, as an entry whose
   *  programs landed writes it (`followTessellationReady`). */
  const follow = () => {
    rt.run.frame++
    noteTessellating(rt as never, rt.vis.materialTable.displaced.count > 0)
    followCacheContent(rt as never, resolveSettingsStamped(SHADOW_RULES, rt.context, planned))
    return dropped
  }
  return { rt, follow }
}

test('a change of what the pages hold empties the cache once; the first reading and a setting that moves no page do not', () => {
  const { rt, follow } = runtime()
  assert.equal(follow(), 0, 'the first reading keeps the key and drops nothing')
  assert.equal(follow(), 0, 'an unchanged key drops nothing')
  rt.context.shadowDistanceScale = 0.5
  assert.equal(follow(), 0, 'the distance scale moves no page')
  rt.context.shadowGeometryLodBias = 2
  assert.equal(follow(), 1, 'the level of detail of the casters')
  assert.equal(follow(), 1, 'once')
  rt.context.shadowMaxResolution = 1024
  assert.equal(follow(), 2, 'the resolution')
  rt.context.tessellationMaxCandidatePatches = 2000
  assert.equal(follow(), 3, 'the tessellation’s capacity')
  rt.services.residency.qualityScale = 0.5
  assert.equal(follow(), 4, 'the scale of the level of detail, by the streaming quality')
  rt.run.gate.pixelError = 4
  assert.equal(follow(), 5, 'the host’s pixel error, which the casters’ cut divides')
  rt.context.shadowInvalidateOnLodDelta = false
  assert.equal(follow(), 6, 'the marks of the pages that lack a level')
  rt.context.shadowInvalidateOnLodDelta = true
  assert.equal(follow(), 7, 'turned on, the pages drawn without them are drawn again')
})

test('a streaming quality hovering at the edge of two steps empties the cache once at most, its step held', () => {
  const { rt, follow } = runtime()
  assert.equal(follow(), 0, 'the first reading')
  // The first step under 1 begins at a quality of two to the minus a quarter, 0.841: each crossing
  // of it moved the nearest step, and emptied the cache.
  for (const quality of [0.82, 0.86, 0.82, 0.86, 0.82]) {
    rt.services.residency.qualityScale = quality
    assert.equal(follow(), 0, `a quality of ${quality}: the step drawn at 1 held`)
  }
  rt.services.residency.qualityScale = 0.75
  assert.equal(follow(), 1, 'a fall past a tenth beyond the edge: the coarser step, once')
  for (const quality of [0.8, 0.83, 0.8]) {
    rt.services.residency.qualityScale = quality
    assert.equal(follow(), 1, `a quality of ${quality}: the coarser step held`)
  }
  rt.services.residency.qualityScale = 0.86
  assert.equal(follow(), 2, 'the finer step nearest again: taken at once')
})

test('the tessellation turned off and on again, or first made, empties the cache: its capacity is none while off', () => {
  const { rt, follow } = runtime()
  rt.vis.materialTable.displaced.count = 0
  assert.equal(follow(), 0, 'no displaced surface: the key holds no capacity')
  rt.vis.materialTable.displaced.count = 1
  assert.equal(follow(), 1, 'the first tessellation: the pages drawn flat are drawn again')
  rt.vis.materialTable.displaced.count = 0
  assert.equal(follow(), 2, 'given back: the displaced silhouette is gone from the pages')
  rt.vis.materialTable.displaced.count = 1
  assert.equal(follow(), 3, 'made again')
})
