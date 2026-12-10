// Every way the engine compiles a WGSL text hands a text the shader sweep reads
// (`engineShaders.test.ts`), and names entry points that text declares. The contact shadows'
// wavefront kernel reached the device through `autoKernel` on no list, and the device refused it
// twice before any test read it: the ways are read from the sources (`shaderCalls.fixture.ts`),
// each helper a text is handed to as much as the device's own call.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { ENGINE_SHADERS } from './engineShaders.fixture.ts'
import { shaderReader, textOf, type Read } from './shaderCalls.fixture.ts'
import { PATH_TRACING_SHADERS_SOURCE } from '../../modules/pathTracing/kit.fixture.ts'

const SOURCE = new URL('../../', import.meta.url)
/** The engine's sources, its tests and fixtures aside. */
const FILES = readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !/\.(test|fixture)\.ts$/.test(file))
  .map((file) => new URL(file, SOURCE).href)
const texts = new Map<string, string>()
const read: Read = (href) => {
  let text = texts.get(href)
  if (text === undefined) {
    try {
      text = readFileSync(new URL(href), 'utf8')
    } catch {
      text = ''
    }
    texts.set(href, text)
  }
  return text
}
const reader = shaderReader(read)
const WAYS = reader.waysOf(FILES)
const LISTED = reader.listedOf(new URL('./engineShaders.fixture.ts', import.meta.url).href)
// The path tracer's part of the list, which the list reaches through its kit's re-export
// (`PATH_TRACING_SHADERS_SOURCE`): read as the list's own.
reader.listedOf(PATH_TRACING_SHADERS_SOURCE.href, LISTED)
const pathOf = (href: string) => href.slice(SOURCE.href.length)

/** The call sites whose texts the reader cannot follow: a text carried in an object (the resolve's,
 *  the deferred program's) or chosen among generators (the strands' raster): the texts those
 *  callers pass are on the list under their own names. The paged shadow map passes compile what
 *  their generators build for the session's layout: each generator's text is on the list for one
 *  layout, and every generator they import must be. The page's compiler compiles the WGSL its
 *  module hands it, the native compiler's, which naga validates in the compiler's own tests
 *  (`asset-compiler-rust`). A graph's preview compiles the program `previewProgram` builds for its
 *  node (`engineShaders.preview.fixture.ts`). A function that compiles a text it is handed as a
 *  parameter, or returns one that does (`stageMakerOf`), needs no place here: it is a way, read at
 *  its calls. */
const HANDED_IN = new Set([
  'gpu/core/shaderModule.ts',
  'compiler/wasi/gpuHost.ts',
  'post/materials/postMaterials.ts',
  'post/materials/postMaterialParts.ts',
  'modules/decals/decalGpu.ts',
  'post/materials/postCopy.ts',
  'materials/graph/preview/previewRun.ts',
  'diagnostic/see/screenPass.ts',
  'modules/bounce/resampledGather/kernels.ts',
  'gpu/sort/sortKit.ts',
  'gpu/core/computeStages.ts',
  'modules/hair/rasterPass.ts',
  'modules/sky/clouds/generation.ts',
  'modules/sky/clouds/viewPrograms.ts',
  'modules/sky/skyLight/pipelines.ts',
  'lighting/deferred/program.ts',
  'modules/rectLightPictures/gpu.ts',
  'lighting/deferred/compositions.ts',
  'lighting/surfaceAtlas/copy.ts',
  'lighting/surfaceAtlas/kernel.ts',
  'lighting/surfaceAtlas/lighting/kernels.ts',
  'modules/translucentLightVolume/volumePrograms.ts',
  'post/taa/analysisPipelines.ts',
  'post/taa/historyResolve.ts',
  'modules/bounce/cache/cacheKernels.ts',
  'modules/bounce/viewProbes/kernels.ts',
  'modules/bounce/diffuseGrid/maps.ts',
  'modules/ambientOcclusion/pipelines.ts',
  'modules/ambientOcclusion/horizon/pipelines.ts',
  'lighting/atmosphere/opaqueHaze.ts',
  'lighting/atmosphere/resources.ts',
  'lighting/distanceField/globalPipelines.ts',
  'modules/shadows/pagedShadow/invalidation/castStale.ts',
  'modules/shadows/pagedShadow/markingPass.ts',
  'lighting/shadows/pagedShadow/passKit.ts',
  'modules/shadows/pagedShadow/pageManagementPass.ts',
  'modules/shadows/pagedShadow/projection/projectionPipelines.ts',
  'modules/shadows/pagedShadow/render/renderPipes.ts',
  'modules/displacement/shadows/shadowPrograms.ts',
  'modules/particles/gpu/particleStep.ts',
])

test('the list holds the text of every call that compiles a module', () => {
  // A pass added without its text on the list would escape the sweep without a word. What a call
  // hands is read by `handedOf`: a listed name, a name of the file's own whose values are listed,
  // a call of a listed generator, or a choice or module of listed texts writing none of its own.
  const unlisted: string[] = []
  for (const file of FILES) {
    const path = pathOf(file),
      text = read(file)
    if (HANDED_IN.has(path)) {
      // Its texts come from generators: each one it imports from a WGSL module is on the list.
      for (const [, list] of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[^']*Wgsl\.ts'/g))
        for (const name of list.match(/\w+(?:Wgsl|_WGSL|Kernels)\b/g) ?? [])
          if (!LISTED.has(reader.bindingOf(file, name))) unlisted.push(`${path}: ${name}`)
      continue
    }
    for (const call of reader.callsOf(file, WAYS)) {
      const handed = textOf(call)
      // A call in a form the reader does not read is reported, never skipped.
      if (handed === undefined) {
        unlisted.push(`${path}: a call not read`)
        continue
      }
      // The blend module's text is built by its own helper (`blendModuleCode`) from listed texts.
      if (path === 'blend/pipelines.ts' && /^blendModuleCode\(/.test(handed)) {
        assert.match(text, /return blendShader\(/)
        continue
      }
      const said = reader.handedOf(file, handed, LISTED, WAYS).unlisted
      if (said) unlisted.push(`${path}: ${said}`)
    }
  }
  assert.deepEqual(unlisted, [])
})

test('every entry point a way to compile is handed is a function of its text', () => {
  // A kernel named after a function its module lacks is refused at its pipeline, on the page.
  const fns = (name: string, constant?: string) =>
    new RegExp(String.raw`\bfn\s+(?:${name}${constant ? String.raw`|\$\{${constant}\}` : ''})\s*\(`)
  const absent: string[] = []
  for (const file of FILES) {
    if (HANDED_IN.has(pathOf(file))) continue
    for (const call of reader.callsOf(file, WAYS)) {
      const handed = textOf(call)
      if (handed === undefined) continue
      const bindings = reader.handedOf(file, handed, LISTED, WAYS).listed
      if (!bindings.length) continue
      const modules = [file, ...bindings.flatMap((b) => reader.modulesOf(b.split('@')[1]))]
      for (const { name, constant } of reader.entriesOf(file, call)) {
        if (modules.some((module) => fns(name, constant).test(read(module)))) continue
        // A module that names its kernel by a parameter (`fn ${name}(`): the listed texts tell.
        const generated = modules.some((module) => /\bfn\s+\$\{/.test(read(module)))
        if (generated && Object.values(ENGINE_SHADERS).some((code) => fns(name).test(code)))
          continue
        absent.push(`${pathOf(file)}: ${name}`)
      }
    }
  }
  assert.deepEqual(absent, [])
})

test('the engine’s ways to compile are its helpers handed a text, each read at its own place', () => {
  const way = (file: string, name: string) => {
    const found = WAYS.find((w) => w.binding === `${name}@${new URL(file, SOURCE).href}`)
    return found && [found.text, found.entry]
  }
  assert.deepEqual(way('gpu/core/computeStages.ts', 'autoKernel'), [1, 2])
  assert.deepEqual(way('gpu/core/computeStages.ts', 'startedComputeStage'), [2, 3])
  assert.deepEqual(way('gpu/core/computeStages.ts', 'startedComputeProgram'), [4, 5])
  assert.deepEqual(way('gpu/core/shaderModule.ts', 'createCheckedShaderModule'), [1, undefined])
  assert.deepEqual(way('diagnostic/see/screenPass.ts', 'screenPassPipeline'), [2, 3])
  assert.deepEqual(way('gpu/sort/sortKit.ts', 'createPoolSortKit'), [2, undefined])
  assert.deepEqual(way('lighting/surfaceAtlas/kernel.ts', 'createKernel'), [2, 3])
  assert.deepEqual(way('lighting/shadows/pagedShadow/passKit.ts', 'pagedShadowComputePipe'), [2, 3])
  assert.deepEqual(way('modules/bounce/cache/cacheKernels.ts', 'startedTracedKernel'), [3, 4])
  // A fullscreen pass handed a text is a way; handed a module compiled elsewhere, it is none.
  assert.deepEqual(way('lighting/deferred/fullscreen.ts', 'preparedFullscreenCode'), [2, 4])
  assert.equal(way('lighting/deferred/fullscreen.ts', 'preparedFullscreen'), undefined)
  // A helper handed the program that builds its text, and a pass's own wrapper.
  assert.deepEqual(way('lighting/rays/sceneTrace/sceneMaskStage.ts', 'sceneMaskStageOf'), [2, 3])
  assert.deepEqual(way('modules/hair/voxelPass.ts', 'kernel'), [1, 0])
  // A maker of a way, read at the calls of what it makes (`stage(…)` in `sampledLights.ts`).
  assert.deepEqual(way('modules/sampledLights/stageMaker.ts', 'stageMakerOf'), [1, 2])
  // Its calls are found where it is used: a form the reader misses fails here, never in silence.
  const maker = WAYS.filter((w) => w.binding.startsWith('stageMakerOf@'))
  for (const file of ['sampledLights', 'kitStages']) {
    const href = new URL(`modules/sampledLights/${file}.ts`, SOURCE).href
    assert.ok(reader.callsOf(href, maker).length > 0, file)
  }
})

test('a function handed the text it compiles is a way, its calls read by binding, value and entry', () => {
  const files = new Map([
    [
      'file:///s/kit.ts',
      'export const kernel = (label: string, code: string, entry: string) =>\n  device.createShaderModule({ label, code })',
    ],
    [
      'file:///s/maker.ts',
      "import { kernel } from './kit.ts'\nexport type Maker = (code: string, entry: string) => void\nexport const makerOf = (device: D): Maker => (code, entry) => kernel('m', code, entry)",
    ],
    ['file:///s/aWgsl.ts', "export const A_WGSL = `fn main(){}`\nexport const ENTRY = 'main'"],
    ['file:///s/again.ts', "export { A_WGSL as AGAIN_WGSL } from './aWgsl.ts'"],
    [
      'file:///s/pass.ts',
      `import { kernel as k } from './kit.ts'
import { A_WGSL, ENTRY } from './aWgsl.ts'
import { AGAIN_WGSL } from './again.ts'
import { makerOf, type Maker } from './maker.ts'
const B_WGSL = \`fn main(){}\`
const code = AGAIN_WGSL
// k('a comment', GONE, 'x')
export const a = k('a', A_WGSL, ENTRY)
export const b = k('b', code, ['main', ENTRY])
export const c = k(\`c \${B_WGSL}\`, B_WGSL, 'main')
const make = makerOf(device)
export const e = make(A_WGSL, ENTRY)
export const f = (made: Maker) => made(B_WGSL, 'main')
export const d = k('d', [`,
    ],
    ['file:///s/list.fixture.ts', "import { A_WGSL } from './aWgsl.ts'"],
  ])
  const own = shaderReader((href) => files.get(href) ?? '')
  const ways = own.waysOf([...files.keys()])
  assert.deepEqual(
    ways.map((w) => [w.binding, w.text, w.entry]),
    [
      ['.createShaderModule', 0, undefined],
      ['kernel@file:///s/kit.ts', 1, 2],
      ['makerOf@file:///s/maker.ts', 0, 1],
    ],
  )
  const pass = 'file:///s/pass.ts'
  const calls = own.callsOf(pass, ways)
  // A maker's calls are those of what it makes: by the name it is assigned, or by its type.
  assert.deepEqual(calls.map(textOf), ['A_WGSL', 'code', 'B_WGSL', undefined, 'A_WGSL', 'B_WGSL'])
  const listed = own.listedOf('file:///s/list.fixture.ts')
  // A re-export is the text it re-exports; a name the pass declares is its own text.
  assert.ok(listed.has(own.bindingOf(pass, 'AGAIN_WGSL')))
  assert.ok(!listed.has(own.bindingOf(pass, 'B_WGSL')))
  assert.deepEqual(own.handedOf(pass, 'code', listed, ways), {
    listed: ['A_WGSL@file:///s/aWgsl.ts'],
    unlisted: '',
  })
  assert.equal(own.handedOf(pass, 'B_WGSL', listed, ways).unlisted, 'B_WGSL')
  assert.deepEqual(own.entriesOf(pass, calls[0]), [{ name: 'main', constant: 'ENTRY' }])
  assert.deepEqual(own.entriesOf(pass, calls[1]), [
    { name: 'main' },
    { name: 'main', constant: 'ENTRY' },
  ])
  assert.deepEqual(own.entriesOf(pass, calls[4]), [{ name: 'main', constant: 'ENTRY' }])
})

test('a handed text is listed by its name, read through no further than a listed one, else said once', () => {
  const files = new Map([
    ['file:///s/kit.ts', 'export const kernel = (code: string, entry: string) => 0'],
    [
      'file:///s/aWgsl.ts',
      'export const A_WGSL = `fn a(){}`\nexport const aWgsl = (wide: boolean) => `fn a(){}`',
    ],
    [
      'file:///s/program.ts',
      `import { kernel } from './kit.ts'
import { wgslProgram } from './assemble.ts'
import { A_WGSL, aWgsl as wide } from './aWgsl.ts'
export const LISTED_WGSL = \`fn main(){}
\${A_WGSL}\`
export const OWN_WGSL = wgslProgram(\`fn main(){}\`, [A_WGSL])
const held = OWN_WGSL
const built = wide(true)
kernel(LISTED_WGSL, 'main')
kernel(OWN_WGSL, 'main')
kernel(held, 'main')
kernel(built, 'a')
kernel(wide(false), 'a')
kernel(/* a choice */ held ? A_WGSL : wide(true), 'a')
kernel(\`\${A_WGSL}
fn more(){}\`, 'a')
kernel(wgslProgram(A_WGSL, [B_WGSL]), 'a')`,
    ],
    [
      'file:///s/list.fixture.ts',
      "import { A_WGSL, aWgsl } from './aWgsl.ts'\nimport { LISTED_WGSL } from './program.ts'",
    ],
  ])
  const own = shaderReader((href) => files.get(href) ?? '')
  // The kit compiles nothing: it is made a way here, as its calls would make it.
  const ways = [{ binding: 'kernel@file:///s/kit.ts', text: 0, parameter: 'code', entry: 1 }]
  const program = 'file:///s/program.ts'
  const listed = own.listedOf('file:///s/list.fixture.ts')
  const calls = own.callsOf(program, ways)
  assert.deepEqual(calls.map(textOf), [
    'LISTED_WGSL',
    'OWN_WGSL',
    'held',
    'built',
    'wide(false)',
    'held ? A_WGSL : wide(true)',
    '`${A_WGSL}\nfn more(){}`',
    'wgslProgram(A_WGSL, [B_WGSL])',
  ])
  const handed = calls.map((call) => own.handedOf(program, textOf(call) ?? '', listed, ways))
  assert.deepEqual(
    handed.map((text) => text.unlisted),
    // Listed; its own text, by its name, not by what it holds, twice (once through a name of
    // it); a listed generator's text through a name, an alias, and in a choice; a template of
    // its own; a constant the list lacks.
    ['', 'OWN_WGSL', 'OWN_WGSL', '', '', '', 'A_WGSL', 'wgslProgram,A_WGSL,B_WGSL'],
  )
  // A listed text's modules are its own and those of the listed texts its value names, a
  // template's lines all read.
  assert.deepEqual(handed[0].listed, [`LISTED_WGSL@${program}`, 'A_WGSL@file:///s/aWgsl.ts'])
})
