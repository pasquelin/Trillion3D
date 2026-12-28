// The render scale's steps and the canvas's sizes, played after the first image with every compile
// late: each program a shape of the image can bind was started behind the first image's, so none is
// asked by a step or a size, and no frame is held (#1592).
import assert from 'node:assert/strict'
import test from 'node:test'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { opened, put } from './runtimeChange.fixture.ts'

/** Below the least step the engine takes, its steps, the whole image and past it. */
const SCALES = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5]
/** A tiny image, a phone's upright, a large display's. */
const SIZES = [
  [32, 18],
  [500, 1500],
  [3840, 2160],
] as const

for (const pane of [false, true])
  test(`each scale step and size${pane ? ', a pane of glass drawn' : ''}: no program asked, no frame held`, async (t) => {
    const s = await opened(t, {})
    if (pane)
      await s.changed(
        () => put(s, material.meshPhysical({ transmission: 1 })),
        ({ bound }) => bound.some((name) => /fsFront/.test(name)),
      )
    const session = s.world.runtime.explorer!
    const reads = async (name: string, step: () => void, width: (drawn: number) => boolean) => {
      const { held, arrived, asked } = await s.changed(step, ({ metrics }) =>
        width(metrics?.renderWidth ?? -1),
      )
      assert.deepEqual([name, held, asked, arrived >= 0], [name, [], 0, true])
    }
    for (const [width, height] of SIZES) {
      await reads(
        `${width} x ${height}`,
        () => (session.setRenderScale(1), session.resize(width, height)),
        (drawn) => drawn === width,
      )
      for (const scale of SCALES)
        await reads(
          `${width} x ${height} at ${scale}`,
          () => session.setRenderScale(scale),
          (drawn) => (scale < 1 ? drawn > 0 && drawn < width : drawn === width),
        )
    }
  })
