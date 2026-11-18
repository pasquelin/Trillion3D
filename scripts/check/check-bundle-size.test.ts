import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { FAMILY_MODULES } from '../build/bundle-fold.ts'
import { ciNode, coreFiles, coreSize } from './check-bundle-size.ts'
import { BUNDLE_SOURCES, coreSources } from '../build/core-sources.ts'
import { NOT_IN_CORE } from '../build/not-in-core.ts'

function bundle(files: Record<string, string>) {
  const dist = mkdtempSync(join(tmpdir(), 'trillion3d-core-'))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dist, name), text)
  return dist
}

/** Each family module's chunk, as esbuild names it: `trillion3d-<module>-<hash>.js`, and its source
 *  map, which lists the module: what tells apart the chunks of two modules of one base name. */
const familyModules = Object.values(FAMILY_MODULES).map(([path]) => path)
const familyChunks = familyModules.map(
  (path, at) => `trillion3d-${basename(path, '.js')}-F${at}.js`,
)
const familyMaps = Object.fromEntries(
  familyChunks.map((chunk, at) => [
    `${chunk}.map`,
    JSON.stringify({ sources: [familyModules[at]] }),
  ]),
)
const files: Record<string, string> = {
  'trillion3d.module.js':
    'import{a as b}from"./trillion3d-chunk-A.js";import"./side.js";' +
    'new URL("./physicsWorker.js",import.meta.url);' +
    familyChunks.map((chunk) => `()=>import("./${chunk}");`).join(''),
  'trillion3d-chunk-A.js': 'export{c as a}from"./deep.js";',
  'deep.js': 'export const c=1;',
  'side.js': '',
  ...Object.fromEntries(familyChunks.map((chunk) => [chunk, 'import"./trillion3d-chunk-A.js";'])),
  ...familyMaps,
}

test('the core is the entry and its static imports, never a chunk loaded on first use', () => {
  const dist = bundle(files)
  try {
    assert.deepEqual(coreFiles(dist), [
      'trillion3d.module.js',
      'trillion3d-chunk-A.js',
      'side.js',
      'deep.js',
    ])
  } finally {
    rmSync(dist, { recursive: true, force: true })
  }
})

test('a core over its gzip budget fails the gate and says by how much it weighs', () => {
  const dist = bundle(files)
  try {
    const { bytes, fits, line } = coreSize(dist)
    assert.ok(fits)
    // Every family, read from the table: one added is listed with no test written again.
    const families = Object.keys(FAMILY_MODULES).join(', ')
    assert.ok(line.endsWith(`; ${families} load on first use`), line)
    const over = coreSize(dist, bytes - 1)
    assert.equal(over.fits, false)
    assert.match(over.line, new RegExp(`${bytes} bytes gzip in 4 files, OVER its budget`))
  } finally {
    rmSync(dist, { recursive: true, force: true })
  }
})

test('each family module is a chunk of its own: one the core holds fails the gate by name', () => {
  // Physics imported statically, and WebGPU folded in: no chunk of its own.
  const [webgpu, physics] = familyChunks
  const rest = Object.entries(files).filter(([name]) => name !== webgpu)
  const entry = `import"./${physics}";${files['trillion3d.module.js']}`
  const dist = bundle({ ...Object.fromEntries(rest), 'trillion3d.module.js': entry })
  try {
    const { fits, line } = coreSize(dist)
    assert.equal(fits, false)
    assert.match(line, /holds webgpu \(webgpuCode\), physics \(session\), to be loaded/)
  } finally {
    rmSync(dist, { recursive: true, force: true })
  }
})

test("the gate lists the core by source folder, and fails on measurement, a renderer, its shadow passes or an instrument's source the core does not hold on purpose", () => {
  const held = (sources: Record<string, number>) =>
    bundle({
      ...files,
      [BUNDLE_SOURCES]: JSON.stringify({
        'trillion3d.module.js': {
          'sdk-browser/src/session/world/world.js': 900,
          'sdk-browser/src/diagnostic/time/gpu/cadence.js': 150,
          'sdk-browser/src/diagnostic/inspection/types.js': 50,
          'sdk-browser/src/modules/shadows/world/gate.js': 100,
          ...sources,
        },
        'trillion3d-chunk-A.js': { 'sdk-core/src/math/vec.js': 400 },
        [familyChunks[0]]: { 'sdk-browser/src/measurement/measurementCode.js': 700 },
      }),
    })
  const clean = held({})
  try {
    const { fits, folders, forbidden } = coreSize(clean)
    assert.ok(fits, 'a family chunk is not the core: its sources are not listed')
    assert.deepEqual(folders.slice(1), [
      '      0.9 kB  sdk-browser/src/session',
      '      0.4 kB  sdk-core/src/math',
      '      0.2 kB  sdk-browser/src/diagnostic',
      '      0.1 kB  sdk-browser/src/modules',
    ])
    assert.deepEqual(
      forbidden,
      [],
      "the shadows' gate, the readers' cadence, the inspection's types are held",
    )
  } finally {
    rmSync(clean, { recursive: true, force: true })
  }
  /** A source a group's entry covers: a file under a folder, a prefix's own file, a file itself. */
  const plantedUnder = (entry: string) =>
    entry.endsWith('/') ? `${entry}planted.js` : entry.endsWith('.js') ? entry : `${entry}.js`
  for (const source of [
    'sdk-browser/src/measurement/measurementCode.js',
    'sdk-browser/src/frame/backend/pages.js',
    'sdk-browser/src/lighting/shadows/atlas.js',
    'sdk-browser/src/lighting/shadows/casters/pageRequests.js',
    'sdk-browser/src/lighting/shadows/pagedShadow/allocWgsl.js',
    'sdk-browser/src/lighting/shadows/pagedShadow/render/renderPass.js',
    'sdk-browser/src/diagnostic/time/window.js',
    'sdk-browser/src/diagnostic/time/gpu/timingState.js',
    // A reader no entry names: under the instruments' folders, the core refuses it.
    'sdk-browser/src/diagnostic/time/newReader.js',
    'sdk-browser/src/modules/stats/collect.js',
    'sdk-core/src/modules/stats/report.js',
    // Every group's every entry, read from the table: a group added is refused with no line here.
    ...NOT_IN_CORE.flatMap(({ under, held }) =>
      under.map(plantedUnder).filter((source) => !held.includes(source)),
    ),
  ]) {
    const dist = held({ [source]: 10 })
    try {
      const { fits, forbidden } = coreSize(dist)
      assert.equal(fits, false, source)
      assert.match(forbidden[0], new RegExp(`holds .*\\(${source}\\), which it must never hold`))
    } finally {
      rmSync(dist, { recursive: true, force: true })
    }
  }
})

test("the renderer's chunk and those it imports hold the ambient occlusion's row, never its code", () => {
  const renderer = familyChunks[0],
    occlusion =
      familyChunks[familyModules.indexOf('sdk-browser/src/modules/ambientOcclusion/aoCode.js')]
  const door = { 'sdk-browser/src/modules/ambientOcclusion/engine.js': 300 },
    code = { 'sdk-browser/src/modules/ambientOcclusion/frame.js': 9000 }
  // A chunk the renderer alone imports: one the core imports too (`trillion3d-chunk-A.js`) is the
  // core's, which never holds the occlusion's code either (`NOT_IN_CORE`).
  const built = (sources: Record<string, Record<string, number>>) =>
    bundle({
      ...files,
      [renderer]: `${files[renderer]}import"./trillion3d-chunk-R.js";`,
      'trillion3d-chunk-R.js': '',
      [BUNDLE_SOURCES]: JSON.stringify(sources),
    })
  const own = built({ [renderer]: door, [occlusion]: code })
  try {
    const { fits, forbidden } = coreSize(own)
    assert.ok(fits, "the code in its family's chunk, fetched by the first image that wants it")
    assert.deepEqual(forbidden, [])
  } finally {
    rmSync(own, { recursive: true, force: true })
  }
  for (const sources of [
    { [renderer]: { ...door, ...code } },
    { [renderer]: door, 'trillion3d-chunk-R.js': code },
  ]) {
    const dist = built(sources)
    try {
      const { fits, forbidden } = coreSize(dist)
      assert.equal(fits, false)
      assert.deepEqual(forbidden, [
        'CDN renderer holds the ambient occlusion (sdk-browser/src/modules/ambientOcclusion/frame.js), which it must never hold',
      ])
    } finally {
      rmSync(dist, { recursive: true, force: true })
    }
  }
})

test('a build with no renderer chunk says nothing of what the renderer holds', () => {
  const rest = Object.entries(files).filter(([name]) => name !== familyChunks[0])
  const dist = bundle({
    ...Object.fromEntries(rest),
    [BUNDLE_SOURCES]: JSON.stringify({ 'trillion3d.module.js': {} }),
  })
  try {
    const { fits, line, stale } = coreSize(dist)
    assert.equal(fits, false)
    assert.match(line, /holds webgpu \(webgpuCode\)/, 'the gate fails on the missing chunk by name')
    assert.deepEqual(
      stale.filter((entry) => entry.startsWith('CDN renderer')),
      [],
    )
  } finally {
    rmSync(dist, { recursive: true, force: true })
  }
})

test("a group's held sources exempt nothing from another group's", () => {
  const [shadow, cadence] = [
    'sdk-browser/src/lighting/shadows/pagedShadow/layout.js',
    'sdk-browser/src/diagnostic/time/gpu/cadence.js',
  ]
  // Each source held by one group and covered by the other.
  const groups: Parameters<typeof coreSources>[2] = [
    { name: 'the shadows', under: ['sdk-browser/src/lighting/shadows/', cadence], held: [shadow] },
    { name: 'the instruments', under: ['sdk-browser/src/diagnostic/', shadow], held: [cadence] },
  ]
  const dist = bundle({
    ...files,
    [BUNDLE_SOURCES]: JSON.stringify({ 'trillion3d.module.js': { [shadow]: 100, [cadence]: 150 } }),
  })
  try {
    const sources = coreSources(dist, ['trillion3d.module.js'], groups)
    assert.deepEqual(sources?.forbidden, [
      `the shadows (${cadence})`,
      `the instruments (${shadow})`,
    ])
    assert.deepEqual(sources?.stale, [], 'both held sources are in the core')
  } finally {
    rmSync(dist, { recursive: true, force: true })
  }
})

test('a held entry is one whole source: never a folder, and stale once the core no longer holds it', () => {
  const [kept, gone] = [
    'sdk-browser/src/diagnostic/time/record.js',
    'sdk-browser/src/diagnostic/time/records.js',
  ]
  const groups: Parameters<typeof coreSources>[2] = [
    // `time/` written as if held: it exempts nothing under it.
    {
      name: 'the instruments',
      under: ['sdk-browser/src/diagnostic/'],
      held: [kept, gone, 'sdk-browser/src/diagnostic/time/'],
    },
  ]
  const reader = 'sdk-browser/src/diagnostic/time/window.js'
  const dist = bundle({
    ...files,
    [BUNDLE_SOURCES]: JSON.stringify({ 'trillion3d.module.js': { [kept]: 100, [reader]: 50 } }),
  })
  try {
    const sources = coreSources(dist, ['trillion3d.module.js'], groups)
    assert.deepEqual(
      sources?.forbidden,
      [`the instruments (${reader})`],
      'a folder held is no prefix',
    )
    assert.deepEqual(sources?.stale, [
      `the instruments (${gone})`,
      'the instruments (sdk-browser/src/diagnostic/time/)',
    ])
  } finally {
    rmSync(dist, { recursive: true, force: true })
  }
})

test("the gate reads CI's Node from the one action that installs it", () => {
  assert.match(ciNode() ?? '', /^22\.\d+\.\d+$/)
})
