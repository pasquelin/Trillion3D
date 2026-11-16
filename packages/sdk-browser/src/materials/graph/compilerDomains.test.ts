// A scene whose only graph is worn by a domain other than the surfaces' — a decal, an object
// voxelised into the fog, a heterogeneous volume, a post-process material, a lamp's light function —:
// its preparation waits for the material graph's compiler (`sceneGraphs`, `graphsArriving`), so its
// first image wears that graph, as a scene whose surfaces wear one does
// (`compilerSession.test.ts`). No fixture holds the compiler here: the family is the test's own
// (`servedFamily`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { lightFunctionIdOf } from '../../../../sdk-core/src/world/material/lightFunctionMaterial.ts'
import { createSceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import { createSceneFogVolumeStore } from '../../../../sdk-core/src/scene/volume/store.ts'
import { createSceneHeterogeneousVolumeStore } from '../../../../sdk-core/src/scene/heterogeneousVolume/store.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { SUN } from '../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { litSession, servedFamily, sunAnd, turn } from '../../frame/slots/passSlot.fixture.ts'
import { usablePostProgram } from '../../post/materials/postProgram.ts'
import { usableGraphSlot } from '../../lighting/lightFunction/graphSlot.ts'
import { usableDecalProgram } from '../../modules/decals/decalProgram.ts'

/** The code the test serves for the family: the engine's own. */
const graphCode = () => import('./graphCode.ts')

/** A graph of `domain` that gives a constant colour on `output`. */
function constant(domain: Parameters<typeof material.graph>[0], output: string) {
  const graph = material.graph(domain)
  graph.output(output as never, graph.constant(1, 0.5, 0.25) as never)
  return graph
}

/** Each domain's scene: the context it is drawn with, and, where one reads it, whether its graph's
 *  program is usable once the preparation ended. */
const DOMAINS: Record<string, () => { context: Partial<EngineContext>; usable?: () => boolean }> = {
  decal() {
    const sceneDecals = createSceneDecalStore()
    sceneDecals.add({ id: 'decal', graph: constant('deferredDecal', 'baseColor') })
    const [decal] = sceneDecals.values
    return { context: { sceneDecals }, usable: () => !!usableDecalProgram(decal) }
  },
  fog() {
    const sceneVolumes = createSceneFogVolumeStore()
    sceneVolumes.add({ id: 'smoke', graph: constant('volume', 'emissive') })
    return { context: { sceneVolumes } }
  },
  volume() {
    const sceneHeterogeneousVolumes = createSceneHeterogeneousVolumeStore()
    sceneHeterogeneousVolumes.add({ id: 'cloud', source: 0, graph: constant('volume', 'emissive') })
    return { context: { sceneHeterogeneousVolumes } }
  },
  post() {
    const effects = new EffectChain()
    const post = material.postProcess({ graph: constant('postProcess', 'emissive') })
    effects.blendables.add(post)
    return { context: { effects }, usable: () => !!usablePostProgram(post) }
  },
  lamp() {
    const lamp = material.lightFunction({ graph: constant('lightFunction', 'emissive') })
    const sceneLights = sunAnd({
      ...SUN,
      id: 'lamp',
      castsShadow: false,
      lightFunction: lightFunctionIdOf(lamp),
    })
    return { context: { sceneLights }, usable: () => !!usableGraphSlot(lamp) }
  },
}

for (const [domain, scene] of Object.entries(DOMAINS))
  test(`a scene whose only graph is a ${domain}'s: its preparation waits for the compiler, and its first image wears the graph`, async () => {
    const served = servedFamily('materialGraph', graphCode)
    const { context, usable } = scene()
    const session = litSession(context)
    try {
      let prepared = false
      const preparing = session.backend.prepare().then(() => void (prepared = true))
      for (let waited = 0; waited < 50; waited++) await turn()
      assert.equal(served.asked(), 1, 'its round started by the preparation')
      assert.equal(prepared, false, 'the preparation waits for it')
      served.open()
      await preparing
      assert.equal(served.demand.arrived, true, 'arrived before the first image')
      if (usable) assert.equal(usable(), true, 'its program compiled for the first image')
    } finally {
      session.close()
      served.restore()
    }
  })
