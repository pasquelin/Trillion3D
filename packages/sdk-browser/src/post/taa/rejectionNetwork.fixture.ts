// The shading rejection's network run in JavaScript from the shipped text: the program, the tile
// its lanes share, and the operators as one lane runs them over a tile of hashed texels.
import { type WgslSource, wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { $cp } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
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
    ...scope,
  })

/** A cell no lane has written: zero in every channel. */
const BLANK: Texel = [0, 0, 0, 0]
/** The cells of one value of an exchange: the tile's texels. */
const SLOT = TILE * TILE
/** Thrown in a lane's `call` where the function it runs waits for the other lanes. */
const WAITING = Symbol('waiting')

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

/** What a lane hands at a meeting: a shuffle's value, nothing at a barrier. */
type Handed = { value: unknown } | undefined
/** A function of the program that waits, run up to its next meeting. */
type Waiting = Generator<Handed, unknown, void>
const isWaiting = (value: unknown): value is Waiting =>
  typeof (value as Waiting | undefined)?.next === 'function'
/** A pointer a function is given (`get`, `set`). */
const isPointer = (value: unknown) => {
  const pointer = value as { get?: unknown; set?: unknown } | null
  return typeof pointer?.get === 'function' && typeof pointer.set === 'function'
}

/**
 * `call` as one lane runs it over its `functions`, from one meeting to the next: the function it
 * runs is held where it waits and gone on with, never run again. `call` itself is no generator: it
 * is left where that function waits, and called again once it has answered. So it runs one function,
 * once, and gives one that waits no pointer: what it made before is made anew.
 */
function laneRun<F, T>(functions: F, call: (functions: F) => T) {
  let held: Waiting | undefined,
    answer: { value: unknown } | undefined,
    asked = false
  const given = Object.fromEntries(
    Object.entries(functions as Record<string, (...args: unknown[]) => unknown>).map(
      ([name, run]) => [
        name,
        (...args: unknown[]) => {
          if (asked) throw new Error(`a lane runs one function, once: ${name} is one more`)
          asked = true
          if (answer) return answer.value
          const found = run(...args)
          if (!isWaiting(found)) return found
          if (args.some(isPointer)) throw new Error(`${name} waits: it is given no pointer`)
          held = found
          throw WAITING
        },
      ],
    ),
  ) as F
  /** Goes on to the lane's next meeting: what it hands there, or what `call` returned. */
  return (): { met: Handed } | { found: T } => {
    if (!held)
      try {
        return { found: call(given) }
      } catch (stop) {
        if (stop !== WAITING) throw stop
      }
    const step = held!.next()
    if (!step.done) return { met: step.value }
    answer = { value: step.value }
    asked = false
    return { found: call(given) }
  }
}

/**
 * What `call` gives each lane of the tile when the lanes run the functions `names` of `program`
 * together, as a workgroup does: a lane's read after a barrier sees what every lane wrote before it,
 * a uniform load (`workgroupUniformLoad`) waits for the workgroup as a barrier does, and a shuffle
 * (`subgroupShuffle`) gives the value the lane at `source` of the lane's subgroup — its row of the
 * tile's lanes, as the wave network lays them (`rejectionNetworkWgsl.ts`) — hands it there.
 * Each function that reaches a meeting, a barrier or a shuffle, waits there (`shaderRun`'s
 * generators), and the lanes go on in turn from one meeting to the next, met in the same order by
 * all: between two, a lane reads the memory as it was at the last one, its own writes since unseen.
 * `scope` adds what the program names beyond the lane's (`operatorsOf`); `lanes`, the tile's by
 * default, are the places of the lanes run.
 */
export function inLockstep<F, T>(
  program: WgslSource,
  names: string[],
  scope: object,
  call: (functions: F, x: number, row: number) => T,
  lanes: readonly { x: number; row: number }[] = LANES,
): T[] {
  /** The memory at the last meeting, and as the lanes write it for the next. */
  let seen: Texel[] = []
  const next: Texel[] = []
  /** The values the lanes handed at the last meeting, if a shuffle, by their row and column. */
  let handed = new Map<string, unknown>()
  const network = memoryOf(
    (at) => seen[at],
    (at, value) => {
      next[at] = value
    },
  )
  const runs = lanes.map(({ x, row }) => {
    const functions = operatorsOf<F>(network, x, row, program, names, {
      ...scope,
      *workgroupBarrier() {
        yield
      },
      *workgroupUniformLoad(pointer: { get(): Texel }) {
        yield
        return pointer.get()
      },
      *subgroupShuffle(value: unknown, source: number) {
        yield { value: $cp(value) }
        return $cp(handed.get(`${row},${source}`))
      },
      // The wave network's half of its exchanges, the lane's own (`sharePhase`).
      sharePhase: 0,
    })
    return laneRun(functions, (given: F) => call(given, x, row))
  })
  const found = Array<T>(lanes.length),
    ended = new Set<number>()
  while (ended.size < lanes.length) {
    const hands = new Map<string, unknown>()
    let atBarrier = false
    runs.forEach((run, lane) => {
      if (ended.has(lane)) return
      const step = run()
      if ('found' in step) {
        found[lane] = step.found
        ended.add(lane)
      } else if (step.met) hands.set(`${lanes[lane].row},${lanes[lane].x}`, step.met.value)
      else atBarrier = true
    })
    if (atBarrier && hands.size) throw new Error('a lane is at a barrier, another at a shuffle')
    seen = next.slice()
    handed = hands
  }
  return found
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
