import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { DrawnTriangles } from '../../../../../sdk-core/src/world/geometry/drawn.ts'
import type { AlphaChange } from '../../../placement/engineSceneUpdates.ts'
import type { PageSurface } from '../../../geometry/pages/surface.ts'
import { surfaceVariant } from '../../../geometry/pages/surfaceVariant.ts'
import { hostSurface, RANK_READINGS, type SurfaceReading } from './surface.ts'
import {
  dropsGraphValues,
  materialKey,
  repaint,
  repaintSurfaces,
  writeGraphValues,
  type Refresh,
} from '../repaint.ts'
import { sayNotDrawnOnce } from './notDrawn.ts'
import { heldMaterialCopy } from '../../../../../sdk-core/src/world/material/materialInstance.ts'
import { domainNotDrawnOf } from './domainNotDrawn.ts'
import { graphReadsVertexColor } from '../../../../../sdk-core/src/world/material/graph/vertexColorRead.ts'
import type { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'

/** An entry of the table: the parameters as they were when the entry was made or repainted, the
 *  plain surfaces built from them, one per way its wearers read it (`RANK_READINGS`), and the
 *  variants worn from each (`surfaceOf`). */
export type MaterialEntry = {
  readonly id: number
  key: string
  readonly material: Material
  readonly surfaces: (PageSurface | undefined)[]
  readonly variants: Map<string, PageSurface>[]
}

/** What a surface is made for, of the triangles a mesh draws: lines, a sprite's quad, faces, and
 *  whether they carry colours — a compiled primitive's say it of its geometry alone. */
type DrawnReading = Pick<DrawnTriangles, 'lines' | 'spriteRadius'> & { colors: unknown }

/** The surface of `entry` for the triangles `drawn`, built once and shared by every wearer: a
 *  plain one per reading — faces, lines widened and lifted, a sprite's quad turned to the camera,
 *  a cloth's faces drawn on both sides —, and its tinted variant (`surfaceVariant`) where the
 *  material asks for vertex colours, or its graph reads them (`graphReadsVertexColor`), and the
 *  geometry has some (the material decides, and a geometry with no colour has none to tint by). A
 *  variant shares its plain's record in the material table (`variantPlain`). */
function surfaceFor(entry: MaterialEntry, drawn: DrawnReading, twoSided: boolean) {
  const { material } = entry
  const reading: SurfaceReading = drawn.lines
    ? 'lines'
    : drawn.spriteRadius !== undefined
      ? 'sprite'
      : twoSided
        ? 'sheet'
        : 'faces'
  const rank = RANK_READINGS.indexOf(reading)
  const plain = (entry.surfaces[rank] ??= hostSurface(material, reading))
  return surfaceVariant(plain, (entry.variants[rank] ??= new Map()), {
    vertexColors:
      (!!material.vertexColors || graphReadsVertexColor(material.graph)) && !!drawn.colors,
    flatShading: false,
    twoSided: false,
  })
}

/** Gives back the surfaces of `entries`. The textures they wore are the page's own records,
 *  held as they are: nothing of theirs is the table's to give back. */
function release(entries: Iterable<MaterialEntry>) {
  for (const entry of entries) {
    for (const surface of entry.surfaces) surface?.dispose()
    // Sparse, by reading rank: a line's entry holds none of the faces' ranks.
    for (const variants of entry.variants)
      for (const surface of variants?.values() ?? []) surface.dispose()
    entry.surfaces.length = 0
    entry.variants.length = 0
  }
}

/** How an entry was repainted: its values written or its pictures alone, its alpha moved. */
export type Repaint = { values: boolean; alpha?: Omit<AlphaChange, 'surfaces'> }
/** An entry repainted since the last take, and how (`takeRepainted`). */
export type RepaintedEntry = { entry: MaterialEntry } & Repaint

/**
 * The material table of a world. Materials of identical parameters are one entry, however many
 * objects the page made; an entry is a copy taken when it was made, so a material written after it
 * was placed moves its wearers to the entry of its new parameters and leaves the old one as it was
 * — copy on write. Two exceptions keep a live edit off the session's reopening: an entry, opaque or
 * blended, that only one material object resolves to, written on its value fields alone (#335) — a
 * glass's opacity —, and any entry whose textures' pictures alone moved (#362), are REPAINTED — the
 * entry keeps its place under its new key and `takeRepainted` names it, for the session to rewrite
 * what reads it. `counts.duplicates` says how often the table folded one material onto an entry
 * another material had made. A parameter a material holds that no surface draws is told to
 * `notDrawn` by name, once a table (`notDrawn.ts`): the surface is drawn without it. A material of
 * a domain a mesh's surface does not draw is told to `domainNotDrawn`, once a domain
 * (`domainNotDrawn.ts`): the surface is drawn as the default material. The graph of each copy it
 * makes is told to `copied`: the world claims what is said of it (`claimGraph`).
 */
export function createWorldMaterials(
  notDrawn: MaterialsState['notDrawn'] = () => {},
  domainNotDrawn: MaterialsState['domainNotDrawn'] = () => {},
  copied: MaterialsState['copied'] = () => {},
) {
  const state: MaterialsState = {
    entries: new Map(),
    sources: new Map(),
    known: new WeakMap(),
    repainted: new Map(),
    counts: { duplicates: 0 },
    ids: 0,
    said: new Set(),
    domainsSaid: new Set(),
    notDrawn,
    domainNotDrawn,
    copied,
  }
  const { entries, repainted } = state
  return joined({
    counts: state.counts,
    entryOf: (material: Material): MaterialEntry => entryOf(state, material),
    /** Writes the values of `material`'s graph into its entry in place, when they alone moved
     *  (`writeValues`): false where it must be read again (`entryOf`). */
    writeValues: (material: Material) => writeValues(state, material),
    /** Whether an entry was repainted since the last take (`takeRepainted`). */
    get repaintPending() {
      return repainted.size > 0
    },
    /** The surface `entry` is worn as by the triangles `drawn` (`surfaceFor`). */
    surfaceOf: (entry: MaterialEntry, drawn: DrawnReading, twoSided: boolean) =>
      surfaceFor(entry, drawn, twoSided),
    /** Writes the repainted entries into the surfaces built for them, then has `refresh` — the
     *  open session, if any — read them again: once, with the surfaces whose alpha moved the same
     *  way, and once more, no value, for each other way (`AlphaChange`). False when the session
     *  cannot. */
    repaint: (painted: readonly RepaintedEntry[], refresh?: Refresh) =>
      repaintSurfaces(painted, refresh),
    /** The entries repainted since the last call, handed over once; `values` false when only
     *  their textures moved — a picture, a sampling, a placement —, which no value reads;
     *  `alpha` when their alpha mode or cutoff moved. */
    takeRepainted(): RepaintedEntry[] {
      const taken = [...repainted].map(([entry, done]) => ({ entry, ...done }))
      repainted.clear()
      return taken
    },
    /** Forgets the entries no session and no mesh uses any more, their surfaces given back. */
    keep: (used: ReadonlySet<MaterialEntry>) => keepUsed(state, used),
    /** The world is gone: every surface it built is given back. */
    dispose() {
      release(entries.values())
      entries.clear()
    },
  })
}

/** What a world's material table holds (`createWorldMaterials`). */
export type MaterialsState = {
  entries: Map<string, MaterialEntry>
  /** The material objects each entry was last resolved from. */
  sources: Map<MaterialEntry, Set<Material>>
  /** The entry each material object was last read into, at its version: a material read again
   *  unchanged is neither a new entry nor a fold, and its key is not built again. */
  known: WeakMap<Material, { version: number; entry: MaterialEntry }>
  /** The entries repainted since the last take, each with whether its values were written and,
   *  when its cutoff moved, its alpha mode before the first repaint and after the last. */
  repainted: Map<MaterialEntry, Repaint>
  counts: { duplicates: number }
  ids: number
  /** The parameters no surface draws (`sayNotDrawnOnce`) the table has said, and whom it says them
   *  to: the world's channel, each by name and why. */
  said: Set<string>
  notDrawn: (parameter: string, reason: string) => void
  /** The domains no surface draws (`domainNotDrawnOf`) the table has said, and whom it says them
   *  to. */
  domainsSaid: Set<string>
  domainNotDrawn: (domain: string, reason: string) => void
  /** Told the graph of each copy the table makes. */
  copied: (graph: MaterialGraph) => void
}

/** Forgets the entries of `state` that `used` does not hold — their sources and their repaint with
 *  them —, their surfaces given back. */
function keepUsed(state: MaterialsState, used: ReadonlySet<MaterialEntry>) {
  const { entries, sources, repainted } = state
  const dropped: MaterialEntry[] = []
  for (const [key, entry] of entries)
    if (!used.has(entry)) {
      entries.delete(key)
      sources.delete(entry)
      repainted.delete(entry)
      dropped.push(entry)
    }
  release(dropped)
}

/** Says each parameter `material` holds that no surface draws, and its domain where no surface
 *  draws it, once a table. */
function sayNotDrawn(state: MaterialsState, material: Material) {
  sayNotDrawnOnce(material, state.said, state.notDrawn)
  const domain = domainNotDrawnOf(material)
  if (domain && !state.domainsSaid.has(domain.domain)) {
    state.domainsSaid.add(domain.domain)
    state.domainNotDrawn(domain.domain, domain.reason)
  }
}

/** The entry `material` resolves to: its own, repainted in place when it can be, or the one of
 *  its parameters, made when none is. */
function entryOf(state: MaterialsState, material: Material): MaterialEntry {
  const { entries, sources, known } = state
  const last = known.get(material)
  // An entry `keep` dropped is no longer the table's: the material is read again.
  const held = last && entries.get(last.entry.key) === last.entry ? last.entry : null
  if (held && last!.version === material.version) return held
  sayNotDrawn(state, material)
  const key = materialKey(material)
  if (held && held.key !== key && repaint(state, material, held, key)) {
    known.set(material, { version: material.version, entry: held })
    return held
  }
  let entry = entries.get(key)
  if (!entry) {
    entry = {
      id: state.ids++,
      key,
      material: heldMaterialCopy(material),
      surfaces: [],
      variants: [],
    }
    entries.set(key, entry)
    if (entry.material.graph) state.copied(entry.material.graph)
  } else if (last?.entry !== entry) state.counts.duplicates++
  if (last && last.entry !== entry) sources.get(last.entry)?.delete(material)
  const from = sources.get(entry) ?? new Set<Material>()
  sources.set(entry, from.add(material))
  known.set(material, { version: material.version, entry })
  return entry
}

/**
 * Writes the values of `material`'s graph into the entry it resolved to, when they alone moved
 * since it was read (`GraphStore.set`, a parameter collection's write): its program and its layout
 * are those of the entry, which it alone wears, repainted in place — no key built, nothing said,
 * no mesh read again. Its key named the values it held: it is let go, so that no other material
 * resolves to them, and the material's next read keys it again (`repaint`). True once written, or
 * when another wearer's word already wrote them; false where the material must be read again
 * (`entryOf`): never read, written otherwise since, or sharing its entry.
 */
function writeValues(state: MaterialsState, material: Material) {
  const { entries, sources, known, repainted } = state
  const last = known.get(material)
  if (!last || entries.get(last.entry.key) !== last.entry) return false
  if (last.version === material.version) return true
  const { entry } = last
  const only = sources.get(entry)
  if (last.version !== material.version - 1 || only?.size !== 1 || !only.has(material)) return false
  // A value the material dropped that its entry cannot drop in place: read again.
  if (!dropsGraphValues(entry.material, material)) return false
  known.set(material, { version: material.version, entry })
  if (!writeGraphValues(entry.material, material)) return true
  entries.delete(entry.key)
  entries.set((entry.key = `values:${entry.id}`), entry)
  repainted.set(entry, { ...repainted.get(entry), values: true })
  return true
}
