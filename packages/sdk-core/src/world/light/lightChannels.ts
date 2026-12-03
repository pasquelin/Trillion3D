import { Object3D } from '../object/object3d.ts'
import type { Light } from './light.ts'
import { lightChanged } from './lightNumbers.ts'
import { defineStore, storeOf } from '../fields/fieldCheck.ts'

/**
 * The light groups of a light (`Light.lightGroups`) are the node's own (`Object3D.lightGroups`,
 * held with the node's other switches): a light is a node, and a node that is in channels is in them whether
 * it lights or is lit. What a light adds is that a write reaches the world's light store at once.
 */
export function defineLightGroups(proto: Light) {
  const inherited = Object.getOwnPropertyDescriptor(Object3D.prototype, 'lightGroups')!
  const held = storeOf(Object3D.prototype, 'lightGroups')!
  Object.defineProperty(proto, 'lightGroups', {
    configurable: true,
    enumerable: true,
    get: inherited.get,
    set(this: Light, value: unknown) {
      inherited.set!.call(this, value)
      lightChanged(this)
    },
  })
  // Its unchecked store, the node's then the light store's: what its maker and a copy write.
  defineStore(proto, 'lightGroups', function (this: Light, value: never) {
    held.call(this, value)
    lightChanged(this)
  })
}
