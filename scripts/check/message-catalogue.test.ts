import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  messageOf,
  type CatalogueMessage,
} from '../../packages/sdk-node/src/messages/catalogue.mts'
import { REPOSITORY_ROOT, readJson } from '../git/repository-files.ts'
import { FAMILY_LOAD_FAILED_ID } from '../../packages/sdk-browser/src/session/host/familyLoadFailedId.ts'

const RUST = join(REPOSITORY_ROOT, 'packages/asset-compiler-rust/src')
const NODE = join(REPOSITORY_ROOT, 'packages/sdk-node/src')
const catalogue = readJson(join(NODE, 'messages/messages.json')) as {
  messages: CatalogueMessage[]
  /** The codes no source writes any more, each kept with its number so neither is given again. */
  retired: { id: string; code: string; note: string }[]
}
const catalogueMessages = catalogue.messages
/** Code-shaped literals of the compiler that name something else: attributes, variables, tags. */
const NOT_MESSAGES = new Set([
  'CARGO_PKG_VERSION',
  'COLOR_0',
  'JOINTS_0',
  'JOLT_COMMIT',
  'OUT_DIR',
  'RAM_MB',
  'TEXCOORD_0',
  'TEXCOORD_1',
  'TEXCOORD_2',
  'TEXCOORD_3',
  'TRILLION3D_CACHE_LOCK_WAIT_MS',
  'WEIGHTS_0',
  'alembic-ogawa-1-gltf-4',
  // The file name of a two-channel ETC2-family level (`texture/blocks.rs`).
  'eac-rg',
  'hdr-radiance-rgbe-1',
  // The kind an HLOD cell's job is kept under in the compile cache (`hlod/chain/builds/store.rs`).
  'hlod-cell',
  // The oracle's discarded decode failure (`oracle/materials.rs`): a texture it leaves out of a
  // mean.
  'image-undecodable',
  'image-plugin-3',
  'ma-mel-subset-1-gltf-8',
  'ma-root',
  'material-library',
  'psd-composite-aplati-3',
  'texture-candidate',
  'usd-double-sided',
  'usd-root',
  // The world driver's version (`plugins/scene/world.rs`).
  'world-2',
])
/** The families of the compiler's report codes, by their first word: a driver's or a stage's own
 * codes, then the causes several drivers share (`plugins/scene/codes.rs`). */
const FAMILIES =
  'alembic|blend|bmp|dds|eac|exr|hdr|hlod|image|ktx2|light|ma|material|node|psd|texture|unity|usd|world|' +
  'camera|curves|degenerate|emission|file|hierarchy|ior|mesh|ngon|normals|size|transform|uv'
const CODE_LITERAL = new RegExp(
  `"([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|CANCELLED|(?:${FAMILIES})-[a-z0-9-]+)(?=[":])`,
  'g',
)

function files(directory: string, keep: (path: string) => boolean): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return entry.name === 'tests' ? [] : files(path, keep)
    return keep(path) ? [path] : []
  })
}
/** A Rust file's own code: its inline test module, always last, is left out. */
const withoutTests = (text: string) => text.split(/#\[cfg\(test\)\]\s*mod tests\s*\{/)[0]
const isRustSource = (path: string) => path.endsWith('.rs') && !/(^|[/_])tests?[_.]/.test(path)
const isNodeSource = (path: string) => path.endsWith('.mts')
const isScriptSource = (path: string) => path.endsWith('.ts') && !path.endsWith('.test.ts')

/** The names of the WGSL constants a GPU pass's layout prints into its shader prelude: the first
 *  member of each `("NAME", value)` pair of the `constants` table it hands `wgsl_constants`. */
const preludeNames = (text: string) =>
  new Set(
    [...text.matchAll(/let constants = \[([\s\S]*?)\];[\s\S]*?wgsl_constants\(&constants\)/g)]
      .flatMap(([, table]) => [...table.matchAll(/\("([A-Z][A-Z0-9_]*)",/g)])
      .map(([, name]) => name),
  )

// Behaviour: every code the compiler can write — an error, a report reason, a DAG warning — is in
// the catalogue; a new code-shaped literal is either catalogued, a shader prelude's constant, or
// named here as something else.
test('every code emitted by the Rust sources is in the catalogue', () => {
  const missing = new Set<string>()
  for (const path of files(RUST, isRustSource)) {
    const text = withoutTests(readFileSync(path, 'utf8'))
    const prelude = preludeNames(text)
    for (const [, code] of text.matchAll(CODE_LITERAL))
      if (!prelude.has(code) && !NOT_MESSAGES.has(code) && !messageOf(code))
        missing.add(`${code} (${relative(REPOSITORY_ROOT, path)})`)
  }
  assert.deepEqual([...missing], [])
})

// Behaviour: the Node adapter raises no bare error: each one goes through `compilerError` with a
// catalogued name, so every message it gives carries its public code.
test('every code emitted by the Node adapter is in the catalogue', () => {
  const named = /(?:compilerError|describeMessage|messageOf)\(\s*'([^']+)'/g
  const problems: string[] = []
  for (const path of files(NODE, isNodeSource)) {
    const text = readFileSync(path, 'utf8')
    const where = relative(REPOSITORY_ROOT, path)
    if (/\bnew (?:Type)?Error\(/.test(text)) problems.push(`bare error in ${where}`)
    for (const [, code] of text.matchAll(named))
      if (!messageOf(code)) problems.push(`${code} (${where})`)
  }
  assert.deepEqual(problems, [])
})

// Behaviour: the run both hosts share and the page's compiler make their errors through a factory
// (`CompilerErrorOf`) with a catalogued name only, so the page's errors carry a code its users find.
test('every code the shared compiler run and the page raise is in the catalogue', () => {
  // A factory called by its own name, never a method (`console.error`), its code written first or
  // after the code a record may carry (`event.code ?? 'COMPILER_EXIT'`).
  const raised = /(?<![\w.])(?:error|engineError)\(\s*(?:[\w.]+\s*\?\?\s*)?'([^']+)'/g
  const sources = [
    join(REPOSITORY_ROOT, 'packages/sdk-core/src/runtime/compilerRun.ts'),
    ...files(join(REPOSITORY_ROOT, 'packages/sdk-browser/src/compiler'), isScriptSource),
  ]
  const problems: string[] = []
  let seen = 0
  for (const path of sources)
    for (const [, code] of readFileSync(path, 'utf8').matchAll(raised)) {
      seen++
      if (!messageOf(code)) problems.push(`${code} (${relative(REPOSITORY_ROOT, path)})`)
    }
  assert.ok(seen >= 8, `the pattern finds the factories' codes (${seen})`)
  assert.deepEqual(problems, [])
})

// Behaviour: every catalogue entry is a code some source writes — the compiler, its geometry, the page codec, the
// Node adapter, the run both hosts share or the browser runtime — so no entry outlives the code it describes.
test('every catalogue code is emitted by a source', () => {
  const roots = [
    'packages/asset-compiler-rust/src',
    'packages/geometry-rust/src',
    'packages/page-codec-wasm',
    'packages/sdk-node/src',
  ]
  const scripts = ['packages/sdk-core/src', 'packages/sdk-browser/src']
  const texts = [
    ...roots.flatMap((root) =>
      files(join(REPOSITORY_ROOT, root), (path) => isRustSource(path) || isNodeSource(path)).map(
        (path) => withoutTests(readFileSync(path, 'utf8')),
      ),
    ),
    ...scripts.flatMap((root) =>
      files(join(REPOSITORY_ROOT, root), isScriptSource).map((path) => readFileSync(path, 'utf8')),
    ),
  ].join('\n')
  const emitted = (code: string) =>
    [`"${code}"`, `"${code}:`, `'${code}'`].some((q) => texts.includes(q))
  assert.deepEqual(
    catalogueMessages.map((m) => m.code).filter((code) => !emitted(code)),
    [],
  )
})

// Behaviour: a retired code keeps its public number for good: no entry takes the number or the
// name again, and no source writes the name.
test('a retired number or code is never given again', () => {
  const retired = catalogue.retired
  assert.ok(retired.some((entry) => entry.id === 'T3D-E016' && entry.code === 'EMPTY_SLICE'))
  for (const { id, code } of retired) {
    assert.ok(!catalogueMessages.some((m) => m.id === id || m.code === code), `${id} ${code}`)
    for (const path of files(RUST, isRustSource))
      assert.ok(!withoutTests(readFileSync(path, 'utf8')).includes(`"${code}"`), `${code} ${path}`)
  }
})

test("the browser runtime's family refusal carries its catalogue code", () => {
  assert.equal(FAMILY_LOAD_FAILED_ID, messageOf('FAMILY_LOAD_FAILED')?.id)
})

// Behaviour: ids are unique and say their level, every entry has one sentence, a cause and an
// action.
test('every catalogue code is well formed', () => {
  const letter = { error: 'E', warn: 'W', info: 'I' } as const
  assert.equal(new Set(catalogueMessages.map((m) => m.id)).size, catalogueMessages.length)
  assert.equal(new Set(catalogueMessages.map((m) => m.code)).size, catalogueMessages.length)
  for (const entry of catalogueMessages) {
    assert.match(entry.id, new RegExp(`^T3D-${letter[entry.level]}\\d{3}$`), entry.code)
    assert.match(entry.message, /^[A-Z].*\.$/, entry.code)
    assert.doesNotMatch(entry.message, /\. [A-Z]/, `${entry.code}: one sentence`)
    assert.ok(entry.cause && entry.action, entry.code)
  }
})
