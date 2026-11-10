import assert from 'node:assert/strict'
import { after } from 'node:test'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { createWorldNotices, worldNoticeListeners } from '../../diagnostic/world/worldNotices.ts'
import type { Scene } from './scene.ts'
import { createWorldRuntime } from './runtime.ts'
import { createWorldModules } from './worldModules.ts'
import '../../wasm/sdkWasm.fixture.ts'

const saved = { location: Reflect.get(globalThis, 'location') }
Reflect.set(globalThis, 'location', new URL('http://engine.test/'))
Reflect.set(globalThis, 'ProgressEvent', globalThis.ProgressEvent ?? Event)
/** Every content the session refused in these tests' runtimes, said on `content-refused`, and every
 *  reopen for a cause but a lost device or an option: each one a defect. */
const contentRefusals: unknown[] = []
const stopListening = worldNoticeListeners.subscribe(({ phase, context }) => {
  if (phase === 'content-refused') contentRefusals.push(context)
  if (
    phase === 'session-reopen' &&
    (context?.defect ||
      !/^(device-lost|option)(\+(device-lost|option))*$/.test(`${context?.cause}`))
  )
    contentRefusals.push(context)
})
after(() => {
  stopListening()
  assert.deepEqual(contentRefusals, [], 'a content change was refused by the session')
  Reflect.set(globalThis, 'location', saved.location)
})

export type Open = NonNullable<Parameters<typeof createWorldRuntime>[0]['open']>

/** A runtime on a canvas stand-in, whose every failure is handed to `failed`; `more` sets the
 *  inputs a test reads itself (the page's camera, the loads in flight). */
export const runtimeOf = (
  scene: Scene,
  ready: Promise<void>,
  failed: (error: unknown) => void,
  open?: Open,
  opening: () => void = () => {},
  canvas = { width: 1, height: 1 } as HTMLCanvasElement,
  more: Partial<Parameters<typeof createWorldRuntime>[0]> = {},
) =>
  createWorldRuntime({
    canvas,
    scene,
    ready: () => ready,
    open,
    camera: () => new Camera('perspective'),
    viewport: () => undefined,
    options: () => ({ manifestUrl: '' }),
    opened: () => {},
    frame: () => {},
    drawn: () => false,
    display: () => ({ exposure: 1, toneMapping: 'filmic' }),
    modules: createWorldModules({ canvas, changed: () => {} }),
    diagnostic: { notices: createWorldNotices(), failed, opening },
    ...more,
  })

/** A session stand-in: what the runtime writes into it — lights, view, environment — is kept. */
export function sessionStandIn() {
  const written = {
    view: 'auto',
    lights: [] as SceneLight[],
    irradiance: undefined as number[] | undefined,
  }
  const session = {
    camera: {
      position: { set() {} },
      quaternion: { set() {} },
      viewTarget: { set() {} },
      updateProjectionMatrix() {},
      updateMatrixWorld() {},
    },
    setLightingView: (view: string) => void (written.view = view),
    invalidate() {},
    /** Grows no buffer in place: a held batch seats on its free rows alone. */
    growsInPlace: () => false,
    growPlacements() {},
    refreshMaterials: () => {},
    updatePlacements() {},
    updatePlacementRuns() {},
    /** Composes no row on the GPU: the world writes them itself. */
    composePlacements: () => false,
    setEnvironment: (environment: { irradiance?: number[] }) =>
      void (written.irradiance = environment.irradiance),
    addLight: (record: SceneLight) => void written.lights.push(record),
    setLight() {},
    removeLight: (id: string) =>
      void (written.lights = written.lights.filter((record) => record.id !== id)),
    /** The background, written before the first frame (`./background.ts`). */
    setClearColor() {},
    /** No rectangle's picture to draw, no profile read to hold, no placed object to draw. */
    syncRectLightPictures() {},
    syncLightProfiles() {},
    syncPlacedObjects() {},
    /** No sky to draw. */
    applySky() {},
    render: () => ({}),
    /** No optional family on its way, no wait for pages drawing: every frame draws
     *  (`../familyUse.ts`). */
    frameWaits: (): Promise<void> | undefined => undefined,
    dispose() {},
  }
  return { session, written }
}
