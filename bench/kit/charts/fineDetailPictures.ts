/**
 * The fine detail chart's pictures made by code (`fine-detail.ts`), where a page hands the pictures'
 * family: the star, the zone plate, the bar targets and a page of text as pictures, in a row over
 * the cards of geometry, so that a filtered picture is judged beside the triangles; and the text
 * again, scrolling on its still plane — a motion that no geometry has, which the history must not
 * smear.
 */
import { TAU } from '../../../packages/math/src/constants.ts'
import type { ChartEngine } from './chart.ts'
import {
  CARD_Z,
  fineDetailHash,
  type FineDetailBay,
  type FineDetailKit,
} from './fineDetailPlace.ts'

/** A picture's side in texels, its side on the wall and the height of its centre, metres. */
const TEXELS = 1024
const SIDE = 1.6
const PICTURE_Y = 6.1

/** A grey at (`x`, `y`) texels of a picture: 0 black, 1 white. */
type Shade = (x: number, y: number) => number

/** The figure's radius in texels, a little inside the picture. */
const FIGURE = 0.47 * TEXELS

/** The star: 128 black wedges, as the geometry's. */
const star: Shade = (x, y) => {
  const [u, v] = [x - TEXELS / 2, y - TEXELS / 2]
  if (u * u + v * v > FIGURE * FIGURE) return 1
  return Math.floor(((Math.atan2(v, u) + Math.PI) / TAU) * 256) % 2
}

/** The zone plate: 90 rings, their pitch at the edge still two and a half texels, so that the
 *  picture holds no false ring of its own. */
const zonePlate: Shade = (x, y) => {
  const [u, v] = [x - TEXELS / 2, y - TEXELS / 2]
  const r2 = (u * u + v * v) / (FIGURE * FIGURE)
  return r2 > 1 ? 1 : 0.5 + 0.5 * Math.cos(TAU * 90 * r2)
}

/** The bar targets: four rows, upright at the top, lying, slanted 30°, slanted 3°; six groups of
 *  bars a row, their pitch halving from 64 texels to 2. */
const BAR_TURNS = [Math.PI / 2 - 0.0524, Math.PI / 3, Math.PI / 2, 0]
const bars: Shade = (x, y) => {
  const cell = TEXELS / 6,
    row = TEXELS / 4
  const [inX, inY] = [x % cell, y % row]
  if (inX < 12 || inX > cell - 12 || inY < 24 || inY > row - 24) return 1
  const turn = BAR_TURNS[Math.floor(y / row)]!
  const half = 32 / 2 ** Math.floor(x / cell)
  return Math.floor((inX * Math.cos(turn) + inY * Math.sin(turn)) / half) % 2
}

/** A page of text: lines 8 texels high every 16, letters 3 texels wide every 6, a space now and
 *  then. */
const text: Shade = (x, y) => {
  const line = Math.floor(y / 16),
    cell = Math.floor(x / 6)
  const ink = x % 6 < 3 && y % 16 < 8 && fineDetailHash(cell + line * 4096, 71) > 0.18
  return ink ? 0 : 1
}

/** The bytes of `shade` over a picture, opaque grey. */
function bytesOf(shade: Shade) {
  const bytes = new Uint8Array(TEXELS * TEXELS * 4)
  for (let y = 0; y < TEXELS; y++)
    for (let x = 0; x < TEXELS; x++) {
      const grey = Math.round(255 * shade(x + 0.5, y + 0.5))
      bytes.fill(grey, (y * TEXELS + x) * 4, (y * TEXELS + x) * 4 + 3)
      bytes[(y * TEXELS + x) * 4 + 3] = 255
    }
  return bytes
}

/** A picture of `bytes` on a still square plane centred at `x` over the cards; its texture. */
function hang(
  kit: FineDetailKit,
  pictures: NonNullable<ChartEngine['texture']>,
  bytes: Uint8Array,
  x: number,
) {
  const { geometry, material, object } = kit.engine
  const picture = pictures.data(bytes, TEXELS, TEXELS, 'rgba')
  const plane = object.mesh(
    geometry.plane(SIDE, SIDE),
    material.meshStandard({ map: picture, roughness: 0.85 }),
  )
  plane.position.set(x, PICTURE_Y, CARD_Z)
  kit.world.scene.add(plane)
  return { picture, plane }
}

/** The pictures' row, the star's at `xs[0]`, then the zone plate's, the bars', the still text and
 *  the scrolling text; none where the page hands no pictures, a headless world's case. The scroll
 *  drifts its text sideways at 2.4 cm a second and rocks it 8 cm up and down, at up to 10 cm a
 *  second: a right
 *  image reads the letters as sharp moving as still. */
export function fineDetailPictures(kit: FineDetailKit, xs: readonly number[]): FineDetailBay {
  const pictures = kit.engine.texture
  if (!pictures) return {}
  for (const [k, shade] of [star, zonePlate, bars].entries())
    hang(kit, pictures, bytesOf(shade), xs[k]!)
  const page = bytesOf(text)
  hang(kit, pictures, page, xs[3]!)
  const scrolled = hang(kit, pictures, page, xs[4]!)
  scrolled.plane.name = 'scroll'
  return {
    animate(time) {
      scrolled.picture.offset.set((0.015 * time) % 1, 0.05 * Math.sin(1.3 * time))
    },
  }
}
