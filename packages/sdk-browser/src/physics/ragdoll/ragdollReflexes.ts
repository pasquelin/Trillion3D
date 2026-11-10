/**
 * A ragdoll's reflexes as the page sets them (`Ragdoll.reflexes`): each one bounded from 0 to 1
 * (`RAGDOLL_REFLEXES`), a change asked of the physics at its next frame, where the module's
 * controller runs them (`packages/physics-jolt-wasm/src/ragdollReflexes.h`) — the get-up apart,
 * which is the page's (`ragdollGetUp.ts`).
 */
import {
  boundedReflex,
  RAGDOLL_REFLEXES,
  type RagdollReflexName,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { RAGDOLL_REFLEX } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollReflexes } from './ragdollTypes.ts'

/** The reflexes of one ragdoll, `asked` told of each change. */
export class ReflexControl implements RagdollReflexes {
  readonly #values = {} as Record<RagdollReflexName, number>
  readonly #asked: () => void
  constructor(asked: () => void) {
    this.#asked = asked
    for (const name of Object.keys(RAGDOLL_REFLEXES) as RagdollReflexName[])
      this.#values[name] = RAGDOLL_REFLEXES[name].default
  }
  get balance() {
    return this.#values.balance
  }
  set balance(value: number) {
    this.#set('balance', value)
  }
  get brace() {
    return this.#values.brace
  }
  set brace(value: number) {
    this.#set('brace', value)
  }
  get protectHead() {
    return this.#values.protectHead
  }
  set protectHead(value: number) {
    this.#set('protectHead', value)
  }
  get writhe() {
    return this.#values.writhe
  }
  set writhe(value: number) {
    this.#set('writhe', value)
  }
  get getUp() {
    return this.#values.getUp
  }
  set getUp(value: number) {
    this.#set('getUp', value)
  }
  get stagger() {
    return this.#values.stagger
  }
  set stagger(value: number) {
    this.#set('stagger', value)
  }
  /** Sets each reflex `values` gives, every one checked before any is set: a name of the table's
   *  own, never one every object inherits (`toString`). */
  assign(values: Partial<RagdollReflexes>) {
    const given = Object.entries(values) as [RagdollReflexName, number][]
    for (const [name, value] of given) {
      if (!Object.hasOwn(RAGDOLL_REFLEXES, name))
        throw new RangeError(`A ragdoll has no reflex ${name}.`)
      boundedReflex(name, value)
    }
    for (const [name, value] of given) this.#values[name] = value
    this.#asked()
  }
  /** The reflexes the module runs into `drive`, at their words past RAGDOLL_DRIVE's head. */
  writeInto(drive: Float32Array) {
    const at = (word: number) => word - RAGDOLL_REFLEX.balance
    const values = this.#values
    drive[at(RAGDOLL_REFLEX.balance)] = values.balance
    drive[at(RAGDOLL_REFLEX.brace)] = values.brace
    drive[at(RAGDOLL_REFLEX.protectHead)] = values.protectHead
    drive[at(RAGDOLL_REFLEX.writhe)] = values.writhe
    drive[at(RAGDOLL_REFLEX.stagger)] = values.stagger
  }
  #set(name: RagdollReflexName, value: number) {
    this.#values[name] = boundedReflex(name, value)
    this.#asked()
  }
}
