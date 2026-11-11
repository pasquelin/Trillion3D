// What a surface's passes read of it (`materialReadProbe.ts`): the words of its material record
// (`writeMaterialRecord`) and of its lobe extension (`writeLobeRecord`), written as the material
// table writes them for it — a graph it wears given its word, which turns every factor and map of
// the record to the value that changes nothing, wired or not (`materialRecord.ts`, `lobeRecord.ts`)
// —, and the members the passes read off the surface itself: the blend's plans, a see-through
// surface's shadows, the graph's program, the tessellation. Each is read only in the states whose
// passes read it (`materialReadReaders.ts`): a field is read where one of its values changes a word
// read there. A word is held as the number of its value (`idOf`), so a state costs a number a word.
import type { Texture as WorldTexture } from '../../../packages/sdk-core/src/world/texture/texture.ts'
import type { Texture } from '../../../packages/sdk-core/src/texture/contract.ts'
import {
  GRAPH_OUTPUTS,
  GRAPH_SHADING_MODELS,
  type GraphOutput,
} from '../../../packages/sdk-core/src/world/material/graph/outputs.ts'
import type { PageSurface } from '../../../packages/sdk-browser/src/geometry/pages/surface.ts'
import {
  MATERIAL_FLAG,
  MATERIAL_RECORD,
  MATERIAL_RECORD_WORDS,
} from '../../../packages/sdk-browser/src/materials/table/materialLayout.ts'
import { writeMaterialRecord } from '../../../packages/sdk-browser/src/materials/table/materialRecord.ts'
import {
  LOBE_RECORD_TEXELS,
  writeLobeRecord,
} from '../../../packages/sdk-browser/src/materials/table/lobeRecord.ts'
import { hasPhysicalLobes } from '../../../packages/sdk-browser/src/materials/surface/physicalLobes.ts'
import { maskClipValue } from '../../../packages/sdk-browser/src/materials/graph/maskProgram.ts'
import {
  CLOUD_FOG_MODEL_BIT,
  FOG_FREE_MODEL_BIT,
  MODEL_WORD,
  SURFACE_MODEL_MASK,
} from '../../../packages/sdk-browser/src/materials/surface/surfaceModelWord.ts'
import {
  FLAG_READERS,
  MEMBER_READERS,
  MODEL_READERS,
  RECORD_READERS,
  reads,
  type WordReading,
} from './materialReadReaders.ts'

export type { WordReading } from './materialReadReaders.ts'

/** How `surface`, of a material that names the shading model `model`, is read by its passes. */
export function readingOf(surface: PageSurface, model: unknown): WordReading {
  const outputs = surface.graph?.outputs as Partial<Record<GraphOutput, unknown>> | undefined
  const wired = outputs
    ? (Object.keys(GRAPH_OUTPUTS) as GraphOutput[]).filter((name) => outputs[name] !== undefined)
    : undefined
  const blended = surface.transparent && !surface.sky
  const mode = surface.blending
  const masked = surface.alphaTest > 0 || wired?.includes('opacityMask') === true
  return {
    blend: blended ? (mode === 'normal' ? 'blend' : mode) : masked ? 'mask' : 'opaque',
    lit: surface.lit && surface.shadingModel !== GRAPH_SHADING_MODELS.unlit,
    translucent: blended || surface.transmission > 0,
    transmits: surface.transmission > 0,
    twoSided: surface.side === 'double',
    dashed: surface.dashSize !== undefined,
    ...(surface.shadingModel === undefined ? {} : { model: String(model) }),
    ...(wired ? { wired } : {}),
  }
}

const ints = new Uint32Array(MATERIAL_RECORD_WORDS)
const lobeInts = new Uint32Array(LOBE_RECORD_TEXELS * 4)
/** The record's fields by their first word, in order, each to where the next begins, but the
 *  packed ones. */
const SPANS = Object.entries(MATERIAL_RECORD.at)
  .sort(([, a], [, b]) => a - b)
  .map(([name, at], i, all): [string, number, number] => [name, at, all[i + 1]?.[1] ?? ints.length])
  .filter(([name]) => name !== 'model' && name !== 'flags')
/** The model word's fields, its lane read apart (`MODEL_READERS`). */
const MODEL_FIELDS = Object.entries(MODEL_WORD).filter(([name]) => name !== 'lane')
const LANE: readonly [string, number][] = [
  ['laneModel', SURFACE_MODEL_MASK],
  ['fogFree', FOG_FREE_MODEL_BIT],
  ['cloudFog', CLOUD_FOG_MODEL_BIT],
]

/** The reader of each word `wordsOf` gives, in its order: the lobe extension's, each of the
 *  record's, the model word's fields, the flags' bits and the members'. */
const READERS = [
  ...Array.from(lobeInts, () => RECORD_READERS.lobes),
  ...SPANS.flatMap(([name, at, end]) =>
    Array.from({ length: end - at }, () => RECORD_READERS[name as keyof typeof RECORD_READERS]),
  ),
  ...MODEL_FIELDS.map(([name]) => MODEL_READERS[name]!),
  ...LANE.map(([name]) => MODEL_READERS[name]!),
  ...Object.keys(MATERIAL_FLAG).map((name) => FLAG_READERS[name as keyof typeof MATERIAL_FLAG]),
  ...Object.values(MEMBER_READERS),
]

/** Whether the passes of a surface read as `reading` read the word at `index` (`wordsOf`). */
export const readsWord = (index: number, reading: WordReading) => reads(READERS[index]!, reading)

/** The number of each value a word has held, in the order first held: what a state keeps of a word
 *  (`idOf`). */
const IDS = new Map<string, number>()

/** The number of a word's value: one for each value — a number, nothing, or a member's value as its
 *  text, the probe's texture named —, so that two words are equal where their numbers are. */
function idOf(value: unknown) {
  const text =
    typeof value === 'number'
      ? String(value)
      : value === undefined
        ? 'none'
        : JSON.stringify(value, (_key, held: unknown) =>
            (held as { isTexture?: boolean })?.isTexture ? '#texture' : held,
          )
  let id = IDS.get(text)
  if (id === undefined) IDS.set(text, (id = IDS.size))
  return id
}

/**
 * The words the passes read of `surface`, in the order of their readers (`READERS`), each as the
 * number of its value (`idOf`): its lobe extension's (zeros without a lobe), its record's, its model
 * word's fields and its flags' bits apart, and the members a pass reads off it (`MEMBER_READERS`).
 * Its maps are `texture`, held at slot one of both atlases; a graph it wears is given its word, its
 * mask's clip where it wires one (`writeGraphRecord`).
 */
export function wordsOf(surface: PageSurface, texture: WorldTexture): Int32Array {
  const held = texture as unknown as Texture
  const layers = { mapLayer: new Map([[held, 1]]), dataLayer: new Map([[held, 1]]) }
  const { graph } = surface
  const lobed = hasPhysicalLobes(surface)
  const clip = graph?.outputs.opacityMask !== undefined ? maskClipValue(surface) : undefined
  writeMaterialRecord(ints, 0, surface, layers, lobed ? 1 : 0, {
    word: graph ? 1 : 0,
    channels: 0,
    clip: graph ? clip : undefined,
  })
  if (lobed) writeLobeRecord(lobeInts, 0, surface, layers, graph !== undefined)
  else lobeInts.fill(0)
  const words = new Int32Array(READERS.length)
  let at = 0
  const push = (value: unknown) => (words[at++] = idOf(value))
  for (const value of lobeInts) push(value)
  for (const [, start, end] of SPANS) for (let i = start; i < end; i++) push(ints[i])
  const model = ints[MATERIAL_RECORD.at.model]!
  for (const [, { shift, bits }] of MODEL_FIELDS) push((model >>> shift) & ((1 << bits) - 1))
  for (const [, mask] of LANE) push(model & mask)
  const flags = ints[MATERIAL_RECORD.at.flags]!
  for (const bit of Object.values(MATERIAL_FLAG)) push(flags & bit)
  for (const name of Object.keys(MEMBER_READERS))
    push((surface as unknown as Record<string, unknown>)[name])
  return words
}
