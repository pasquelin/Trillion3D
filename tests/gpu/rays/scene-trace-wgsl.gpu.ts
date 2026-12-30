// The scene trace's WGSL, its deformation among it, compiles and validates on the machine's device (#1867): every variant of the
// library (`sceneTraceWgsl`: plain, with its `reach`, with its short walk, with both), each in the program the scene trace proof
// casts with (`traceKernel`), its pipeline built over the layout that proof binds (`sceneTraceWgslPage.ts`). The deformed walk's
// functions are in every variant — a pose's node reach (`stNodeReach`), a vertex's words (`stVertexWords`), the waves' displacement
// (`waveOffsetOf`, in `stPoseWaves`) and a waved point (`stWavedPoint`) — and the Node gate only parses the text: here the GPU's own
// compiler reads it. The proof can fail: a copy with a type error in each of those functions, and one with a syntax error, must
// each be refused.
//
//   node bench/dawn/proofs.ts tests/gpu/rays/scene-trace-wgsl.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { expectGpuErrors } from '../../kit/gpuErrors.ts'
import { traceKernel } from './sceneTraceRays.ts'

const SHIPPED = {
  plain: traceKernel(),
  reach: traceKernel(true),
  short: traceKernel(false, true),
  'reach and short': traceKernel(true, true),
}

/** The plain program with `from` replaced by `to`: the edit must land. */
function edited(from: string, to: string) {
  assert.ok(SHIPPED.plain.includes(from), `${from} is no longer in the program`)
  return SHIPPED.plain.replace(from, to)
}

const MUTANTS = {
  'stNodeReach type error': edited(
    'if(d.pose==NO_INDEX){return 0.0;}',
    'if(d.pose==NO_INDEX){return 0u;}',
  ),
  'stVertexWords syntax error': edited('select(0u,2u,targets>0u);', 'select(0u,2u,targets>0u)'),
  'waveOffsetOf type error': edited(
    'var d=vec3f(0.0);\n for(var i=0u;i<count;i++){',
    'var d=vec3u(0u);\n for(var i=0u;i<count;i++){',
  ),
  'stWavedPoint type error': edited(
    'world+stPoseWaves(at,count,world)',
    'world+stPoseWaves(at,count,1u)',
  ),
}

const texts = Object.entries({ ...SHIPPED, ...MUTANTS }).map(([name, code]) => ({ name, code }))

// One device for every text: both tests read the same run.
const run = (async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'sceneTraceWgslPage.ts'),
    'sceneTraceWgsl',
  )) as typeof import('./sceneTraceWgslPage.ts')
  return runOnDawn(page.compileTraces, texts)
})()

test('every variant of the scene trace, its deformed walk among it, compiles and builds its pipeline on the GPU', async () => {
  const { verdicts, uncaptured, adapter } = await run
  // The one run raised them all in this test: each broken copy's module refused, by the device's naming of that module, and no other.
  expectGpuErrors(
    ...Object.keys(MUTANTS).map((name) => new RegExp(`ShaderModule(Descriptor)? "+${name}"+`)),
  )
  const shipped = verdicts.filter(({ name }) => name in SHIPPED)
  assert.equal(shipped.length, Object.keys(SHIPPED).length)
  assert.deepEqual(
    shipped.filter(({ errors }) => errors.length),
    [],
  )
  assert.deepEqual(uncaptured, [])
  for (const name of ['stNodeReach', 'stVertexWords', 'stPoseWaves', 'stWavedPoint'])
    for (const code of Object.values(SHIPPED))
      assert.ok(code.includes(`fn ${name}(`), `${name} is compiled`)
  console.log(JSON.stringify({ adapter, variants: shipped.length }))
})

test('a type or syntax error in the deformed walk is refused', async () => {
  const { verdicts } = await run
  for (const name of Object.keys(MUTANTS)) {
    const verdict = verdicts.find((v) => v.name === name)
    assert.ok(
      verdict?.errors.some((error) => error.startsWith('module:')),
      `${name}: not refused`,
    )
  }
})
