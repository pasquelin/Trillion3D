// The shading rejection's network run in JavaScript from the shipped text: the program, the tile
// its lanes share, and the operators as one lane runs them over a tile of hashed texels.
import { type WgslSource, wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { REJECT_SHADING_TILE } from './rejectionNetworkWgsl.ts'

/** The shading rejection's program, whose network (`minMax3x3`…) runs over a tile in workgroup
 *  memory, a column of texels to each lane. */
export const PROGRAM = wgslSource(rejectShadingShader('rgba8unorm'))
export const TILE = REJECT_SHADING_TILE
/** The texels of a lane's column: what the program declares (`Px`). */
const ROWS = Number(/alias Px=array<vec4f,(\d+)>;/.exec(PROGRAM)![1])

export type Texel = number[]
export type Column = Texel[]
type Operators = {
  minMax3x3: (v: Column) => { lo: Column; hi: Column }
  weightedSum3x3: (v: Column, h: number[], w: number[]) => Column
  totalVariation3x3: (v: Column) => Column
  median3x3: (v: Column) => Column
  anyThread: (x: boolean) => boolean
}

/** The value of texel (x, y) of the tile: four channels of a hash, each in [0, 1). */
export const texelAt = (x: number, y: number): Texel =>
  [0, 1, 2, 3].map(
    (k) => ((((x * 73856093) ^ (y * 19349663) ^ (k * 83492791)) >>> 0) % 1000) / 1000,
  )
/** A place of the tile's edge for one past it: the network reads the edge there. */
export const heldInTile = (i: number) => Math.min(Math.max(i, 0), TILE - 1)

/** The lanes of the workgroup: the place of the first texel of each one's column. */
export const LANES = Array.from({ length: (TILE * TILE) / ROWS }, (_, lane) => ({
  x: lane % TILE,
  row: Math.floor(lane / TILE) * ROWS,
}))

/** The tile's texels row by row, texel (x, y) that of the hash at (x + `shiftX`, y + `shiftY`). */
export const tileOf = (shiftX = 0, shiftY = 0): Texel[] =>
  Array.from({ length: TILE * TILE }, (_, at) =>
    texelAt((at % TILE) + shiftX, Math.floor(at / TILE) + shiftY),
  )

/** The column of `tile` a lane at column `x`, first row `row`, holds. */
export const columnOf = (tile: Texel[], x: number, row: number): Column =>
  Array.from({ length: ROWS }, (_, r) => tile[(row + r) * TILE + x])

const OPERATORS = ['minMax3x3', 'weightedSum3x3', 'totalVariation3x3', 'median3x3', 'anyThread']

/** The operators `names` of `program` (the program of the 8-bit forms and the network's operators
 *  unless told) as the lane at column `x`, first row `row`, runs them over `network`, the tile's
 *  texels row by row; `scope` adds what the program names beyond the lane's. The barriers are
 *  no-ops: a run is one lane's, after the others' columns were shared, and the texels it shares
 *  are those already there. */
export const operatorsOf = <T = Operators>(
  network: Texel[],
  x: number,
  row: number,
  program: WgslSource = PROGRAM,
  names: string[] = OPERATORS,
  scope: object = {},
) =>
  shaderRun<T>(program, names, {
    network,
    laneX: x,
    laneRow: row,
    workgroupBarrier: () => {},
    workgroupUniformLoad: (pointer: { get(): Texel }) => pointer.get(),
    // The structures and the alias the text declares by name (of any width), all empty at the start:
    // the measure's (`Measured`), the flicker measure's (`Flicker`), the network's.
    $zero: (type: string) =>
      type === 'Measured'
        ? { blend: [], clampBlend: [], plain: [], raw: [] }
        : type === 'Flicker'
          ? { error: [], count: [] }
          : type.startsWith('Box')
            ? { lo: [], hi: [] }
            : type.startsWith('Statistics')
              ? { box: { lo: [], hi: [] }, blurred: [], variation: [] }
              : [],
    ...scope,
  })

/** A cell no lane has written: zero in every channel. */
const BLANK: Texel = [0, 0, 0, 0]
/** The cells of one value of an exchange: the tile's texels. */
const SLOT = TILE * TILE
/** Thrown at a lane's barrier past the memory a run knows: the rest of its run is not the
 *  workgroup's. */
const AHEAD = Symbol('ahead')

/** A workgroup memory whose reads of a cell are `read`'s, a cell never written blank, and whose
 *  writes go to `write`: the program reads and writes its cells alone (`network[i]`). */
const memoryOf = (
  read: (at: number) => Texel | undefined,
  write: (at: number, value: Texel) => void,
) =>
  new Proxy<Texel[]>([], {
    get: (target, at) =>
      typeof at === 'string' ? (read(Number(at)) ?? BLANK) : Reflect.get(target, at),
    set: (_, at, value: Texel) => (write(Number(at), value), true),
  })

/** A copy of a value a lane hands another: its vectors its own. */
const copied = (value: unknown): unknown => (Array.isArray(value) ? value.map(copied) : value)

/**
 * What `call` gives each lane of the tile when the lanes run the functions `names` of `program`
 * together, as a workgroup does: a lane's read after a barrier sees what every lane wrote before it,
 * a uniform load (`workgroupUniformLoad`) waits for the workgroup as a barrier does, and a shuffle
 * (`subgroupShuffle`) gives the value the lane at `source` of the lane's subgroup — its row of the
 * tile's lanes, as the wave network lays them (`rejectionNetworkWgsl.ts`) — hands it there.
 * A run in JavaScript can wait at neither, so the tile is run again for each meeting, a barrier or a
 * shuffle, in the order every lane meets them: a run knows the memory after each meeting and the
 * values handed at each shuffle up to the last one known, keeps what the lanes write after that one
 * (the memory after the next) or hand at the next, and stops each lane there; the run in which no
 * lane reaches a meeting past those known is the workgroup's. `scope` adds what the program names
 * beyond the lane's (`operatorsOf`); `lanes`, the tile's by default, are the places of the lanes run.
 */
export function inLockstep<F, T>(
  program: WgslSource,
  names: string[],
  scope: object,
  call: (functions: F, x: number, row: number) => T,
  lanes: readonly { x: number; row: number }[] = LANES,
): T[] {
  const after: Texel[][] = [[]]
  /** The values the lanes handed at each meeting that is a shuffle, by their row and column. */
  const handed: Map<string, unknown>[] = []
  for (;;) {
    const known = after.length
    const next = [...after[known - 1]]
    const hands = new Map<string, unknown>()
    let passed = 0,
      ahead = false
    const network = memoryOf(
      (at) => after[passed][at],
      (at, value) => {
        if (passed === known - 1) next[at] = value
      },
    )
    const barrier = () => {
      if (++passed === known) throw AHEAD
    }
    const found: T[] = []
    for (const { x, row } of lanes) {
      passed = 0
      const subgroupShuffle = (value: unknown, source: number) => {
        const at = passed
        if (++passed === known) {
          hands.set(`${row},${x}`, copied(value))
          throw AHEAD
        }
        return copied(handed[at].get(`${row},${source}`))
      }
      try {
        const run = operatorsOf<F>(network, x, row, program, names, {
          ...scope,
          workgroupBarrier: barrier,
          workgroupUniformLoad: (pointer: { get(): Texel }) => (barrier(), pointer.get()),
          subgroupShuffle,
          // The wave network's half of its exchanges, the lane's own (`sharePhase`).
          sharePhase: 0,
        })
        found.push(call(run, x, row))
      } catch (stop) {
        if (stop !== AHEAD) throw stop
        ahead = true
      }
    }
    if (!ahead) return found
    after.push(next)
    handed[known - 1] = hands
  }
}

/** The functions `names` of `program` as a lane runs them over a uniform tile: every cell of the
 *  memory holds, at each exchange, what the lane shares — on a tile whose texels are all alike, every
 *  lane runs alike and reads its own values all around. */
export const onUniformTile = <F>(program: WgslSource, names: string[], scope: object) => {
  const shared: Texel[] = []
  const network = memoryOf(
    (at) => shared[Math.floor(at / SLOT)],
    (at, value) => {
      shared[Math.floor(at / SLOT)] = value
    },
  )
  return operatorsOf<F>(network, 0, 0, program, names, scope)
}

/** What `operator` gives each texel of the tile, every lane running it over its column. */
export function overTile<T>(operator: (operators: Operators, column: Column) => T[]) {
  const network = tileOf()
  const found: T[] = []
  for (const { x, row } of LANES) {
    operator(operatorsOf(network, x, row), columnOf(network, x, row)).forEach((value, r) => {
      found[(row + r) * TILE + x] = value
    })
  }
  return (x: number, y: number) => found[y * TILE + x]
}
