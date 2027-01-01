// The example of the guide (`docs/sdk/lights/a-volume-read-from-a-file.md`), run as written: every name
// it calls is the API's, and the volume it adds is one the passes can draw.
import '../../materials/graph/compilerHeld.fixture.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { resolveDensityVolume } from '../../../../sdk-core/src/scene/densityVolume/contracts.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { DensityVolume } from '../../../../sdk-core/src/world/object/placedObjects.ts'
import { compiledOf } from './liveShadingState.ts'

const GUIDE = new URL(
  '../../../../../docs/sdk/lights/a-volume-read-from-a-file.md',
  import.meta.url,
)

test("the guide's example adds a volume whose graph compiles and reads its file", async () => {
  const [, example] = /```js\n([\s\S]*?)```/.exec(readFileSync(GUIDE, 'utf8'))!
  const added: DensityVolume[] = []
  const scene = { load: async () => ({}), add: (node: DensityVolume) => void added.push(node) }
  const run = new Function(
    ...['createWorld', 'material', 'object'],
    `return (async () => {${example.replace(/^import .*$/m, '')}})()`,
  )
  await run(() => ({ scene }), material, object)
  assert.equal(added.length, 1)
  const [smoke] = added
  assert.deepEqual(smoke.position.toArray(), [0, 2, -5])
  const volume = resolveDensityVolume({ id: 'smoke', ...smoke.settings })
  assert.equal(volume.source, 1)
  assert.ok(compiledOf(volume), 'the passes take its graph')
})
