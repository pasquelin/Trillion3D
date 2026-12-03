// A page's document as far as the stats panel writes it, for its tests in Node: elements that
// hold their text, attributes, classes, children and listeners; a canvas with no context; a view
// of 1280 × 720.

/** A text node: its text alone. */
class FakeText {
  parent: FakeElement | null = null
  textContent: string
  constructor(text: string) {
    this.textContent = text
  }
}

type Child = FakeElement | FakeText

/** An element: what the panel sets and reads of one. */
export class FakeElement {
  className = ''
  hidden = false
  type = ''
  value = ''
  label = ''
  disabled = false
  tabIndex = -1
  width = 0
  height = 0
  clientWidth = 1280
  clientHeight = 720
  offsetHeight = 0
  parent: FakeElement | null = null
  readonly nodes: Child[] = []
  readonly dataset: Record<string, string> = {}
  /** The priority each property of `style` was last set with (`setProperty`), `important` or none. */
  readonly priorities = new Map<string, string>()
  readonly style: Record<string, unknown> = {
    setProperty: (name: string, value: string, priority = '') => {
      this.style[name] = value
      this.priorities.set(name, priority)
    },
    removeProperty: (name: string) => {
      delete this.style[name]
      this.priorities.delete(name)
    },
    getPropertyValue: (name: string) => String(this.style[name] ?? ''),
  }
  readonly attributes = new Map<string, string>()
  readonly listeners = new Map<string, ((event: object) => void)[]>()
  readonly tagName: string
  /** Its shadow root, once one is attached: the tests read into it, as no page selector does. */
  shadowRoot: FakeElement | null = null
  constructor(tagName: string) {
    this.tagName = tagName
  }
  attachShadow() {
    return (this.shadowRoot = new FakeElement('#shadow-root'))
  }
  /** Its title, the attribute's, as a browser reflects it. */
  get title(): string {
    return this.attributes.get('title') ?? ''
  }
  set title(text: string) {
    this.attributes.set('title', text)
  }
  get children(): FakeElement[] {
    return this.nodes.filter((node): node is FakeElement => node instanceof FakeElement)
  }
  get childElementCount() {
    return this.children.length
  }
  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null
  }
  get lastElementChild(): FakeElement | null {
    return this.children.at(-1) ?? null
  }
  get isConnected(): boolean {
    return this.tagName === 'body' || (this.parent?.isConnected ?? false)
  }
  get textContent(): string {
    return this.nodes.map((node) => node.textContent).join('')
  }
  set textContent(text: string) {
    this.nodes.length = 0
    if (text) this.append(text)
  }
  append(...items: (Child | string)[]) {
    for (const item of items) this.insertBefore(item, null)
  }
  insertBefore(item: Child | string, before: Child | null) {
    const node = typeof item === 'string' ? new FakeText(item) : item
    if (node.parent) node.parent.nodes.splice(node.parent.nodes.indexOf(node), 1)
    node.parent = this
    const at = before ? this.nodes.indexOf(before) : -1
    this.nodes.splice(at < 0 ? this.nodes.length : at, 0, node)
  }
  remove() {
    this.parent?.nodes.splice(this.parent.nodes.indexOf(this), 1)
    this.parent = null
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value)
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null
  }
  removeAttribute(name: string) {
    this.attributes.delete(name)
  }
  hasAttribute(name: string) {
    return this.attributes.has(name)
  }
  toggleAttribute(name: string, force = !this.attributes.has(name)) {
    if (force) this.attributes.set(name, '')
    else this.attributes.delete(name)
    return force
  }
  addEventListener(type: string, listener: (event: object) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  /** Sends `event` of `type` to this element's listeners. */
  dispatch(type: string, event: object = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener({ target: this, ...event })
  }
  getBoundingClientRect() {
    return { top: 0, left: 0, right: this.clientWidth, bottom: this.clientHeight }
  }
  getContext() {
    return null
  }
  /** How many times the keyboard was taken to this element. */
  focused = 0
  focus() {
    this.focused++
  }
  click() {}
}

/** Every element under `root` that `match` keeps, in the document's order, a shadow root's
 *  elements after its host's own children. */
export function findAll(root: FakeElement, match: (element: FakeElement) => boolean) {
  const found: FakeElement[] = []
  const visit = (element: FakeElement) => {
    if (match(element)) found.push(element)
    element.children.forEach(visit)
    if (element.shadowRoot) visit(element.shadowRoot)
  }
  visit(root)
  return found
}

/** Puts a document on the global scope till `restore`: `body` is the page the panel is mounted on. */
export function installDocument() {
  const scope = globalThis as Record<string, unknown>
  const before = { document: scope.document, getComputedStyle: scope.getComputedStyle }
  const body = new FakeElement('body')
  // The document's own listeners (a key pressed anywhere on the page), kept by type.
  const listeners = new Map<string, Set<(event: object) => void>>()
  scope.document = {
    hidden: false,
    documentElement: { lang: 'en' },
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (text: string) => new FakeText(text),
    addEventListener(type: string, listener: (event: object) => void) {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(listener))
    },
    removeEventListener(type: string, listener: (event: object) => void) {
      listeners.get(type)?.delete(listener)
    },
  }
  scope.getComputedStyle = () => ({ fontSize: '16px' })
  return {
    body,
    /** Sends `event` of `type` to the document's listeners, as a key pressed on the page. */
    dispatch(type: string, event: object = {}) {
      for (const listener of listeners.get(type) ?? []) listener(event)
    },
    /** How many listeners of `type` the document holds. */
    listening: (type: string) => listeners.get(type)?.size ?? 0,
    restore: () => void Object.assign(scope, before),
  }
}
