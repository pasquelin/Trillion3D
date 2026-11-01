//! Seeded sequences: the generators and the word hash, the same on every run and every host; the
//! scrambled Sobol' points (`sobol`), and lists laid end to end (`rows`).
pub mod random;
pub mod rows;
pub mod sobol;
