import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { atlasLayoutEntries } from '../../gpu/bind/bindLayout.ts'
import { MAP_BINDINGS, MAP_SAMPLER_BINDING } from './mapBindings.ts'
import { lightPatternTextures } from './graphSlot.ts'
import { errorText } from '../../../../sdk-core/src/runtime/errorText.ts'
import { length2 } from '../../../../math/src/vector/vector.ts'
import { appendWebgpuTexture } from '../../frame/io/appendTexture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** The layout entries of the colour atlas a mapped program reads, and its sampler. */
export const mapLayoutEntries = (): GPUBindGroupLayoutEntry[] => [
  ...atlasLayoutEntries(MAP_BINDINGS),
  {
    binding: MAP_SAMPLER_BINDING,
    visibility: GPUShaderStage.FRAGMENT,
    sampler: { type: 'filtering' },
  },
]

/** What the atlas draws a mapped slot with: the texture's place in the colour atlas, once it has
 *  one, and the bind group entries of the atlas's pools. */
export interface LightPatternMaps {
  /** The texture's slot in the colour atlas; none while it has not joined it. */
  slotOf(texture: Texture): number | undefined
  /** Whether the map of `material` is read at the detail a slot of `slot` texels shows (`mapWarm`). */
  warm(material: Material, slot: number): boolean
  /** The colour atlas's pools, page table and sampler as entries of a bind group, or none. */
  entries(): GPUBindGroupEntry[] | undefined
}

/** The textures being taken into the atlas, per runtime, and those it refused. */
const joining = new WeakMap<object, { pending: Set<Texture>; refused: WeakSet<Texture> }>()

/** How a refusal of a texture to join the atlas is named (`engineDiagnostic`). */
interface Refusal {
  readonly code: string
  readonly message: string
}
const LIGHT_PATTERN_REFUSAL: Refusal = {
  code: 'light-pattern-texture-refused',
  message: 'A light pattern map was refused',
}

/** A texture of a light pattern or of a graph, taken into the colour atlas of the
 *  materials like a created material's (`appendWebgpuTexture`), within its texture budget: the append
 *  runs once, the slot is there from a later image. A refusal is named by the runtime's diagnostics
 *  (`refusal`) and not tried again. */
export function joinTexture(
  rt: WebgpuPagesRuntime,
  texture: Texture,
  refusal = LIGHT_PATTERN_REFUSAL,
) {
  let state = joining.get(rt)
  if (!state) joining.set(rt, (state = { pending: new Set(), refused: new WeakSet() }))
  if (state.pending.has(texture) || state.refused.has(texture)) return
  state.pending.add(texture)
  appendWebgpuTexture(rt, texture, 'color')
    .catch((error: unknown) => {
      state.refused.add(texture)
      rt.diag.engineDiagnostic(refusal.code, refusal.message, {
        reason: errorText(error),
      })
    })
    .finally(() => state.pending.delete(texture))
}

/** The pixels of `texture` a slot of `slot` texels shows: the slot across the texture's repeat. */
const pixelsShown = (texture: Texture, slot: number) => {
  const m = texture.transform
  return slot * Math.max(1, length2(m[0], m[1]), length2(m[3], m[4]))
}

/**
 * Whether the textures of `material` — its graph's, else its emissive map — are read at the detail
 * its slot shows: each joined the colour atlas and its tiles of that level are resident (`warm`,
 * which asks the missing ones beside the feedback). True for a material with none.
 */
function mapWarm(rt: WebgpuPagesRuntime, material: Material, slot: number) {
  let warm = true
  const textures = lightPatternTextures(material)
  for (let i = 0; i < textures.length; i++) {
    const texture = textures[i]!
    const place = rt.vis.mapLayer.get(texture)
    if (place === undefined) {
      joinTexture(rt, texture)
      warm = false
    } else {
      const ready = rt.vis.textures?.warm('color', place, pixelsShown(texture, slot), rt.run.frame)
      warm = (ready ?? false) && warm
    }
  }
  return warm
}

/** The maps of each runtime (`mapsOf`), made at its first ask. */
const mapsByRuntime = new WeakMap<WebgpuPagesRuntime, LightPatternMaps>()

/** The maps the atlas draws with, read live from the runtime: made once a runtime, their entries
 *  made again only where the atlas's pools, its page table or the sampler moved. */
export function mapsOf(rt: WebgpuPagesRuntime): LightPatternMaps {
  let maps = mapsByRuntime.get(rt)
  if (!maps) mapsByRuntime.set(rt, (maps = createMaps(rt)))
  return maps
}

function createMaps(rt: WebgpuPagesRuntime): LightPatternMaps {
  /** The entries last made and the resources they name, in their order. */
  let entries: GPUBindGroupEntry[] | undefined
  const named: unknown[] = []
  return {
    slotOf: (texture) => rt.vis.mapLayer.get(texture),
    warm: (material, slot) => mapWarm(rt, material, slot),
    entries() {
      const atlas = rt.vis.textures?.color,
        sampler = rt.vis.mapsSampler
      if (!atlas || !sampler) return undefined
      const { lanes } = MAP_BINDINGS
      let same = !!entries && named[0] === sampler && named[1] === atlas.pages.buffer
      for (let lane = 0; same && lane < lanes.length; lane++)
        same = named[2 + lane] === atlas.views[lane]
      if (same) return entries
      named.length = 0
      named.push(sampler, atlas.pages.buffer)
      for (let lane = 0; lane < lanes.length; lane++) named.push(atlas.views[lane])
      return (entries = [
        ...lanes.map((binding, lane) => ({ binding, resource: atlas.views[lane] })),
        { binding: MAP_BINDINGS.pages, resource: { buffer: atlas.pages.buffer } },
        { binding: MAP_SAMPLER_BINDING, resource: sampler },
      ])
    },
  }
}
