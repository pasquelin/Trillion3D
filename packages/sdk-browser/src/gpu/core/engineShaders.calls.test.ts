// Every way the engine compiles a WGSL text hands a text the shader sweep reads
// (`engineShaders.test.ts`), and names entry points that text declares. The contact shadows'
// wavefront kernel reached the device through `autoKernel` on no list, and the device refused it
// twice before any test read it: the ways are read from the sources (`shaderCalls.fixture.ts`),
// each helper a text is handed to as much as the device's own call.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { ENGINE_SHADERS } from './engineShaders.fixture.ts'
import { codeOf, shaderReader, textOf, type Call, type Read } from './shaderCalls.fixture.ts'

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
const pathOf = (href: string) => href.slice(SOURCE.href.length)
const namesIn = (value: string) => codeOf(value).match(/\b[A-Za-z_]\w*\b/g) ?? []

/** The call sites whose texts the reader cannot follow: a text carried in an object (the resolve's,
 *  the deferred program's) or chosen among generators (the strands' raster): the texts those
 *  callers pass are on the list under their own names. The virtual shadow map passes compile what
 *  their generators build for the session's layout: each generator's text is on the list for one
 *  layout, and every generator they import must be. The page's compiler compiles the WGSL its
 *  module hands it, the native compiler's, which naga validates in the compiler's own tests
 *  (`asset-compiler-rust`). A graph's preview compiles the program `previewProgram` builds for its
 *  node (`engineShaders.preview.fixture.ts`). A function that compiles a text it is handed as a
 *  parameter needs no place here: it is a way, read at its calls. */
const HANDED_IN = new Set([
  'gpu/core/shaderModule.ts',
  'compiler/wasi/gpuHost.ts',
  'post/materials/postMaterials.ts',
  'post/materials/postMaterialParts.ts',
  'decals/decalGpu.ts',
  'post/materials/postCopy.ts',
  'materials/graph/preview/previewRun.ts',
  'diagnostic/see/screenPass.ts',
  'lighting/bounce/reservoirGather/kernels.ts',
  'gpu/sort/sortKit.ts',
  'gpu/core/computeStages.ts',
  'hair/rasterPass.ts',
  'modules/sky/clouds/generation.ts',
  'modules/sky/clouds/viewPrograms.ts',
  'modules/sky/skyLight/pipelines.ts',
  'lighting/deferred/program.ts',
  'lighting/rectLightAtlas/gpu.ts',
  'lighting/deferred/compositions.ts',
  'lighting/surfaceCache/copy.ts',
  'lighting/surfaceCache/kernel.ts',
  'lighting/surfaceCache/lighting/kernels.ts',
  'lighting/translucency/volumePrograms.ts',
  'post/taa/analysisPipelines.ts',
  'post/taa/historyResolve.ts',
  'lighting/bounce/cache/cacheKernels.ts',
  'lighting/bounce/screen/kernels.ts',
  'lighting/bounce/irradianceField/maps.ts',
  'lighting/ao/pipelines.ts',
  'lighting/ao/horizon/pipelines.ts',
  'lighting/atmosphere/opaqueHaze.ts',
  'lighting/atmosphere/resources.ts',
  'lighting/distanceField/globalPipelines.ts',
  'lighting/shadows/vsm/invalidation/castStale.ts',
  'lighting/shadows/vsm/markingPass.ts',
  'lighting/shadows/vsm/passKit.ts',
  'lighting/shadows/vsm/pageManagementPass.ts',
  'lighting/shadows/vsm/projection/projectionPipelines.ts',
  'lighting/shadows/vsm/render/renderPipes.ts',
  'lighting/shadows/vsm/tessellation/shadowPrograms.ts',
  'particles/gpu/particleStep.ts',
])

/** The values of the text `call` hands in `file`; none where the text is a parameter of one of
 *  the file's own ways, which is read at that way's calls. */
function handedValues(file: string, call: Call, handed: string) {
  const values = reader.valuesOf(file, handed)
  const head = handed.match(/^(\w+)\s*(?:\(|$)/)?.[1]
  const own = WAYS.filter((way) => way.binding.endsWith(`@${file}`))
  if (values[0] === handed && own.some((way) => way.parameter === head)) return []
  return values
}

test('the list holds the text of every call that compiles a module', () => {
  // A pass added without its text on the list would escape the sweep without a word.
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
      for (const value of handedValues(file, call, handed)) {
        // The blend module's text is built by its own helper (`blendModuleCode`) from listed texts.
        if (path === 'blend/pipelines.ts' && /^blendModuleCode\(/.test(value)) {
          assert.match(text, /return blendShader\(/)
          continue
        }
        // A name is the text its binding gives, never another text of the same name.
        const names = namesIn(value)
        const known = names.filter((name) => LISTED.has(reader.bindingOf(file, name)))
        const constants = names.filter((name) => /^[A-Z][A-Z0-9_]*$/.test(name))
        if (!known.length || constants.some((name) => !known.includes(name)))
          unlisted.push(`${path}: ${names}`)
      }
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
      const bindings = handedValues(file, call, handed)
        .flatMap(namesIn)
        .map((name) => reader.bindingOf(file, name))
        .filter((binding) => LISTED.has(binding))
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
  assert.deepEqual(way('gpu/core/computeStages.ts', 'askedComputeStage'), [2, 3])
  assert.deepEqual(way('gpu/core/computeStages.ts', 'askedComputeProgram'), [4, 5])
  assert.deepEqual(way('gpu/core/shaderModule.ts', 'createCheckedShaderModule'), [1, undefined])
  assert.deepEqual(way('diagnostic/see/screenPass.ts', 'screenPassPipeline'), [2, 3])
  assert.deepEqual(way('gpu/sort/sortKit.ts', 'createPoolSortKit'), [2, undefined])
  assert.deepEqual(way('lighting/surfaceCache/kernel.ts', 'createKernel'), [2, 3])
  assert.deepEqual(way('lighting/shadows/vsm/passKit.ts', 'vsmComputePipe'), [2, 3])
  assert.deepEqual(way('lighting/bounce/cache/cacheKernels.ts', 'startedTracedKernel'), [3, 4])
  // A helper handed the program that builds its text, and a pass's own wrapper.
  assert.deepEqual(way('lighting/shadows/rayTraced/rayTracedKit.ts', 'sceneMaskStageOf'), [2, 3])
  assert.deepEqual(way('hair/voxelPass.ts', 'kernel'), [1, 0])
})

test('a function handed the text it compiles is a way, its calls read by binding, value and entry', () => {
  const files = new Map([
    [
      'file:///s/kit.ts',
      'export const kernel = (label: string, code: string, entry: string) =>\n  device.createShaderModule({ label, code })',
    ],
    ['file:///s/aWgsl.ts', "export const A_WGSL = `fn main(){}`\nexport const ENTRY = 'main'"],
    ['file:///s/again.ts', "export { A_WGSL as AGAIN_WGSL } from './aWgsl.ts'"],
    [
      'file:///s/pass.ts',
      `import { kernel as k } from './kit.ts'
import { A_WGSL, ENTRY } from './aWgsl.ts'
import { AGAIN_WGSL } from './again.ts'
const B_WGSL = \`fn main(){}\`
const code = AGAIN_WGSL
// k('a comment', GONE, 'x')
export const a = k('a', A_WGSL, ENTRY)
export const b = k('b', code, ['main', ENTRY])
export const c = k(\`c \${B_WGSL}\`, B_WGSL, 'main')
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
    ],
  )
  const pass = 'file:///s/pass.ts'
  const calls = own.callsOf(pass, ways)
  assert.deepEqual(calls.map(textOf), ['A_WGSL', 'code', 'B_WGSL', undefined])
  assert.deepEqual(own.valuesOf(pass, 'code'), ['AGAIN_WGSL'])
  const listed = own.listedOf('file:///s/list.fixture.ts')
  // A re-export is the text it re-exports; a name the pass declares is its own text.
  assert.ok(listed.has(own.bindingOf(pass, 'AGAIN_WGSL')))
  assert.ok(!listed.has(own.bindingOf(pass, 'B_WGSL')))
  assert.deepEqual(own.entriesOf(pass, calls[0]), [{ name: 'main', constant: 'ENTRY' }])
  assert.deepEqual(own.entriesOf(pass, calls[1]), [
    { name: 'main' },
    { name: 'main', constant: 'ENTRY' },
  ])
})
