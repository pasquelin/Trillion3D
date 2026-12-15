/**
 * WHAT A WRITE OF A WORLD MATERIAL REPAINTS IN PLACE: the key that tells a value from a field the
 * session lays out, and the writes into the entry and the surfaces built from it
 * (`materials/materials.ts`).
 */
import {
  heldParameters,
  HOLD,
  MATERIAL_BOOKKEEPING,
  materialParameters,
  ownCopy,
  type Material,
} from '../../../../sdk-core/src/world/material/material.ts'
import { Color } from '../../../../sdk-core/src/world/math/color.ts'
import { Vector2 } from '../../../../sdk-core/src/world/math/vector2.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import {
  HOLD_VALUE,
  isVectorValue,
  ownParameter,
  type ParameterValue,
} from '../../../../sdk-core/src/world/material/graph/graph.ts'
import { copyInto, sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import { GraphInstance } from '../../../../sdk-core/src/world/material/graph/instance.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { alphaModeOf } from '../../../../sdk-core/src/contracts/material.ts'
import { alphaMoves, type AlphaChange } from '../../placement/engineSceneUpdates.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { RANK_READINGS, repaintHostSurface } from './materials/surface.ts'
import type {
  MaterialEntry,
  MaterialsState,
  Repaint,
  RepaintedEntry,
} from './materials/materials.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** The parameters a session lays out when it opens, and so the only ones never written in place:
 *  `kind` its family, `transparent`, `blending` and `transmission` its pass, `side` its
 *  pipeline, `vertexColors` which surface its wearers take,
 *  `transparentShadow` the translucent object shadows' casters (`materials/surface/transparentShadow.ts`),
 *  `allowNegativeEmissive` the program of its graph (`compileGraph`), `cloudFog`
 *  the programs of the blended pass (`blend/cloudFogText.ts`), `sky` the pass that draws it and the views
 *  that read it (`blend/sceneRefresh.ts`), `contactShadows` those of the blended pass too
 *  (`materials/surface/blendLightSource.ts`: `contactShadowsOf`), `litFrom` those of the
 *  blended pass too (`blend/pipelines.ts`: `translucentLightVolumeOf`), `translucencyPass` the pass its
 *  items' records name (`blend/items.ts`), and the three `translucent…Shadow` ones
 *  the shadow code of those programs (`blend/pipelines.ts`: `translucentShadowOf`), `sizeAttenuation` a sprite's root
 *  mark (`spriteMark`), and `wireframe`,
 *  `flatShading` and `size` the triangles its wearers draw (`cuts.ts`), and `graph`, whose nodes
 *  and textures the shaders and the atlases are laid out for (the values written to its
 *  parameters are written in place, `writeGraphValues`). Every other field but a texture is a
 *  VALUE — a colour, a factor, a physical extension, a cutoff —, which a page-table row or a host
 *  surface reads again at the next frame (#335, #572); a texture's pictures, sampling and
 *  placement move on their own (#362). */
const LAYOUT = new Set([
  'kind',
  'transparent',
  'blending',
  'transmission',
  'side',
  'vertexColors',
  'transparentShadow',
  'allowNegativeEmissive',
  'cloudFog',
  'sky',
  'contactShadows',
  'litFrom',
  'translucencyPass',
  'translucentLocalLightShadow',
  'translucentLocalLightShadowQuality',
  'translucentDirectionalLightShadowQuality',
  'sizeAttenuation',
  'wireframe',
  'flatShading',
  'size',
  'graph',
])

/** Whether `material`'s field `name` is a value, written in place: neither bookkeeping, nor
 *  `LAYOUT`, nor a texture. */
const isValue = (material: Material, name: string) =>
  !MATERIAL_BOOKKEEPING.has(name) &&
  !LAYOUT.has(name) &&
  !(material[name] as { isTexture?: boolean } | null)?.isTexture

/** One parameter value as a key: a texture by identity and its three counters — its picture's
 *  `version` left out when `pictures` is false —, a graph by its program (two materials with the
 *  same graph are one entry) and, where `values` holds, the values written to its parameters, a
 *  colour or a vector by its numbers, anything else by its own value. */
function valueKey(value: unknown, pictures = true, values = true): string {
  if (value === null || typeof value !== 'object') return String(value)
  const shaped = value as Partial<Texture> & { isTexture?: boolean }
  const graph = value as Partial<MaterialGraph>
  if (graph.isMaterialGraph)
    return `graph:${graph.signature!()}${values ? `|${graph.valuesSignature!()}` : ''}`
  if (shaped.isTexture) {
    const version = pictures ? shaped.version : ''
    return `texture:${shaped.id}@${version}.${shaped.sampling}.${shaped.placement}`
  }
  if (Array.isArray(value)) return `[${value.map((each) => valueKey(each, pictures)).join(',')}]`
  const numbers = Object.entries(value).filter(([, field]) => typeof field === 'number')
  return `{${numbers.map(([name, field]) => `${name}:${field}`).join(',')}}`
}

/** The material's parameters as one string, by name; `values` false leaves the value fields out,
 *  which is what two materials must share for one to be repainted into the other's entry;
 *  `pictures` false leaves out what its textures' pictures are at. Its name draws nothing and is
 *  left out: an instance that writes nothing over its parent but a name is its parent's entry; so is
 *  a field it leaves unset, which every material holds from the start. */
export function materialKey(material: Material, values = true, pictures = true) {
  const names = ['kind']
  for (const [name] of heldParameters(material))
    if (name !== 'name' && (values || !isValue(material, name))) names.push(name)
  return names
    .sort()
    .map((name) => `${name}=${valueKey(material[name], pictures, values)}`)
    .join(';')
}

/** Writes `material`'s values into its sole entry, when nothing but values changed: opaque or
 *  blended, a pass reads them from its surface's record, which no row or item copies
 *  (`../../materials/table/materialTable.ts`). */
function repaintValues({ sources }: MaterialsState, material: Material, entry: MaterialEntry) {
  const only = sources.get(entry)
  if (only?.size !== 1 || !only.has(material)) return false
  if (materialKey(material, false) !== materialKey(entry.material, false)) return false
  if (!dropsGraphValues(entry.material, material)) return false
  const into = entry.material
  const hold = into[HOLD]
  let held = false
  // Only the fields the material holds: a kind never gains a field it does not declare.
  for (const [field, value] of materialParameters(material)) {
    if (!isValue(material, field)) continue
    const was = into[field]
    // A field both leave unset, which every material has from the start, is no write; nor is one
    // the entry holds already.
    if ((value == null && was == null) || value === was) continue
    // A colour or a vector the entry does not hold yet — a specular written after it was made — is
    // a copy: the entry never shares what the page writes in place.
    if (value instanceof Color && was instanceof Color) was.copy(value)
    else if (value instanceof Vector2 && was instanceof Vector2) was.copy(value)
    // Held as a copy holds it (`HOLD`), its wearers told once below: what the material holds was
    // checked when it was written.
    else {
      hold.call(into, field, ownCopy(value), false)
      held = true
    }
  }
  if (held) into.needsUpdate = true
  writeGraphValues(into, material)
  return true
}

/** Whether every value the graph `into` holds and `from`'s holds no more — an instance's value
 *  dropped (`GraphInstance.unset`) — can be dropped from it in place: a value the copy of an
 *  instance writes over a parent that holds none. Any other — a plain graph's, a parent's — cannot:
 *  the material is read again. */
export function dropsGraphValues(into: Material, from: Material) {
  const target = into.graph,
    source = from.graph?.values
  if (!target) return true
  for (const name of target.values.keys()) {
    if (source?.has(name)) continue
    const own = target instanceof GraphInstance && target.overrides.has(name)
    if (!own || target.parent.values.has(name)) return false
  }
  return true
}

/** Whether a parameter value written holds what the entry holds: a number or a texture itself, a
 *  vector by its numbers — the entry's own, copied when it was made (`heldCopy`), which no page
 *  writes in place. */
const sameParameter = (held: ParameterValue | undefined, value: ParameterValue) =>
  isVectorValue(value) ? isVectorValue(held) && sameValues(held, value) : held === value

/** `value` written into the parameter `name` of the entry's graph `target`, held as a copy holds it
 *  (`HOLD_VALUE`), past the check of a page's `set`: a vector into the array the entry owns, its
 *  count made the value's, none made at each write; a copy where it owns none — a first value, or
 *  one an instance takes over the parent's copy that every instance shares. */
function writeParameter(target: MaterialGraph, name: string, value: ParameterValue) {
  const held = target.values.get(name)
  const owned = !(target instanceof GraphInstance) || target.overrides.has(name)
  if (isVectorValue(value) && owned && isVectorValue(held)) {
    copyInto(held as number[], value)
    target[HOLD_VALUE](name, held)
  } else target[HOLD_VALUE](name, ownParameter(value))
}

/** The graph `writeGraphValues` writes into now, and whether it wrote a value. */
let writing: MaterialGraph | null = null
let wrote = false
/** One value of the source's written into `writing` where it holds another (`writeGraphValues`). */
const writeValue = (value: ParameterValue, name: string) => {
  const target = writing!
  if (sameParameter(target.values.get(name), value)) return
  writeParameter(target, name, value)
  wrote = true
}

/** The values written to the parameters of `from`'s graph, written to the graph `into` holds: its
 *  program is the same (`materialKey`), its numbers may not be; those `from`'s holds no more dropped
 *  from it, as `dropsGraphValues` found they can be. A value it holds already — a vector by its
 *  numbers — is no write. Each is held unchecked (`writeParameter`): `from` holds it as it was
 *  written, or as it was saved. Whether one was written or dropped. */
export function writeGraphValues(into: Material, from: Material) {
  const target = into.graph
  if (!target) return false
  const source = from.graph?.values
  // Each value read in place (`writeValue`), making nothing: a page that animates a value writes it
  // at each image. A write told may write again within it: the graph written before is kept.
  const outer = writing,
    outerWrote = wrote
  writing = target
  wrote = false
  let written: boolean
  try {
    source?.forEach(writeValue)
  } finally {
    written = wrote
    writing = outer
    wrote = outerWrote
  }
  if (target instanceof GraphInstance)
    for (const name of target.overrides.keys())
      if (!source?.has(name)) {
        target.unset(name)
        written = true
      }
  return written
}

/** Keeps `material` on its entry under its new key, when only values changed, or only the
 *  pictures of its textures — which the entry's copy shares, so every wearer sees them, blended
 *  or shared: a video's frame, a canvas redrawn (#362). */
export function repaint(
  state: MaterialsState,
  material: Material,
  entry: MaterialEntry,
  key: string,
) {
  const { entries, repainted } = state
  if (entries.has(key)) return false
  const pictures = materialKey(material, true, false) === materialKey(entry.material, true, false)
  const { alphaTest } = entry.material,
    from = alphaModeOf(entry.material)
  if (!pictures && !repaintValues(state, material, entry)) return false
  entries.delete(entry.key)
  entries.set((entry.key = key), entry)
  const before = repainted.get(entry),
    done: Repaint = { values: !pictures || !!before?.values }
  const to = alphaModeOf(entry.material)
  // Between opaque and masked, or a cutout's cutoff: what its shadow reads (`AlphaChange`).
  if (before?.alpha || alphaMoves(from, to, entry.material.alphaTest !== alphaTest))
    done.alpha = { from: before?.alpha?.from ?? from, to }
  repainted.set(entry, done)
  return true
}

/** How a session reads repainted surfaces again (`EngineSceneUpdates.refreshMaterials`). */
export type Refresh = (values: boolean, alpha?: AlphaChange) => void

/** Declares the surfaces of the entries whose values were written again, then has `refresh` read
 *  every repainted entry's surfaces again (`createWorldMaterials.repaint`). */
export function repaintSurfaces(painted: readonly RepaintedEntry[], refresh?: Refresh) {
  let written = false,
    values = false
  const moved = new Map<string, AlphaChange & { surfaces: PageSurface[] }>()
  for (const { entry, alpha, values: wrote } of painted) {
    const worn: PageSurface[] = []
    entry.surfaces.forEach((plain, rank) => {
      if (!plain) return
      for (const surface of [plain, ...(entry.variants[rank]?.values() ?? [])]) {
        // Pictures alone: the surface holds the texture records themselves, which journal their
        // own writes; declaring it again would journal a surface whose values did not move.
        if (wrote) repaintHostSurface(surface, entry.material, RANK_READINGS[rank])
        worn.push(surface)
      }
    })
    if (!worn.length) continue
    written = true
    values ||= wrote
    if (!alpha) continue
    const way = `${alpha.from}>${alpha.to}`
    const change = moved.get(way)
    if (change) appendAll(change.surfaces, worn)
    else moved.set(way, { ...alpha, surfaces: worn })
  }
  if (!refresh || !written) return
  const [first, ...others] = moved.values()
  refresh(values, first)
  for (const alpha of others) refresh(false, alpha)
}
