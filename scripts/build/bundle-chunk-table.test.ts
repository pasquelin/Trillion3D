// The CDN bundle writes each family's chunk into the core (`chunkPlaceholders`, `filledChunkNames`):
// a family whose import failed is asked again at an address of that chunk's own, never at one its
// error names (#1635). The table is written in place of placeholders of the same length, so every
// line and column of the bundle, and its source map, stays true.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { build } from 'esbuild'
import { coreOptions, filledChunkNames } from './build-bundle.ts'
import {
  CORE_ENTRY,
  FAMILY_CHUNKS_DEFINE,
  FAMILY_MODULES,
  PLACEHOLDER,
  chunkPlaceholders,
} from './bundle-fold.ts'

test('each family has a placeholder of its own, as long as its chunk’s name, with a hash no build gives', () => {
  const placeholders = Object.values(chunkPlaceholders())
  assert.equal(placeholders.length, Object.keys(FAMILY_MODULES).length)
  assert.equal(new Set(placeholders).size, placeholders.length)
  for (const name of placeholders) assert.match(name, new RegExp(`^${PLACEHOLDER.source}$`))
})

const specifier = (from: string, to: string) => {
  const path = relative(dirname(from), to)
  return path.startsWith('.') ? path : `./${path}`
}

test('the bundle’s table names each family’s chunk, in place of its placeholder, every column kept', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 't3d-chunks-')))
  const [webgpu] = FAMILY_MODULES.webgpu
  const table = 'sdk/table.js'
  const files = {
    [CORE_ENTRY]: `export * from '${specifier(CORE_ENTRY, table)}';`,
    [table]: `export const chunks = ${FAMILY_CHUNKS_DEFINE}; export const open = () => import('${specifier(table, webgpu)}');`,
    [webgpu]: 'export const draw = () => "drawn";',
  }
  try {
    for (const [path, source] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), source)
    }
    const { metafile } = await build({ ...coreOptions(root), logLevel: 'silent' })
    const fill = filledChunkNames(root, metafile)
    const written = readdirSync(root).filter((name) => name.endsWith('.js'))
    const before = written.map((name) => readFileSync(join(root, name), 'utf8'))
    const after = before.map(fill.text)
    assert.deepEqual(fill.unwritten(), [], 'every chunk written into the table')
    assert.deepEqual(
      after.map((text) => text.length),
      before.map((text) => text.length),
    )
    // Read in the table itself, where its placeholder stood: never the import of the chunk.
    const placeholders = chunkPlaceholders()
    const file = before.findIndex((text) => text.includes(placeholders.webgpu))
    assert.ok(file >= 0, 'the table holds the webgpu placeholder')
    const at = before[file]!.indexOf(placeholders.webgpu)
    const chunk = after[file]!.slice(at, at + placeholders.webgpu.length)
    assert.match(chunk, /^trillion3d-webgpuCode-[A-Z2-7]{8}\.js$/)
    assert.ok(existsSync(join(root, chunk)), `the webgpu chunk named: ${chunk}`)
    const { physics } = placeholders
    assert.ok(before.join('\n').includes(physics), 'a family with no chunk, in the table')
    assert.ok(!after.join('\n').includes(physics), 'its placeholder blanked: it names no chunk')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
