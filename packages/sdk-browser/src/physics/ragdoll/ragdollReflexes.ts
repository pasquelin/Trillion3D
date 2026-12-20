/**
 * A ragdoll's reflexes and damping as the page sets them (`Ragdoll.reflexes`, `Ragdoll.damping`):
 * each one bounded (`RAGDOLL_REFLEXES`, `RAGDOLL_DAMPING`), a change asked of the physics at its
 * next frame, where the module's controller runs them (`ragdollReflexes.h` in
 * `packages/physics-jolt-wasm/drivers/jolt/ragdoll/`) — the get-up apart, which is the page's
 * (`ragdollGetUp.ts`).
 */
import {
  boundedDamping,
  boundedReflex,
  RAGDOLL_DAMPING,
  RAGDOLL_REFLEXES,
  type RagdollDampingName,
  type RagdollReflexName,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import {
  RAGDOLL_DAMPING_AT,
  RAGDOLL_REFLEX,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollDamping, RagdollReflexes } from './ragdollTypes.ts'

/** The reflexes the module runs, in RAGDOLL_DRIVE's order, and the word the first is at. */
const MODULE_REFLEXES = Object.keys(RAGDOLL_REFLEX) as (keyof typeof RAGDOLL_REFLEX)[]
const FIRST = RAGDOLL_REFLEX.balance

/** Named numbers of `table`, each held by `bound`, `asked` told when one changes. */
class BoundedValues<N extends string> {
  readonly #values = {} as Record<N, number>
  readonly #table: Readonly<Record<N, { readonly default: number }>>
  readonly #bound: (name: N, value: number) => number
  readonly #kind: string
  readonly #asked: () => void
  constructor(
    table: Readonly<Record<N, { readonly default: number }>>,
    bound: (name: N, value: number) => number,
    kind: string,
    asked: () => void,
  ) {
    this.#table = table
    this.#bound = bound
    this.#kind = kind
    this.#asked = asked
    for (const name of Object.keys(table) as N[]) this.#values[name] = table[name].default
  }
  /** The value of `name`. */
  protected value(name: N) {
    return this.#values[name]
  }
  /** Sets `name`, held to its bounds; asked when it changed. */
  protected change(name: N, value: number) {
    const held = this.#bound(name, value)
    if (this.#values[name] === held) return
    this.#values[name] = held
    this.#asked()
  }
  /** Sets each value `values` gives, every one checked before any is set: a name of the table's
   *  own, never one every object inherits (`toString`); asked once when one changed. */
  assign(values: Partial<Record<N, number>>) {
    const given = Object.entries(values) as [N, number][]
    for (const [name, value] of given) {
      if (!Object.hasOwn(this.#table, name))
        throw new RangeError(`A ragdoll has no ${this.#kind} ${name}.`)
      this.#bound(name, value)
    }
    let changed = false
    for (const [name, value] of given) {
      changed ||= this.#values[name] !== value
      this.#values[name] = value
    }
    if (changed) this.#asked()
  }
  /** Sets every value back to its table's default; asked once when one changed. */
  reset() {
    let changed = false
    for (const name of Object.keys(this.#table) as N[]) {
      const value = this.#table[name].default
      changed ||= this.#values[name] !== value
      this.#values[name] = value
    }
    if (changed) this.#asked()
  }
}

/** The reflexes of one ragdoll, `asked` told of each change. */
export class ReflexControl extends BoundedValues<RagdollReflexName> implements RagdollReflexes {
  constructor(asked: () => void) {
    super(RAGDOLL_REFLEXES, boundedReflex, 'reflex', asked)
  }
  get balance() {
    return this.value('balance')
  }
  set balance(value: number) {
    this.change('balance', value)
  }
  get brace() {
    return this.value('brace')
  }
  set brace(value: number) {
    this.change('brace', value)
  }
  get protectHead() {
    return this.value('protectHead')
  }
  set protectHead(value: number) {
    this.change('protectHead', value)
  }
  get writhe() {
    return this.value('writhe')
  }
  set writhe(value: number) {
    this.change('writhe', value)
  }
  get getUp() {
    return this.value('getUp')
  }
  set getUp(value: number) {
    this.change('getUp', value)
  }
  get stagger() {
    return this.value('stagger')
  }
  set stagger(value: number) {
    this.change('stagger', value)
  }
  get teeter() {
    return this.value('teeter')
  }
  set teeter(value: number) {
    this.change('teeter', value)
  }
  get overWall() {
    return this.value('overWall')
  }
  set overWall(value: number) {
    this.change('overWall', value)
  }
  get windmill() {
    return this.value('windmill')
  }
  set windmill(value: number) {
    this.change('windmill', value)
  }
  /** The reflexes the module runs into `drive`, at their words past RAGDOLL_DRIVE's head. */
  writeInto(drive: Float32Array) {
    for (const name of MODULE_REFLEXES) drive[RAGDOLL_REFLEX[name] - FIRST] = this.value(name)
  }
}

/** The damping of one ragdoll, `asked` told of each change. */
export class DampingControl extends BoundedValues<RagdollDampingName> implements RagdollDamping {
  constructor(asked: () => void) {
    super(RAGDOLL_DAMPING, boundedDamping, 'damping', asked)
  }
  get linear() {
    return this.value('linear')
  }
  set linear(value: number) {
    this.change('linear', value)
  }
  get angular() {
    return this.value('angular')
  }
  set angular(value: number) {
    this.change('angular', value)
  }
  get tumble() {
    return this.value('tumble')
  }
  set tumble(value: number) {
    this.change('tumble', value)
  }
  get tumbleAbove() {
    return this.value('tumbleAbove')
  }
  set tumbleAbove(value: number) {
    this.change('tumbleAbove', value)
  }
  /** Its four floats into `drive`, at RAGDOLL_DRIVE's `RAGDOLL_DAMPING_AT` past its head. */
  writeInto(drive: Float32Array) {
    const at = RAGDOLL_DAMPING_AT - FIRST
    drive[at] = this.value('linear')
    drive[at + 1] = this.value('angular')
    drive[at + 2] = this.value('tumble')
    drive[at + 3] = this.value('tumbleAbove')
  }
}
