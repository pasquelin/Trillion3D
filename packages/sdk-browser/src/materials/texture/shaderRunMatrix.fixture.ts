// The WGSL matrices `shaderRun` (`shaderRun.fixture.ts`) runs a shader with, and their products
// with a vector, in JavaScript double precision.

/** What a matrix's constructor is given: its scalars, its columns, or none. */
export type Parts = Array<number | number[]>

/** The columns of `rows` components a matrix's constructor of `count` columns makes of `values`:
 *  its scalars or its columns, end to end, cut in columns; zeros where it is given none, as WGSL's
 *  constructor of no argument is the zero matrix. */
export function columnsOf(values: Parts, rows: number, count: number) {
  const flat = values.length ? values.flat() : new Array<number>(rows * count).fill(0)
  return Array.from({ length: count }, (_, k) => flat.slice(rows * k, rows * k + rows))
}

/** A column-major 4×4 matrix, its own copy of `m`: a column is read by its index, and written
 *  whole by it (`m[k]=vec4f(…)`, a WGSL matrix built column by column). */
export class Mat {
  readonly m: number[];
  [column: number]: readonly number[]
  constructor(m: readonly number[]) {
    const flat = Array.from(m),
      columns = [0, 1, 2, 3].map((column) => flat.slice(column * 4, column * 4 + 4))
    this.m = flat
    for (let column = 0; column < 4; column++)
      Object.defineProperty(this, column, {
        get: () => columns[column],
        set(value: readonly number[]) {
          columns[column] = Array.from(value)
          for (let row = 0; row < 4; row++) flat[column * 4 + row] = value[row]
        },
      })
  }
}

/** The diagonal 4×4 matrix of `d`. */
const diagonal = (...d: readonly number[]) =>
  new Mat([d[0]!, 0, 0, 0, 0, d[1]!, 0, 0, 0, 0, d[2]!, 0, 0, 0, 0, d[3]!])
/** A camera's motion from this image's clip space to the last one's, each its own inverse: none (`STILL`), or one that puts every
 *  point behind the last eye at its own depth (`BEHIND`: w = -1, z = -z, the device depth z / w the one it has now) (#1676). */
export const STILL = diagonal(1, 1, 1, 1)
export const BEHIND = diagonal(1, 1, -1, -1)

/** A column-major matrix of three rows (`mat3x3f`, `mat2x3f`), from its columns, each read and
 *  written whole by its index: times a vector of as many components as it has columns, or a vector
 *  of three times it. */
export class Mat3 {
  readonly columns: number[][];
  [column: number]: readonly number[]
  constructor(columns: readonly (readonly number[])[]) {
    this.columns = columns.map((column) => Array.from(column))
  }

  /** The matrix of `count` columns of `values`, built as WGSL's constructor builds it (`columnsOf`). */
  static of(values: Parts, count: number) {
    return new Mat3(columnsOf(values, 3, count))
  }

  /** Its columns in order: a test reads a matrix a function returns as them (`[diffuse, specular]`). */
  *[Symbol.iterator]() {
    yield* this.columns
  }
}

// A column read and written whole by its index, defined once for every matrix of three rows.
for (let column = 0; column < 3; column++)
  Object.defineProperty(Mat3.prototype, column, {
    get(this: Mat3) {
      return this.columns[column]
    },
    set(this: Mat3, value: readonly number[]) {
      this.columns[column] = Array.from(value)
    },
  })

/** A column-major matrix of two rows (`mat2x2f`, `mat3x2f`), from its columns: read by its index,
 *  times a vector of as many components as it has columns. */
export class Mat2Rows {
  readonly columns: number[][];
  [column: number]: readonly number[]
  constructor(columns: readonly (readonly number[])[]) {
    const own = columns.map((column) => Array.from(column))
    this.columns = own
    own.forEach((_, column) => Object.defineProperty(this, column, { get: () => own[column] }))
  }

  /** The matrix of `count` columns of `values`, built as WGSL's constructor builds it (`columnsOf`). */
  static of(values: Parts, count: number) {
    return new Mat2Rows(columnsOf(values, 2, count))
  }
}

/** A column-major matrix of four rows and fewer than four columns (`mat3x4f`, a joint of a palette), from its columns: read by its
 *  index, times a vector of as many components as it has columns, or a vector of four times it. */
export class Mat4Rows {
  readonly columns: number[][];
  [column: number]: readonly number[]
  constructor(columns: readonly (readonly number[])[]) {
    const own = columns.map((column) => Array.from(column))
    this.columns = own
    own.forEach((_, column) => Object.defineProperty(this, column, { get: () => own[column] }))
  }

  /** The matrix of `count` columns of `values`, built as WGSL's constructor builds it (`columnsOf`). */
  static of(values: Parts, count: number) {
    return new Mat4Rows(columnsOf(values, 4, count))
  }
}

/** `a * b` where one side is a matrix: a matrix times a column vector or a 4×4 matrix, or a row
 *  vector times a matrix (the dot of the vector with each column); undefined when neither side is
 *  one. */
export function matrixProduct(a: unknown, b: unknown): number[] | Mat | Mat3 | undefined {
  if (a instanceof Mat4Rows) {
    const v = b as number[]
    return [0, 1, 2, 3].map((row) =>
      a.columns.reduce((sum, column, col) => sum + column[row] * v[col], 0),
    )
  }
  if (b instanceof Mat4Rows) {
    const v = a as number[]
    return b.columns.map((column) => column.reduce((sum, x, row) => sum + x * v[row], 0))
  }
  if (a instanceof Mat2Rows) {
    const v = b as number[]
    return [0, 1].map((row) =>
      a.columns.reduce((sum, column, col) => sum + column[row] * v[col], 0),
    )
  }
  if (a instanceof Mat && b instanceof Mat) {
    return new Mat(
      Array.from({ length: 16 }, (_, i) => {
        const [column, row] = [Math.floor(i / 4), i % 4]
        return [0, 1, 2, 3].reduce((sum, k) => sum + a.m[k * 4 + row]! * b.m[column * 4 + k]!, 0)
      }),
    )
  }
  // A matrix of three rows times one of as many columns: each column of the right one carried by the left one; none of a left one of
  // fewer columns than the right one's three rows.
  if (a instanceof Mat3 && b instanceof Mat3)
    return a.columns.length === 3
      ? new Mat3(b.columns.map((v) => matrixProduct(a, v) as number[]))
      : undefined
  if (a instanceof Mat3) {
    const v = b as number[]
    return [0, 1, 2].map((row) =>
      a.columns.reduce((sum, column, col) => sum + column[row] * v[col], 0),
    )
  }
  if (a instanceof Mat) {
    const v = b as number[]
    return [0, 1, 2, 3].map((row) => v.reduce((sum, x, col) => sum + a.m[col * 4 + row] * x, 0))
  }
  if (b instanceof Mat3) {
    const v = a as number[]
    return b.columns.map((column) => column.reduce((sum, x, row) => sum + x * v[row], 0))
  }
  if (b instanceof Mat) {
    const v = a as number[]
    return [0, 1, 2, 3].map((column) =>
      v.reduce((sum, x, row) => sum + x * b.m[column * 4 + row]!, 0),
    )
  }
  return undefined
}
