import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { SourceRecord } from './sourceFeed.ts'

/** A page's source at `(x, 0, 0)` asking the cells `targetState`. */
export function sourceAt(x: number, targetState: SourceRecord['targetState']): SourceRecord {
  const object = new Object3D()
  object.position.set(x, 0, 0)
  return {
    ...{ object, enabled: true, priority: 128, targetState },
    ...{ targetGrids: [], targetBehavior: 'include', shapes: [] },
  }
}
