import { prepareExplorerEngine } from './engine.ts'
import type { EngineContext, Engine } from './engine/types.ts'
import type { ClusterManifest } from '../../../sdk-core/src/contracts/geometry.ts'
import type { ExplorerSession } from './session.ts'
import type { Texture } from '../../../sdk-core/src/texture/contract.ts'
import { joined } from '../../../sdk-core/src/runtime/joined.ts'

type PageSources = Parameters<typeof prepareExplorerEngine>[1]['pageSources']

/**
 * The context `prepareExplorerEngine` hands the engine of a session on `metadata`, as a probe
 * engine sees it: `probe` overrides that engine's members, `session` the session's, `options` its
 * load options (imported lights off, since Node serves no `lights.json`), `lights` the page's own
 * lights declared before the engine (`ExplorerSource.lights`), `built` hearing the context as the
 * engine is built.
 */
export async function probeEngineContext(
  metadata: ClusterManifest,
  pageSources: PageSources,
  {
    options = {},
    probe = {},
    session = {},
    base = 'http://localhost/cache/',
    worldRoots = [],
    ranks = new Map(),
    lights,
    built,
  }: {
    options?: object
    probe?: Partial<Engine>
    session?: Partial<ExplorerSession>
    base?: string
    worldRoots?: Parameters<typeof prepareExplorerEngine>[1]['worldRoots']
    /** The glTF rank of each texture of the scene, its cache's. */
    ranks?: Map<Texture, number>
    lights?: Parameters<typeof prepareExplorerEngine>[1]['lights']
    built?: (context: EngineContext) => void
  } = {},
) {
  let seen: EngineContext | undefined
  const backend = joined(
    { id: 'probe', prepare: async () => {}, dispose: () => {}, hostTableBytes: () => 0 },
    probe,
  ) as unknown as Engine
  const opened = {
    canvas: { width: 4, height: 4 },
    options: { ...options, importedLights: false },
    scope: 'full',
    metadata,
    diagnosticChannel: { enabled: false, detail: 'summary', emit: () => {} },
    emit: () => {},
    diagnose: () => {},
    ...session,
  } as unknown as ExplorerSession
  await prepareExplorerEngine(opened, {
    source: {} as never,
    draws: [],
    textureCaches: [{ ranks, metadata, base }],
    pageSources,
    factory: (context) => {
      seen = context
      built?.(context)
      return backend
    },
    base,
    worldRoots,
    lights,
  })
  return seen!
}
