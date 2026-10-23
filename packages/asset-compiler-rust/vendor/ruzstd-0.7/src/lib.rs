//! The two names `basisu` 0.1.0 reads from `ruzstd` 0.7 — its streaming decoder and the `Read`
//! it decodes through —, served by `ruzstd` 0.9.1, which bounds what one block may decode to.
pub use fixed::decoding::StreamingDecoder;
pub use fixed::io;
