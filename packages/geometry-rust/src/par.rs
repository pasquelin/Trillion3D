//! The crate's side-by-side loops: rayon's in the compiler, native or in WebAssembly, its pool; in
//! the browser's kernels (`wasm32-unknown-unknown`), which run on one thread, the same loops one
//! item after another — rayon's registry and splits left out of the module, a fifth of its code. Every sort orders items no two of which are
//! equal, so the order is the same whichever sort runs it: the same bytes on both sides.
#[cfg(not(all(target_arch = "wasm32", target_os = "unknown")))]
pub use rayon::{join, prelude::*};
#[cfg(all(target_arch = "wasm32", target_os = "unknown"))]
pub use serial::*;

#[cfg(all(target_arch = "wasm32", target_os = "unknown"))]
mod serial {
    use std::cmp::Ordering;
    use std::iter::FlatMap;
    use std::slice::{Iter, IterMut, Windows};

    /// `a` then `b`.
    pub fn join<A: FnOnce() -> RA, B: FnOnce() -> RB, RA, RB>(a: A, b: B) -> (RA, RB) {
        (a(), b())
    }

    /// `into_par_iter`: the items in order.
    pub trait IntoParallelIterator: IntoIterator + Sized {
        fn into_par_iter(self) -> Self::IntoIter {
            self.into_iter()
        }
    }
    impl<T: IntoIterator> IntoParallelIterator for T {}

    /// `flat_map_iter`: `flat_map`.
    pub trait ParallelIterator: Iterator + Sized {
        fn flat_map_iter<U: IntoIterator, F: FnMut(Self::Item) -> U>(
            self,
            f: F,
        ) -> FlatMap<Self, U, F> {
            self.flat_map(f)
        }
    }
    impl<I: Iterator> ParallelIterator for I {}

    /// A slice's loops and sorts, in order.
    pub trait ParallelSlice<T> {
        fn par_iter(&self) -> Iter<'_, T>;
        fn par_windows(&self, size: usize) -> Windows<'_, T>;
        fn par_iter_mut(&mut self) -> IterMut<'_, T>;
        fn par_sort_unstable(&mut self)
        where
            T: Ord;
        fn par_sort_unstable_by<F: FnMut(&T, &T) -> Ordering>(&mut self, compare: F);
    }
    impl<T> ParallelSlice<T> for [T] {
        fn par_iter(&self) -> Iter<'_, T> {
            self.iter()
        }
        fn par_windows(&self, size: usize) -> Windows<'_, T> {
            self.windows(size)
        }
        fn par_iter_mut(&mut self) -> IterMut<'_, T> {
            self.iter_mut()
        }
        fn par_sort_unstable(&mut self)
        where
            T: Ord,
        {
            self.sort_unstable()
        }
        fn par_sort_unstable_by<F: FnMut(&T, &T) -> Ordering>(&mut self, compare: F) {
            self.sort_unstable_by(compare)
        }
    }
}
