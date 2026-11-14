// The screen probes' classified integration, whose workgroup fills its tile of the probes before a barrier (`spIntegrateTile`,
// `probeTileWgsl.ts`), compiles and makes a pipeline of every entry on the machine's device: the view's integration, the overflow tiles'
// and the one whose probes keep an extra occlusion. The Node gate only parses the text; the GPU's own WGSL compiler holds the barrier to
// uniform control flow. The proof can fail: a copy whose barrier only the first column of threads meets, and one whose tile index mixes an
// i32 with a u32, must each be refused. (#1598)
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/integrate-tile-compile.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { screenProbeSettings } from '../../../packages/sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { CLASSIFIED_POINTS } from '../../../packages/sdk-browser/src/lighting/bounce/screen/integratePassWgsl.ts'
import {
  kernelShapeOf,
  screenProbeSources,
} from '../../../packages/sdk-browser/src/lighting/bounce/screen/kernels.ts'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import type { ProgramText } from './integrateTileCompilePage.ts'

const shape = kernelShapeOf(screenProbeSettings({ screenProbes: 'ultra' }))
/** The integration's texts of the kernel shape `of`: the view's and, where it has one, the overflow tiles'. */
const integrationsOf = (of: typeof shape) => {
  const sources = screenProbeSources(of, undefined, undefined, undefined, undefined, false)
  return { view: sources.integrate!.code, overflow: sources.integrateOverflow?.code }
}
const ultra = integrationsOf({ ...shape, overflow: true })
const extraAo = integrationsOf({ ...shape, extraAo: true })

/** The view's integration with `from` replaced by `to`: the edit must land. */
function edited(from: string, to: string) {
  assert.ok(ultra.view.includes(from), `${from} is no longer in the integration`)
  return ultra.view.replace(from, to)
}

const SOURCES = {
  view: ultra.view,
  overflow: ultra.overflow!,
  'extra occlusion': extraAo.view,
  'barrier out of uniform control flow': edited(
    ' workgroupBarrier();\n',
    ' if(local.x==0u){workgroupBarrier();}\n',
  ),
  'type error': edited('*9u+k];', '*9i+k];'),
}
const texts: ProgramText[] = Object.entries(SOURCES).map(([name, code]) => ({
  name,
  code,
  entries: CLASSIFIED_POINTS,
}))

// One device for every text: both tests read the same run.
const run = (async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'integrateTileCompilePage.ts'),
    'integrateTileCompile',
  )) as typeof import('./integrateTileCompilePage.ts')
  return runOnDawn(page.compilePrograms, texts)
})()
const verdictOf = async (name: string) =>
  (await run).verdicts.find((verdict) => verdict.name === name)!

test('the classified integration with its tile of the probes compiles and makes every entry’s pipeline on the GPU', async () => {
  for (const name of ['view', 'overflow', 'extra occlusion']) {
    const verdict = await verdictOf(name)
    assert.deepEqual(verdict.errors, [], name)
  }
  const { adapter, uncaptured } = await run
  assert.deepEqual(uncaptured, [])
  console.log(JSON.stringify({ adapter, programs: 3, entries: CLASSIFIED_POINTS.length }))
})

test('a barrier out of uniform control flow, or a type error in the tile’s index, is refused', async () => {
  for (const name of ['barrier out of uniform control flow', 'type error']) {
    const { errors } = await verdictOf(name)
    assert.ok(errors.length > 0, `${name}: not refused`)
  }
})
