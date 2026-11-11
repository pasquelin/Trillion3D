// #725, #483 rule 5: out of memory on a frame target is absorbed. The targets — the Hi-Z pyramid
// among them, the one occlusion path (#1483) — are made under the device's out-of-memory check, in
// the frame that asks them, which draws into them at once; the device's verdict comes after. What it
// refuses is released and refused by name, the frames held on it, never reported as a lost device,
// and nothing is dropped to make room.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { camera, disposeQuadRun, quadBackend, quadScene } from '../backend/testScenes.fixture.ts'
import { collectClusterPages } from '../../geometry/selection/collect.ts'
import { packDagSelection } from '../../geometry/dag/pack/pack.ts'
import { refusing } from './refusing.fixture.ts'
import type { EngineDiagnostic } from '../../diagnostic/events/types.ts'
import { graphDraws } from '../../geometry/selection/drawSource.ts'
import { RETRY_MS } from '../../gpu/core/backoff.ts'
import type { AdmitGpuMemory } from '../../session/memory/activeMemory.ts'

/** The label of the Hi-Z pyramid's level 0 (`visibility/hiz/gpu/pyramid.ts`). */
const HI_Z_LEVEL_0 = 'Trillion3D Hi-Z level 0'

const COLOR = 'Trillion3D display color'

/** A quad backend drawn once at 32 × 32, on a device that answers the `label` target made at
 *  48 × 48 with `answer`, told whether the Hi-Z pyramid is alive; then resized to 48 × 48. */
async function resized(
  answer: (raise: (message: string) => void, hizAlive: boolean) => unknown,
  label = COLOR,
  options: Partial<Parameters<typeof quadBackend>[1]> = {},
  to = 48,
) {
  installGpuGlobals()
  const scene = quadScene()
  const gpu = refusing(
    'createTexture',
    label,
    (raise, { size }) => {
      const hizAlive = gpu.textures.some(
        (texture) => texture.label === HI_Z_LEVEL_0 && !gpu.destroyed.includes(texture),
      )
      if (size?.width === to) answer(raise, hizAlive)
    },
    {
      packed: packDagSelection(
        collectClusterPages(
          scene.source,
          graphDraws(scene.source, scene.associations),
          scene.metadata,
          scene.indices,
        ).roots,
      ),
    },
  )
  const viewport: [number, number] = [32, 32]
  const events: EngineDiagnostic[] = []
  // A fixed scale, the display's own: the targets refused are the ones its frames draw in.
  const mounted = quadBackend(gpu.device, {
    viewport,
    renderScale: 1,
    onDiagnostic: (event: EngineDiagnostic) => events.push(event),
    ...options,
  })
  const { fixture } = mounted,
    backend = mounted.backend
  await backend.prepare()
  const cam = camera()
  backend.render(cam)
  await backend.flush()
  viewport[0] = viewport[1] = to
  const said = (phase: string) => events.filter((event) => event.phase === phase)
  const widths = (label: string) =>
    gpu.textures
      .filter((made) => made.label === label && !gpu.destroyed.includes(made))
      .map((made) => made.width)
  const dispose = () => {
    assert.equal(said('gpu-device-lost').length, 0, 'never reported as a lost device')
    disposeQuadRun(backend, scene)
    fixture.geometry.dispose()
    fixture.material.dispose()
  }
  return { gpu, backend, cam, said, widths, dispose }
}

test('a new display size is drawn in the frame that asks it: its targets made there, never held', async () => {
  const s = await resized(() => {})
  try {
    const draws = s.gpu.draws.length
    s.backend.render(s.cam)
    assert.equal(s.backend.metrics().frameVerdict, 'drawn', 'drawn, not held for the device')
    assert.ok(s.gpu.draws.length > draws, 'drawn')
    assert.deepEqual(s.widths(COLOR), [48], 'into the targets of the new size, made in the frame')
    await s.backend.pendingFrame()
    s.backend.render(s.cam)
    assert.deepEqual(s.widths(COLOR), [48], 'granted, they stay')
    assert.equal(s.said('frame-targets-refused').length, 0)
  } finally {
    s.dispose()
  }
})

/** A total the page set, which shrinks the geometry pool once the canvas grew (`grown.is`): the
 *  split moves it before the targets are made, never beside them. */
function poolsMovedOnGrowth() {
  const grown = { is: false }
  const admitGpuMemory: AdmitGpuMemory = (active) => ({
    geometryPoolBytes: active.geometryMinimum + (grown.is ? 1 : 2) * 2 ** 20,
    texturePoolBytes: active.textureMinimum + 2 ** 26,
  })
  return { grown, admitGpuMemory }
}

/** Frames of `s` until it draws into targets `width` wide, each said: its verdict and the widths
 *  drawn into. Between two, the device answers and a task runs (the pools' funding settles). */
async function framesUntil(s: Awaited<ReturnType<typeof resized>>, width: number) {
  const seen: { verdict: unknown; widths: number[] }[] = []
  for (let k = 0; k < 20 && seen.at(-1)?.widths[0] !== width; k++) {
    s.backend.render(s.cam)
    seen.push({ verdict: s.backend.metrics().frameVerdict, widths: s.widths(COLOR) })
    await s.backend.pendingFrame()
    await new Promise((settle) => setTimeout(settle))
  }
  return seen
}

// The engine's own loop draws the exact size once the targets land: the frames meanwhile are drawn in those in place.
test('a new size whose funding moves the pools is drawn in the targets in place until they moved, never held (#1576)', async () => {
  const { grown, admitGpuMemory } = poolsMovedOnGrowth()
  const s = await resized(() => {}, COLOR, { admitGpuMemory, ownLoop: true })
  try {
    grown.is = true
    const seen = await framesUntil(s, 48)
    assert.deepEqual(seen[0], { verdict: 'drawn', widths: [32] }, 'drawn in those in place')
    assert.ok(seen.length > 1, 'nothing made before the pools moved')
    assert.ok(
      seen.every(({ verdict }) => verdict === 'drawn'),
      `no frame held: ${seen.map(({ verdict }) => verdict)}`,
    )
    assert.deepEqual(seen.at(-1)!.widths, [48], 'then drawn at the new size')
  } finally {
    s.dispose()
  }
})

test('a funding refused while the targets in place hold keeps them: said, never held, never released (#1576)', async () => {
  const { grown, admitGpuMemory } = poolsMovedOnGrowth()
  const s = await resized(() => {}, COLOR, {
    admitGpuMemory: (active) => {
      if (grown.is) throw new Error('GPU_BUDGET_EXCEEDED: the frame targets')
      return admitGpuMemory(active)
    },
    ownLoop: true,
  })
  try {
    grown.is = true
    const seen: unknown[] = []
    for (let k = 0; k < 4; k++) {
      s.backend.render(s.cam)
      seen.push(s.backend.metrics().frameVerdict)
      await s.backend.pendingFrame()
    }
    assert.deepEqual(seen, ['drawn', 'drawn', 'drawn', 'drawn'], 'no frame held')
    assert.deepEqual(s.widths(COLOR), [32], 'those in place stay')
    const [refused] = s.said('frame-targets-refused')
    assert.deepEqual([refused?.context.width, refused?.context.height], [48, 48], 'said')
    assert.equal(s.said('frame-targets-refused').length, 1, 'asked again after its wait alone')
  } finally {
    s.dispose()
  }
})

// Past the drift the targets in place would show their resolution (`drawnAtAnotherSize`): the new size is drawn, never kept.
test("a resize past the drift is drawn at its size, never in the targets of the old one, even under the engine's own loop (#1576)", async () => {
  const { grown, admitGpuMemory } = poolsMovedOnGrowth()
  const s = await resized(() => {}, COLOR, { admitGpuMemory, ownLoop: true }, 96)
  try {
    grown.is = true
    const seen = await framesUntil(s, 96)
    const drawn = seen.filter(({ verdict }) => verdict === 'drawn')
    assert.ok(drawn.length > 0, 'drawn once made')
    assert.ok(
      drawn.every(({ widths }) => widths.length === 1 && widths[0] === 96),
      `drawn at the new size alone: ${JSON.stringify(seen)}`,
    )
  } finally {
    s.dispose()
  }
})

// A loop the page leads may stop on any image: one drawn at the old size, stretched, would stay. The new size is drawn, never kept.
test('a resize under a loop the page leads is drawn at its size, never in the targets of the old one (#1576)', async () => {
  const { grown, admitGpuMemory } = poolsMovedOnGrowth()
  const s = await resized(() => {}, COLOR, { admitGpuMemory })
  try {
    grown.is = true
    const seen = await framesUntil(s, 48)
    const drawn = seen.filter(({ verdict }) => verdict === 'drawn')
    assert.ok(drawn.length > 0, 'drawn once made')
    assert.ok(
      drawn.every(({ widths }) => widths.length === 1 && widths[0] === 48),
      `drawn at the new size alone: ${JSON.stringify(seen)}`,
    )
  } finally {
    s.dispose()
  }
})

test('under pressure, the targets are refused whole: Hi-Z and its pipelines are kept', async () => {
  // The device lacks what Hi-Z holds: before, Hi-Z left to make room; now the pyramid is a target.
  const s = await resized((raise, hizAlive) => hizAlive && raise('Out of memory'))
  try {
    const visPipelines = () =>
      (s.gpu.given as Array<{ vertex?: { entryPoint: string } }>).filter(
        (made) => made?.vertex?.entryPoint === 'vis_vs',
      ).length
    const made = visPipelines()
    s.backend.render(s.cam)
    assert.equal(await s.backend.pendingFrame(), true)
    s.backend.render(s.cam)
    assert.equal(s.said('frame-targets-refused')[0]?.context.reason, 'gpu-out-of-memory')
    assert.ok(
      s.said('gpu-out-of-memory').every((event) => event.context.dropped !== 'hi-z'),
      'Hi-Z is never dropped',
    )
    assert.equal(visPipelines(), made, 'no visibility pipeline made again without Hi-Z')
    assert.ok(
      s.gpu.textures.some(
        (texture) => texture.label === HI_Z_LEVEL_0 && !s.gpu.destroyed.includes(texture),
      ),
      'a pyramid is held',
    )
  } finally {
    s.dispose()
  }
})

test('an impossible target is refused by name, the frames held, never a lost device', async () => {
  const s = await resized((raise) => raise('Out of memory'))
  try {
    const before = s.gpu.draws.length
    s.backend.render(s.cam)
    const draws = s.gpu.draws.length
    assert.ok(draws > before, 'the frame that asked them draws into them at once')
    assert.equal(await s.backend.pendingFrame(), true)
    s.backend.render(s.cam)
    const [refused] = s.said('frame-targets-refused')
    assert.equal(refused?.context.code, 'WEBGPU_FRAME_TARGETS_REFUSED')
    assert.equal(refused?.context.reason, 'gpu-out-of-memory')
    assert.deepEqual([refused?.context.width, refused?.context.height], [48, 48])
    assert.equal(s.backend.metrics().frameHeld, true, 'held on the refusal')
    assert.equal(s.gpu.draws.length, draws, 'nothing more is drawn')
    assert.deepEqual(s.widths(COLOR), [], 'the refused targets are released')
    assert.equal(await s.backend.pendingFrame(), false, 'the loop waits for another size')
  } finally {
    s.dispose()
  }
})

test('frame targets refused at prepare are refused by name', async () => {
  installGpuGlobals()
  const { device } = refusing('createTexture', COLOR)
  const { fixture, backend } = quadBackend(device, { renderScale: 1 })
  try {
    await assert.rejects(backend.prepare(), /WEBGPU_FRAME_TARGETS_REFUSED/)
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

// Targets the device refuses after the frame drew into them hold the frames, which draw nothing
// more, and are asked again after their wait (`ScaleControl.memoryRefused`), never every frame: then
// the frame is drawn complete. And `world/session-startup`: the page reads `frameHeld` as "nothing
// more to draw", so the frame drawn while the device answers must not say it.
test('refused targets hold the frames, are asked again after their wait, then drawn complete', async (t) => {
  // The wait is time (`refusalNow`): the clock is advanced by hand, a frame of a hundredth of the wait at a time.
  let clock = 1_000_000
  t.mock.method(performance, 'now', () => clock)
  t.mock.method(Math, 'random', () => 0.5)
  let refusals = 1
  const s = await resized((raise) => refusals-- > 0 && raise('Out of memory'))
  try {
    s.backend.render(s.cam)
    assert.equal(s.backend.metrics().frameHeld, false, 'not the still frame while asked')
    await s.backend.pendingFrame()
    const draws = s.gpu.draws.length
    s.backend.render(s.cam)
    await s.backend.pendingFrame()
    assert.equal(s.gpu.draws.length, draws, 'held: nothing more is drawn once refused')
    assert.equal(s.said('frame-targets-refused').length, 1, 'refused by name, once')
    let frames = 0
    const verdicts: unknown[] = []
    for (; frames < 1000 && s.gpu.draws.length === draws; frames++) {
      clock += RETRY_MS / 100
      s.backend.render(s.cam)
      verdicts.push(s.backend.metrics().frameVerdict)
      await s.backend.pendingFrame()
    }
    assert.ok(frames > 1, 'asked again after a wait, not at the next frame')
    assert.equal(verdicts.at(-2), 'heldOnAnswer', 'asked again the held way: nothing drawn before')
    assert.ok(s.gpu.draws.length > draws, 'the frame is drawn once granted')
    assert.deepEqual(s.widths(COLOR), [48], 'drawn into the granted targets, at the new size')
    await s.backend.flush()
    s.backend.render(s.cam)
    assert.deepEqual(s.backend.selectedPageIds().sort(), ['0', '1'], 'the frame is complete')
  } finally {
    s.dispose()
  }
})

test('a visibility target the device cannot make is refused by name, once, the mode kept', async () => {
  const s = await resized(() => {
    throw new TypeError('refused')
  }, 'Trillion3D visibility')
  try {
    const withheld = [...s.backend.capabilities.unsupported]
    for (let i = 0; i < 3; i++) {
      s.backend.render(s.cam)
      await s.backend.pendingFrame()
    }
    const refused = s.said('frame-targets-refused')
    assert.equal(refused.length, 1, 'asked once, not every frame')
    assert.equal(refused[0]?.context.code, 'WEBGPU_FRAME_TARGETS_REFUSED')
    assert.deepEqual([refused[0]?.context.width, refused[0]?.context.height], [48, 48])
    assert.equal(s.backend.metrics().frameHeld, true, 'the previous image stays')
    assert.deepEqual(s.backend.capabilities.unsupported, withheld, 'nothing the image has is lost')
  } finally {
    s.dispose()
  }
})
