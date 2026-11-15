/**
 * CADENCE (#1598): whether the images come at a regular beat, and whether the GPU waits. A bright bar
 * crosses a ruler of evenly spaced bright ticks on the back wall at a constant speed, its place each
 * image read from the world's time (`ghostPlayer`): an image that comes late shows as a longer step
 * against the ticks, a beat that wavers as steps of unequal length. Nothing caps the rate at first
 * — the engine picks its beat, which is what is judged —; `imagesPerSecondAtMost` is a ceiling,
 * never a rate asked. Two dials put the engine in any regime without a heavy scene:
 * - `gpuLoad`, translucent panes stacked in an alcove at the right, out of the bar's way, each
 *   covering the alcove, about a sixth of the image at the rest of the camera: every pane is lit
 *   and blended over the alcove's pixels at every image drawn, so the GPU's work grows about
 *   linearly with the panes and with the display's pixels — none at 0; measured on develop in
 *   Chrome at 8 MP, 256 panes cost about 75 ms, 10.4 images a second: the top, in steps of 2 —; the
 *   strafe slides the alcove partly off the image, the load with it;
 * - `cpuLoad`, milliseconds the page's own script spends in each frame's hook before it is drawn,
 *   as a game's logic would: a loop on the clock whose sum is kept, so no step of it is left out.
 * The stats panel opens with the page. Its proof is a play of the page in a browser on a display
 * at fixed loads, read by `bench/runner/charts/cadenceCheck.ts`: a beat exists only there.
 */
import type { Chart, ChartPose, GhostDressed, Vec3 } from './chart.ts'
import { GHOST_CONTROLS, ghostMotions, ghostPlayer } from './ghost.ts'
import { room } from './room.ts'
import type { Value } from '../controls.ts'

const FOV = 40
/** Where the crossing ends, the eye and its aim; where the bar starts; the strafe's start. */
const REST: ChartPose = { mover: [1.5, 1.3, 0], eye: [0, 1.5, 6.5], target: [0, 1.2, 0] }
const BAR_FROM: Vec3 = [-2.75, 1.3, 0]
const STRAFE: Vec3 = [-1.5, 0, 0]
/** The crossing's seconds: 4.25 m at 1.7 m a second. */
const SECONDS = 2.5
const BAR: Vec3 = [0.05, 0.55, 0.03]
/** The ruler: a tick every quarter metre on the wall, a taller one each metre, from `RULER[0]` to
 *  `RULER[1]` across. */
const RULER = [-3, 1.75] as const
const TICK = 0.25
const WALL_Z = -1.5
/** The alcove the panes stand in: its middle across, its width and height, the depths its panes
 *  are spread over, front last. */
const ALCOVE = { x: 2.7, width: 1.6, height: 4, from: -1.3, to: 1.2 }
/** The most panes `gpuLoad` stacks, and their opacity: the alcove reads as frosted glass. */
const MOST_PANES = 256
const PANE_OPACITY = 0.02
/** The most milliseconds `cpuLoad` spends a frame. */
const MOST_CPU_MS = 40

/** What the busy loop keeps of its work: read after it, so no step of it is left out. */
const burnt = { sum: 0 }

/** Spends `ms` of the page's script, as a game's logic would: steps of arithmetic until the clock
 *  passes, their sum kept. */
function spend(ms: number) {
  const until = performance.now() + ms
  let sum = burnt.sum
  while (performance.now() < until)
    for (let i = 0; i < 1024; i++) sum = (Math.imul(sum, 1664525) + 1013904223 + i) | 0
  burnt.sum = sum
}

export const cadence: Chart<GhostDressed> = {
  id: 'cadence',
  title: 'Cadence: a bar crossing a ruler',
  shows:
    'A bar crosses a ruler at a steady speed while two sliders load the GPU and the page script. It shows whether the images come at a steady beat.',
  right:
    'The bar moves by the same step at every image and the GPU waits a few milliseconds at most. Images per second at most is a ceiling: the rate the panel reads may sit under it, never over it.',
  proof: 'bench/runner/charts/cadenceCheck.ts',
  controls: {
    ...GHOST_CONTROLS,
    gpuLoad: [0, MOST_PANES, 0, 2],
    cpuLoad: [0, MOST_CPU_MS, 0, 0.5],
  },
  stats: true,
  dress(world, engine) {
    const { geometry, material, object } = engine
    room(world, engine, { wallZ: WALL_Z })
    const bar = object.mesh(
      geometry.box(2 * BAR[0], 2 * BAR[1], 2 * BAR[2]),
      material.meshStandard({ color: '#000000', emissive: '#ff8a1e', emissiveIntensity: 2 }),
    )
    bar.castShadow = false
    const glow = material.meshStandard({ color: '#000000', emissive: '#ffffff' })
    const [short, tall] = [geometry.box(0.03, 0.2, 0.02), geometry.box(0.03, 0.45, 0.02)]
    for (let x = RULER[0]; x <= RULER[1] + 1e-9; x += TICK) {
      const tick = object.mesh(Number.isInteger(x) ? tall : short, glow)
      tick.position.set(x, 1.3, WALL_Z + 0.02)
      tick.castShadow = false
      world.scene.add(tick)
    }
    world.scene.add(bar)
    // The panes, made as the load first asks them, one geometry and one material for all.
    const pane = geometry.plane(ALCOVE.width, ALCOVE.height)
    const frosted = material.meshStandard({
      color: '#c8c8c8',
      roughness: 0.6,
      transparent: true,
      opacity: PANE_OPACITY,
    })
    const panes: ReturnType<typeof object.mesh>[] = []
    let shown = 0
    const stack = (count: number) => {
      while (panes.length < count) {
        const made = object.mesh(pane, frosted)
        const depth = ALCOVE.from + (panes.length / (MOST_PANES - 1)) * (ALCOVE.to - ALCOVE.from)
        made.position.set(ALCOVE.x, ALCOVE.height / 2, depth)
        made.castShadow = false
        panes.push(made)
      }
      for (; shown < count; shown++) world.scene.add(panes[shown]!)
      for (; shown > count; shown--) world.scene.remove(panes[shown - 1]!)
    }
    let cpuMs = 0
    world.beforeFrame(() => {
      if (cpuMs > 0) spend(cpuMs)
    })
    const place = (pose: ChartPose) => {
      bar.position.set(...pose.mover)
      world.camera.fov = FOV
      world.camera.position.set(...pose.eye)
      world.camera.lookAt(...pose.target)
      world.camera.updateMatrixWorld(true)
    }
    const motions = ghostMotions(REST, BAR_FROM, STRAFE, SECONDS)
    // Crossing after crossing, no stop held: a still view is held by the engine, and a held image
    // is no beat.
    const play = ghostPlayer(world, motions, place, 0)
    place(REST)
    return {
      motions,
      fov: FOV,
      signature: [1, 0.35, -1.35],
      place,
      boxes: (pose) => [{ centre: pose.mover, half: BAR }],
      onChange(values: Readonly<Record<string, Value>>, key?: string) {
        play(values, key)
        if (key === undefined || key === 'gpuLoad') stack(Number(values.gpuLoad))
        if (key === undefined || key === 'cpuLoad') cpuMs = Number(values.cpuLoad)
      },
    }
  },
}
