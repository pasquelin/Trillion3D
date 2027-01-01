// A world on the engine's own session over the mock device (`openMeasuredWorld`), not a stand-in:
// what the proofs of a world's content reaching the image share — its canvas, its opening, what it
// refused or failed with, and whether a mesh draws. The SDK module is the caller's to load
// (`./engineWorld.fixture.ts` loads it on the main thread first).
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND, type FakeDeviceOptions } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice, ownTextureMakers } from '../../../../../tests/kit/fakeDevice/fakeDeviceCore.ts'
import { createWorldNotices, worldNoticeListeners } from '../../diagnostic/world/worldNotices.ts'
import type { EngineDiagnostic } from '../../diagnostic/events/types.ts'
import { openMeasuredWorld } from '../explorer.ts'
import type { ExplorerSource } from '../prepare.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import type { Seat } from './batches.ts'
import { createWorldRuntime } from './runtime.ts'
import type { WorldRuntimeInputs } from './runtimeInputs.ts'
import { createWorldModules } from './worldModules.ts'
import { Scene } from './scene.ts'
import { pause } from '../../geometry/cluster/checked.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'
import './sessionCode.fixture.ts'

/** A canvas of `width` × `height` pixels shown at `css`, whose WebGPU context presents into a mock texture of `device`, in a document of no
 *  window that hears listeners as a page's does — a controller of the character or an avatar listens
 *  on it for the keys and the pointer lock —, nothing sending it any. Its textures are made as a
 *  page's are, by the device's own `createTexture` as the device was made (`ownTextureMakers`),
 *  however late the canvas is: never through the one the session's ledger follows, which counted
 *  each frame's as made and never destroyed. */
export function canvasOf(device: GPUDevice, [width, height] = [64, 64], css = [width, height]) {
  const make = ownTextureMakers.get(device) ?? device.createTexture.bind(device)
  const context = {
    configure() {},
    unconfigure() {},
    getCurrentTexture: () => make({ size: [width, height], format: 'bgra8unorm', usage: 16 }),
  }
  return {
    ...{ nodeName: 'CANVAS', width, height, clientWidth: css[0], clientHeight: css[1] },
    style: {},
    addEventListener() {},
    removeEventListener() {},
    getContext: (kind: string) => (kind === 'webgpu' ? context : null),
    ownerDocument: Object.assign(new EventTarget(), { defaultView: undefined }),
  } as unknown as HTMLCanvasElement
}

/**
 * A world its page leads (`interactive: false`), built in code — its side files none —, on the
 * engine's own session over a mock device `gpu` made with `device`'s options (`BACKEND`: pipelines
 * built at the call): `opening` hears the source of each opening before the session opens on it;
 * `heard`, where given, the engine's diagnostics (`onDiagnostic`); `clock`, the frames' clock of a
 * world on a fixed time step, its milliseconds in its slot `[0]` (`WorldRuntimeInputs.clock`), else
 * the wall clock; `given`, options the session opens with beside the page's own; `camera`, the
 * page's camera, a perspective one at the origin where none is given; `ended`, told as each frame
 * ends whether it drew an image; `display`, what its display shows beside its plain exposure and
 * curve (its fog, its air), read live. `said` keeps every content the session left out
 * (`content-refused`) and every failure; the world's notices close at the test's end, as a world's
 * do when it stops: none it says past it is heard by a world opened after. `seatOf` is the row a
 * mesh is drawn from, and `draws` whether it draws now: its row live, with every page of it
 * resident (`sourceResident`).
 */
export function engineWorld(
  t: TestContext,
  opening?: (source: ExplorerSource) => void,
  device: FakeDeviceOptions = BACKEND,
  {
    heard,
    clock,
    given = {},
    camera = new Camera('perspective'),
    ended,
    display = {},
  }: {
    heard?: (diagnostic: EngineDiagnostic) => void
    clock?: Float64Array
    given?: Partial<MeasuredWorldOptions>
    camera?: Camera
    ended?: (imaged: boolean) => void
    display?: Partial<ReturnType<WorldRuntimeInputs['display']>>
  } = {},
) {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(device)
  const canvas = canvasOf(gpu.device)
  const said = { refused: [] as string[], failed: [] as string[] }
  t.after(
    worldNoticeListeners.subscribe(({ phase, context }) => {
      if (phase === 'content-refused') said.refused.push(`${context?.what}: ${context?.reason}`)
    }),
  )
  const open: typeof openMeasuredWorld = async (target, options, source) => {
    opening?.(source!)
    return openMeasuredWorld(
      target,
      { ...options, gpuDevice: gpu.device, onDiagnostic: heard },
      source,
    )
  }
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const notices = createWorldNotices()
  // A frame drew an image when its camera's cut ran: the mock device recorded one since the frame
  // before (`FakeImage`). One that ran none — its hold kept it, or the cut's tables were being made
  // again (`../../frame/render/gpuCut.ts`, `cutFrame`) — drew none: the display shows the image
  // before it, whatever rows the frame wrote.
  let images = gpu.images.length
  const frame = () => {
    const imaged = gpu.images.length > images
    images = gpu.images.length
    ended?.(imaged)
  }
  const runtime = createWorldRuntime({
    ...{ canvas, scene, open, ready: () => Promise.resolve() },
    camera: () => camera,
    clock,
    viewport: () => undefined,
    options: () => ({ manifestUrl: '', interactive: false, ...given }),
    ownEngine: given.engine !== undefined,
    drawing: () => given.drawing !== false,
    simpleLights: () => [],
    ...{ opened() {}, frame, drawn: () => false },
    display: () => ({ exposure: 1, toneMapping: 'filmic', ...display }),
    modules: createWorldModules({ canvas, changed: () => {} }),
    diagnostic: {
      notices,
      failed: (error) => void said.failed.push(String(error)),
      opening() {},
    },
  })
  // Its notices close with it, as a world's do when it stops (`handles.ts`, `worldDiagnostic`):
  // what its work in flight says once its session is gone reaches no world opened after it.
  t.after(() => {
    try {
      runtime.dispose()
    } finally {
      notices.close()
    }
  })
  const seatOf = (mesh: Mesh) => scene._link!.seat?.(mesh) as Seat | null
  const draws = (mesh: Mesh) => {
    const seat = seatOf(mesh),
      rows = seat?.batch.rows
    return (
      !!rows && rows.live[seat.row] === 1 && !!runtime.explorer?.sourceResident?.(rows, seat.row)
    )
  }
  /** Whether the last image the mock device drew holds `seat`'s row: live, at least one cluster
   *  drawn from its pages (`sourceSpan`), and every page it drew from resident at that image
   *  (`FakeImage`) — no hole, not an empty cut. What it merely asks says nothing. */
  const seatInImage = (seat: Seat | null | undefined) => {
    const rows = seat?.batch.rows
    if (!seat || !rows || rows.live[seat.row] !== 1) return false
    const span = runtime.explorer?.sourceSpan?.(rows, seat.row),
      image = gpu.images.at(-1)
    if (!span || !image) return false
    const within = (page: number) => page >= span.base && page < span.base + span.count
    return image.drawn.some(within) && !image.missing.some(within)
  }
  const inImage = (mesh: Mesh) => seatInImage(seatOf(mesh))
  return { gpu, scene, runtime, said, seatOf, draws, inImage, seatInImage }
}

/** The device of `world` (`engineWorld`) answering its validation scopes `ms` after it is asked,
 *  as a loaded browser's GPU process does: what waits on one — a cut's making, a merge's join —
 *  outlasts the gap between two frames. */
export function answeringLate({ gpu }: Pick<ReturnType<typeof engineWorld>, 'gpu'>, ms: number) {
  const device = gpu.device as { popErrorScope: () => Promise<GPUError | null> }
  const pop = device.popErrorScope.bind(device)
  device.popErrorScope = () => {
    const answer = pop()
    return pause(ms).then(() => answer)
  }
}

/** The most frames a wait gives what it waits for (`framesUntil`). */
export const MOST_FRAMES = 300

/** A wait that leads `frame` till `done` holds — asserted, `what` named, within `MOST_FRAMES`. */
export const framesUntil =
  (frame: () => Promise<void>) => async (done: () => boolean, what: string) => {
    await stepUntil(done, MOST_FRAMES, frame)
    assert.ok(done(), `${what}, within ${MOST_FRAMES} frames`)
  }
