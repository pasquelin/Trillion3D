//! The command line's parts: the batch file, the jobs' cancellation, the stall report, the message catalogue.
pub(crate) mod batch;
pub(crate) mod cancel;
pub(crate) mod messages;
// The allocator in the page, WebAssembly's alone; its line is tested on any target.
#[cfg(any(target_arch = "wasm32", test))]
pub(crate) mod refusal;
pub(crate) mod spec;
pub(crate) mod stalls;
