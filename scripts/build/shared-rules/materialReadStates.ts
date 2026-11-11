// The states the table of the materials' reads (`materialReads.ts`) reads a kind in — fresh or
// holding one switch, on each shading model, each blend and both, or wearing a graph —, folded where
// the engine makes the same of them: kinds whose materials it resolves alike, and the shading models
// of a kind whose surfaces it draws alike.
import {
  MATERIAL_BOOKKEEPING,
  type Material,
} from '../../../packages/sdk-core/src/world/material/material.ts'
import type { MaterialParameters } from '../../../packages/sdk-core/src/world/material/materialParameters.ts'
import type { Texture } from '../../../packages/sdk-core/src/world/texture/texture.ts'
import { KIND_FAMILIES } from '../../../packages/sdk-core/src/world/material/surfaceFamily.ts'
import { FIELD_KINDS } from '../../../packages/sdk-core/src/world/fields/fieldTables.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { GRAPH_SETTINGS } from '../../../packages/sdk-core/src/world/material/graph/fieldOutputs.ts'
import { GRAPH_OUTPUTS } from '../../../packages/sdk-core/src/world/material/graph/outputs.ts'
import { MAKERS } from './objectMakers.ts'
import {
  KIND_PRIMITIVES,
  readState,
  sameWords,
  stateKey,
  type Probes,
  type Read,
} from './materialReadProbe.ts'
import { READING_FIELDS } from './materialReadFields.ts'

/** A colour no material starts with. */
export const PROBE_COLOUR: [number, number, number] = [0.25, 0.5, 0.75]

/** The values that switch a part of a surface on, which no switch or word does: a glow (its
 *  intensity), the cloth — its amount and its roughness both, which it needs (`hasCloth`), and its
 *  roughness alone, which its amount turns on (its fuzz colour, amount and maps) —, a declared
 *  specular (its map), a transmission (its refraction, its volume) and a height map that fades (its
 *  magnitude, centre and fades). Each is a state even where it changes nothing alone. */
const valueSwitches = (texture: Texture): readonly MaterialParameters[] => [
  { emissive: PROBE_COLOUR },
  { sheen: 0.5, sheenRoughness: 0.5 },
  { sheenRoughness: 0.5 },
  { specularIntensity: 0.5 },
  { transmission: 0.5 },
  { displacementMap: texture, displacementFadeStart: 8, displacementFadeEnd: 2 },
]

/** The switches a field of `kind` may be read under alone, the kind otherwise fresh: none, each value
 *  of each switch and word of the fields by name that its fresh material does not hold — its sides,
 *  a sky, a blend… —, and the values that switch a part on (`valueSwitches`); and of them, `gates`:
 *  none, those of the fields its reading is made of (`GATES`) and those that switch a part on. A
 *  shading model is a state of its own (`modelGroups`), never a switch. */
export function switchesOf(kind: string, texture: Texture) {
  const fresh = MAKERS.Material.make(kind)
  const held = fresh.object as Material
  const all: MaterialParameters[] = [{}]
  const gates: MaterialParameters[] = [{}]
  for (const [name, fieldKind] of Object.entries(FIELD_KINDS.Material)) {
    const values =
      fieldKind === 'boolean' ? [true, false] : Array.isArray(fieldKind) ? fieldKind : []
    if (name !== 'shadingModel')
      for (const value of values)
        if (held[name] !== value) {
          all.push({ [name]: value })
          if (GATES.has(name)) gates.push({ [name]: value })
        }
  }
  fresh.release()
  const values = valueSwitches(texture)
  return { all: [...all, ...values], gates: [...gates, ...values], values: new Set(values) }
}

/** The fields a surface's reading is made of beside its kind: its wireframe, which draws its faces as
 *  lines (`surface.ts`, `SurfaceReading`), and those how its passes read its words is made of
 *  (`READING_FIELDS`: its sides and its sky, which its record reads it by, its model and its
 *  blend). */
const GATES: ReadonlySet<string> = new Set(['wireframe', ...READING_FIELDS])

/** The blends a surface is drawn with beside the opaque one: masked, blended, composited, held out
 *  (`WordReading.blend`) and transmitted (`blendOf`) — each a switch of its own too, over a shading
 *  model; the other modes are switches of `blending` (`switchesOf`). */
const BLENDS: readonly MaterialParameters[] = [
  { alphaTest: 0.5 },
  { transparent: true },
  { transparent: true, blending: 'alphaComposite' },
  { transparent: true, blending: 'alphaHoldout' },
  { transmission: 0.5 },
]

/** The graphs a surface of a kind that draws one is read wearing: one that wires the outputs whose
 *  wires the settings only a graph reads act on (`GRAPH_SETTINGS`) but its mask, and one that wires
 *  its mask too — any other output unwired, at its default. */
export function wornGraphs(): MaterialParameters[] {
  const outputs = [...new Set(Object.values(GRAPH_SETTINGS))]
  return [false, true].map((masked) => {
    const graph = material.graph('surface')
    for (const name of outputs)
      if (masked || name !== 'opacityMask') {
        const width = Number(GRAPH_OUTPUTS[name].type.slice(1))
        graph.output(name, graph.constant(...PROBE_COLOUR.slice(0, width)))
      }
    return { graph } as MaterialParameters
  })
}

/** A sky, drawn opaque by the sky pass whatever its blend: a look of its own a model is read in. */
const SKY: MaterialParameters = { sky: true }

/**
 * The states `kind` is read in, each once: fresh or holding one switch (`switchesOf`) or, on a
 * surface, one blend (`BLENDS`); and each shading model of `models` (`modelGroups`), each of them on
 * each blend and as a sky, each gate and each blend, each graph of `graphs` the kind draws, each
 * holding another gate or blend — a sky's mask, a model's sides, a blended cloth, a masked graph. A
 * switch that changes nothing the engine makes of the state it is written over, read or not — a
 * post-process material's stencil on a surface — is no state of its own, but a value that switches
 * a part on, which may need another (`valueSwitches`).
 */
export function* statesOf(
  kind: string,
  models: readonly MaterialParameters[],
  graphs: readonly MaterialParameters[],
  p: Probes,
) {
  const fresh = readState(kind, {}, p)
  const blends = fresh?.reading !== undefined ? BLENDS : []
  const { all, gates, values } = switchesOf(kind, p.texture)
  const seen = new Set<string>()
  const pairs = [...gates.slice(1), ...blends]
  const looks = blends.length ? [...blends, SKY] : []
  const joint = models.flatMap((model) => looks.map((look) => ({ ...look, ...model })))
  const bases = [...models, ...joint, ...pairs, ...graphs].filter(
    (base) => !sameWords(readState(kind, base, p), fresh),
  )
  const plans: [MaterialParameters, MaterialParameters[]][] = [
    [{}, [...all, ...blends]],
    ...bases.map((base): [MaterialParameters, MaterialParameters[]] => [base, [{}, ...pairs]]),
  ]
  for (const [base, switches] of plans)
    for (const switched of switches) {
      const state: MaterialParameters = { ...switched, ...base }
      const key = stateKey(kind, state, p)
      if (seen.has(key)) continue
      seen.add(key)
      if (
        switched === switches[0] ||
        values.has(switched) ||
        !sameWords(readState(kind, state, p), readState(kind, base, p))
      )
        yield state
    }
}

/** The signature of each kind, made once (`signature`). */
const SIGNATURES = new Map<string, string>()

/** What the engine's resolves read of a kind beside a material's fields: the family it names
 *  (`KIND_FAMILIES`, a physical kind else), the primitive its object draws, whether its line is
 *  dashed, and its domain; and the fields its fresh material holds. Made once a kind. */
function signature(kind: string) {
  const made = SIGNATURES.get(kind)
  if (made !== undefined) return made
  const fresh = MAKERS.Material.make(kind)
  const m = fresh.object as Material
  const fields = Object.entries(m).filter(
    ([name]) => name !== 'kind' && !MATERIAL_BOOKKEEPING.has(name),
  )
  const family = KIND_FAMILIES[kind] ?? 'physical'
  const read = [family, KIND_PRIMITIVES[kind] ?? 'triangles', kind === 'lineDashed', m.domain]
  fresh.release()
  const text = JSON.stringify([...read, fields])
  SIGNATURES.set(kind, text)
  return text
}

/** Whether a material of `kind` is resolved as one of `other` written the same: both of one
 *  signature (`signature`) — a fresh `meshStandard`, `meshPhysical` and `shader` are one. */
export const kindsAlike = (kind: string, other: string) => signature(kind) === signature(other)

/** The group of the kind's fresh state: its own shading model and the models read as it. */
const OWN = 'own'

/**
 * The shading models of `kind`, grouped by what the engine makes of a fresh material of the kind
 * written each: a surface reads a model by the number its record holds (`shadingModelOfName`), so
 * two models it draws alike fresh it draws alike in every state. `others` are the states of one
 * model of each group but the kind's own, `values` one model of each group, `groupOf` names a
 * state's group by its model, and `names` lists every model, none where every model reads as the
 * kind's own.
 */
export function modelGroups(kind: string, p: Probes) {
  const reps: { name: string; read: Read | undefined }[] = [
    { name: OWN, read: readState(kind, {}, p) },
  ]
  const groups = new Map<string, string>()
  const names = FIELD_KINDS.Material.shadingModel as readonly string[]
  for (const name of names) {
    const read = readState(kind, { shadingModel: name } as MaterialParameters, p)
    const same = reps.find((rep) => sameWords(rep.read, read))
    if (!same) reps.push({ name, read })
    groups.set(name, same?.name ?? name)
  }
  const groupOfName = (name: string) => groups.get(name) ?? OWN
  const own = names.find((name) => groupOfName(name) === OWN)
  return {
    names: reps.length > 1 ? names : [],
    /** A model of each group: what writing any model of the group does. */
    values: [...(own ? [own] : []), ...reps.slice(1).map(({ name }) => name)],
    others: reps.slice(1).map(({ name }) => ({ shadingModel: name }) as MaterialParameters),
    groupOfName,
    groupOf: (state: MaterialParameters) =>
      state.shadingModel === undefined ? OWN : groupOfName(state.shadingModel),
  }
}
