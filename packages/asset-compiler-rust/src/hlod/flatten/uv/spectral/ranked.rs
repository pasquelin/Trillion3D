//! The greatest-first heap of the charts' queues whose keys are no `f32`: the simplifier's
//! double-precision costs, the geodesic windows' double-precision distances (least first, through
//! `Least`), the merge's face counts and the smoothing's vote counts. The `f32` queues use the
//! shared `IndexedHeap` directly.
//!
//! It is that heap with its `GreatestWeighingLeft` rule, the library's steps, whose order among
//! equal keys is part of the result. Two steps are its own: a pop takes the top out as a removal
//! does — the last entry put on top sinks only when its key is strictly less than the one taken,
//! else rises — and a key change to an id not held does nothing.
use std::cmp::Ordering;
use trillion3d_math::heap::{GreatestWeighingLeft, IndexedHeap};

/// A key in reverse: the least comes first in a greatest-first heap.
#[derive(Clone, Copy, Default, PartialEq)]
pub(crate) struct Least<T>(pub T);

impl<T: PartialOrd> PartialOrd for Least<T> {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        other.0.partial_cmp(&self.0)
    }
}

#[derive(Clone)]
pub(crate) struct Ranked<K: Copy + Default + PartialOrd>(IndexedHeap<GreatestWeighingLeft, K>);

impl<K: PartialOrd + Copy + Default> Ranked<K> {
    /// An empty heap for the ids under `count`; an id past it grows the tables.
    pub(crate) fn new(count: usize) -> Self {
        Self(IndexedHeap::new(count))
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// `id`, not held, put in with `key`.
    pub(crate) fn insert(&mut self, id: u32, key: K) {
        self.0.insert(id, key);
    }

    /// `id` given `key`; nothing when `id` is not held.
    pub(crate) fn update(&mut self, id: u32, key: K) {
        if self.0.contains(id) {
            self.0.update(id, key);
        }
    }

    /// The id on top, taken out.
    pub(crate) fn pop(&mut self) -> Option<u32> {
        let top = self.0.top()?;
        self.0.remove(top);
        Some(top)
    }

    /// `id` taken out when held.
    pub(crate) fn remove(&mut self, id: u32) {
        self.0.remove(id);
    }
}
