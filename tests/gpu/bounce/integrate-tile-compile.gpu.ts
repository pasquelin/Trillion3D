// The view probes' classified integration, whose workgroup fills its tile of the probes before a barrier (`spIntegrateTile`,
// `probeTileWgsl.ts`), compiles and makes a pipeline of every entry on the machine's device: the view's integration, the overflow tiles'
// and the one whose probes keep an extra occlusion. The Node gate only parses the text; the GPU's own WGSL compiler holds the barrier to
// uniform control flow. The proof can fail: a copy whose barrier only the first column of threads meets, and one whose tile index mixes an
// i32 with a u32, must each be refused — compiled on a device of their own, in the test that provokes them. Every device `installProofGpu`
// grants files the errors it raises against the running test (`fileDeviceErrors`): the broken copies' test declares the ones it provokes
// (`expectGpuErrors`). (#1598)
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/integrate-tile-compile.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { viewProbeSettings } from '../../../packages/sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import {
  CLASSIFIED_POINTS,
  kernelShapeOf,
  viewProbeSources,
} from '../../../packages/sdk-browser/src/modules/bounce/kit.fixture.ts'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { expectGpuErrors } from '../../kit/gpuErrors.ts'
import type { ProgramText } from './integrateTileCompilePage.ts'

const shape = kernelShapeOf(viewProbeSettings({ viewProbes: 'ultra' }))
/** The integration's texts of the kernel shape `of`: the view's and, where it has one, the overflow tiles'. */
const integrationsOf = (of: typeof shape) => {
  const sources = viewProbeSources(of, undefined, undefined, undefined, undefined, false)
  return { view: sources.integrate!.code, overflow: sources.integrateOverflow?.code }
}
const ultra = integrationsOf({ ...shape, overflow: true })
const extraAo = integrationsOf({ ...shape, extraAo: true })

/** The view's integration with `from` replaced by `to`: the edit must land. */
function edited(from: string, to: string) {
  assert.ok(ultra.view.includes(from), `${from} is no longer in the integration`)
  return ultra.view.replace(from, to)
}

/** The shipped texts, by name: each compiles and makes every entry's pipeline. */
const SHIPPED = {
  view: ultra.view,
  overflow: ultra.overflow!,
  'extra occlusion': extraAo.view,
}
/** The broken copies, by name: each refused by the device, on purpose. */
const BROKEN = {
  'barrier out of uniform control flow': edited(
    ' workgroupBarrier();\n',
    ' if(local.x==0u){workgroupBarrier();}\n',
  ),
  'type error': edited('*9u+k];', '*9i+k];'),
}

/** `sources` compiled on a device of their own (`compilePrograms`), within the test that awaits them. */
async function compiled(sources: Record<string, string>) {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'integrateTileCompilePage.ts'),
    'integrateTileCompile',
  )) as typeof import('./integrateTileCompilePage.ts')
  const texts: ProgramText[] = Object.entries(sources).map(([name, code]) => ({
    name,
    code,
    entries: CLASSIFIED_POINTS,
  }))
  return runOnDawn(page.compilePrograms, texts)
}

test('the classified integration with its tile of the probes compiles and makes every entry’s pipeline on the GPU', async () => {
  const { adapter, verdicts, uncaptured } = await compiled(SHIPPED)
  assert.equal(verdicts.length, Object.keys(SHIPPED).length)
  for (const { name, errors } of verdicts) assert.deepEqual(errors, [], name)
  assert.deepEqual(uncaptured, [])
  console.log(
    JSON.stringify({ adapter, programs: verdicts.length, entries: CLASSIFIED_POINTS.length }),
  )
})

test('a barrier out of uniform control flow, or a type error in the tile’s index, is refused', async () => {
  const { verdicts, uncaptured } = await compiled(BROKEN)
  // Provoked here, once the run is done: each copy's module refused, by the device's naming of that
  // module (`[ShaderModuleDescriptor "…"]`, `[Invalid ShaderModule "…"]`).
  expectGpuErrors(
    ...Object.keys(BROKEN).map((name) => new RegExp(`ShaderModule(Descriptor)? "+${name}"+`)),
  )
  assert.deepEqual(uncaptured, [])
  for (const source of Object.keys(BROKEN)) {
    const of = verdicts.filter(({ name }) => name === source)
    assert.equal(of.length, 1, source)
    assert.ok(
      of[0].errors.some((error) => error.startsWith('module:')),
      `${source}: not refused`,
    )
  }
})
