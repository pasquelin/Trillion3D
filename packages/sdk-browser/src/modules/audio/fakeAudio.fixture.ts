// A Web Audio context for Node: every node records its connections, every parameter its value and
// the writes made to it (`writes`), every source its starts, stops and end, the clock moved by hand
// (`currentTime`). What the audio family's tests read the engine's work through.

/** Every parameter write of every fake context: what a still frame must leave at zero. */
export const writes = { count: 0 }

/** A WebIDL `float`, as a browser's parameter takes it: a value that is not finite is refused. */
function float(value: number) {
  if (!Number.isFinite(value))
    throw new TypeError(`The provided float value is non-finite: ${value}.`)
  return value
}

/** A parameter: its value is the last one asked, at once (an eased write lands in the test); its
 *  automation recorded, a cancel included. */
class FakeParam {
  /** Each write: its kind, value and audio time, and an eased one's time constant. */
  readonly calls: { kind: string; value: number; at: number; seconds?: number }[] = []
  private current: number
  constructor(value = 0) {
    this.current = value
  }
  get value() {
    return this.current
  }
  set value(value: number) {
    this.current = float(value)
  }
  private record(kind: string, value: number, at: number, seconds?: number) {
    float(value)
    writes.count++
    this.calls.push(seconds === undefined ? { kind, value, at } : { kind, value, at, seconds })
    this.current = value
  }
  setValueAtTime(value: number, at: number) {
    this.record('set', value, at)
    return this
  }
  setTargetAtTime(value: number, at: number, seconds: number) {
    this.record('target', value, at, seconds)
    return this
  }
  linearRampToValueAtTime(value: number, at: number) {
    this.record('ramp', value, at)
    return this
  }
  cancelScheduledValues(at: number) {
    this.calls.push({ kind: 'cancel', value: this.current, at })
    return this
  }
}

/** A node: what it is connected to. */
export class FakeNode {
  readonly outputs = new Set<FakeNode>()
  readonly kind: string
  constructor(kind: string) {
    this.kind = kind
  }
  connect<T extends FakeNode>(node: T) {
    this.outputs.add(node)
    return node
  }
  /** As the browser's: a node it does not feed refused (`InvalidAccessError`). */
  disconnect(node?: FakeNode) {
    if (node && !this.outputs.delete(node)) throw new Error(`InvalidAccessError: ${this.kind}`)
    if (!node) this.outputs.clear()
  }
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1)
}
class FakeFilter extends FakeNode {
  type = 'lowpass'
  readonly frequency = new FakeParam(350)
  /** The Web Audio default, 1 dB: a low-pass's resonant peak. */ readonly Q = new FakeParam(1)
}
class FakePanner extends FakeNode {
  panningModel = 'equalpower'
  distanceModel = 'inverse'
  rolloffFactor = 1
  readonly positionX = new FakeParam()
  readonly positionY = new FakeParam()
  readonly positionZ = new FakeParam()
}
class FakeDelay extends FakeNode {
  readonly delayTime = new FakeParam()
}
class FakeConvolver extends FakeNode {
  buffer: FakeBuffer | null = null
  normalize = true
}

/** A source: its starts (`[when, offset]`), whether it was stopped and when, whether it ended. */
export class FakeSource extends FakeNode {
  buffer: FakeBuffer | null = null
  loop = false
  readonly playbackRate = new FakeParam(1)
  onended: (() => void) | null = null
  started: [number, number] | null = null
  stopped = false
  stopAt = NaN
  ended = false
  start(when: number, offset: number) {
    this.started = [when, offset]
  }
  stop(when = 0) {
    this.stopped = true
    this.stopAt = when
  }
  /** Ends it, as the audio thread does past its stop or its buffer's end: told once. */
  end() {
    if (this.ended) return
    this.ended = true
    this.onended?.()
  }
}

/** Samples: `duration` seconds of `channels` channels. */
export class FakeBuffer {
  private readonly data: Float32Array[]
  readonly numberOfChannels: number
  readonly length: number
  readonly sampleRate: number
  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels
    this.length = length
    this.sampleRate = sampleRate
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length))
  }
  get duration() {
    return this.length / this.sampleRate
  }
  getChannelData(channel: number) {
    return this.data[channel]
  }
  /** As the browser's: `source` copied into channel `channelNumber` from frame `bufferOffset` on,
   *  what passes the buffer's end left out. */
  copyToChannel(source: Float32Array, channelNumber: number, bufferOffset = 0) {
    const at = Math.min(bufferOffset, this.length)
    this.data[channelNumber].set(source.subarray(0, this.length - at), at)
  }
}

/** The platform's `AudioBuffer` in Node, made from the options its constructor takes (one channel
 *  where none is said): what a test sets on the global scope for the page's own buffers. */
export class PageBuffer extends FakeBuffer {
  constructor({ numberOfChannels = 1, length, sampleRate }: AudioBufferOptions) {
    super(numberOfChannels, length, sampleRate)
  }
}

/** The context: its clock, set by hand, and every source it made. */
export class FakeContext {
  currentTime = 0
  readonly sampleRate = 48000
  state = 'running'
  readonly destination = new FakeNode('destination')
  readonly sources: FakeSource[] = []
  createGain() {
    return new FakeGain('gain')
  }
  createBiquadFilter() {
    return new FakeFilter('filter')
  }
  createPanner() {
    return new FakePanner('panner')
  }
  createDelay(_max: number) {
    return new FakeDelay('delay')
  }
  createConvolver() {
    return new FakeConvolver('convolver')
  }
  createBufferSource() {
    const source = new FakeSource('source')
    this.sources.push(source)
    return source
  }
  createBuffer(channels: number, length: number, rate: number) {
    return new FakeBuffer(channels, length, rate)
  }
  async resume() {
    this.state = 'running'
  }
  /** As the browser's: closed for good, its audio device given back. */
  async close() {
    this.state = 'closed'
  }
  async decodeAudioData(bytes: ArrayBuffer) {
    return new FakeBuffer(1, bytes.byteLength, this.sampleRate)
  }
  /** The sources still playing: started and not stopped. */
  playing() {
    return this.sources.filter((source) => source.started && !source.stopped)
  }
  /** Every source stopped told it ended, as the audio thread tells them once past their stop. */
  endStopped() {
    for (const source of this.sources) if (source.stopped) source.end()
  }
}

/** A buffer of `seconds` seconds at the fake rate. */
export const seconds = (duration: number) => new FakeBuffer(1, Math.round(duration * 48000), 48000)

/** `fake` taken as the Web Audio context the engine's types name. */
export const asContext = (fake: FakeContext) => fake as unknown as BaseAudioContext
