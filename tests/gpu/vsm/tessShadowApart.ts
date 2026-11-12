// Where two worlds of one history part in the tessellated sheet's shadow proof (`tess-shadow.gpu.ts`), printed before its assertions. For a
// source, each of its three worlds of the tessellated sheet — `tess`, `again`, `again2` — prints what it rested on (`tessShadowRest.ts`);
// each pair compared — `tess` against `again`, `again` against `again2` — prints the pixels that differ (`apart`: their box, the second
// darker or brighter, their largest channel step binned, the first's level they lie at, a grid of where they are, a few with both colours),
// the fields of the two rests that differ, and where the two histories of images part, from the rest backwards (`partedHistory`).
import { pixelLuminance as lum } from './shadowScene.ts'
import type { Rest } from './tessShadowRest.ts'

/** The upper bounds of the bins a pixel's largest channel step falls in: 1, 2, 3 to 4, 5 to 8, 9 to 16, more. */
const STEP_BINS = [1, 2, 4, 8, 16, 255]
/** The pixels printed with both colours, spread over those that differ. */
const SAMPLES = 6
/** The grid of where the differing pixels lie: the image cut into this many parts along each side, rows first. */
const GRID = 4
/** The worlds of one history, and the pairs the proof compares (`aaPixels`, `aaPixels2`). */
const PAIRS = [
  ['tess', 'again'],
  ['again', 'again2'],
] as const
type Name = (typeof PAIRS)[number][number]

/** The largest step of a channel between pixel `i` of `a` and of `b`. */
function channelStep(a: Uint8Array, b: Uint8Array, i: number) {
  let step = 0
  for (let c = 0; c < 4; c++) step = Math.max(step, Math.abs(a[4 * i + c] - b[4 * i + c]))
  return step
}

/** Pixel `i` of `a` and of `b`, where it lies and both colours. */
const sampleAt = (a: Uint8Array, b: Uint8Array, i: number, width: number) => ({
  x: i % width,
  y: Math.floor(i / width),
  a: [...a.subarray(4 * i, 4 * i + 4)],
  b: [...b.subarray(4 * i, 4 * i + 4)],
})

/** The pixels of `a` and `b`, `width` wide, that differ in any channel, and how. */
export function apart(a: Uint8Array, b: Uint8Array, width: number) {
  const height = a.length / 4 / width
  const box = [width, height, -1, -1]
  const steps = STEP_BINS.map(() => 0),
    levels = [0, 0, 0, 0],
    grid = Array.from({ length: GRID * GRID }, () => 0),
    differing: number[] = []
  let darker = 0,
    brighter = 0,
    largest = 0
  for (let i = 0; i < a.length / 4; i++) {
    const step = channelStep(a, b, i)
    if (!step) continue
    differing.push(i)
    const [x, y] = [i % width, Math.floor(i / width)]
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], y)
    box[2] = Math.max(box[2], x)
    box[3] = Math.max(box[3], y)
    largest = Math.max(largest, step)
    steps[STEP_BINS.findIndex((bound) => step <= bound)]++
    const lighter = lum(b, i) - lum(a, i)
    if (lighter < 0) darker++
    else if (lighter > 0) brighter++
    levels[Math.min(3, Math.floor(lum(a, i) / 64))]++
    grid[Math.floor((y * GRID) / height) * GRID + Math.floor((x * GRID) / width)]++
  }
  const samples = Array.from({ length: Math.min(SAMPLES, differing.length) }, (_, k) =>
    sampleAt(a, b, differing[Math.floor((k * differing.length) / SAMPLES)], width),
  )
  return { pixels: differing.length, box, darker, brighter, largest, steps, levels, grid, samples }
}

/** The leaves of `value` by their dotted path, the history of images (`why.runs`) left out: `partedFields` compares them. */
function leaves(value: unknown, path: string, into: Map<string, string>) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, inner] of Object.entries(value)) {
      const at = path ? `${path}.${key}` : key
      if (at !== 'why.runs') leaves(inner, at, into)
    }
  } else into.set(path, JSON.stringify(value) ?? 'undefined')
  return into
}

/** The fields of two rests that differ, each with both values: `path: first / second`. */
function partedFields(a: Rest, b: Rest) {
  const [first, second] = [leaves(a, '', new Map()), leaves(b, '', new Map())]
  const parted: string[] = []
  for (const path of new Set([...first.keys(), ...second.keys()]))
    if (first.get(path) !== second.get(path))
      parted.push(`${path}: ${first.get(path) ?? '-'} / ${second.get(path) ?? '-'}`)
  return parted
}

/** Where two histories of images part, read from their rests backwards: how many runs they share from the end, and the first run of each
 *  that differs (none where one history is the end of the other). */
function partedHistory(a: readonly string[], b: readonly string[]) {
  let same = 0
  while (same < a.length && same < b.length && a[a.length - 1 - same] === b[b.length - 1 - same])
    same++
  return {
    same,
    of: [a.length, b.length],
    a: a[a.length - 1 - same] ?? null,
    b: b[b.length - 1 - same] ?? null,
  }
}

/** Prints, for `source`, what each of its three worlds rested on, and where each pair compared parts: `images` the worlds' images as the
 *  proof measures them (the sheet's footprint blanked), `rests` by `name-source`, `width` the images' own. */
export function printParts(
  source: string,
  images: Record<Name, Uint8Array>,
  rests: Record<string, Rest>,
  width: number,
) {
  const restOf = (name: Name) => rests[`${name}-${source}`]
  for (const world of ['tess', 'again', 'again2'] as const)
    console.log(JSON.stringify({ source, world, ...restOf(world) }))
  for (const [a, b] of PAIRS) {
    const [first, second] = [restOf(a), restOf(b)]
    console.log(
      JSON.stringify({
        source,
        pair: `${a}-${b}`,
        ...apart(images[a], images[b], width),
        parted: first && second ? partedFields(first, second) : null,
        history: first && second ? partedHistory(first.why.runs, second.why.runs) : null,
      }),
    )
  }
}
