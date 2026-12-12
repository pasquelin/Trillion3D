// The nearest translucent layer's sun shadow (`frontSunProjection.ts`, #1679): the suns' projection of the
// opaque surfaces run once more, the same program, over the front layer — its depth, normals, flags and
// lobes in the place of the opaque surfaces' — into a mask apart of the opaque suns' format and layers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import { fakeHizDepth } from '../../../../lighting/shadows/pagedShadow/hizDepth.fixture.ts'
import { PAGED_SHADOW_PROJECTION_BINDING } from './projectionWgsl.ts'
import { commandArgs } from '../../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { projectionKit } from './projectionKit.fixture.ts'
import { camera, sun } from './projectionScene.fixture.ts'
import { encodeFrontSunProjection, releaseFrontSunProjection } from './frontSunProjection.ts'
import type { PagedShadowProjectionFrame } from './projectionPass.ts'
import { PAGED_SHADOW_FRONT_CONSTANTS } from './projectionPixelWgsl.ts'
import { pagedShadowProjectionStages, pipelinesFor, sunsPipeline } from './projectionPipelines.ts'
import { SUNS } from './projectionPasses.fixture.ts'

test("the suns' projection runs over the front layer into a mask apart, of the opaque suns' format and layers", async () => {
  const kit = projectionKit()
  const { device, res, encoder } = kit
  // The first frame asks the suns' program; the opaque projection draws once it is compiled.
  kit.project([sun])
  await pipelinesSettled(device)
  kit.project([sun])
  // Views the kit's device did not make, which its group takes as they are: what the group binds is read by identity.
  const view = (label: string) => ({ label }) as unknown as GPUTextureView
  const source = {
    depth: view('front depth'),
    normalRough: view('front normals'),
    flags: view('front flags'),
    subsurface: view('subsurface'),
    lobes: view('front lobes'),
  }
  // The opaque suns' mask: a share and an occluders' distance a sun.
  const like = device.createTexture({
    size: [64, 32, 2],
    format: 'r32float',
    usage: GPUTextureUsage.STORAGE_BINDING,
  })
  const frame: PagedShadowProjectionFrame = {
    device,
    gate: { resourcesChanged() {} },
    hizDepth: fakeHizDepth,
    ...{ width: 64, height: 32, camera, frameIndex: 1, integrates: true },
    lights: [sun],
  }
  const project = () => {
    const steps = new ComputeRun().begin(encoder)
    const projected = encodeFrontSunProjection(steps, res, frame, source, like)
    steps.end()
    return projected
  }
  // The layer's pipeline, its flags read apart, is asked by the first image that projects onto it.
  project()
  await pipelinesSettled(device)
  const passes = kit.computePasses.length
  const made = project()
  assert.ok(made, 'the front layer projected')
  const { width, height, depthOrArrayLayers, format, label } = made.mask
  assert.deepEqual([width, height, depthOrArrayLayers, format], [64, 32, 2, 'r32float'])
  assert.equal(label, 'pagedShadow.projection.front.mask')
  const pass = kit.computePasses[passes]
  assert.deepEqual(
    commandArgs(pass.commands, 'dispatchWorkgroups'),
    [[8, 4, 1]],
    'the view, 8 × 8 a group',
  )
  const group = kit.bindGroups.at(-1)!
  const bound = (binding: number) =>
    [...group.entries].find((entry) => entry.binding === binding)?.resource
  const B = PAGED_SHADOW_PROJECTION_BINDING
  assert.equal(bound(B.sceneDepth), source.depth, "the layer's depth")
  assert.equal(bound(B.normalRough), source.normalRough, "the layer's normals")
  assert.equal(bound(B.flags), source.flags, "the layer's flags")
  assert.equal(bound(B.lobes), source.lobes, "the layer's lobes")
  assert.equal(bound(B.mask), made.view, 'the mask apart')
  // The layer's pixel the receiver its fragment's own trace makes: thin where marked thin, no coat, hair, toon, first-person
  // receiver nor thin transmission's opacity.
  const [pipeline] = commandArgs(pass.commands, 'setPipeline')[0] as [{ constants?: object }]
  assert.deepEqual(pipeline.constants, PAGED_SHADOW_FRONT_CONSTANTS)
  assert.match(
    SUNS,
    /if\(PAGED_SHADOW_FRONT_LAYER\)\{\n {2}r\.subsurface=\(flag&1073741824u\)!=0u;\n {2}r\.coated=false;r\.hair=false;r\.toon=false;r\.firstPerson=false;r\.opacity=-1\.0;/,
  )
  assert.equal(releaseFrontSunProjection(res, device), true, 'given back')
  assert.equal(releaseFrontSunProjection(res, device), false, 'nothing more to give back')
})

test('no sun, no projection onto the front layer', () => {
  const kit = projectionKit()
  const frame = { device: kit.device, width: 8, height: 8, lights: [] } as never
  const steps = new ComputeRun().begin(kit.encoder)
  assert.equal(encodeFrontSunProjection(steps, kit.res, frame, {} as never, {} as never), undefined)
  steps.end()
})

test("the front layer's suns' pass is compiled with the opaque one's where the translucent surfaces' shadow is traced", () => {
  const { device, res } = projectionKit()
  const p = pipelinesFor(device, res.layout)
  const front = sunsPipeline(p, 'gbuffer', true)
  assert.ok(pagedShadowProjectionStages(device, res.layout, 'rg32uint', true).includes(front))
  assert.ok(!pagedShadowProjectionStages(device, res.layout, 'rg32uint').includes(front))
})
