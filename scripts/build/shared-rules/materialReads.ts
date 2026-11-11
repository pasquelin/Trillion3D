// What each kind of material reads (`../generate-shared-rules.ts`), read off the engine's own
// resolves as Unreal's material editor reads an input's activity off the domain, the blend and the
// shading model (`IsPropertyActive`): a fresh material of each kind (`objectMakers.ts`) is written
// every field it takes, in each of its states, and a field is read where one of its values changes
// a word the passes read in that state (`materialReadWords.ts`) — of its material record, its lobe
// extension, or the members a pass reads off its surface —, the triangles it draws or its body's
// matter, the kind fresh or holding one switch (`switchesOf`), a shading model, a blend, both, or a
// graph worn, and one switch. Printed into the LLM kit (`packages/sdk-core/src/llm/materialReads.ts`),
// which `generate:material-reads --check` holds to these resolves.
import type { Texture } from '../../../packages/sdk-core/src/world/texture/texture.ts'
import type { Material } from '../../../packages/sdk-core/src/world/material/material.ts'
import type { MaterialParameters } from '../../../packages/sdk-core/src/world/material/materialParameters.ts'
import type { MaterialKindReads, MaterialReads } from '../../../packages/sdk-core/src/llm/types.ts'
import {
  materialBlend,
  type MaterialBlendState,
} from '../../../packages/sdk-core/src/llm/materialBlend.ts'
import { FIELD_KINDS } from '../../../packages/sdk-core/src/world/fields/fieldTables.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import {
  FIELD_OUTPUTS,
  GRAPH_SETTINGS,
} from '../../../packages/sdk-core/src/world/material/graph/fieldOutputs.ts'
import { WORLD_SURFACE_MAPS } from '../../../packages/sdk-browser/src/session/world/materials/surface.ts'
import { NOT_DRAWN } from '../../../packages/sdk-browser/src/session/world/materials/notDrawn.ts'
import { MAKERS } from './objectMakers.ts'
import { probing, readState, sameWords, type Probes } from './materialReadProbe.ts'
import {
  PROBE_COLOUR,
  kindsAlike,
  modelGroups,
  statesOf,
  wornGraphs,
} from './materialReadStates.ts'
import { drawable, movers, readIn, type Field } from './materialReadFields.ts'
import type { WordReading } from './materialReadWords.ts'

/** A field's kind in the fields by name (`FIELD_KINDS`). */
type FieldKind = (typeof FIELD_KINDS.Material)[keyof typeof FIELD_KINDS.Material]

/** The fields by name a material takes, in their declared order: the parameters a kind may read. */
export const MATERIAL_PARAMETERS = Object.keys(FIELD_KINDS.Material)

/** The texture fields a kind may read: every map a world material declares, its surface's
 *  (`WORLD_SURFACE_MAPS`) and its relief's height map (`reliefOf`). Those the API takes that no
 *  surface draws are named apart (`NOT_DRAWN`). */
export const MATERIAL_MAPS: readonly string[] = [...WORLD_SURFACE_MAPS, 'displacementMap']

/** The values a field of `kind` is written with: a colour, three numbers — one whole, as a priority
 *  or a stencil reads only those, and zero, which turns off what a state's default turns on (the
 *  trace of a transmission's sun shadow) —, both switches, every name a word takes, a list of
 *  numbers. */
function valuesOf(kind: FieldKind): readonly unknown[] {
  if (kind === 'color') return [PROBE_COLOUR]
  if (kind === 'number') return [0.37, 3, 0]
  if (kind === 'boolean') return [true, false]
  if (Array.isArray(kind)) return kind
  const { numbers } = kind as { numbers: number }
  return [Array.from({ length: numbers }, (_, at) => 0.5 / 2 ** at)]
}

/** Each field a kind may read, with the values it is written with: the fields by name, then the
 *  maps, each written the probe's texture. */
export const fieldsOf = (texture: Texture): [string, readonly unknown[]][] => [
  ...Object.entries(FIELD_KINDS.Material).map(([name, kind]): [string, readonly unknown[]] => [
    name,
    valuesOf(kind as FieldKind),
  ]),
  ...MATERIAL_MAPS.map((name): [string, readonly unknown[]] => [name, [texture]]),
]

/** The blend a surface reading `reading` is drawn with, as the table names it (`materialBlend`): its
 *  passes' (`WordReading.blend`), or `'transmissive'` where it transmits and does not blend — drawn
 *  by the transparent pass, it reads its refraction and its see-through settings, and its opacity
 *  where it cuts at its alpha test. */
export const blendOf = (reading: WordReading) =>
  reading.translucent && (reading.blend === 'opaque' || reading.blend === 'mask')
    ? 'transmissive'
    : reading.blend

/** The blend `materialBlend` names for a fresh material of `kind` written `state`, from the fields
 *  it publishes alone. */
function publishedBlend(kind: string, state: MaterialParameters) {
  const fresh = MAKERS.Material.make(kind)
  const m = Object.assign(fresh.object as Material, state)
  try {
    return materialBlend(kind, m as unknown as MaterialBlendState)
  } finally {
    fresh.release()
  }
}

/** The set `key` of `sets`, made where it is not. */
const setOf = <K>(sets: Map<K, Set<string>>, key: K) => {
  const held = sets.get(key) ?? new Set<string>()
  sets.set(key, held)
  return held
}

/** Whether a surface of `kind` draws a graph: its passes read the graph it wears (`readingOf`). */
const drawsGraph = (kind: string, p: Probes) =>
  readState(kind, { graph: material.graph('surface') }, p)?.reading?.wired !== undefined

/** Whether a field of `kind` is a switch or a word (`FIELD_KINDS`). */
const switchField = (name: string) => {
  const kind = (FIELD_KINDS.Material as Readonly<Record<string, FieldKind>>)[name]
  return kind === 'boolean' || Array.isArray(kind)
}

/** The fields `kind` is written each of its states over (`fieldsOf`), at the values it takes and
 *  its surface's resolve draws, but those it cannot read: a field whose every value it refuses (a
 *  map it never reads), and a switch or a word none of whose values changes anything the engine
 *  makes of a fresh material of it, read or not — its resolves read it nowhere (`statesOf`). Its
 *  shading model is written one model of each group (`modelGroups`). */
function fieldsWritten(kind: string, models: readonly string[], p: Probes): Field[] {
  const fresh = readState(kind, {}, p)
  const read = (name: string, value: unknown) => readState(kind, { [name]: value }, p)
  const drawn = (name: string, value: unknown) => drawable(read(name, value), fresh)
  return fieldsOf(p.texture)
    .map(([name, values]): Field => [
      name,
      (name === 'shadingModel' ? models : values).filter((value) => drawn(name, value)),
    ])
    .filter(
      ([name, values]) =>
        values.length > 0 &&
        (!switchField(name) || values.some((value) => !sameWords(read(name, value), fresh))),
    )
}

/** The fields and maps in their declared order. */
const NAMES: readonly string[] = [...MATERIAL_PARAMETERS, ...MATERIAL_MAPS]

/** What each kind is probed with in a run, made once (`kindProbe`). */
const KIND_PROBES = new WeakMap<Probes, Map<string, ReturnType<typeof probeKind>>>()

/** What `kind` is probed with: its shading models' groups (`modelGroups`), the fields it is written
 *  (`fieldsWritten`) and those that move how its passes read its words (`movers`). */
function probeKind(kind: string, p: Probes) {
  const models = modelGroups(kind, p)
  const fields = fieldsWritten(kind, models.values, p)
  return { models, fields, moving: movers(kind, fields, p) }
}

/** What `kind` is probed with (`probeKind`), made once a run. */
function kindProbe(kind: string, p: Probes) {
  const kinds = KIND_PROBES.get(p) ?? new Map<string, ReturnType<typeof probeKind>>()
  KIND_PROBES.set(p, kinds)
  if (!kinds.has(kind)) kinds.set(kind, probeKind(kind, p))
  return kinds.get(kind)!
}

/** The fields a material of `kind` written `state` reads, every field it takes written (`readIn`). */
export function readsInState(kind: string, state: MaterialParameters, p: Probes) {
  const { fields, moving } = kindProbe(kind, p)
  const unwritten = readState(kind, state, p)!
  const open = new Set(fields.map(([name]) => name))
  return readIn({ kind, state, unwritten, moving }, fields, open, p)
}

/** What each state of `kind` reads, gathered: of the states that wear no graph, the fields each
 *  reads by its shading model's group, by its blend and by both, and of those that wear one, the
 *  fields read. */
function readsOf(kind: string, p: Probes) {
  const { models, fields, moving } = kindProbe(kind, p)
  const fresh = readState(kind, {}, p)
  const plain = new Set<string>()
  const worn = new Set<string>()
  const byModel = new Map<string, Set<string>>()
  const byBlend = new Map<string, Set<string>>()
  const byPair = new Map<string, Set<string>>()
  const graphs = drawsGraph(kind, p) ? wornGraphs() : []
  for (const state of statesOf(kind, models.others, graphs, p)) {
    const unwritten = readState(kind, state, p)
    if (!drawable(unwritten, fresh)) continue
    const group = models.groupOf(state)
    const blend = unwritten.reading && blendOf(unwritten.reading)
    if (blend && publishedBlend(kind, state) !== blend)
      throw new Error(`materialBlend names ${kind} ${JSON.stringify(state)} other than ${blend}`)
    const targets =
      state.graph !== undefined
        ? [worn]
        : [plain, setOf(byModel, group)].concat(
            blend ? [setOf(byBlend, blend), setOf(byPair, `${group} ${blend}`)] : [],
          )
    const open = new Set(
      fields.map(([name]) => name).filter((name) => !targets.every((t) => t.has(name))),
    )
    if (open.size)
      for (const name of readIn({ kind, state, unwritten, moving }, fields, open, p))
        for (const target of targets) target.add(name)
  }
  return { models, plain, worn, byModel, byBlend, byPair, graphs: graphs.length > 0 }
}

/** What `kind` reads, its row (`MaterialKindReads`): each field a value of which changes a word its
 *  passes read in a state of the kind — fresh or one switch (`switchesOf`), on its own shading model
 *  or another that reads otherwise (`modelGroups`), opaque or of another blend, or wearing a graph —;
 *  what each model, each blend and a worn graph leave unread of what it reads without one, and what a
 *  model and a blend leave unread together where it is not what each leaves apart. */
function kindReads(kind: string, p: Probes): MaterialKindReads {
  const { models, plain, worn, byModel, byBlend, byPair, graphs } = readsOf(kind, p)
  const row = new Set([...plain, ...worn])
  const unread = (read: Set<string> | undefined) =>
    NAMES.filter((name) => plain.has(name) && !read?.has(name))
  const axis = (names: readonly string[], of: (name: string) => Set<string> | undefined) => {
    const lists = names.map((name): [string, string[]] => [name, unread(of(name))])
    const left = lists.filter(([, names]) => names.length)
    return left.length ? Object.fromEntries(left) : undefined
  }
  const modelOf = (name: string) => byModel.get(models.groupOfName(name))
  const shadingModels = models.names.length > 1 ? axis(models.names, modelOf) : undefined
  const blends = byBlend.size ? axis([...byBlend.keys()], (name) => byBlend.get(name)) : undefined
  const joint: Record<string, Record<string, string[]>> = {}
  for (const [key, read] of byPair) {
    const [group, blend] = key.split(' ') as [string, string]
    const together = unread(read)
    const apart = new Set([...unread(byModel.get(group)), ...unread(byBlend.get(blend))])
    if (together.length !== apart.size || together.some((name) => !apart.has(name)))
      for (const name of models.names)
        if (models.groupOfName(name) === group) (joint[name] ??= {})[blend] = together
  }
  const graph = graphs ? unread(worn) : []
  return {
    parameters: MATERIAL_PARAMETERS.filter((name) => row.has(name)),
    maps: MATERIAL_MAPS.filter((name) => row.has(name)),
    ...(shadingModels ? { shadingModels } : {}),
    ...(blends ? { blends } : {}),
    ...(Object.keys(joint).length ? { joint } : {}),
    ...(graph.length ? { graph } : {}),
  }
}

/** For each output of a surface's graph, the fields and maps that stand for it (`FIELD_OUTPUTS`),
 *  and the settings only a graph reads (`GRAPH_SETTINGS`). */
function graphReads(): MaterialReads['graph'] {
  const outputs: Record<string, string[]> = {}
  for (const [field, stands] of Object.entries(FIELD_OUTPUTS))
    for (const output of stands) (outputs[output] ??= []).push(field)
  return { outputs, settings: { ...GRAPH_SETTINGS } }
}

/** The table: what each kind of material reads, what a graph changes of it, and what the API takes
 *  that no kind draws. Kinds a material of reads as another (`kindsAlike`) are read once. */
export function materialReads(): MaterialReads {
  const kinds = probing((p) => {
    const read = new Map<string, MaterialKindReads>()
    return MAKERS.Material.kinds().map((kind): [string, MaterialKindReads] => {
      const alike = [...read.keys()].find((other) => kindsAlike(kind, other))
      const reads = alike ? read.get(alike)! : kindReads(kind, p)
      // A state is a kind's alone: what a kind's states read is let go before the next is read.
      p.states.clear()
      read.set(kind, reads)
      return [kind, reads]
    })
  })
  return { kinds: Object.fromEntries(kinds), graph: graphReads(), notDrawn: { ...NOT_DRAWN } }
}
