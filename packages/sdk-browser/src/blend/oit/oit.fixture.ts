// The fragment twins, the spill, the key-ordered walk and the insertion of the sorted translucency, shared by their tests.
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import {
  oitHeadWords,
  oitPoolWords,
  OIT_HEADER_SPILL_LIGHT,
  OIT_HEADER_SPILL_SAT,
  OIT_HEADER_SPILL_TRANS,
  OIT_GLOBAL_WORDS,
  OIT_HEADER_WORDS,
  OIT_NODE_WORDS,
  OIT_SLOT_WORDS,
} from './oitLayout.ts'
import { OIT_PACK_WGSL } from './oitWgsl.ts'
import { OIT_WALK_WGSL } from '../../modules/sortedTranslucency/oitCombineWgsl.ts'

export type Frag = { colour: number[]; depth: number; trans: number[] }

export interface SpillTwin {
  oitSpillLightFixed: (c: number[], key: number[]) => number[]
  oitSpillTransFixed: (t: number[], key: number[]) => number[]
  oitSpillLightOf: (w: number[], flags: number) => number[]
  oitSpillTransOf: (w: number[], flags: number) => number[]
}
export const spillTwin = shaderRun<SpillTwin>(
  wgslModule(OIT_PACK_WGSL),
  ['oitSpillLightFixed', 'oitSpillTransFixed', 'oitSpillLightOf', 'oitSpillTransOf'],
  {},
)

/** The spill as the atomic adds make it: sums of fixed points (each rounded by the hash of the fragment's order key pair), the flag of a sum that wrapped past its 32 bits, in any order. */
export function spilled(
  fragments: readonly { colour: number[]; trans: number[]; key: number[] }[],
) {
  const sums = [0, 0, 0, 0, 0, 0]
  let flags = 0
  for (const f of fragments) {
    const steps = [
      ...spillTwin.oitSpillLightFixed(f.colour, f.key),
      ...spillTwin.oitSpillTransFixed(f.trans, f.key),
    ]
    steps.forEach((step, k) => {
      if (step === 0) return
      const old = sums[k]!
      sums[k] = (old + step) >>> 0
      if (sums[k]! < old) flags |= 1 << k
    })
  }
  return { light: sums.slice(0, 3), trans: sums.slice(3), flags }
}

/** The reference's multi-layer insertion, fragment by fragment in the order its raster-ordered view gives them, as it is written. */
export function mlab(fragments: readonly Frag[], samples: number, threshold: number) {
  const kept: Frag[] = []
  for (const fragment of fragments) {
    let cur = fragment
    const count = kept.length
    if (count > 0) {
      const last = kept[count - 1]!
      if (cur.depth > last.depth && last.trans.every((t) => t < threshold)) continue
    }
    for (let j = 0; j < count; j++) {
      if (cur.depth < kept[j]!.depth) [kept[j], cur] = [cur, kept[j]!]
    }
    if (count >= samples) {
      const last = kept[samples - 1]!
      kept[samples - 1] = {
        colour: last.colour.map((c, i) => Math.fround(c + last.trans[i]! * cur.colour[i]!)),
        trans: last.trans.map((t, i) => Math.min(Math.max(Math.fround(t * cur.trans[i]!), 0), 1)),
        depth: Math.min(last.depth, cur.depth),
      }
    } else kept.push(cur)
  }
  return kept
}

export interface KeyedFrag extends Frag {
  key: number
  tri?: number
}
export interface Walk {
  oitWalk: (header: number, arrived: number, samples: number) => void
  oitHeaderAt: (pix: number) => number
  packWord: (c: number[]) => number
  keptAt: (i: number) => Frag
  keptCount: () => number
  reset: () => void
}
export const walkProgram = `${wgslModule(OIT_WALK_WGSL)}
fn packWord(c:vec3f)->u32{return oitPack(c);}
fn keptAt(i:u32)->OitFrag{return oitKept[i];}
fn keptCount()->u32{return oitCount;}
fn reset(){oitCount=0u;}
`

/** The buffers of one pixel keeping `samples` fragments, `low` slots in the head: the fragments put in as the stage that collects puts them, in the order given: the first take the slots, the others the pool, linked at its head. */
export function collected(
  arrival: readonly KeyedFrag[],
  samples: number,
  low: number,
  pack: Walk['packWord'],
  spill?: ReturnType<typeof spilled>,
) {
  const nodes = Math.max(arrival.length, 1)
  const head = new Uint32Array(oitHeadWords(1, low))
  const pool = new Uint32Array(oitPoolWords(1, samples, low, nodes))
  const header = OIT_GLOBAL_WORDS
  let used = 0
  arrival.forEach((f, taken) => {
    head[header + 1] = taken + 1
    let words = head
    let at = header + OIT_HEADER_WORDS + taken * OIT_SLOT_WORDS
    if (taken >= samples) {
      const node = ++used
      words = pool
      at = (samples - low) * OIT_SLOT_WORDS + (node - 1) * OIT_NODE_WORDS
      pool[at + 5] = head[header]!
      head[header] = node
    } else if (taken >= low) {
      words = pool
      at = (taken - low) * OIT_SLOT_WORDS
    }
    new Float32Array(words.buffer)[at] = f.depth
    words[at + 1] = pack(f.colour)
    words[at + 2] = pack(f.trans)
    words[at + 3] = f.key
    words[at + 4] = f.tri ?? 0
  })
  head[0] = used
  if (spill) {
    spill.light.forEach((w, c) => (head[header + OIT_HEADER_SPILL_LIGHT + c] = w))
    spill.trans.forEach((w, c) => (head[header + OIT_HEADER_SPILL_TRANS + c] = w))
    head[header + OIT_HEADER_SPILL_SAT] = spill.flags
  }
  return { head, pool, nodes }
}

export function randomFragments(count: number, random: () => number) {
  const levels = [0.25, 0.5, 0.75, 1, 0.125]
  // Paint order: the keys rise; the depths do not follow them.
  // Three primitives of a key share it, told apart by the triangle's rank: the order is the pair's, whatever chunk or run a pair falls at the end of.
  return Array.from({ length: count }, (_, i): KeyedFrag => ({
    key: Math.floor(i / 3) + 1,
    tri: i % 3,
    depth: -Math.fround(random()),
    colour: [levels[Math.floor(random() * 5)]!, 0.5, levels[Math.floor(random() * 5)]!],
    trans: [0.5, levels[Math.floor(random() * 5)]!, 0.75],
  }))
}
