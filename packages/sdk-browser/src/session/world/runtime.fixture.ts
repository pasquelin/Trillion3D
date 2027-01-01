import assert from 'node:assert/strict'
import { after } from 'node:test'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { createWorldNotices, worldNoticeListeners } from '../../diagnostic/world/worldNotices.ts'
import type { Waited } from '../openWatch.ts'
import type { Scene } from './scene.ts'
import { createWorldRuntime } from './runtime.ts'
import { createWorldModules } from './worldModules.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { pageLocation } from '../../../../../tests/kit/pageLocation.ts'
import './sessionCode.fixture.ts'

const restoreLocation = pageLocation(new URL('http://engine.test/'))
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
/** The notices of the runtimes made here still open: each closes with its runtime
 *  (`runtimeOf`), the rest once the file's tests ended. */
const openNotices = new Set<ReturnType<typeof createWorldNotices>>()
after(() => {
  for (const notices of openNotices) notices.close()
  stopListening()
  assert.deepEqual(contentRefusals, [], 'a content change was refused by the session')
  restoreLocation()
})

export type Open = NonNullable<Parameters<typeof createWorldRuntime>[0]['open']>

/** The notices each runtime made here says on (`runtimeOf`). */
const noticesByRuntime = new WeakMap<object, ReturnType<typeof createWorldNotices>>()
/** The notices `runtime`, made by `runtimeOf`, says on: what a proof of their closing says on. */
export const noticesOf = (runtime: object) => noticesByRuntime.get(runtime)

/** A runtime on a canvas stand-in, whose every failure is handed to `failed`; `more` sets the
 *  inputs a test reads itself (the page's camera, the loads in flight). Its notices close when it
 *  is disposed, as a world's close when it stops (`handles.ts`, `worldDiagnostic`): what its work
 *  in flight says once its session is gone reaches no runtime made after it. */
export function runtimeOf(
  scene: Scene,
  ready: Promise<void>,
  failed: (error: unknown) => void,
  open?: Open,
  opening: () => void = () => {},
  canvas = { width: 1, height: 1 } as HTMLCanvasElement,
  more: Partial<Parameters<typeof createWorldRuntime>[0]> = {},
) {
  const notices = createWorldNotices()
  const runtime = createWorldRuntime({
    canvas,
    scene,
    ready: () => ready,
    open,
    camera: () => new Camera('perspective'),
    viewport: () => undefined,
    options: () => ({ manifestUrl: '' }),
    drawing: () => true,
    simpleLights: () => [],
    opened: () => {},
    frame: () => {},
    drawn: () => false,
    display: () => ({ exposure: 1, toneMapping: 'filmic' }),
    modules: createWorldModules({ canvas, changed: () => {} }),
    diagnostic: { notices, failed, opening },
    ...more,
  })
  openNotices.add(notices)
  noticesByRuntime.set(runtime, notices)
  const dispose = runtime.dispose
  runtime.dispose = () => {
    try {
      dispose()
    } finally {
      notices.close()
      openNotices.delete(notices)
    }
  }
  return runtime
}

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
    /** Measures no motion: an instance that took another slot is followed by no pose. */
    followPlacements() {},
    /** Composes no row on the GPU: the world writes them itself. */
    composePlacements: () => false,
    setEnvironment: (environment: { irradiance?: number[] }) =>
      void (written.irradiance = environment.irradiance),
    addLight: (record: SceneLight) => void written.lights.push(record),
    setLight() {},
    replaceLight: (record: SceneLight) =>
      void (written.lights = [...written.lights.filter(({ id }) => id !== record.id), record]),
    removeLight: (id: string) =>
      void (written.lights = written.lights.filter((record) => record.id !== id)),
    /** The background, written before the first frame (`./background.ts`). */
    setClearColor() {},
    /** No rectangle's picture to draw, no placed object to draw. */
    syncRectLightPictures() {},
    syncPlacedObjects: () => false,
    /** No sky to draw. */
    applySky() {},
    render: () => ({}),
    /** Its frames draw their image (`MeasuredWorldOptions.drawing`). */
    drawing: true,
    /** No optional family on its way, no wait for pages drawing: every frame draws
     *  (`../familyUse.ts`). */
    frameWaits: (): Promise<void> | undefined => undefined,
    /** Nothing on its way to its images. */
    onItsWay: (): Waited[] => [],
    dispose() {},
  }
  return { session, written }
}

/** A runtime on `scene` whose sessions are one stand-in (`sessionStandIn`): each opening counted
 *  (`opens`), each refresh of its materials kept (`refreshed`, whether it wrote values). */
export function refreshedRuntime(scene: Scene) {
  const { session } = sessionStandIn()
  const opens = { count: 0 }
  const refreshed: (boolean | undefined)[] = []
  Object.assign(session, {
    refreshMaterials: (values?: boolean) => (refreshed.push(values), true),
  })
  const open = (async () => (opens.count++, session)) as unknown as Open
  const runtime = runtimeOf(scene, Promise.resolve(), (error) => assert.fail(String(error)), open)
  return { runtime, opens, refreshed }
}
