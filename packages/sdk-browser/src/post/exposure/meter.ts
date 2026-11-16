import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createReadbackRing, type ReadbackRing } from '../../gpu/core/readbackRing.ts'
import type { HeldExposure } from '../../../../sdk-core/src/contracts/exposureManual.ts'
import type { ExposureMeterMaskImage } from '../../../../sdk-core/src/contracts/exposureMeterMask.ts'
import {
  EXPOSURE_MIDDLE_GREY,
  type ExposureValues,
} from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import {
  exposureMeasureOf,
  type MeterMeasured,
} from '../../modules/autoExposure/meter/engine.ts'
import {
  meterNote,
  noteImage,
  runChanged,
  startingRun,
  takeNote,
  writeHeld,
  type MeterInput,
  type MeterRun,
} from './meterRun.ts'
import {
  EXPOSURE_BYTES,
  GREY_AT,
  LOCAL_AT,
  METER_LABEL,
  READBACK_BYTES,
  SCALES_AT,
  SHOWN_AT,
} from './meterLayout.ts'
import { commitOnSubmit } from '../../gpu/core/frameRetire.ts'

/** Exposures that can be in flight back to the CPU at once: one an image, never a wait. */
const IN_FLIGHT = 3
/** How near, in stops, the exposure is to what the image asks for to be called settled: far under
 *  what an 8-bit display tells apart (a stop is a doubling, a byte step at mid grey a thirtieth
 *  of one). */
const SETTLED_STOPS = 1 / 256
/** Images drawn at the most while waiting for the first readback: past them, a device that never
 *  brings one back no longer keeps the view drawing. */
const WAIT_IMAGES = 16
/** A view's automatic exposure (`createExposureMeter`). */
export type ExposureMeter = ReturnType<typeof createExposureMeter>

/** What the exposure buffer starts from, and the reference's own: an exposure of 1 asking 1, a
 *  compensation of 1, shown at 1, a local mean of 1 and the middle grey of that compensation. */
const START = new Float32Array([1, 1, 1, 1, 1, 1, Math.log2(EXPOSURE_MIDDLE_GREY), 0, 1, 1, 0, 0])

/** The view's exposure buffer (`EXPOSURE_BYTES`), started at `START`: what the measure's update
 *  leaves or a held exposure writes, which the composition, the finishing and the readback copy. */
function createExposureBuffer(device: GPUDevice) {
  const exposure = device.createBuffer({
    label: METER_LABEL,
    size: EXPOSURE_BYTES,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(exposure, 0, START)
  return exposure
}

/** What the last readback said — the exposure and the one its mean asked, 0 before any came
 *  back, and the local exposure's mean gain, 1 before —, the number of the exposures the engine
 *  held since (`holds`, the tag of each copy: a copy taken before the last hold says an exposure
 *  that is no longer the view's) and the ring that brings it. */
function createMeterReadback(device: GPUDevice) {
  const read = { last: 0, asked: 0, local: 1, holds: 0 }
  const ring = createReadbackRing(
    device,
    { label: 'Trillion3D exposure readback', bytes: READBACK_BYTES, count: IN_FLIGHT },
    (mapped, _, taken) => {
      const values = new Float32Array(mapped, 0, 3)
      if (taken !== read.holds || !(values[0] > 0 && values[1] > 0)) return
      read.last = values[0]
      read.asked = values[1]
      read.local = values[2] > 0 ? values[2] : 1
    },
  )
  return { read, ring }
}

/** Whether the exposure is still moving toward what the image asks, `images` of them measured: none
 *  has come back yet (for `WAIT_IMAGES` images at most), or it lies more than `SETTLED_STOPS` from
 *  it. A view that is moving is drawn again. */
function readbackMoving({ last, asked }: { last: number; asked: number }, images: number) {
  if (last === 0) return images < WAIT_IMAGES
  return Math.abs(Math.log2(last / asked)) > SETTLED_STOPS
}

/** A count of the CPU's writes into the exposure buffer it never reaches: a scale recorded with it is
 *  none the buffer held. */
const NEVER_WRITTEN = -1

/**
 * What the view's last image submitted was shown at: the exposure buffer's scale while no write of
 * the CPU reached the buffer since that
 * image copied it (`writes`, counted by `wrote`), else the scale the CPU wrote there for it — a held
 * exposure's —, or the CPU's own where the meter copied nothing (`unmeasured`); none for a measured
 * one overwritten since, which only the GPU knew (NaN). What an image tells the meter's memory
 * (`note`) and what it is shown at are taken as it is encoded and are the meter's once it is
 * submitted (`commitOnSubmit`): an image dropped leaves them as the last one that ran.
 */
function createShownRecord(run: MeterRun) {
  const note = meterNote(),
    taking = { writes: NEVER_WRITTEN, scale: Number.NaN },
    shown = { writes: NEVER_WRITTEN, scale: Number.NaN }
  let writes = 0
  const commitShown = () => {
    shown.writes = taking.writes
    shown.scale = taking.scale
  }
  const commitImage = () => {
    noteImage(run, note)
    commitShown()
  }
  return {
    note,
    /** A write of the CPU reached the exposure buffer. */
    wrote: () => void writes++,
    /** The image encoded in `encoder` is shown at the buffer's scale, `scale` the CPU knows of it
     *  (NaN for a measure); `noted`, it tells the meter's memory what `note` holds. */
    taken(encoder: GPUCommandEncoder, scale: number, noted: boolean) {
      taking.writes = writes
      taking.scale = scale
      commitOnSubmit(encoder, noted ? commitImage : commitShown)
    },
    /** The image encoded in `encoder` is shown at `scale`, the CPU's, the meter measuring and
     *  copying nothing: a recompose writes it, whatever the buffer holds. */
    unmeasured(encoder: GPUCommandEncoder, scale: number) {
      taking.writes = NEVER_WRITTEN
      taking.scale = Math.fround(scale)
      commitOnSubmit(encoder, commitShown)
    },
  }
}

/** The copies out of the exposure buffer, `at` bytes into a buffer: its scale shown into the view
 *  (`show`), and with it its words to the readback's staging buffer (`leave`); the log2 of the
 *  middle grey the local exposure pulls toward (`grey`) and the scales its contrast curves give at
 *  the frame's mean, the highlights' then the shadows' (`scales`), into the finishing's uniform. */
function meterCopies(
  exposure: GPUBuffer,
  ring: ReadbackRing,
  read: ReturnType<typeof createMeterReadback>['read'],
) {
  const show = (encoder: GPUCommandEncoder, view: GPUBuffer, at: number) =>
    encoder.copyBufferToBuffer(exposure, SHOWN_AT, view, at, 4)
  return {
    show,
    leave(encoder: GPUCommandEncoder, view: GPUBuffer, at: number) {
      show(encoder, view, at)
      const staging = ring.take(read.holds)
      if (staging) {
        encoder.copyBufferToBuffer(exposure, 0, staging, 0, 8)
        encoder.copyBufferToBuffer(exposure, LOCAL_AT, staging, 8, 4)
      }
    },
    grey: (encoder: GPUCommandEncoder, into: GPUBuffer, at: number) =>
      encoder.copyBufferToBuffer(exposure, GREY_AT, into, at, 4),
    scales: (encoder: GPUCommandEncoder, into: GPUBuffer, at: number) =>
      encoder.copyBufferToBuffer(exposure, SCALES_AT, into, at, 8),
  }
}
type MeterCopies = ReturnType<typeof meterCopies>

/**
 * The view's measure over its exposure buffer `exposure`, the automatic exposure's code's
 * (`exposureMeasureOf`), none while the code is absent: made with the meter where the view's
 * exposure is measured (`measuring`), else by the first image that measures (`now`), and given back
 * at the module's stop (`release`, retired with the image that may still name it: whether it held
 * one) or with the view (`dispose`). A held exposure needs none.
 */
function heldMeasure(device: GPUDevice, exposure: GPUBuffer, run: MeterRun, measuring: boolean) {
  let measured: MeterMeasured | undefined = measuring
    ? exposureMeasureOf(device, exposure, run)
    : undefined
  return {
    now: () => (measured ??= exposureMeasureOf(device, exposure, run)),
    release() {
      const held = !!measured
      measured?.retire()
      measured = undefined
      return held
    },
    dispose() {
      measured?.dispose()
      measured = undefined
    },
  }
}

/**
 * The meter's update of its exposure buffer `exposure` and what comes with it: the measure and the
 * update (`encode`, `heldMeasure`), then the scale shown copied into the view's uniform and the
 * words into the readback's staging buffer; or the exposure the engine holds written by the CPU
 * where it changed (`hold`), and the scale shown copied into the view's uniform alone: the CPU
 * knows the exposure, nothing comes back. Each image is recorded as it was shown
 * (`createShownRecord`).
 */
function createMeterUpdate(
  device: GPUDevice,
  exposure: GPUBuffer,
  copies: MeterCopies,
  read: ReturnType<typeof createMeterReadback>['read'],
  measuring: boolean,
) {
  const run = startingRun()
  const record = createShownRecord(run)
  const measure = heldMeasure(device, exposure, run, measuring)
  return {
    run,
    /** Encodes the measure and the update of the image `input` hands, in one compute pass, its
     *  exposure over its pre-exposure copied into `view` — the composition's uniform — at byte
     *  `at`, and its exposure to the readback. */
    encode(encoder: GPUCommandEncoder, input: MeterInput, view: GPUBuffer, at: number) {
      takeNote(record.note, input)
      measure.now()?.encode(encoder, input)
      copies.leave(encoder, view, at)
      record.taken(encoder, Number.NaN, true)
    },
    /** Writes the exposure `held` into the buffer where it differs from what the buffer holds and
     *  copies the scale shown into the view, no program run: the CPU knows it, so the reads are set
     *  at once, and the copies still on their way are of exposures no longer held. */
    hold(
      encoder: GPUCommandEncoder,
      input: MeterInput,
      held: HeldExposure,
      view: GPUBuffer,
      at: number,
    ) {
      takeNote(record.note, input)
      if (writeHeld(device, exposure, held, input.preExposure, run)) record.wrote()
      copies.show(encoder, view, at)
      read.last = read.asked = held.exposure
      read.local = 1
      read.holds++
      // The scale the CPU wrote at `SHOWN_AT` (`writeHeld`).
      record.taken(encoder, run.written[SHOWN_AT / 4], true)
    },
    show(encoder: GPUCommandEncoder, view: GPUBuffer, at: number) {
      copies.show(encoder, view, at)
      record.taken(encoder, Number.NaN, false)
    },
    unmeasured: record.unmeasured,
    logLuma: (encoder: GPUCommandEncoder, quarter: GPUTextureView, size: readonly number[]) =>
      measure.now()?.logLuma(encoder, quarter, size),
    releaseMeasure: measure.release,
    dispose: measure.dispose,
  }
}

/**
 * A VIEW'S EXPOSURE BUFFER, THE ONE SOURCE OF WHAT THE IMAGE IS SHOWN AT, MEASURED ON THE GPU AND
 * READ BACK A FEW IMAGES LATE. The image the composition reads — radiance multiplied by the image's
 * pre-exposure, before exposure — goes through the measure (the histogram's or the basic method's)
 * and the update (`../../modules/autoExposure/meterWgsl.ts`) in one compute pass (`encode`), the
 * automatic exposure module's code, made with the meter where the view's exposure is measured
 * (`measuring`) and given back at the module's stop (`releaseMeasure`); an exposure the engine
 * holds without measuring, a number or the manual method, is written into the same buffer by the
 * CPU (`hold`), which needs none of that code. Either way the exposure over the pre-exposure is
 * copied, on the GPU, into the composition's view uniform, so the image is shown at the exposure it was given, no frame late,
 * and the local exposure's middle grey into the finishing's (`copyGrey`); the exposure goes also
 * into a staging buffer of the engine's one readback ring (`createReadbackRing`), which brings it
 * to the CPU a few images later: `last`, the exposure the CPU's own readers use.
 * No frame waits for it, and an image whose staging buffers are all in flight copies none.
 *
 * It adapts on the world's time (`MeterInput.clock`), starts from an exposure of 1 and jumps to its
 * target at its first update and at each view cut (`cut`), where the world holds no earlier
 * exposure to move from; a held exposure counts as an image, so a measuring method that follows it
 * adapts from it over a normal frame. What an image tells the meter and the scale it was shown at
 * are the meter's once that image is submitted (`createShownRecord`): a frame dropped leaves the
 * meter as the last image that ran left it.
 */
export function createExposureMeter(device: GPUDevice, measuring: boolean) {
  const exposure = createExposureBuffer(device)
  const { read, ring } = createMeterReadback(device)
  const copies = meterCopies(exposure, ring, read)
  const { run, ...update } = createMeterUpdate(device, exposure, copies, read, measuring)
  return joined({
    /** The exposure the last readback brought, 0 until one has. */
    get last() {
      return read.last
    },
    /** Whether the exposure is still moving toward what the image asks (`readbackMoving`). */
    get moving() {
      return readbackMoving(read, run.images)
    },
    /** Whether the next image jumps to its target as at a view cut (`MeterRun.seen`), `cut` the one
     *  kept else: a reference capture's hold settles so (`../../frame/reference/referenceStand.ts`). */
    jumpNext(jumps: boolean, cut: number | undefined) {
      run.seen = jumps ? Number.NaN : cut
    },
    /** The mean of the local exposure's gain the last readback brought, 1 until one has or where
     *  the local exposure does not run. */
    get local() {
      return read.local
    },
    /** Whether `settings`, the curve `curve` or the mask `mask` are not the ones the last image
     *  saw: the view is drawn again to show them, a still image being held otherwise. */
    changed: (
      settings: ExposureValues,
      curve: Float32Array,
      mask: ExposureMeterMaskImage | undefined,
    ) => runChanged(run, settings, curve, mask),
    /** The image's exposure into `view` at byte `at` (`createMeterUpdate`): measured (`encode`); the
     *  buffer's, nothing measured nor read back, for a reference's samples, shown at the exposure their
     *  first was (`show`, `ViewOverrides.mean`); held (`hold`: `last`, the one asked and the local mean
     *  set at once); the CPU's, the meter showing nothing (`unmeasured`). */
    encode: update.encode,
    show: update.show,
    hold: update.hold,
    unmeasured: update.unmeasured,
    /** Copies the log2 of the middle grey the local exposure pulls toward — the update's or the
     *  held exposure's — into the finishing's uniform (`meterCopies`). */
    copyGrey: copies.grey,
    /** Copies the scales the local exposure's contrast curves give at the frame's mean into the
     *  finishing's uniform (`meterCopies`). */
    copyScales: copies.scales,
    /** The basic method's setup for the scene's chain (`SceneChain.begin`): none without a measure. */
    logLuma: update.logLuma,
    /** The measure given back at the module's stop (`createMeterUpdate`): whether it held one. */
    releaseMeasure: update.releaseMeasure,
    /** After the image's submit: its copy maps. */
    submitted: () => ring.submitted(),
    dispose() {
      ring.destroy()
      update.dispose()
      exposure.destroy()
    },
  })
}
