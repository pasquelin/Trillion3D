// A GRAPH'S PARAMETERS: numbers by rank, which the conditions, the blend grids and the speeds read
// with no lookup — the variables an Unreal animation blueprint reads off its avatar each update. A
// parameter is a value the page sets (`AnimationGraph.set`), a function read once an update, or one
// of the five a body gives (`GraphDefinition.body`). A boolean counts 1 or 0.
import type { Object3D } from '../../object/object3d.ts'
import type { GraphBody, GraphDefinition } from './graphTypes.ts'

/** The parameters a body gives, in the order they are stored. */
const BODY_PARAMETERS = ['speed', 'forward', 'strafe', 'verticalSpeed', 'grounded'] as const

/** A graph's parameters: their ranks by name, their values, what reads each, which are booleans. */
export class GraphParameters {
  /** Each parameter's rank by its name. */ readonly ranks = new Map<string, number>()
  /** Each parameter's value, a boolean 1 or 0. */ readonly values: Float64Array
  /** What reads each one once an update; `null`, the page sets it. */
  readonly readers: ((() => number | boolean) | null)[] = []
  /** Whether each one's value is a boolean, as last set or read. */ readonly booleans: Uint8Array
  /** The body read into the five body parameters, from rank `bodyAt`. */
  readonly body: GraphBody | null
  readonly bodyAt: number
  constructor(definition: GraphDefinition) {
    const declared = Object.entries(definition.parameters ?? {})
    this.body = definition.body ?? null
    const names = declared.map(([name]) => name)
    if (this.body)
      for (const name of BODY_PARAMETERS) {
        if (names.includes(name))
          throw new RangeError(`The parameter '${name}' is the body's: name it otherwise.`)
        names.push(name)
      }
    this.bodyAt = declared.length
    this.values = new Float64Array(names.length)
    this.booleans = new Uint8Array(names.length)
    names.forEach((name, rank) => this.ranks.set(name, rank))
    declared.forEach(([, value], rank) => {
      if (typeof value === 'function') this.readers.push(value)
      else {
        this.readers.push(null)
        this.store(rank, value)
      }
    })
    if (this.body) this.booleans[this.bodyAt + 4] = 1
  }
  /** The rank of the parameter `name`, refused by name (`RangeError`) for one the graph lacks;
   *  `what` says who asked. */
  rankOf(name: string, what: string) {
    const rank = this.ranks.get(name)
    if (rank === undefined) throw new RangeError(`${what} reads '${name}', which no parameter is.`)
    return rank
  }
  /** Stores `value` at `rank`. */
  store(rank: number, value: number | boolean) {
    this.values[rank] = +value
    this.booleans[rank] = typeof value === 'boolean' ? 1 : 0
  }
  /** The value of `rank`, a boolean as one. */
  valueAt(rank: number): number | boolean {
    return this.booleans[rank] ? this.values[rank] !== 0 : this.values[rank]
  }
  /** Reads every parameter a function or the body gives, once this update; `root` faces the body
   *  parameters' `forward` along its +z. */
  read(root: Object3D) {
    for (let rank = 0; rank < this.readers.length; rank++) {
      const reader = this.readers[rank]
      if (reader) this.store(rank, reader())
    }
    if (this.body) this.readBody(this.body, root)
  }
  /** The five body parameters, read off `body` and the world axes of `root`. Square roots, not
   *  `Math.hypot`, whose arguments a call boxes each update. */
  private readBody(body: GraphBody, root: Object3D) {
    const v = body.velocity as { x?: number; y?: number; z?: number; [i: number]: number }
    const x = v.x ?? v[0],
      y = v.y ?? v[1],
      z = v.z ?? v[2]
    const m = root.matrixWorld.elements,
      across = Math.sqrt(m[0] * m[0] + m[1] * m[1] + m[2] * m[2]) || 1,
      along = Math.sqrt(m[8] * m[8] + m[9] * m[9] + m[10] * m[10]) || 1
    const at = this.bodyAt,
      values = this.values
    values[at] = Math.sqrt(x * x + z * z)
    values[at + 1] = (x * m[8] + y * m[9] + z * m[10]) / along
    values[at + 2] = -(x * m[0] + y * m[1] + z * m[2]) / across
    values[at + 3] = y
    values[at + 4] = body.onGround === false ? 0 : 1
  }
}
