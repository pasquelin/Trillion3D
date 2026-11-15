// Pictures and a matrix cell for the reference matrix's tests (#1598).
import type { MatrixCell } from './cells.ts'

/** A picture of `width` × `height` filled with one grey `level`, opaque. */
export function grey(width: number, height: number, level: number) {
  const rgba = new Uint8Array(width * height * 4).fill(level)
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255
  return { width, height, rgba }
}

/** `picture` with pixel (x, y) set to `rgb`. */
export function paint(picture: ReturnType<typeof grey>, x: number, y: number, rgb: number[]) {
  picture.rgba.set(rgb, (y * picture.width + x) * 4)
  return picture
}

/** `picture` with the pixels of [x0, x1) × [y0, y1) set to `rgb`. */
export function block(
  picture: ReturnType<typeof grey>,
  [x0, y0, x1, y1]: readonly [number, number, number, number],
  rgb: number[],
) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) paint(picture, x, y, rgb)
  return picture
}

/** A cell of `frames` images, every field the report reads, each overridable. */
export function cellOf(fields: Partial<MatrixCell> = {}): MatrixCell {
  return {
    name: 'home_still',
    frames: 30,
    shots: [],
    viewShots: [],
    keyShots: [],
    windows: {},
    roi: [0.25, 0.25, 0.75, 0.75],
    objects: {},
    focus: null,
    trail: false,
    focusBoxes: null,
    matrix: { place: 'home', motion: 'still', tier: 1, group: 't1a', cut: null },
    views: ['final'],
    description: 'a test cell',
    ...fields,
  }
}
