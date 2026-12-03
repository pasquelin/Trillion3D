import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { stampVersion } from './stamp-version.ts'

/** A repository at a new folder: its manifest, and `files` (path under `dist/`: text). */
function repository(files: Record<string, string>) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 't3d-version-')))
  const manifest = { name: 'p', version: '7.8.9', scripts: { build: 'never shipped' } }
  writeFileSync(join(root, 'package.json'), JSON.stringify(manifest))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, 'dist', path)), { recursive: true })
    writeFileSync(join(root, 'dist', path), text)
  }
  return root
}

// Behaviour: a module the build emitted reads the version from the package's manifest, the one
// place a release writes it; the build writes that version into the module, alone, so the built
// tree needs no file above `dist/` — a host serving `dist/` as its root, the CDN bundle, a bundler
// — and carries nothing else of the manifest. Another JSON module is left as it is.
test("the build writes the manifest's version alone into the modules that read it", () => {
  const root = repository({
    'core/src/contracts/base.js':
      "import manifest from '../../../../package.json' with { type: 'json' };\n" +
      "import table from './table.json' with { type: 'json' };\n" +
      'export const SDK_VERSION = manifest.version;\n',
    'core/src/other.js': 'export const a = 1;\n',
  })
  try {
    assert.deepEqual(stampVersion(root), ['dist/core/src/contracts/base.js'])
    const text = readFileSync(join(root, 'dist/core/src/contracts/base.js'), 'utf8')
    assert.equal(
      text,
      'const manifest = {"version":"7.8.9"};\n' +
        "import table from './table.json' with { type: 'json' };\n" +
        'export const SDK_VERSION = manifest.version;\n',
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// Behaviour: a build in which no module reads the manifest stops: the engine would report no
// version, or one the build never wrote.
test('a build whose modules read no manifest stops', () => {
  const root = repository({ 'core/src/other.js': 'export const a = 1;\n' })
  try {
    assert.throws(() => stampVersion(root), /no module reads package\.json/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
