//! What both programs lay out alike, written once: the workgroup, the batch, the buffers' uses,
//! the walk's stack, the constants put before a program's shaders and the bindings.
use super::backend::Usage;
use trillion3d_page_codec::proxy::PROXY_CHILDREN;

/// No child, no texture, no tree.
pub(crate) const NONE: u32 = u32::MAX;
/// Invocations per workgroup.
pub(crate) const WORKGROUP: usize = 64;
/// The invocations one batch holds, and the largest chunk a pass is dispatched in.
pub(crate) const BATCH: usize = 1 << 20;
/// A storage buffer the CPU fills.
pub(crate) const FILLED: Usage = Usage::STORAGE.union(Usage::COPY_DST);
/// A storage buffer the passes write and the CPU reads back, which the queue may fill beforehand
/// (`Batches::mark_unwritten`).
pub(crate) const WRITTEN: Usage = FILLED.union(Usage::COPY_SRC);
/// A buffer the CPU maps to read what was copied into it.
pub(crate) const READ_BACK: Usage = Usage::MAP_READ.union(Usage::COPY_DST);
/// The uniform a chunk's first invocation and count go through.
pub(crate) const CHUNK: Usage = Usage::UNIFORM.union(Usage::COPY_DST);

/// The stack of a walk of a tree `depth` edges deep at most: each level of the path holds at most
/// `PROXY_CHILDREN − 1` siblings waiting, and the node in hand.
pub(crate) const fn stack(depth: usize) -> usize {
    (PROXY_CHILDREN - 1) * depth + 1
}

/// `constants` as WGSL `u32` constants, one line each.
pub(crate) fn wgsl_constants(constants: &[(&str, usize)]) -> String {
    (constants.iter())
        .map(|(name, value)| format!("const {name}: u32 = {value}u;\n"))
        .collect()
}
