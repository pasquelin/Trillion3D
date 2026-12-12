// What the mirror adds to the image beside a twin world with no mirror, for the pillars across a mirror
// (`mirrorPillarsPage.ts`): each shape's colour on the floor behind its foot — its sunk part reflected, which there must
// be none of — and in front of it — its standing part reflected —, read pixel by pixel, the shape's own columns only.
import { pixelOf } from './referenceWorld.ts'
import { H, W } from './referenceReads.ts'

/** The pillars' foot, behind the scene's centre, their half width, and where they reach. */
export const FOOT_Z = -1.5,
  HALF = 0.2,
  BOTTOM = -1.9,
  TOP = -0.5
/** Each shape by the channel it is drawn in: its place along x. */
export const SHAPES = { red: -1.6, green: 0, blue: 1.6 } as const
export type Colour = keyof typeof SHAPES

/** The channel a pixel of `rgba` shows, where one stands out, else none. */
export function colourAt(rgba: Uint8Array, at: number): Colour | null {
  const [r, g, b] = [rgba[at * 4]!, rgba[at * 4 + 1]!, rgba[at * 4 + 2]!]
  if (r > 60 && g < 40 && b < 40) return 'red'
  if (g > 60 && r < 40 && b < 40) return 'green'
  if (b > 60 && r < 40 && g < 40) return 'blue'
  return null
}

/** The light the mirror adds to `twin` (the same pose, no mirror) at the pixel `at`: what `mirrored` holds past it,
 *  channel by channel, none where it holds less — light the twin holds and the mirror's world does not (a trail of
 *  its own reflections, a background of its own) is no light the mirror adds. */
function addedAt(mirrored: Uint8Array, twin: Uint8Array, at: number, into: Uint8Array) {
  for (let c = 0; c < 3; c++) into[c] = Math.max(0, mirrored[at * 4 + c]! - twin[at * 4 + c]!)
  return into
}

/** The pixels of each shape's colour the mirror adds to `twin` (the same pose, no mirror) — the colour of what it adds
 *  (`addedAt`), so a reflection seen through a transparent shape of its own colour counts —, on the
 *  floor behind its foot (`sunk`, their places in `sunkAt`; and, read only, the places there where one image shows
 *  its colour and the other not, `apartAt`) and in front of it (`standing`), its columns only, the
 *  camera at `x`;
 *  the twin's pixels of its colour over its foot (`seen`): the shape itself, which the mirror can
 *  reflect only where it is drawn; and, read only, the brightest of its channel in front of its foot
 *  in each image (`peak`): what tells a reflection drawn too dim to count from none drawn. */
export function added(mirrored: Uint8Array, twin: Uint8Array, x: number) {
  const out = {} as Record<
    Colour,
    {
      sunk: number
      sunkAt: [row: number, column: number][]
      apartAt: [row: number, column: number][]
      standing: number
      seen: number
      peak: { mirrored: number; twin: number }
    }
  >
  const channel = { red: 0, green: 1, blue: 2 } as const,
    light = new Uint8Array(4)
  for (const [colour, px] of Object.entries(SHAPES) as [Colour, number][]) {
    const [left] = pixelOf(px - x - HALF, -1, FOOT_Z),
      [right, foot] = pixelOf(px - x + HALF, -1, FOOT_Z)
    const counts = {
      sunk: 0,
      sunkAt: [] as [number, number][],
      apartAt: [] as [number, number][],
      standing: 0,
      seen: 0,
      peak: { mirrored: 0, twin: 0 },
    }
    const from = Math.max(0, Math.floor(left) - 2),
      to = Math.min(W - 1, Math.ceil(right) + 2),
      behind = Math.floor(foot) - 1,
      front = Math.ceil(foot) + 1,
      c = channel[colour]
    for (let row = 0; row < H; row++)
      for (let column = from; column <= to; column++) {
        const at = row * W + column,
          inTwin = colourAt(twin, at) === colour
        if (row > front) {
          counts.peak.mirrored = Math.max(counts.peak.mirrored, mirrored[at * 4 + c]!)
          counts.peak.twin = Math.max(counts.peak.twin, twin[at * 4 + c]!)
        }
        if (row < behind && inTwin) counts.seen++
        if (row < behind && inTwin !== (colourAt(mirrored, at) === colour))
          counts.apartAt.push([row, column])
        if (colourAt(addedAt(mirrored, twin, at, light), 0) !== colour) continue
        if (row < behind) counts.sunk = counts.sunkAt.push([row, column])
        else if (row > front) counts.standing++
      }
    out[colour] = counts
  }
  return out
}
