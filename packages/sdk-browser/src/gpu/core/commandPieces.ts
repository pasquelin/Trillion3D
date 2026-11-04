/** Each encoder's last command buffer → the pieces finished before it, oldest first. */
const heldPieces = new WeakMap<GPUCommandBuffer, GPUCommandBuffer[]>()

/**
 * An encoder that gives each pass a command buffer of its own, on an encoder made by `make`.
 *
 * Metal, on Apple's GPUs, refuses at random and at any image size a command buffer that holds several
 * passes of a world's first frames: "Insufficient Memory"
 * (`kIOGPUCommandBufferCallbackErrorOutOfMemory`) with 1 GB of the GPU's memory in use, which loses
 * the device, and the driver keeps memory of each loss for some time, until it refuses every process.
 * Measured on two heavy pages, opened again and again, on an M2 Max: refused 2 of 16 openings in one
 * command buffer, 4 of 45 at 8 passes, 3 of 16 at 4, 2 of 4 at 2, none of 124 at one. Cutting every
 * image costs none: 20.2 and 25.2 images a second, against 19.5 and 24.2 when the cut stops at the
 * first image shown. Why Metal refuses is not known, nor any other GPU seen to: only Apple's cut
 * (`sessionHandle.ts`).
 *
 * A cut falls where a pass begins, so a copy keeps its place after its pass, and a debug group across
 * a cut fails validation, as it should: no group here may hold two passes. Nothing leaves here: the
 * pieces wait on the buffer `finish` answers and leave with it (`submitWithPieces`), so every write of
 * the queue made while encoding lands before all of them, as before one command buffer. An encoder
 * dropped unsubmitted drops its pieces.
 */
export class EncoderInPieces implements GPUCommandEncoder {
  readonly __brand = 'GPUCommandEncoder'
  private current: GPUCommandEncoder
  private readonly make: () => GPUCommandEncoder
  private holdsPass = false
  private held: GPUCommandBuffer[] | undefined

  constructor(make: () => GPUCommandEncoder) {
    this.make = make
    this.current = make()
  }

  /** The encoder the next pass goes on: a new one when the current holds a pass. */
  private forPass() {
    if (this.holdsPass) {
      // Made first: where `make` aborts, the encoder stays open for its own `finish`.
      const next = this.make()
      ;(this.held ??= []).push(this.current.finish())
      this.current = next
    }
    this.holdsPass = true
    return this.current
  }

  get label() {
    return this.current.label
  }
  set label(label: string) {
    this.current.label = label
  }
  beginRenderPass(descriptor: GPURenderPassDescriptor) {
    return this.forPass().beginRenderPass(descriptor)
  }
  beginComputePass(descriptor?: GPUComputePassDescriptor) {
    return this.forPass().beginComputePass(descriptor)
  }
  /** Either form of the call, as asked. */
  copyBufferToBuffer(
    source: GPUBuffer,
    second: GPUBuffer | number,
    third?: GPUBuffer | number,
    destinationOffset?: number,
    size?: number,
  ) {
    return typeof second === 'number'
      ? this.current.copyBufferToBuffer(
          source,
          second,
          third as GPUBuffer,
          destinationOffset as number,
          size,
        )
      : this.current.copyBufferToBuffer(source, second, third as number | undefined)
  }
  copyBufferToTexture(
    source: GPUTexelCopyBufferInfo,
    destination: GPUTexelCopyTextureInfo,
    size: GPUExtent3D,
  ) {
    return this.current.copyBufferToTexture(source, destination, size)
  }
  copyTextureToBuffer(
    source: GPUTexelCopyTextureInfo,
    destination: GPUTexelCopyBufferInfo,
    size: GPUExtent3D,
  ) {
    return this.current.copyTextureToBuffer(source, destination, size)
  }
  copyTextureToTexture(
    source: GPUTexelCopyTextureInfo,
    destination: GPUTexelCopyTextureInfo,
    size: GPUExtent3D,
  ) {
    return this.current.copyTextureToTexture(source, destination, size)
  }
  clearBuffer(buffer: GPUBuffer, offset?: number, size?: number) {
    return this.current.clearBuffer(buffer, offset, size)
  }
  resolveQuerySet(
    querySet: GPUQuerySet,
    firstQuery: number,
    queryCount: number,
    destination: GPUBuffer,
    destinationOffset: number,
  ) {
    return this.current.resolveQuerySet(
      querySet,
      firstQuery,
      queryCount,
      destination,
      destinationOffset,
    )
  }
  pushDebugGroup(label: string) {
    return this.current.pushDebugGroup(label)
  }
  popDebugGroup() {
    return this.current.popDebugGroup()
  }
  insertDebugMarker(label: string) {
    return this.current.insertDebugMarker(label)
  }
  finish(descriptor?: GPUCommandBufferDescriptor) {
    const last = this.current.finish(descriptor)
    if (this.held) heldPieces.set(last, this.held)
    return last
  }
}

/** `queue` takes `buffers`, in order, each after the pieces before it (`EncoderInPieces`) and each in
 *  a submit of its own: what makes them separate command buffers on the GPU, whose backend joins
 *  those of one submit. */
export function submitWithPieces(queue: GPUQueue, buffers: Iterable<GPUCommandBuffer>) {
  for (const buffer of buffers) {
    for (const piece of heldPieces.get(buffer) ?? []) queue.submit([piece])
    queue.submit([buffer])
  }
}
