// Devices, frames and cut images shared by the image cut's tests (`imageCut.test.ts`).
import { commitOnSubmit } from '../../gpu/core/frameRetire.ts'
import { openFrameEncoder } from './encoder.ts'
import { submitting } from './encoder.fixture.ts'
import { cutAtFill } from './imageCut.ts'

/** A device whose encoders are named by the order they were made (`part 0`, `part 1`, …) and whose
 *  queue takes every submit but the attempts `refused` names (counted from 0), listing each it took
 *  by the buffers it held (`sent`). */
export function partsDevice(refused: readonly number[] = []) {
  const sent: string[] = []
  let made = 0,
    asked = 0,
    submits = 0
  const device = {
    createCommandEncoder: () => {
      const id = `part ${made++}`
      return { finish: () => ({ id }) } as unknown as GPUCommandEncoder
    },
    queue: {
      get submits() {
        return submits
      },
      submit: (buffers: readonly { id: string }[]) => {
        if (refused.includes(asked++)) return
        submits++
        sent.push(buffers.map(({ id }) => id).join(' + '))
      },
    },
  } as unknown as GPUDevice
  return { device, sent }
}

/** The frame's encoder opened with a selection riding in it, its settles listed in `settled`. */
export function openedFrame(device: GPUDevice) {
  const rt = submitting(device)
  const settled: boolean[] = []
  rt.timing.frameSelection = (submitted: boolean) => void settled.push(submitted)
  return { rt, settled, first: openFrameEncoder(rt, device) }
}

/** The images the run counts cut, and their parts the queue took. */
export const counted = ({ run }: ReturnType<typeof submitting>) => [
  run.imagesCut,
  run.imageCutParts,
]

/** An image cut at its three edges of a fill — after the field, before and after the shadow maps —,
 *  each part marked by what it commits once submitted (`committed`). */
export function cutAtEveryFill(rt: ReturnType<typeof submitting>, device: GPUDevice) {
  const committed: string[] = []
  const first = rt.timing.frameEncoder!
  commitOnSubmit(first, () => committed.push('geometry and field'))
  const lists = cutAtFill(rt, device, first, true)
  commitOnSubmit(lists, () => committed.push('lists and imprints'))
  const shadows = cutAtFill(rt, device, lists, true)
  commitOnSubmit(shadows, () => committed.push('shadow maps'))
  const last = cutAtFill(rt, device, shadows, true)
  commitOnSubmit(last, () => committed.push('lighting'))
  return { committed, parts: [first, lists, shadows, last], last }
}
