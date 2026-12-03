// The shadows' row of the pass slots (`SHADOWS_SLOT`, `./engine.ts`): it wants every image of a lit
// view where a light takes a shadow and no other — a raw view plans no map; the preparation fetches the code as it starts where it is
// wanted (`shadowsAhead`) and makes the maps' pipelines with it in the step that made them before the
// shadows were a module; a session whose lights take no shadow fetches nothing and draws its lights
// unshadowed, as the code's plan leaves them (`shadowlessLights`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { SHADOWS_SLOT, shadowsAhead } from './engine.ts'

/** A runtime as the row reads it: the session's shadow quality, the view's diagnostic mode and the
 *  shadow raster's page group its device made — `pageLayout` false: refused. */
const runtimeOf = (shadowQuality: number, diagnostic = 'beauty', pageLayout = true) =>
  ({
    context: { shadowQuality },
    run: { diagnostic },
    lights: { pageLayout: pageLayout ? {} : undefined },
  }) as unknown as WebgpuPagesRuntime

/** The shadow slices of `session`'s lights after an image drawn over slices that named a map: what
 *  the image left them. */
function slicesAfterImage(session: ReturnType<typeof litSession>) {
  const { store } = session.rt.lights
  for (let slot = 0; slot < store.count; slot++) store.assignSlice(slot, 0)
  session.backend.render(cameraAt(0.1, 5))
  return Array.from({ length: store.count }, (_, slot) => store.sliceOf(slot))
}

test('the row wants every image of a lit view where a light takes a shadow, and no other', () => {
  assert.equal(SHADOWS_SLOT.wanted(runtimeOf(3)), true)
  assert.equal(SHADOWS_SLOT.wanted(runtimeOf(3, 'paged-shadow-map-virtual-page')), true)
  assert.equal(SHADOWS_SLOT.wanted(runtimeOf(0)), false)
  assert.equal(SHADOWS_SLOT.wanted(runtimeOf(3, 'clusters')), false, 'a raw view')
  assert.equal(SHADOWS_SLOT.wanted(runtimeOf(3, 'beauty', false)), false, 'the page group refused')
})

test('the preparation fetches the code as it starts where a light takes a shadow, and nowhere else', () => {
  const served = servedFamily('shadows', async () => ({ passSlot: {} }))
  try {
    shadowsAhead(runtimeOf(0))
    shadowsAhead(runtimeOf(3, 'clusters'))
    assert.equal(served.asked(), 0)
    shadowsAhead(runtimeOf(3))
    assert.equal(served.asked(), 1)
  } finally {
    served.restore()
  }
})

test("the code is fetched as the preparation starts, and the maps' pipelines are asked in the shadows' step, as before the shadows were a module", async () => {
  const steps: string[] = []
  let askedAtStart = -1
  // The steps begun when the maps' pipelines were asked: the shadows' step runs beside the cut's
  // (`finishPreparation`), whose own notes may come between its start and that ask.
  let begunBefore: string[] | undefined
  const served = servedFamily('shadows', async () => {
    const code = await import('./shadowsCode.ts')
    return {
      ...code,
      preparePagedShadowPipelines: (rt: WebgpuPagesRuntime, device: GPUDevice) => {
        begunBefore ??= steps.slice()
        return code.preparePagedShadowPipelines(rt, device)
      },
    }
  })
  const session = litSession({
    preparationStep: (step: string) => {
      if (!steps.length) askedAtStart = served.asked()
      steps.push(step)
    },
  } as Partial<EngineContext>)
  try {
    served.open()
    await session.backend.prepare()
    assert.equal(askedAtStart, 1, 'the code asked before the first step of the preparation')
    assert.ok(
      begunBefore?.includes('shadow pipelines'),
      "the maps' pipelines asked in the shadows' step",
    )
  } finally {
    session.close()
    served.restore()
  }
})

test('a session whose lights take no shadow fetches nothing and draws its lights unshadowed', async () => {
  const served = servedFamily('shadows', () => import('./shadowsCode.ts'))
  const session = litSession({ shadowQuality: 0 } as Partial<EngineContext>)
  try {
    await session.backend.prepare()
    // Rendered one by one: each render draws its image, none held; a flush may draw more of its own.
    for (let image = 0; image < 2; image++) {
      const drawn = session.drawnImages()
      session.backend.render(cameraAt(image * 0.02, 5))
      assert.equal(session.drawnImages(), drawn + 1, 'every image drawn')
    }
    await session.backend.flush()
    assert.equal(served.asked(), 0, 'no code fetched')
    assert.deepEqual(slicesAfterImage(session), [-1], 'the sun unshadowed')
  } finally {
    session.close()
    served.restore()
  }
})

test("a session whose shadows' code is refused draws its lights unshadowed", async () => {
  const served = servedFamily('shadows', () => import('./shadowsCode.ts'), 1000)
  const session = litSession()
  try {
    served.open()
    await session.backend.prepare()
    assert.ok(served.refusals() > 0, 'the code refused')
    assert.deepEqual(slicesAfterImage(session), [-1], 'the sun unshadowed')
  } finally {
    session.close()
    served.restore()
  }
})
