// A glass pixel's reflection history as the run reads and says it (`glassPixel.ts`, #1598), its pure
// part: the notes the reflections' accumulation is run again with — each gate of `temporalPixel` set
// as a bit where the engine's own text decides it (`noteGates`) —, the words the entry `glassPixel`
// writes for each surface decoded (`glassOf`), and the lines: what the CPU told the image's view,
// then for the opaque surface and the transparents' front one, which gates decided the pixel's
// history and the history itself — the last image's texel, the replay's, the one the image wrote.
import { f32 } from './vanProbesReport.ts'

/** The gates the notes set, a bit each, in the order `temporalPixel` meets them. */
export const GATES = [
  'held', // the pixel resolved nothing this image: its history handed on at rest or none (`temporalHeld`)
  'traced', // the history is read this image
  'lobeHit', // the lobe reads its hit's history (a near mirror's)
  'known', // the hit's motion is known (`temporalHitMotion`): still or followed
  'moves', // the hit moves by itself and was followed
  'measured', // the mirror's neighbours were read (its curvature)
  'readValid', // the hit's image lies before the last eye (`temporalCurvedRead`)
  'hitValid', // the hit's history was kept
  'hitStill', // read at rest, one texel
  'hitMover', // it reflected what moves by itself
  'surfaceValid', // the surface's history was kept
  'surfaceStill',
  'surfaceMover',
  'surfaceChosen', // the surface's history weighs past half
  'atRest', // the history chosen was read at rest
  'unclamped', // the clamp left the history where it was
  'settled', // at rest, not followed, the surface still, unclamped: it gains an image up to the rest's
  'reconstructed', // not its block's jitter pixel
] as const
export type Gate = (typeof GATES)[number]
const bit = (gate: Gate) => 1 << GATES.indexOf(gate)
const note = (gates: Gate[], on: string) =>
  gates.map((gate, k) => `glassNote(${bit(gate)}u,${on.split(';')[k]});`).join('')

/** The lines of `temporalPixel` the notes are written by: those that decide the hit's motion, read its history, keep the histories,
 *  and settle. */
const ANCHOR = {
  motion: 'let motion=temporalHitMotion(',
  read: 'held=read.images;',
  kept: 'if(fromSurface.mover||fromHit.mover){',
  settled: 'let settled=',
} as const

/** Where the notes go in `temporalPixel`: before or after the one line of it that begins so. */
const NOTES = [
  { line: 'if(mine.w<0.5)', before: true, text: note(['held'], 'mine.w<0.5') },
  { line: 'if(reflectionView.traced.x!=0u&&', before: false, text: note(['traced'], 'true') },
  {
    line: ANCHOR.motion,
    before: false,
    text: `${note(['lobeHit', 'known', 'moves'], 'true;motion.known;motion.moves')}glassShares.z=hit;`,
  },
  {
    line: ANCHOR.read,
    before: false,
    text: note(['measured', 'readValid'], 'measured;read.valid'),
  },
  {
    line: ANCHOR.kept,
    before: true,
    text:
      note(
        ['hitValid', 'hitStill', 'hitMover', 'surfaceValid', 'surfaceStill', 'surfaceMover'],
        'fromHit.valid;fromHit.still;fromHit.mover;fromSurface.valid;fromSurface.still;fromSurface.mover',
      ) + 'glassImages.x=fromHit.count;glassImages.y=fromSurface.count;',
  },
  {
    line: ANCHOR.settled,
    before: false,
    text:
      note(
        ['surfaceChosen', 'atRest', 'unclamped', 'settled', 'reconstructed'],
        'surfaceChosen;atRest;all(clamped==history);settled;reconstructed',
      ) + 'glassShares.x=alpha;glassShares.y=trust;glassImages.z=most;glassImages.w=held;',
  },
] as const

/**
 * The program `code` with the notes written into its `temporalPixel` — between `fn temporalPixel(`
 * and the entry after it —, each where the one line of that function beginning with its anchor
 * stands (indentation aside): the engine's own text run, its gates told. The anchors found none of,
 * or more than one of, are named in `missing`, and their notes left out.
 */
export function noteGates(code: string) {
  const start = code.indexOf('fn temporalPixel(')
  const end = start < 0 ? -1 : code.indexOf('@compute', start)
  if (end < 0) return { code, missing: NOTES.map((n) => n.line) }
  const lines = code.slice(start, end).split('\n')
  const missing: string[] = []
  for (const { line, before, text } of NOTES) {
    const at = lines.flatMap((l, k) => (l.trimStart().startsWith(line) ? [k] : []))
    if (at.length !== 1) {
      missing.push(line)
      continue
    }
    lines[at[0]] = before ? `${text}\n${lines[at[0]]}` : `${lines[at[0]]}\n${text}`
  }
  return { code: code.slice(0, start) + lines.join('\n') + code.slice(end), missing }
}

/** The words the entry writes for one surface (`GLASS_ENTRY_WGSL`), from its base. */
export const AT = {
  gates: 0,
  reflects: 1,
  rough: 2,
  word: 3,
  traced: 4,
  setting: 5,
  motion: 6,
  motionRead: 8,
  images: 9,
  shares: 13,
  last: 17,
  replay: 21,
  written: 25,
  replayRaw: 29,
  writtenRaw: 33,
  ran: 37,
  read: 38,
} as const
export const SURFACE_WORDS = 40

/** A history texel as the entry decodes it with the engine's own reads (`historyValid`, `historyMover`, `historyCount`,
 *  `historyDepth`, `texelRadiance`): whether it holds, whether it reflected a mover, its count, depth and luminance. */
const texelOf = (words: Uint32Array, at: number) => ({
  valid: (words[at] & 1) !== 0,
  mover: (words[at] & 2) !== 0,
  count: f32(words[at + 1]),
  depth: f32(words[at + 2]),
  luminance: f32(words[at + 3]),
})
type Texel = ReturnType<typeof texelOf>

/** One surface's words from `base`: none where the entry's pixel thread ran on neither group. */
export function glassOf(words: Uint32Array, base: number) {
  const w = (k: number) => words[base + k]
  if (!w(AT.ran)) return null
  const gates = Object.fromEntries(GATES.map((g) => [g, (w(AT.gates) & bit(g)) !== 0])) as Record<
    Gate,
    boolean
  >
  const raw = (at: number) => Array.from(words.subarray(base + at, base + at + 4))
  return {
    gates,
    reflects: w(AT.reflects) !== 0,
    rough: f32(w(AT.rough)),
    word: w(AT.word),
    traced: w(AT.traced),
    setting: f32(w(AT.setting)),
    motion: w(AT.motionRead) ? [f32(w(AT.motion)), f32(w(AT.motion + 1))] : null,
    counts: {
      hit: f32(w(AT.images)),
      surface: f32(w(AT.images + 1)),
      most: f32(w(AT.images + 2)),
      held: f32(w(AT.images + 3)),
    },
    alpha: f32(w(AT.shares)),
    trust: f32(w(AT.shares + 1)),
    hit: f32(w(AT.shares + 2)),
    last: texelOf(words, base + AT.last),
    replay: texelOf(words, base + AT.replay),
    written: w(AT.read) ? texelOf(words, base + AT.written) : null,
    same: w(AT.read) ? raw(AT.replayRaw).every((v, k) => v === raw(AT.writtenRaw)[k]) : null,
  }
}
export type GlassRead = NonNullable<ReturnType<typeof glassOf>>

/** Whether the front surface stands at the pixel (`frontStillAt`): the image's bits (2, 4) or, where the view says the layers' motion the
 *  last image drew is their own (8), its texel within `apart` of a pixel on each axis; `null` where the engine reads no such motion. */
export function frontStill(word: number, motion: readonly number[] | null, apart: number) {
  if ((word & 6) !== 0) return 'the image'
  if ((word & 8) === 0) return 'no'
  if (!motion) return null
  return motion.every((v) => Math.abs(v) <= apart) ? 'the pixel' : 'no'
}

const n = (v: number, digits = 2) => (Number.isFinite(v) ? v.toFixed(digits) : String(v))
const yes = (on: boolean, said: string, not: string) => (on ? said : not)
/** A count of images, none bound past 1e20 (the accumulation's 1e30 where the hit's read holds any). */
const images = (v: number) => (v >= 1e20 ? 'unbound' : n(v))
const texelLine = ({ valid, mover, count, depth, luminance }: Texel) =>
  valid
    ? `count ${n(count)}, depth ${n(depth)}, luminance ${n(luminance, 4)}${mover ? ', a mover' : ''}`
    : 'none'

/** The words of `temporal.w`, by name. */
const wordLine = (word: number) =>
  `0b${word.toString(2).padStart(4, '0')} (still ${word & 1 ? 1 : 0}, no movers ${word & 2 ? 1 : 0}, ` +
  `no see-through mover ${word & 4 ? 1 : 0}, layers' own motion ${word & 8 ? 1 : 0})`

/** The lines of one surface's read, `name` the surface's, `apart` the layers' motion's bound; a line whose gates rest on a note the
 *  program found no line for (`missing`, `noteGates`) says them unread, never its notes' zeros. */
export function surfaceLines(
  name: string,
  read: GlassRead | null,
  apart: number,
  missing: readonly string[] = [],
): string[] {
  const head = `[bench] glass-pixel   ${name}:`
  const unread = (anchors: string[], what: string) => {
    const lost = anchors.filter((a) => missing.includes(a))
    return lost.length
      ? `${head}   ${what}: unread (no single line «${lost.join('», «')}» in the engine's temporalPixel)`
      : null
  }
  if (!read) return [`${head} the entry ran no pixel (no group, or the pixel lies past the image)`]
  const { gates: g, counts } = read
  const still = frontStill(read.word, read.motion, apart)
  const motion = read.motion ? `[${read.motion.map((v) => n(v, 4)).join(', ')}]` : 'not read'
  const lines = [
    `${head} ${yes(read.reflects, 'reflects', 'reflects nothing')}, roughness ${n(read.rough, 4)}, view word ${wordLine(read.word)}, ` +
      `traced ${read.traced}, the setting's images ${n(read.setting, 0)}; layers' motion at the pixel ${motion} (front still: ${still ?? 'unread'})`,
  ]
  if (g.held)
    lines.push(
      `${head}   resolved nothing this image: the history handed on at rest or none (temporalHeld)`,
    )
  else if (!g.traced)
    lines.push(`${head}   no history read this image (not traced, or the accumulation not done)`)
  else {
    const hit = g.lobeHit
      ? `hit ${n(read.hit)} m, motion ${yes(g.known, yes(g.moves, 'followed moving', 'known still'), 'UNKNOWN')}, ` +
        `neighbours ${yes(g.measured, 'read', 'not read')}, image ${yes(g.readValid, 'before the last eye', 'not seen')}`
      : 'the lobe reads no hit history (too rough)'
    lines.push(unread([ANCHOR.motion, ANCHOR.read], 'the hit') ?? `${head}   ${hit}`)
    const history = (valid: boolean, rest: boolean, mover: boolean, count: number) =>
      `${yes(valid, 'kept', 'none')}${valid ? `, ${yes(rest, 'at rest', 'between texels')}, count ${n(count)}` : ''}${mover ? ', reflected a mover' : ''}`
    lines.push(
      unread([ANCHOR.kept], 'the histories') ??
        `${head}   hit history: ${history(g.hitValid, g.hitStill, g.hitMover, counts.hit)}; surface history: ${history(g.surfaceValid, g.surfaceStill, g.surfaceMover, counts.surface)}`,
      unread([ANCHOR.settled], 'the history chosen, its clamp and its settle') ??
        `${head}   chose the ${yes(g.surfaceChosen, 'surface', 'hit')}'s (alpha ${n(read.alpha)}), ${yes(g.atRest, 'at rest', 'NOT at rest')}, ` +
          `${yes(g.unclamped, 'unclamped', 'CLAMPED')} (trust ${n(read.trust)}), ${yes(g.settled, 'SETTLED', 'not settled')}; ` +
          `images: most ${images(counts.most)}, the hit's read holds ${images(counts.held)}${g.reconstructed ? '; a reconstructed pixel' : ''}`,
    )
  }
  const same =
    read.same === null
      ? ''
      : read.same
        ? " (the replay's, bit for bit)"
        : " (NOT the replay's: an input moved since the image)"
  lines.push(
    `${head}   last image's texel: ${texelLine(read.last)} | replay: ${texelLine(read.replay)} | written: ${read.written ? texelLine(read.written) : 'unread'}${same}`,
  )
  return lines
}
