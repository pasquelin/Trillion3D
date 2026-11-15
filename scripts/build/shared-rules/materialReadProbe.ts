// What the engine makes of one material (`materialReads.ts`), read through its own resolves: the
// words the passes of a mesh wearing it read (`wordsOf`) — of the surface the world's material table
// builds for it (`createWorldMaterials`: its entry, of the material's key, and the surface the
// triangles it draws wear) — and how they read them (`WordReading`), the triangles that mesh draws
// (`drawnTriangles`, of the fields `drawnOptionsOf` names) and its body's matter (`physicsMatterOf`);
// for a kind of another domain, its domain's own resolve (`DOMAIN_READS`). Two materials whose passes
// read the same words alike are drawn alike (`sameDrawn`).
import type { Material } from '../../../packages/sdk-core/src/world/material/material.ts'
import type { MaterialParameters } from '../../../packages/sdk-core/src/world/material/materialParameters.ts'
import type { MaterialDomain } from '../../../packages/sdk-core/src/contracts/volumeMaterial.ts'
import { Texture } from '../../../packages/sdk-core/src/world/texture/texture.ts'
import { BufferAttribute } from '../../../packages/sdk-core/src/world/buffer/attribute.ts'
import { sphere } from '../../../packages/sdk-core/src/world/geometry/basic.ts'
import {
  drawnTriangles,
  type DrawnTriangles,
} from '../../../packages/sdk-core/src/world/geometry/drawn.ts'
import type { Primitive } from '../../../packages/sdk-core/src/world/object/mesh.ts'
import { physicsMatterOf } from '../../../packages/sdk-core/src/physics/kit.fixture.ts'
import { blendableOf } from '../../../packages/sdk-core/src/world/material/postProcessMaterial.ts'
import { createWorldMaterials } from '../../../packages/sdk-browser/src/session/world/materials/materials.ts'
import { drawnOptionsOf } from '../../../packages/sdk-browser/src/session/world/cuts.ts'
import { drawnBlending } from '../../../packages/sdk-browser/src/materials/surface/materialBlending.ts'
import { decalFields } from '../../../packages/sdk-browser/src/session/world/decals.ts'
import { lightFunctionTextures } from '../../../packages/sdk-browser/src/lighting/lightFunction/graphSlot.ts'
import { entryOf } from '../../../packages/math/src/sequence/counts.ts'
import { MAKERS } from './objectMakers.ts'
import { readingOf, readsWord, wordsOf, type WordReading } from './materialReadWords.ts'

/** The primitive each kind is drawn as by the object made for it (`object.points`, `object.line`,
 *  `object.sprite`): faces for any other. */
export const KIND_PRIMITIVES: Readonly<Record<string, Primitive>> = {
  points: 'points',
  line: 'lineSegments',
  lineDashed: 'lineSegments',
  sprite: 'sprite',
}

/** What the engine makes of a material: what its domain reads and its body's matter, and how the
 *  passes of its surface read its words — none for a kind of another domain. */
export type Read = { read: unknown; matter: unknown; reading?: WordReading }

/** What a probe reads with: one texture for every map, a small sphere whose vertices carry colours
 *  (a material that asks for them is drawn tinted), the triangles drawn of each set of drawn
 *  options — the only fields of a material they read —, each named by the number of its drawing
 *  (`ids`, by its text), a world's material table, the reads of the states already read, by their
 *  key (`readState`), and the number of each graph a state wears (`stateKey`). */
function probes() {
  const texture = new Texture({ width: 2, height: 2 })
  const geometry = sphere(1, 4, 3)
  const count = geometry.attributes.position!.count
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(count * 3).fill(0.5), 3))
  const drawn = new Map<string, { triangles: DrawnTriangles | null; id: number }>()
  const ids = new Map<string, number>()
  const table = createWorldMaterials()
  const fresh = new Map<string, Readonly<Record<string, unknown>>>()
  const states = new Map<string, Read | undefined>()
  const graphs = new Map<object, number>()
  return { texture, geometry, drawn, ids, table, fresh, states, graphs }
}
export type Probes = ReturnType<typeof probes>

/** Runs `read` on fresh probes, their table and sphere given back after it. */
export function probing<T>(read: (p: Probes) => T): T {
  const p = probes()
  try {
    return read(p)
  } finally {
    p.table.dispose()
    p.geometry.dispose()
  }
}

/** A list of numbers as one plain list: what two drawings are compared by. */
const plain = (_key: string, value: unknown) =>
  ArrayBuffer.isView(value) ? Array.from(value as Float32Array) : value

/** The number of the triangles a mesh of `primitive` wearing `m` draws of the probe sphere. */
function drawnOf(m: Material, primitive: Primitive, p: Probes) {
  const options = drawnOptionsOf(m)
  const key = JSON.stringify([primitive, options])
  let drawn = p.drawn.get(key)
  if (!drawn) {
    const triangles = drawnTriangles(p.geometry, primitive, options)
    const text = JSON.stringify(triangles, plain)
    if (!p.ids.has(text)) p.ids.set(text, p.ids.size)
    p.drawn.set(key, (drawn = { triangles, id: p.ids.get(text)! }))
  }
  return drawn
}

/** What a mesh of `primitive` wearing `m` draws: the words its passes read of the surface the
 *  world's material table builds it for the triangles it draws (`wordsOf`), those triangles, and how
 *  the passes read them; refused where its passes refuse it. The table keeps nothing between two
 *  reads. */
function surfaceRead(m: Material, primitive: Primitive, p: Probes) {
  const { triangles, id } = drawnOf(m, primitive, p)
  const drawn = {
    lines: triangles?.lines,
    spriteRadius: triangles?.spriteRadius,
    colors: triangles?.colors,
  }
  try {
    const surface = p.table.surfaceOf(p.table.entryOf(m), drawn, false)
    // A blended surface the transparent pass refuses to draw (a transmission composed otherwise
    // than normally) is refused here as the pass refuses it.
    if (surface.transparent && !surface.sky)
      drawnBlending(surface.blending, surface.transmission > 0)
    return {
      read: { words: wordsOf(surface, p.texture), drawn: id },
      reading: readingOf(surface, m.shadingModel),
    }
  } finally {
    p.table.keep(new Set())
  }
}

/** What each domain's own resolve reads of a material: a surface's what its mesh draws, a
 *  volume's outputs (`volumeOutputs`), a post-process material's blendable (`blendableOf`), a
 *  decal's fields (`decalFields`, its graph aside), a light function's emission and maps
 *  (`lightFunctionTextures`). A mesh wearing one of the others is drawn as the default material. */
const DOMAIN_READS: Readonly<
  Record<MaterialDomain, (m: Material, p: Probes) => { read: unknown; reading?: WordReading }>
> = {
  surface: (m, p) => surfaceRead(m, KIND_PRIMITIVES[m.kind] ?? 'triangles', p),
  volume: (m) => ({ read: m.volumeOutputs() }),
  postProcess: (m) => ({ read: blendableOf(m) }),
  deferredDecal: (m) => ({ read: { ...decalFields(m), graph: undefined } }),
  lightFunction: (m) => ({
    read: { emission: m.surface().emissive, maps: lightFunctionTextures(m) },
  }),
}

/** What the engine makes of a fresh material of `kind` once `write` wrote it: what its domain reads,
 *  its body's matter and how its surface reads its fields, a refusal of its domain's resolve as one
 *  of its own; `undefined` where the write is refused (a map its kind never reads), or its body's
 *  matter. */
export function readMaterial(
  kind: string,
  write: (m: Material) => void,
  p: Probes,
): Read | undefined {
  const fresh = MAKERS.Material.make(kind)
  const m = fresh.object as Material
  try {
    write(m)
  } catch {
    fresh.release()
    return undefined
  }
  try {
    const matter = physicsMatterOf(m)
    try {
      return { ...DOMAIN_READS[m.domain](m, p), matter }
    } catch (refused) {
      return { read: { refused: String(refused) }, matter }
    }
  } catch {
    return undefined
  } finally {
    fresh.release()
  }
}

/** What a fresh material of `kind` holds. */
function freshFields(kind: string): Readonly<Record<string, unknown>> {
  const fresh = MAKERS.Material.make(kind)
  const held = { ...(fresh.object as Material) }
  fresh.release()
  return held
}

/** What a fresh material of `kind` holds (`freshFields`), made once a run. */
const freshOf = (kind: string, p: Probes) => entryOf(p.fresh, kind, freshFields)

/** The key of a state of `kind`: its parameters in their names' order, but those a fresh material of
 *  the kind holds — a state that writes a field its default is the state that does not —, the probe
 *  texture named, and a graph by its number (`Probes.graphs`), not its text. */
export function stateKey(kind: string, parameters: MaterialParameters, p: Probes) {
  const fresh = freshOf(kind, p)
  const written = Object.entries(parameters)
    .filter(([name, value]) => fresh[name] !== value)
    .sort(([a], [b]) => (a < b ? -1 : 1))
  const graphNumber = (graph: object) => {
    if (!p.graphs.has(graph)) p.graphs.set(graph, p.graphs.size)
    return `#graph${p.graphs.get(graph)}`
  }
  return `${kind}:${JSON.stringify(written, (key, value: unknown) =>
    (value as { isTexture?: boolean })?.isTexture
      ? '#texture'
      : key === 'graph' && typeof value === 'object' && value !== null
        ? graphNumber(value)
        : value,
  )}`
}

/** What the engine makes of a material of `kind` written `parameters`, read once a run: a state
 *  every field of it is written over, or a switch written over a state. */
export function readState(kind: string, parameters: MaterialParameters, p: Probes) {
  const key = stateKey(kind, parameters, p)
  if (!p.states.has(key))
    p.states.set(
      key,
      readMaterial(kind, (m) => Object.assign(m, parameters), p),
    )
  return p.states.get(key)
}

/** Whether two reads say the same: equal numbers, words and switches, lists and records of them,
 *  the same texture — the probes hold one. */
export function sameRead(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null)
    return Number.isNaN(a) && Number.isNaN(b)
  if (a instanceof Int32Array && b instanceof Int32Array)
    return a.length === b.length && a.every((word, i) => word === b[i])
  const keys = Object.keys(a)
  const other = b as Record<string, unknown>
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => sameRead((a as Record<string, unknown>)[key], other[key]))
  )
}

/** What a surface's passes read: the numbers of its words (`wordsOf`) and of its drawing. */
type SurfaceRead = { words: Int32Array; drawn: number }

/** Whether the passes of surfaces read as `ra` and `rb` draw `a` and `b` alike: they read the same
 *  words (`readsWord`), of the same values, and the same triangles. */
function sameSurface(a: SurfaceRead, b: SurfaceRead, ra: WordReading, rb: WordReading) {
  if (a.drawn !== b.drawn) return false
  for (let i = 0; i < a.words.length; i++) {
    const read = readsWord(i, ra)
    if (read !== readsWord(i, rb) || (read && a.words[i] !== b.words[i])) return false
  }
  return true
}

/** Whether the passes of a surface read as `reading` — each its own where none is given — draw `a`
 *  and `b` alike, and their bodies are of one matter; a kind of another domain, all its resolve
 *  reads. */
export const sameDrawn = (a: Read, b: Read, reading?: WordReading) =>
  sameRead(a.matter, b.matter) &&
  (a.reading && b.reading
    ? sameSurface(
        a.read as SurfaceRead,
        b.read as SurfaceRead,
        reading ?? a.reading,
        reading ?? b.reading,
      )
    : sameRead(a.read, b.read))

/** Whether the engine makes the same of `a` and `b`, every word its passes may read of them, read
 *  or not, and how they read them, alike. */
export const sameWords = (a: Read | undefined, b: Read | undefined) =>
  a === b ||
  (!!a &&
    !!b &&
    sameRead(a.read, b.read) &&
    sameRead(a.matter, b.matter) &&
    sameRead(a.reading, b.reading))
