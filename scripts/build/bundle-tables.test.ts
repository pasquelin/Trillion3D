import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { RENAMED } from '../../packages/sdk-core/src/contracts/renamedNames.ts'
import { RENAMED_MODULE, packedNames, unpackedNames, withPackedNames } from './bundle-tables.ts'

test('every name the engine renamed is read the same from its packed table', () => {
  const packed = packedNames(RENAMED.key)
  assert.deepEqual(unpackedNames(packed), { ...RENAMED.key })
  assert.ok(
    packed.length < JSON.stringify(RENAMED.key).length * 0.65,
    `${packed.length} characters`,
  )
})

test('a word removed, added, repeated or moved unpacks to the name written', () => {
  const table = {
    allowAssemblies: 'allowMeshAssemblies',
    sunDistance: 'sun',
    cache: 'atlas',
    cacheCacheSize: 'cacheSize',
    probeSkyProbe: 'skyProbeProbe',
  }
  assert.deepEqual(unpackedNames(packedNames(table)), table)
})

test("the module's table is packed in place, no line moved, and runs the same", async () => {
  const path = join(REPOSITORY_ROOT, 'packages', RENAMED_MODULE.replace(/js$/, 'ts'))
  // Types stripped to spaces: the lines of the source.
  const source = stripTypeScriptTypes(readFileSync(path, 'utf8'))
  const written = withPackedNames(source)
  const lineOf = (text: string, word: string) =>
    text.split('\n').findIndex((line) => line.includes(word))
  assert.ok(lineOf(source, 'function defineRenamedFields') > 0)
  for (const word of ['family: {', 'function defineRenamedFields'])
    assert.equal(lineOf(written, word), lineOf(source, word), word)
  const module = (await import(`data:text/javascript,${encodeURIComponent(written)}`)) as {
    RENAMED: typeof RENAMED
  }
  assert.deepEqual(module.RENAMED, RENAMED)
})

test('a module without the table, or with a line that is no pair, is refused', () => {
  assert.throws(() => withPackedNames('export const x = 1'), /not found/)
  assert.throws(
    () => withPackedNames("t = {\n  key: {\n    a: 'b',\n    c: d,\n  },\n}"),
    /no pair/,
  )
  assert.throws(
    () => withPackedNames("t = {\n  key: {\n    cast_old: 'cast_new',\n  },\n}"),
    /no pair/,
    'a name that holds the mark of a place',
  )
})
