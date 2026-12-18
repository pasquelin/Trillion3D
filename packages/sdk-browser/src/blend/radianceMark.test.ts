// The translucent surfaces' mark of the probe cache (`radianceMark.ts`): the stage's text, and when the pass is encoded.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TranslucentMarkSettings } from '../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { checkStageLimits } from '../../../../tests/kit/fakeDevice/limitRules.ts'
import { blendLayoutEntries } from '../gpu/bind/blendBindEntries.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { holdVolumeMarks, radianceMarker, releaseRadianceMark } from './radianceMark.ts'
import { destroyAllRetired } from '../gpu/core/frameRetire.ts'
import { BLEND_BINDINGS } from '../gpu/bind/bindLayout.ts'
import { BLEND_VIEW_SIZE } from './viewLayout.ts'
import {
  radianceMarkBlendLayout,
  radianceMarkLayout,
  readByRadianceMark,
} from './radianceMarkStage.ts'
import {
  blendRadianceMarkShader,
  RADIANCE_MARK_DEPTH_BINDING,
  RADIANCE_MARK_GROUP,
  VOLUME_MARK_FRAME_BINDING,
  VOLUME_MARK_TEXTURE_BINDING,
} from './radianceMarkWgsl.ts'
import { layoutEntriesOf } from '../../../../tests/kit/fakeDevice/fakeRecords.ts'

installGpuGlobals()

const SETTINGS: TranslucentMarkSettings = { downsample: 4, hizMip: 2, hizTest: true, invFade: 0.25 }

test('the stage is a fragment with no output, hidden fragments discarded before the base map is sampled, and the mark group after the blend group', () => {
  const code = blendRadianceMarkShader()
  const stage = code.slice(code.indexOf('@fragment fn fsRadianceMark'))
  assert.ok(stage.length > 0)
  assert.doesNotMatch(stage, /->|@location/, 'no output')
  assert.ok(stage.indexOf('translucentMarkHidden(') < stage.indexOf('blendBase('), 'hidden first')
  assert.match(
    code,
    new RegExp(`@group\\(${RADIANCE_MARK_GROUP}\\) @binding\\(2\\) var<storage,read_write> marks`),
  )
  assert.match(
    code,
    new RegExp(
      `@group\\(${RADIANCE_MARK_GROUP}\\) @binding\\(${RADIANCE_MARK_DEPTH_BINDING}\\) var hizDepth`,
    ),
  )
})

/** A runtime with one run, and a device that records the passes it is asked. */
function scene({ runs = 1, depth = true, ready = true } = {}) {
  const passes: { draws: number[]; groups: number[] }[] = []
  const asked: string[] = []
  /** The labels of the buffers and textures destroyed. */
  const destroyed: string[] = []
  const destroy = (label: string) => () => void destroyed.push(label)
  const pipeline = {} as GPURenderPipeline
  const device = {
    queue: { writeBuffer() {} },
    createBuffer: ({ label }: GPUBufferDescriptor) => ({ destroy: destroy(label!) }),
    createTexture: ({ size, label }: GPUTextureDescriptor) => ({
      ...(size as { width: number; height: number }),
      createView: () => ({}),
      destroy: destroy(label!),
    }),
    createBindGroupLayout: () => ({}),
    createBindGroup: () => ({}),
  } as unknown as GPUDevice
  const encoder = {
    beginRenderPass() {
      const pass = { draws: [] as number[], groups: [] as number[] }
      passes.push(pass)
      return {
        setViewport() {},
        setBindGroup: (index: number) => void pass.groups.push(index),
        setPipeline() {},
        drawIndirect: (_: unknown, offset: number) => void pass.draws.push(offset),
        end() {},
      }
    },
  } as unknown as GPUCommandEncoder
  const viewKey = {}
  const rt = {
    gpu: { targetSize: [64, 32], viewKey },
    run: { frame: 5, gpuDrawCalls: 0, depthDrawn: true },
    vis: {
      materialTable: { viewFor() {} },
      gpuHiz: { depth: () => (depth ? { resources: [{}, {}, {}] } : undefined) },
      blendPipelines: {
        radianceMark: {
          ready,
          ask: () => void asked.push('ask'),
          at: () => pipeline,
        },
      },
    },
    blendState: {
      runCount: runs,
      argsBuffer: {},
      slotPipelines: [0],
      planRegion: { args: 0 },
      maxPlanEntries: 4,
      viewGroups: new WeakMap([
        [viewKey, { identity: { slot: 0 }, sharedGroups: [], filteredGroups: [] }],
      ]),
      // One own slot of item 0, a layer of the main view (`slotMayDraw`).
      slotOwns: [0],
      ownSeeds: [0],
      seeds: [0],
      drawsPacked: new Uint32Array(4),
      frameViews: [{ exclude: 1 << 5, require: 0 }],
    },
  } as unknown as WebgpuPagesRuntime
  const draw = () =>
    // The marker returns the draws encoded (`drawRadianceMark`), which its type does not name.
    radianceMarker(rt, device, true)!.mark(
      encoder,
      {} as GPUBuffer,
      {} as GPUBuffer,
      SETTINGS,
    ) as unknown as number
  return { rt, device, passes, asked, draw, destroyed }
}

test('the pass is encoded with runs, a depth pyramid and the stage compiled: a pass of the target the view divided by the downsample, the mark group set', () => {
  const { passes, draw, rt } = scene()
  assert.equal(draw(), 1)
  assert.equal(passes.length, 1)
  assert.deepEqual(
    passes[0].groups,
    [RADIANCE_MARK_GROUP, 0],
    'the mark group, then the blend group the runs bind',
  )
  assert.equal(rt.run.gpuDrawCalls, 1)
})

test('no pass is encoded without runs or a depth pyramid; a stage still compiling is asked and the mark skipped', () => {
  for (const missing of [{ runs: 0 }, { depth: false }]) {
    const { passes, draw } = scene(missing)
    assert.equal(draw(), 0, JSON.stringify(missing))
    assert.equal(passes.length, 0)
  }
  const compiling = scene({ ready: false })
  assert.equal(compiling.draw(), 0)
  assert.equal(compiling.passes.length, 0)
  assert.deepEqual(compiling.asked, ['ask'])
})

test('the pool gets the mark only for an image whose transparents were prepared, the same one while the device stands', () => {
  const { rt, device } = scene()
  assert.equal(radianceMarker(rt, device, false), undefined)
  const marker = radianceMarker(rt, device, true)
  assert.equal(typeof marker?.mark, 'function')
  assert.equal(radianceMarker(rt, device, true), marker, 'allocated once')
})

test('the stage binds what it reads of the blend group alone: its two layouts keep every stage within the limits, the lights and shadows left out', () => {
  const recording = {
    createBindGroupLayout: (descriptor: object) => descriptor,
  } as unknown as GPUDevice
  const blendLayout = radianceMarkBlendLayout(recording)
  const items = layoutEntriesOf(blendLayout)
  const read = new Set(items.map((entry) => entry.binding))
  assert.ok(
    !read.has(BLEND_BINDINGS.directLights) && !read.has(BLEND_BINDINGS.tileLights),
    'no light',
  )
  assert.ok(read.has(BLEND_BINDINGS.material) && read.has(BLEND_BINDINGS.color.pages), 'the maps')
  assert.equal(items.length, blendLayoutEntries(BLEND_VIEW_SIZE).filter(readByRadianceMark).length)
  checkStageLimits('the radiance mark stage', [blendLayout, radianceMarkLayout(recording)])
  // Every group-0 variable the stage's text declares is one its layout holds.
  const declared = [...blendRadianceMarkShader().matchAll(/@group\(0\) @binding\((\d+)\)/g)].map(
    (m) => Number(m[1]),
  )
  for (const binding of declared)
    assert.ok(read.has(binding), `binding ${binding} is declared but not in the layout`)
})

test('the same fragment marks the translucent light volume before a medium returns, and the probe cache after; a layer its own stage lights is never a medium', () => {
  const code = blendRadianceMarkShader()
  const stage = code.slice(code.indexOf('@fragment fn fsRadianceMark'))
  // A transmissive layer reads the cache whatever lighting mode it names (`surfaceReflection`): its stage reads none.
  assert.match(stage, /let own=thin;/)
  const kept = stage.indexOf('blendFragmentKept(')
  const volume = stage.indexOf('if(lv.marks.x!=0u){markVolumeVoxels(in.view);}')
  const medium = stage.indexOf('if(!own&&translucencyMedium(flags)){return;}')
  const cache = stage.indexOf('markTranslucent(in.position.xy,in.view)')
  assert.ok(kept >= 0 && kept < volume && volume < medium && medium < cache, 'in this order')
  for (const binding of [VOLUME_MARK_FRAME_BINDING, VOLUME_MARK_TEXTURE_BINDING])
    assert.match(
      code,
      new RegExp(`@group\\(${RADIANCE_MARK_GROUP}\\) @binding\\(${binding}\\) var[ <]`),
    )
})

test('the volume marks an image holds are bound by the next pass that draws, the stand-ins by the pass that has none', () => {
  const { rt, device, draw } = scene()
  const created: number[][] = []
  device.createBindGroup = (({ entries }: { entries: { binding: number }[] }) => {
    created.push(entries.map((entry) => entry.binding))
    return {}
  }) as unknown as GPUDevice['createBindGroup']
  const held = { frame: {} as GPUBuffer, view: {} as GPUTextureView }
  holdVolumeMarks(rt, device, held)
  assert.equal(draw(), 1)
  const bound = created.find((bindings) => bindings.includes(VOLUME_MARK_FRAME_BINDING))
  assert.ok(
    bound?.includes(VOLUME_MARK_TEXTURE_BINDING),
    'the frame and the marks are in the group',
  )
  holdVolumeMarks(rt, device, undefined)
  assert.equal(draw(), 1, 'a pass without held marks binds the stand-ins')
})

// Behaviour: a session's teardown gives back what the mark kept for it — its parameters, its target
// and the stand-ins its pass binds where it marks none —, where they stayed for the handle's sweep at
// every close; a runtime that never marked has nothing to give back. Mutant: `releaseRadianceMark`
// left out of `disposeBlend` leaves them to the sweep (`frame/io/teardown.test.ts`).
test('a session torn down gives back what the mark kept for it', () => {
  const { rt, device, draw, destroyed } = scene()
  releaseRadianceMark(rt)
  assert.deepEqual(destroyed, [], 'nothing kept before a mark')
  assert.equal(draw(), 1)
  releaseRadianceMark(rt)
  // The target is retired, the image being encoded may still name it: it goes with the teardown's
  // last step, as every retired resource (`destroyAllRetired`).
  destroyAllRetired(device)
  assert.deepEqual(destroyed.sort(), [
    'Trillion3D translucent radiance mark no volume frame',
    'Trillion3D translucent radiance mark no volume marks',
    'Trillion3D translucent radiance mark parameters',
    'Trillion3D translucent radiance mark target',
  ])
  releaseRadianceMark(rt)
  assert.equal(destroyed.length, 4, 'given back once')
})
