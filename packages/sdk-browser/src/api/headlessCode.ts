/**
 * THE HEADLESS WORLDS, a family of its own (`headless`, loaded once by `headless()`,
 * `headlessFamily.ts`): a world `createWorld` makes, opened with no scenes (`openWorld`,
 * `worldParts`), on a canvas of its own where the page names none.
 */
import { openWorld } from '../session/world/world.ts'
import type { HeadlessParts } from '../session/world/worldParts.ts'
import type { WorldOptions } from '../session/world/options.ts'
import type { FrameMetrics } from '../../../sdk-core/src/contracts/metrics.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { UNMEASURED } from '../diagnostic/world/unmeasured.ts'
import type { Headless } from './headlessFamily.ts'

/** An HTML canvas's size when none is set. */
const WIDTH = 300,
  HEIGHT = 150

/** A canvas in no document — no window, no pointer lock, no context —: what a headless world reads
 *  its size from; its controls listen on it and on its document, and nothing sends them anything. */
function canvasOfItsOwn(): HTMLCanvasElement {
  const ownerDocument = Object.assign(new EventTarget(), {
    defaultView: null,
    pointerLockElement: null,
  })
  const rect = { x: 0, y: 0, left: 0, top: 0, width: WIDTH, height: HEIGHT }
  return Object.assign(new EventTarget(), {
    ...{ nodeName: 'CANVAS', width: WIDTH, height: HEIGHT },
    ...{ clientWidth: WIDTH, clientHeight: HEIGHT, style: {}, ownerDocument },
    getContext: () => null,
    getBoundingClientRect: () => ({ ...rect, right: WIDTH, bottom: HEIGHT }),
  }) as unknown as HTMLCanvasElement
}

/** What a read of a headless world's session, or of its physics' session, is refused with. */
const refusal = () =>
  new EngineError(
    'HEADLESS_WORLD',
    'This world is headless: it holds no device and draws nothing (`headless().createWorld`)',
  )

/** What a headless world is made with in place of what draws (`HeadlessParts`): no device, and
 *  none asked; a frame that steps it and runs its hooks on metrics of its own, which measure
 *  nothing and are rewritten in place as a drawn frame's; its controller stepped by its ticks
 *  unless its page leads it (`interactive: false`), as a loop steps it. */
function headlessParts(options: WorldOptions): HeadlessParts {
  const ready = Promise.resolve()
  const metrics: FrameMetrics = { ...UNMEASURED }
  return {
    device: { ready, pending: ready, gpuDevice: undefined, opened() {}, dispose() {} },
    refusal,
    lived(before, after) {
      before()
      after(metrics)
      return metrics
    },
    steps: options.interactive !== false,
  }
}

/** The headless worlds (`Headless`). */
export const headless: Headless = {
  createWorld(target, options = {}) {
    if (options.device !== undefined)
      throw new TypeError('headless.createWorld: a headless world draws on no device')
    return openWorld(target ?? canvasOfItsOwn(), options, headlessParts(options))
  },
}
