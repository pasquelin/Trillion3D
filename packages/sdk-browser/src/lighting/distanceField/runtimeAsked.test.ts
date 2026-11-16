// Whether a world made by code has distance fields (`hasDistanceFields`, `buildsRuntimeFields`): its meshes cut at run time get one
// built where `runtimeMeshDistanceFields` is on — by default — and a pass traces the scene (`screenProbeSceneTraces`, the switch the
// reflections' scene stage and the screen probes' scene traces share); where nothing marches the fields, none is built and the session
// makes no scene of them.
// Mutants: `&& !!readScreenProbeSetting(rt, 'screenProbeSceneTraces')` removed from `buildsRuntimeFields`, red; the setting's default
// `false` (`globalDistanceFieldOptions.ts`), red.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { hasDistanceFields } from './frame.ts'
import { buildsRuntimeFields } from './runtime/sessionFields.ts'

/** A session with no compiled field whose cut holds a mesh made by code, its tree known where `tree`, under the options `context`. */
const session = (context: object, tree = true) =>
  ({
    context,
    layout: { selectionRoots: [{ runtime: true, rayTracing: tree ? {} : undefined }] },
    distanceFields: undefined,
  }) as unknown as WebgpuPagesRuntime

test('a mesh made by code gets a field where the setting is on and a pass traces the scene; none where nothing marches the fields', () => {
  const on = { runtimeMeshDistanceFields: true }
  assert.equal(buildsRuntimeFields(session(on)), true)
  assert.equal(hasDistanceFields(session(on)), true)
  const untraced = { ...on, screenProbeSceneTraces: false }
  assert.equal(buildsRuntimeFields(session(untraced)), false)
  assert.equal(hasDistanceFields(session(untraced)), false, 'no scene of fields is made')
  assert.equal(hasDistanceFields(session(on, false)), false, 'a mesh with no tree gets none')
})

test('a world made by code gets its fields by default wherever a pass traces the scene, as one compiled does; false opts out', () => {
  assert.equal(
    hasDistanceFields(session({})),
    true,
    'the defaults: the scene traced, the fields built',
  )
  assert.equal(hasDistanceFields(session({ runtimeMeshDistanceFields: false })), false)
})
