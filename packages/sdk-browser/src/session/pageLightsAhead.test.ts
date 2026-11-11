// A world's own lights — its lamps, its environment and the lit view — are in the session's store
// before its engine prepares (`ExplorerSource.lights`): the preparation compiles the programs the
// lit first image binds beside the others, never at the first frames after it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { probeEngineContext } from './engine.fixture.ts'
import type { ClusterManifest } from '../../../sdk-core/src/contracts/geometry.ts'
import { createPageCache } from '../geometry/streaming/pageCache.ts'
import { SUN } from '../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import type { SceneLightStore } from '../../../sdk-core/src/scene/light/store.ts'

const pageSources = {
  indices: new Map<string, Uint32Array>(),
  streamer: { read: async () => undefined, readBytes: async () => undefined, reserve() {} },
  pageCache: createPageCache(),
  preload: 'visible',
} as never

test('the page’s lights and the lit view are in the store its engine is built on', async () => {
  let built: { count: number; unlit: boolean; view: string } | undefined
  await probeEngineContext({ primitives: [] } as unknown as ClusterManifest, pageSources, {
    lights: (store) => {
      store.setView('lit')
      store.add(SUN)
    },
    built: (context) => {
      const store = context.sceneLights as SceneLightStore
      built = { count: store.count, unlit: store.unlit, view: store.lightingView }
    },
  })
  assert.deepEqual(built, { count: 1, unlit: false, view: 'lit' })
})
