//! The command line's parts: the batch file, the jobs' cancellation, the stall report, the message catalogue.
pub(crate) mod batch;
pub(crate) mod cancel;
pub(crate) mod messages;
#[cfg(target_arch = "wasm32")]
pub(crate) mod refusal;
pub(crate) mod spec;
pub(crate) mod stalls;
