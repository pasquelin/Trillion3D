// The strands' door to the passes that read a view of them loads no pass the renderer draws the strands with: a page whose lights are
// sampled and that draws no strand would download them. What a reader needs of a view is a type, or a number of `visibilityMath.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { candidates, importFacts } from '../../../../../../scripts/check/import-facts.ts'

/** The repository's root, which the paths are relative to. */
const ROOT = fileURLToPath(new URL('../../../../../../', import.meta.url))
const HAIR = 'packages/sdk-browser/src/modules/hair/'

/** The files `door` loads as it is evaluated: value imports and re-exports of values, a type-only one erased. */
function loadedBy(door: string) {
  const loaded = new Set([door])
  // The set grows as it is walked: each file it takes is read in turn.
  for (const file of loaded) {
    const { imports, reExports, stars } = importFacts(file, readFileSync(ROOT + file, 'utf8'))
    for (const specifier of [
      ...[...imports, ...reExports].map((from) => from.specifier),
      ...stars,
    ]) {
      const next = candidates(file, specifier).find((path) => existsSync(ROOT + path))
      if (next?.endsWith('.ts')) loaded.add(next)
    }
  }
  return loaded
}

test("the doors to a view of the strands load neither the view's making nor the passes that draw it", () => {
  for (const door of ['view/engine.ts', 'visibility/engine.ts']) {
    const loaded = loadedBy(HAIR + door)
    assert.ok(loaded.has(`${HAIR}visibilityMath.ts`), `${door}: the walk reads the files`)
    for (const file of ['viewGpu.ts', 'visibility.ts', 'compactionPass.ts', 'engine.ts'])
      assert.ok(!loaded.has(HAIR + file), `${door} loads ${file}`)
  }
})
