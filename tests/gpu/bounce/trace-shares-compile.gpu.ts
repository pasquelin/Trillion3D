// The view probes' kernels that trace a share of the probes (`viewProbeAmortizedTracing`) or fewer rays guided by the light
// (`viewProbeGuidedRays`), and the history update that reads its validity by one tap (`temporalHistoryValidityBilinear`), compile and make
// a pipeline of every entry on the machine's device: each is a program only a page that turns its setting on compiles, so no other proof
// meets it. The proof can fail: a copy whose guided sums cross a barrier in one column of threads alone must be refused. (#1663)
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/trace-shares-compile.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { viewProbeSettings } from '../../../packages/sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import {
  kernelShapeOf,
  viewProbeSources,
} from '../../../packages/sdk-browser/src/modules/bounce/kit.fixture.ts'
import { taaResolveShader } from '../../../packages/sdk-browser/src/post/taa/resolveWgsl.ts'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { expectGpuErrors } from '../../kit/gpuErrors.ts'
import type { ProgramText } from './integrateTileCompilePage.ts'

const LEVELS = ['high', 'ultra', 'cinematic'] as const
const EXTRA = { viewProbeExtraAmbientOcclusion: true }
const SETTINGS = {
  amortized: { viewProbeAmortizedTracing: true },
  guided: { viewProbeGuidedRays: true },
  both: { viewProbeAmortizedTracing: true, viewProbeGuidedRays: true },
  'both, extra occlusion': {
    viewProbeAmortizedTracing: true,
    viewProbeGuidedRays: true,
    ...EXTRA,
  },
}

const sourcesOf = (viewProbes: (typeof LEVELS)[number], options = {}) =>
  viewProbeSources(
    kernelShapeOf(viewProbeSettings({ viewProbes, ...options })),
    undefined,
    undefined,
    undefined,
    undefined,
    false,
  )

/** The kernels each setting changes, by level: every text its own. */
const probes: ProgramText[] = LEVELS.flatMap((level) => {
  const plain = new Set(
    [{}, EXTRA].flatMap((o) => Object.values(sourcesOf(level, o)).map(({ code }) => code)),
  )
  return Object.entries(SETTINGS).flatMap(([setting, options]) =>
    Object.entries(sourcesOf(level, options))
      .filter(([, { code }]) => !plain.has(code))
      .map(([name, { code, points }]) => ({
        name: `${level} ${setting} ${name}`,
        code,
        entries: points,
      })),
  )
})

const compiled = async (texts: ProgramText[]) => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'integrateTileCompilePage.ts'),
    'integrateTileCompile',
  )) as typeof import('./integrateTileCompilePage.ts')
  return runOnDawn(page.compilePrograms, texts)
}

test('every kernel the probes’ shares change, and the update of one validity tap, make their pipelines on the GPU', async () => {
  const oneTap = {
    name: 'one tap',
    code: taaResolveShader(false, undefined, { oneTap: true }),
    entries: ['resolve'],
  }
  const { adapter, verdicts, uncaptured } = await compiled([...probes, oneTap])
  // Four kernels of the amortized trace, five of the guided rays, seven of both, with the extra occlusion or not, a level.
  assert.equal(verdicts.length, LEVELS.length * (4 + 5 + 7 + 7) + 1)
  for (const { name, errors } of verdicts) assert.deepEqual(errors, [], name)
  assert.deepEqual(uncaptured, [])
  console.log(JSON.stringify({ adapter, programs: verdicts.length }))
})

test('a guided draw whose barrier only some threads meet is refused', async () => {
  const guided = probes.find(({ name }) => name === 'high guided rays')!
  const from = ' for(var stride=1u;stride<SP_RAYS;stride*=2u){\n  workgroupBarrier();'
  assert.ok(guided.code.includes(from), 'the barrier of the guided sums')
  const code = guided.code.replace(
    from,
    from.replace('workgroupBarrier();', 'if(lane==0u){workgroupBarrier();}'),
  )
  expectGpuErrors(/ShaderModule(Descriptor)? "+high guided rays"+/)
  const { verdicts } = await compiled([{ ...guided, code }])
  assert.ok(verdicts[0].errors.length > 0, 'refused')
})
