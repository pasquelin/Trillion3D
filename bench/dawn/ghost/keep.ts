// The worst frames of a path kept for a person to look at (#1598): the live picture, the reference,
// the error map as a picture on a fixed scale and the disocclusion mask, one PNG each, under the
// run's folder. While the path plays, `WorstMaps` holds the maps and masks of the worst frames
// only; the pictures are on disk already and are read again for the few frames kept.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { saturate } from '../../../packages/math/src/scalar/reals.ts'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { worseFirst, type Picture, type ShotError } from './judge.ts'

/** A frame to keep: its pictures, its error map and its disocclusion mask, if one was made. */
export interface KeptShot {
  frame: number
  live: Picture
  reference: Picture
  map: Float32Array
  mask?: Uint8Array | null
}

/** An error map as an RGBA8 picture on a fixed scale, the same colour for the same error in every
 *  picture: black at 0, red at 1/3, yellow at 2/3, white at 1 — red, green then blue rising in
 *  turn, so a brighter pixel is always a worse one. */
export function errorPicture(map: Float32Array) {
  const rgba = new Uint8Array(map.length * 4)
  for (let i = 0; i < map.length; i++) {
    const e = 3 * map[i]
    rgba[i * 4] = Math.round(255 * saturate(e))
    rgba[i * 4 + 1] = Math.round(255 * saturate(e - 1))
    rgba[i * 4 + 2] = Math.round(255 * saturate(e - 2))
    rgba[i * 4 + 3] = 255
  }
  return rgba
}

/** A mask as an RGBA8 picture: white where it holds, black elsewhere. */
export function maskPicture(mask: Uint8Array) {
  const rgba = new Uint8Array(mask.length * 4)
  for (let i = 0; i < mask.length; i++) rgba.fill(mask[i] ? 255 : 0, i * 4, i * 4 + 3)
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255
  return rgba
}

/** Refuses a shot whose pictures, map or mask are not of its reference's size. */
function checked({ frame, live, reference, map, mask }: KeptShot) {
  const { width, height } = reference,
    pixels = width * height
  const fits =
    live.width === width &&
    live.height === height &&
    map.length === pixels &&
    (!mask || mask.length === pixels)
  if (!fits) throw new Error(`BENCH_GHOST_SIZE: frame ${frame} is not all of ${width}×${height}`)
}

/**
 * The first `count` of `shots`, ranked worst first (`judgePath`'s `worstFrames`), written as PNGs
 * under `folder`: `<path>-<rank>-frame<frame>-<live|reference|error|mask>.png`, the mask only where
 * the shot has one. The files written, in that order.
 */
export function keepWorst(folder: string, path: string, shots: readonly KeptShot[], count: number) {
  const kept = shots.slice(0, count)
  kept.forEach(checked)
  mkdirSync(folder, { recursive: true })
  return kept.flatMap((shot, at) => {
    const { width, height } = shot.reference
    const pictures: [string, Uint8Array][] = [
      ['live', shot.live.rgba],
      ['reference', shot.reference.rgba],
      ['error', errorPicture(shot.map)],
    ]
    if (shot.mask) pictures.push(['mask', maskPicture(shot.mask)])
    return pictures.map(([kind, rgba]) => {
      const file = join(folder, `${path}-${at + 1}-frame${shot.frame}-${kind}.png`)
      writeFileSync(file, encodePng(width, height, rgba))
      return file
    })
  })
}

/** A frame's map and mask held by `WorstMaps`. */
export interface HeldMap {
  frame: number
  mean: number
  map: Float32Array
  mask: Uint8Array | null
  /** The frame's live picture and its reference, where offered: what a kept frame shows, never
   *  decoded again. */
  pictures?: { live: Picture; reference: Picture }
}

/** The maps and masks of the `count` worst frames of a path as it plays (`worseFirst`): a map
 *  among them is held, any other is let go at once. */
export class WorstMaps {
  private readonly kept: HeldMap[] = []
  private readonly count: number

  /** Holds the `count` worst. */
  constructor(count: number) {
    this.count = count
  }

  /** Frame `frame`'s error and mask, and its pictures where given: held while it is among the
   *  worst. */
  offer(
    frame: number,
    error: ShotError,
    mask: Uint8Array | null = null,
    pictures?: HeldMap['pictures'],
  ) {
    this.kept.push({ frame, mean: error.mean, map: error.map, mask, ...(pictures && { pictures }) })
    this.kept.sort(worseFirst)
    if (this.kept.length > this.count) this.kept.pop()
  }

  /** The frames held, worst first: the order of `judgePath`'s `worstFrames`. */
  held() {
    return [...this.kept]
  }
}
