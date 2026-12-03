//! The host's imports (`trillion3d_gpu`, `packages/sdk-browser/src/compiler/wasi/gpuHost.ts`):
//! each answered before it returns; a handle is a number the host keeps its object by. The reason
//! of a failed one is read through `last_reason`.
#[link(wasm_import_module = "trillion3d_gpu")]
extern "C" {
    /// Opens the device: 0 and its limits written at `limits` (largest binding, largest buffer).
    pub(super) fn open(storage_buffers: u32, limits: *mut u64) -> u32;
    /// The reason the calling thread's last failed call gave, written at `out`: its whole length.
    fn reason(out: *mut u8, cap: usize) -> usize;
    pub(super) fn buffer(size: u64, usage: u32, label: *const u8, label_len: usize) -> u32;
    pub(super) fn destroy(buffer: u32);
    pub(super) fn release(handle: u32);
    pub(super) fn module(
        wgsl: *const u8,
        wgsl_len: usize,
        label: *const u8,
        label_len: usize,
    ) -> u32;
    pub(super) fn layout(bindings: *const u32, count: usize) -> u32;
    pub(super) fn pipeline(layout: u32, module: u32, entry: *const u8, entry_len: usize) -> u32;
    pub(super) fn bind(layout: u32, buffers: *const u32, count: usize) -> u32;
    pub(super) fn write(buffer: u32, offset: u64, data: *const u8, len: usize);
    /// Submits the `count` words of commands at `commands` (`Encoder`); a ticket other than 0 is
    /// reported done by a later poll.
    pub(super) fn submit(commands: *const u32, count: usize, ticket: u32);
    /// Maps the first `bytes` of `buffer`; `ticket` is reported by a later poll, its top bit set
    /// when the mapping failed.
    pub(super) fn map(buffer: u32, bytes: u64, ticket: u32);
    /// The tickets ended since the last poll, written at `out`: how many, or `u32::MAX` once the
    /// device is lost. A failed mapping's ticket is the last one a poll writes, its reason the
    /// calling thread's last; the tickets after it wait for the next poll.
    pub(super) fn poll(out: *mut u32, cap: usize) -> u32;
    /// Copies the first `bytes` of the mapped `buffer` to `out` and unmaps it: 0, or 1 on failure.
    pub(super) fn read(buffer: u32, bytes: u64, out: *mut u8) -> u32;
    /// Pushes the calling thread's three scopes: out of memory, internal, validation.
    pub(super) fn push_scopes();
    /// Pops them, the innermost first: 0 when they caught nothing, 1 and the first reason else.
    pub(super) fn pop_scopes() -> u32;
}

/// The calling thread's last reason (`reason`).
pub(super) fn last_reason() -> String {
    let mut out = vec![0u8; 1024];
    // SAFETY: the host writes at most `cap` bytes at `out`, which holds them.
    let whole = unsafe { reason(out.as_mut_ptr(), out.len()) };
    if whole > out.len() {
        out.resize(whole, 0);
        // SAFETY: as above, with room for the whole reason.
        unsafe { reason(out.as_mut_ptr(), out.len()) };
    }
    out.truncate(whole);
    String::from_utf8_lossy(&out).into_owned()
}
