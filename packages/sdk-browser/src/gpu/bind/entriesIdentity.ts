/** Reads exactly the resources and ranges supplied to createBindGroup, into reused storage. */
export function entriesIdentity(entries: readonly GPUBindGroupEntry[], next: unknown[], at = 0) {
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i],
      resource = entry.resource,
      binding = resource as GPUBufferBinding
    next[at++] = entry.binding
    // Read first: a binding, most of them, needs no search of its chain, and `in` answers the rest.
    if (resource && (binding.buffer !== undefined || 'buffer' in resource)) {
      next[at++] = binding.buffer
      next[at++] = binding.offset ?? 0
      next[at++] = binding.size
    } else next[at++] = resource
  }
  return at
}
