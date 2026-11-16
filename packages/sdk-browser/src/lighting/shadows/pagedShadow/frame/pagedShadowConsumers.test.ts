// What the readers of a frame's shadow maps are handed (`pagedShadowConsumers.ts`) and what their groups bind, each group made on
// the kit's device — which refuses a group whose entries are not its layout's — with shadows on, on a device that grants
// the blends the pool's edge bounds (ten storage buffers a stage) and on one that does not (eight, WebGPU's floor): the
// blended surfaces' group binds the bounds of the maps it binds exactly where its layout holds them (`holdsShadowEdges`),
// the pool's stand-in with the pool's; a density volume, whose programs declare no bound, is handed none and binds
// none. The fog's volume: `../../../fogVolumeGpu.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { BLEND_BINDINGS, BLEND_SHADOW_EDGES_BINDING } from '../../../../gpu/bind/bindLayout.ts'
import { blendLayoutsFor, holdsShadowEdges } from '../../../../blend/groupLayouts.ts'
import { blendLightResources } from '../../../../blend/lighting.ts'
import { voidStaleBlendGroups } from '../../../../blend/identity.ts'
import { sharedBlendGroup } from '../../../../blend/draw.ts'
import { createWebgpuBlendState } from '../../../../blend/state.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { createDeferredPlaceholders } from '../../../deferred/setup.ts'
import { reflectionFront } from '../../../reflections/frontDepth.fixture.ts'
import { createFogStandIns } from '../../../fog/read.ts'
import {
  ensureStandIns,
  DENSITY_VOLUME_BINDING,
  DENSITY_VOLUME_FORMAT,
  liveShadingLayoutEntries,
  volumeGroup,
  type Program,
  type State,
} from '../../../../modules/volumes/kit.fixture.ts'
import { pagedShadowOrStandIns } from './pagedShadowConsumers.ts'
import { projectedMaps } from './pagedShadowConsumers.fixture.ts'

/** WebGPU's floor of storage buffers a stage, and a device that grants the blends the bounds (`grantsShadowEdges`). */
const FLOOR = 8,
  GRANTED = 10

/** A kit device granting `storage` storage buffers a shader stage, its groups recorded. */
const deviceOf = (storage: number) =>
  fakeDevice({ limits: { maxStorageBuffersPerShaderStage: storage } })

/** The buffer `group` binds at `binding`, none where it binds none there. */
function boundAt(group: GPUBindGroupDescriptor, binding: number) {
  const entry = [...group.entries].find((given) => given.binding === binding)
  return (entry?.resource as GPUBufferBinding | undefined)?.buffer
}
/** Whether an entry of `group` binds `buffer`; an entry with no resource, which a stand-in runtime leaves, binds none. */
const binds = (group: GPUBindGroupDescriptor, buffer: GPUBuffer) =>
  [...group.entries].some(
    (entry) => (entry?.resource as GPUBufferBinding | undefined)?.buffer === buffer,
  )

/** What the blends' lighting and group read of a runtime whose blends are made on `layout`: the device, its stand-ins
 *  and the front's radiance; nothing of a scene — a session's context that says nothing, no rectangle wearing a picture
 *  (`picturedRectLights`). */
const blendRuntime = (device: GPUDevice, layout: GPUBindGroupLayout) =>
  ({
    context: {},
    gpu: {
      device,
      deferred: { placeholders: createDeferredPlaceholders(device) },
      reflection: reflectionFront(),
    },
    vis: {
      blendBindGroupLayout: layout,
      materialTable: {},
      graphFrame: { bufferOn: () => undefined },
    },
    lights: { store: { sourceTextured: 0 } },
    blendState: createWebgpuBlendState(),
    run: { frame: 0 },
  }) as unknown as WebgpuPagesRuntime

test('the blends bind the bounds of the maps they bind exactly where their layout holds them, the pool’s stand-in with the pool’s', () => {
  for (const storage of [FLOOR, GRANTED]) {
    const { device, bindGroups } = deviceOf(storage)
    const { full } = blendLayoutsFor(device, false)
    assert.equal(holdsShadowEdges(full), storage === GRANTED)
    const rt = blendRuntime(device, full)
    const { placeholders } = rt.gpu.deferred!
    const maps = projectedMaps(device, placeholders)
    const lights = device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE })
    // An image whose frame projects maps, then one that projects none, as `encodeBlend` binds them.
    for (const pagedShadow of [maps, undefined]) {
      voidStaleBlendGroups(rt, blendLightResources(rt, { lights, pagedShadow }))
      sharedBlendGroup(rt, device)
      const bound =
        storage === GRANTED ? (pagedShadow?.edges ?? placeholders.pagedShadowPool) : undefined
      const where = `${storage} storage buffers, ${pagedShadow ? 'maps' : 'none'}`
      const group = bindGroups.at(-1)!
      assert.equal(rt.blendState.lighting?.shadowEdges, bound, `${where}: the record`)
      assert.equal(boundAt(group, BLEND_SHADOW_EDGES_BINDING), bound, `${where}: the group`)
      assert.equal(
        boundAt(group, BLEND_BINDINGS.shadowPool),
        pagedShadow?.pool ?? placeholders.pagedShadowPool,
      )
      assert.equal(binds(group, maps.edges), bound === maps.edges, `${where}: the bounds elsewhere`)
    }
  }
})

/** A density volume's group (`volumeGroup`) on `device` over the maps `pagedShadow` it is handed: a plain program over no
 *  sparse volume, the cache written, every other resource the stand-in a pass binds where it reads none. */
function volumeGroupOn(device: GPUDevice, pagedShadow: ReturnType<typeof pagedShadowOrStandIns>) {
  const beer: GPUTextureFormat = 'rgba16float'
  const held = { device, scene: { standBeerOut: new Map() } } as unknown as State
  ensureStandIns(held, device, beer)
  const { scene } = held
  const { TEXTURE_BINDING: sampled, STORAGE_BINDING: stored } = GPUTextureUsage
  const buffer = (usage: number) => device.createBuffer({ size: 256, usage })
  const texture = (
    usage: number,
    format = DENSITY_VOLUME_FORMAT,
    dimension: GPUTextureDimension = '2d',
  ) => device.createTexture({ size: [1, 1, 1], format, usage, dimension })
  const layout = device.createBindGroupLayout({ entries: liveShadingLayoutEntries(0, false, beer) })
  const rt = {
    lights: { buffer: buffer(GPUBufferUsage.STORAGE) },
    gpu: { depthView: texture(sampled, 'depth32float').createView() },
  } as unknown as WebgpuPagesRuntime
  const uniform = () => buffer(GPUBufferUsage.UNIFORM)
  return volumeGroup(
    {
      device,
      rt,
      held,
      pagedShadow,
      program: { layout, variant: 'plain' } as unknown as Program,
      slotsBuffer: uniform(),
      valuesBuffer: buffer(GPUBufferUsage.STORAGE),
      cache: texture(sampled | stored, DENSITY_VOLUME_FORMAT, '3d'),
      slotsGpu: [],
      taaStand: uniform(),
      fogRead: createFogStandIns(device).read,
    },
    uniform(),
    uniform(),
    [texture(sampled), texture(stored)],
    true,
    {
      uniform: uniform(),
      previous: scene.standBeer!.createView(),
      out: scene.standBeerOut.get(beer)!.createView(),
    },
  )
}

test('a density volume is handed the maps without the bounds and its group binds none, on either device', () => {
  for (const storage of [FLOOR, GRANTED]) {
    const { device, bindGroups } = deviceOf(storage)
    const placeholders = createDeferredPlaceholders(device)
    const maps = projectedMaps(device, placeholders)
    // What the frame hands the volumes (`liveShadingContext.ts`, `sceneInputs`), as it hands the fog (`fogInputs.ts`).
    const handed = pagedShadowOrStandIns(maps, placeholders)
    assert.equal('edges' in handed, false, `${storage}: the bounds handed`)
    volumeGroupOn(device, handed)
    const group = bindGroups.at(-1)!
    assert.equal(
      boundAt(group, DENSITY_VOLUME_BINDING.shadowPool),
      maps.pool,
      `${storage}: the maps bound`,
    )
    assert.equal(binds(group, maps.edges), false, `${storage}: the bounds bound`)
  }
})
