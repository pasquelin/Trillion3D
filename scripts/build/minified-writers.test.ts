import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { transform } from 'esbuild'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'

// Behaviour: the vector writers keep their two copies, the array one and the typed one, through the
// build's minifier, which folds identical arms (`packages/math/src/vector/vector.ts`). The maths
// imports nothing outside, so the build's tool is tried here.
test("the writers' two copies survive the build's minifier, which folds identical arms", async () => {
  const path = join(REPOSITORY_ROOT, 'packages/math/src/vector/vector.ts')
  const { code } = await transform(await readFile(path, 'utf8'), { loader: 'ts', minify: true })
  for (const name of ['writeCrossVector3', 'writeVector3']) {
    const body = code.slice(code.indexOf(`function ${name}(`))
    assert.ok(/^[^}]*\{if\(!Array\.isArray\(\w+\)\)\{/.test(body), name)
  }
})
