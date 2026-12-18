// The trace layers of the depth's pyramid (`passes.ts`): built by the image's last build of the
// visibility passes, or left to a seal of the depth after the surfaces are written
// (`PassSlotCode.sealsPyramid`) — none of those builds makes them then, and their planes are set
// all the same —; built after the seal's point where the seal built none, over the depth as the
// seal builds them, over level 0 while its kernel compiles; nothing where none is owed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { VisibilityRasterStages } from '../../frame/render/encodeVisSetup.ts'
import { OCCLUSION_TWO_PASS } from '../../geometry/dag/shader/occlusionWgsl.ts'
import { encodeOwedTraceLayers, encodeWebgpuVisibilityPasses } from './passes.ts'

/** A runtime whose pyramid names each build by the layers it makes, a cut in `twoPass` passes
 *  whose post pass draws (`post`), reflections on (`traced`). */
function runtime(o: { twoPass: boolean; post: boolean; traced: boolean; compiled?: boolean }) {
  const builds: string[] = []
  const pass = { dispatchWorkgroups: () => {}, end: () => {} }
  const encoder = { beginComputePass: () => pass } as unknown as GPUCommandEncoder
  const view = {}
  const planes: boolean[] = []
  const rt = {
    context: trackSettings({}),
    run: {
      selectionUniforms: { occlusion: o.twoPass ? OCCLUSION_TWO_PASS : 0 },
      gpuSelection: { encodePost: () => o.post },
      gate: { cam: {} },
      hizTraceOwed: false,
    },
    views: { active: view, main: view },
    gpu: { reflection: o.traced ? {} : undefined, depthView: {} },
    vis: {
      gpuHiz: {
        planes: (wanted: boolean) => planes.push(wanted),
        pyramidView: () => undefined,
        encodeFromWork: (_: unknown, __: unknown, full: boolean) =>
          builds.push(full ? 'work full' : 'work'),
        encodeFromDepth: (_: unknown, __: unknown, full: boolean) => {
          if (o.compiled === false) return false
          builds.push(full ? 'depth full' : 'depth')
          return true
        },
        encodeFull: () => builds.push('level 0 full'),
      },
    },
  } as unknown as WebgpuPagesRuntime
  const raster = {
    occluders: () => {},
    rest: () => {},
    close: () => {},
    depthSource: () => ({}),
  } as unknown as VisibilityRasterStages
  return { rt, raster, encoder, builds, planes }
}

test('the last build of the visibility passes makes the trace layers, unless a seal after makes them', () => {
  for (const twoPass of [false, true])
    for (const post of [false, true]) {
      const what = `two passes ${twoPass}, post ${post}`
      const alone = runtime({ twoPass, post, traced: true })
      encodeWebgpuVisibilityPasses(alone.rt, alone.encoder, alone.raster)
      assert.equal(alone.builds.at(-1), 'work full', what)
      assert.equal(alone.rt.run.hizTraceOwed, false)
      assert.ok(alone.planes.length > 0 && alone.planes.every((p) => !p), `${what}: the planes`)
      const sealed = runtime({ twoPass, post, traced: true })
      encodeWebgpuVisibilityPasses(sealed.rt, sealed.encoder, sealed.raster, true)
      // The culling layer alone, each build the image needs for its culling: none for the traces.
      assert.ok(
        sealed.builds.every((b) => b === 'work'),
        what,
      )
      assert.equal(sealed.builds.length, post ? 2 : 1, what)
      assert.equal(sealed.rt.run.hizTraceOwed, true, what)
      assert.deepEqual(sealed.planes, [false], `${what}: the planes set for the seal`)
    }
  // No trace layers asked: nothing owed, whatever the seal.
  const none = runtime({ twoPass: true, post: true, traced: false })
  encodeWebgpuVisibilityPasses(none.rt, none.encoder, none.raster, true)
  assert.deepEqual(none.builds, ['work', 'work'])
  assert.equal(none.rt.run.hizTraceOwed, false)
})

test('the trace layers a seal owed and did not build are built after its point, over the depth as it builds them', () => {
  const owed = runtime({ twoPass: false, post: false, traced: true })
  encodeWebgpuVisibilityPasses(owed.rt, owed.encoder, owed.raster, true)
  owed.builds.length = 0
  encodeOwedTraceLayers(owed.rt, owed.encoder)
  assert.deepEqual(owed.builds, ['depth full'])
  assert.equal(owed.rt.run.hizTraceOwed, false)
  // Built once: nothing more at a second call, nor where the seal built them.
  encodeOwedTraceLayers(owed.rt, owed.encoder)
  assert.deepEqual(owed.builds, ['depth full'])
  // The build over the depth still compiling: over level 0, the same layers.
  const compiling = runtime({ twoPass: false, post: false, traced: true, compiled: false })
  encodeWebgpuVisibilityPasses(compiling.rt, compiling.encoder, compiling.raster, true)
  compiling.builds.length = 0
  encodeOwedTraceLayers(compiling.rt, compiling.encoder)
  assert.deepEqual(compiling.builds, ['level 0 full'])
})
