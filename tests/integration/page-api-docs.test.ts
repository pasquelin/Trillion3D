import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { REPOSITORY_ROOT } from '../../scripts/git/repository-files.ts'

// THE PAGE'S CALLS ARE DOCUMENTED WHERE A READER LOOKS FOR WHAT THEY DO: the nodes a page places that the session draws objects of
// its own for, beside the session's stores of the same objects; the light profile a page reads, where a lamp's profile is told;
// the value a parameter takes, where the graph family's calls are listed — and no page says the contrary any more.

const doc = (path: string) => readFile(join(REPOSITORY_ROOT, path), 'utf8')

test('each placed node is documented beside the session store of its object', async () => {
  const reflections = await doc(
    'docs/sdk/canvas-camera-and-teardown/ambient-cubemap-and-reflection-captures.md',
  )
  const fog = await doc('docs/sdk/lights/height-fog-part.md')
  const families = await doc('docs/sdk/families.md')
  for (const call of ['object.planarReflection(', 'object.reflectionCapture('])
    assert.ok(reflections.includes(call) && families.includes(call), call)
  assert.ok(fog.includes('object.localFogVolume(') && families.includes('object.localFogVolume('))
})

test('a lamp is told to wear a profile a page reads, and no page says it cannot', async () => {
  const lights = await doc('docs/sdk/lights/declared-lights.md')
  assert.ok(lights.includes('loader.lightProfile('))
  assert.doesNotMatch(lights, /registers no IES file/)
})

test('the graph family lists the value a parameter takes among the calls that fetch it', async () => {
  const compile = await doc('docs/engine/material-graph/outputs-and-compile.md')
  const families = await doc('packages/sdk-browser/src/session/host/families.ts')
  assert.ok(compile.includes('material.parameterValue'))
  assert.match(
    families,
    /`material\.check`, `material\.cost` or\s+(?:\*\s+)?`material\.parameterValue`/,
  )
})
