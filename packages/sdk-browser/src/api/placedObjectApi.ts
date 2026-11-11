import type { PlacedObject } from '../../../sdk-core/src/world/object/placedObjects.ts'
import { noticeRefused, type WorldNotices } from '../diagnostic/world/worldNotices.ts'
import type { Engine, EngineContext } from '../session/engine/types.ts'
import { shown } from '../session/world/volumes.ts'
import { createNamedStoreApi } from './namedStoreApi.ts'

/** The writes of one store of named objects the placed nodes of one type are put in: an object is its node's settings, its name
 *  and its place. */
type Put = {
  put(object: { id: string; matrix: readonly number[] }): void
  remove(id: string): void
}

/**
 * The session's objects of the world's placed nodes (`PlacedObject`): each shown planar reflection, reflection capture and local fog
 * volume is the object of its store (`addPlanarReflection`, `addReflectionCapture`, `addLocalFogVolume`), named once, its settings
 * over the defaults and its place the node's world matrix, written whole at each sync — a still one changes nothing
 * (`createNamedStore.put`) —; hidden or gone, removed. A node its store refuses is said once (`content-refused`) and holds no object.
 * A session opened again is handed them all again.
 */
export function createExplorerPlacedObjectApi({
  check,
  engine,
  context,
}: {
  check: () => void
  engine: Engine
  context: EngineContext
}) {
  const kinds = {
    PlanarReflection: createNamedStoreApi(
      { check, engine, store: context.scenePlanarReflection },
      'planar reflection',
    ),
    ReflectionCapture: createNamedStoreApi(
      { check, engine, store: context.sceneReflectionCapture },
      'reflection capture',
    ),
    LocalFogVolume: createNamedStoreApi(
      { check, engine, store: context.sceneLocalFog },
      'local fog volume',
    ),
  } as Record<string, Put | undefined>
  const held = new Map<PlacedObject<object>, { id: string; kind: Put }>()
  const said = new WeakSet<PlacedObject<object>>()
  let next = 0
  return {
    /** Puts each shown node of `nodes`, the scene's placed nodes as its members keep them (`members.ts`), into its store and removes
     *  those held that are gone or hidden; a refusal is said on `notices`. */
    syncPlacedObjects(nodes: ReadonlySet<PlacedObject<object>>, notices: WorldNotices) {
      for (const [node, { id, kind }] of held)
        if (!nodes.has(node) || !shown(node)) {
          kind.remove(id)
          held.delete(node)
        }
      for (const node of nodes) {
        const kind = kinds[node.type]
        if (!kind || !shown(node)) continue
        const was = held.get(node)
        const id = was?.id ?? `world-${node.type}-${++next}`
        try {
          kind.put({ ...node.settings, id, matrix: [...node.matrixWorld.elements] })
          if (was?.kind !== kind) held.set(node, { id, kind })
        } catch (error) {
          if (!said.has(node)) noticeRefused(notices, node.type, (error as Error).message)
          said.add(node)
          if (held.delete(node)) kind.remove(id)
        }
      }
    },
  }
}
