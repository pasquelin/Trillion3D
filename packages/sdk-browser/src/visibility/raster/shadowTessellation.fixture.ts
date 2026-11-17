// The shadow maps' tessellation over a raster of the kit's device (`pagedShadowMapTessellation`), for its
// proofs (`bindings.test.ts`): the raster holding an instance, the maps' resources and page layout,
// a runtime of `context` whose image's word on the tessellation is written as an entry whose
// programs landed writes it, and the landings its frame gate was told.
import { rasterOf } from './rasterFrame.fixture.ts'
import { pagedShadowMapTessellation } from '../../modules/displacement/kit.fixture.ts'
import { shadowPageLayout } from '../../lighting/shadows/casters/pageGroup.ts'
import { createPagedShadowResources } from '../../lighting/shadows/pagedShadow/resources.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { noteTessellating, tessellationDrawable } from '../tessellation/wanted.ts'
import { readSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { SHADOW_RULES } from '../../../../sdk-core/src/contracts/shadowOptions.ts'

/** The rig: `ask(context)` asks the frame's chain over the maps of `pagedShadow`, `landings` the causes
 *  the frame gate heard, `rtOf(context)` the runtime it is asked for. */
export function shadowTessellationRig() {
  const { device, raster } = rasterOf(true)
  raster.followTessellation(device, { candidate: 1000, visible: 1000, records: 192 })
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 64,
  })
  const pageLayout = shadowPageLayout(device)
  const landings: number[] = []
  const gate = { pixelError: 1, resourcesChanged: (cause: number) => void landings.push(cause) }
  const rtOf = (context: object) => {
    const rt = {
      context,
      vis: {
        gpuRaster: raster,
        materialTable: { displaced: { count: 1, ints: new Uint32Array(16), version: 1 }, view: {} },
        graphFrame: { bufferOn: () => ({}) },
        concatPos: {},
        concatUv: {},
        concatNrm: {},
        pageTable: {},
        textures: {},
        mapsSampler: {},
      },
      gpu: { cache: { buffer: {} }, device },
      // The decoded clusters of the casters the shadow raster draws (`frameGeometry`).
      lights: { casters: { pages: {} } },
      run: { selectionUniforms: { pixelError: 1 }, gate },
      services: { residency: { qualityScale: 1 } },
    } as unknown as WebgpuPagesRuntime
    // The image's word on the tessellation, as an entry whose programs landed writes it
    // (`followTessellationReady`): on where it may tessellate.
    noteTessellating(rt, tessellationDrawable(rt))
    return rt
  }
  const pagedShadow = {
    res,
    renderedStamp: 7,
    state: { maps: { shadows: { shadowGeometryLodBias: 0 } } },
  }
  const ask = (context: object) => {
    // The maps planned with the settings of `context`, as the frame's plan leaves them (`state.maps`).
    const bias = readSetting(SHADOW_RULES, context as never, 'shadowGeometryLodBias')
    pagedShadow.state.maps.shadows.shadowGeometryLodBias = bias
    return pagedShadowMapTessellation(rtOf(context), device, pagedShadow, pageLayout)
  }
  return { device, raster, pagedShadow, ask, rtOf, landings }
}
