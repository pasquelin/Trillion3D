// The copies as code the build writes (`code-copies.ts`) say their file's bytes, and are exactly
// those the engine's modules name as a file's `copy` (`shippedBytes.ts`): none named that the build
// does not write, none written that no module reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { CODE_COPIES, codeCopy } from './code-copies.ts'

const PACKAGES = join(REPOSITORY_ROOT, 'packages')

test('a copy as code imports to its file’s very bytes', async () => {
  const bytes = new Uint8Array(256 * 3).map((_, i) => (i * 37) % 256)
  const text = codeCopy(bytes.subarray(256))
  const copy = await import(`data:text/javascript,${encodeURIComponent(text)}`)
  assert.deepEqual(Buffer.from(copy.default, 'base64'), Buffer.from(bytes.subarray(256)))
})

/** The files whose copy a module of the engine names (`copy: new URL('./<file>.js', import.meta.url)`),
 *  by their path under `packages/`. */
function namedCopies() {
  const named = new Set<string>()
  const root = join(PACKAGES, 'sdk-browser', 'src')
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/(?<!\.test|\.fixture)\.ts$/.test(entry.name)) continue
    const text = readFileSync(join(entry.parentPath, entry.name), 'utf8')
    for (const [, file] of text.matchAll(/copy: new URL\('\.\/([^']+)\.js', import\.meta\.url\)/g))
      named.add(join(entry.parentPath, file).slice(PACKAGES.length + 1))
  }
  return named
}

test('the build writes a copy of each file a module names one of, and of no other', () => {
  assert.deepEqual([...namedCopies()].sort(), [...CODE_COPIES].sort())
})
