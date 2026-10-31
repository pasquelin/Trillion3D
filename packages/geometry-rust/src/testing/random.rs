//! Deterministic inputs shared by tests outside the generated corpus.

use trillion3d_math::sequence::random::{xorshift64, xorshift64_unit_f32};

pub struct Xorshift(u64);

impl Xorshift {
    pub fn new(seed: u64) -> Self {
        Self(seed | 1)
    }

    pub fn word(&mut self) -> u64 {
        xorshift64(&mut self.0)
    }

    pub fn below(&mut self, bound: usize) -> usize {
        (self.word() % bound.max(1) as u64) as usize
    }

    pub fn unit(&mut self) -> f32 {
        xorshift64_unit_f32(&mut self.0)
    }

    pub fn between(&mut self, low: usize, high: usize) -> usize {
        low + self.below(high - low + 1)
    }
}
