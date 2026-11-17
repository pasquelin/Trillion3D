import { object } from './index.ts'
import { geometry } from '../geometry/index.ts'
import type { SceneLink } from './sceneLink.ts'

/** An instanced mesh of `capacity` placements in a world recording what it is told: the first and
 *  last placement each write reaches (`SceneLink.instances`). */
export function linkedInstances(capacity: number) {
  const told: [number, number][] = []
  const mesh = object.instanced(geometry.box(1, 1, 1), undefined, capacity)
  const instances = (_: unknown, from: number, to: number) => void told.push([from, to])
  mesh._link = { instances } as unknown as SceneLink
  return { mesh, told }
}
