//! The indexed binary heap every queue of the compiler and the codec pops from: ids under a count,
//! each with a key (an `f32` unless the queue names another type), each id's slot kept so its key
//! is updated or the id removed in place, each id in it at most once.
//!
//! The order among equal keys is part of what the callers build, so it is fixed by the rules
//! alone, the same on every run: a sift up moves an entry past its parent only when its key comes
//! strictly first (`Order::before`), and a sift down moves it to the child `Order::sink` names,
//! by the comparisons each queue was built on — a NaN key, which comes before nothing, lands where
//! those comparisons put it. Each queue keeps its own rule:
//!
//! - `LeastRightUnlessLeftLess`: the least key on top; a sift down takes the right child unless the
//!   left one is strictly less, then sinks if it is strictly less than the entry (the cluster DAG's
//!   simplifier);
//! - `Greatest`: the greatest key on top, the left child on a tie (the partition's gains, whole
//!   numbers, never NaN);
//! - `LeastRisingOnTie`: the least key on top, a sift up moving an entry past every parent its key
//!   does not exceed, a sift down weighing the left child against the entry, then the right one
//!   against the lesser of the two, the left kept on a tie, an updated entry rising only when its
//!   key comes strictly before its parent's (the approximated shell's simplifier, the patches
//!   unwrap's front propagations and the atlas's hole infill);
//! - `GreatestWeighingLeft`: the greatest key on top, of any ordered type, a sift down weighing
//!   the left child against the entry, then the right one against the greater of the two, the
//!   left kept on a tie, an updated entry sinking only when its key comes strictly after the old
//!   (the spectral charts' queues of `f64`, `u32` and `i32` keys, `ranked.rs` of the compiler).
//!
//! A pop fills the top with the last entry and sinks it; a removal fills the slot with the last
//! entry and sinks it when the key removed comes strictly first, else raises it. A sift moves the
//! entry through a hole instead of swapping at each step: the same comparisons, so the same heap.
use crate::scalar::not_below;
use std::marker::PhantomData;

/// The slot of an id the heap does not hold.
const OUT: u32 = u32::MAX;

/// Which of two keys of type `K` comes first, and where a sift down moves an entry.
pub trait Order<K = f32> {
    /// Whether `a` comes strictly before `b`.
    fn before(a: K, b: K) -> bool;
    /// Where a sift down moves an entry of `key` whose children hold `left` and, when there is
    /// one, `right`: `Some(0)` to the left child, `Some(1)` to the right one, `None` nowhere.
    fn sink(key: K, left: K, right: Option<K>) -> Option<usize>;
    /// Whether `rises` reads its `parent`: the update reads the parent's key only then.
    const READS_PARENT: bool = false;
    /// Whether an entry given `key` in place of `old` rises rather than sinks, `parent` the key of
    /// the entry above it, none at the top: by default when the new key comes before the old.
    /// `parent` is read only when `READS_PARENT` is `true` — else it is always `None` —, so an
    /// order whose `rises` reads it (`LeastRisingOnTie` alone) sets that constant.
    fn rises(key: K, old: K, _parent: Option<K>) -> bool {
        Self::before(key, old)
    }
}

/// The sift down that weighs the left child first: the left child when it comes strictly before
/// the entry (`first`), then the right one when it comes strictly before that — or before the
/// entry, the left staying.
fn sink_weighing_left<K: Copy>(
    first: impl Fn(K, K) -> bool,
    key: K,
    left: K,
    right: Option<K>,
) -> Option<usize> {
    let left_sinks = first(left, key);
    let right_sinks = right.is_some_and(|right| first(right, if left_sinks { left } else { key }));
    if right_sinks {
        Some(1)
    } else {
        left_sinks.then_some(0)
    }
}

#[derive(Clone, Copy)]
pub struct LeastRightUnlessLeftLess;
impl Order for LeastRightUnlessLeftLess {
    fn before(a: f32, b: f32) -> bool {
        a < b
    }
    fn sink(key: f32, left: f32, right: Option<f32>) -> Option<usize> {
        let (child, least) = match right {
            Some(right) if not_below(left, right) => (1, right),
            _ => (0, left),
        };
        (least < key).then_some(child)
    }
}

#[derive(Clone, Copy)]
pub struct Greatest;
impl Order for Greatest {
    fn before(a: f32, b: f32) -> bool {
        a > b
    }
    fn sink(key: f32, left: f32, right: Option<f32>) -> Option<usize> {
        let (child, most) = match right {
            Some(right) if right > left => (1, right),
            _ => (0, left),
        };
        (most > key).then_some(child)
    }
}

#[derive(Clone, Copy)]
pub struct LeastRisingOnTie;
impl Order for LeastRisingOnTie {
    const READS_PARENT: bool = true;
    fn before(a: f32, b: f32) -> bool {
        not_below(b, a)
    }
    fn sink(key: f32, left: f32, right: Option<f32>) -> Option<usize> {
        sink_weighing_left(|a, b| a < b, key, left, right)
    }
    fn rises(key: f32, _old: f32, parent: Option<f32>) -> bool {
        parent.is_some_and(|parent| key < parent)
    }
}

#[derive(Clone, Copy)]
pub struct GreatestWeighingLeft;
impl<K: Copy + PartialOrd> Order<K> for GreatestWeighingLeft {
    fn before(a: K, b: K) -> bool {
        a > b
    }
    fn sink(key: K, left: K, right: Option<K>) -> Option<usize> {
        sink_weighing_left(|a, b| a > b, key, left, right)
    }
    fn rises(key: K, old: K, _parent: Option<K>) -> bool {
        not_below(key, old)
    }
}

#[derive(Clone)]
pub struct IndexedHeap<O: Order<K>, K = f32> {
    /// The heap: ids, an entry's key never after its children's.
    order: Vec<u32>,
    /// Each id's key, kept once it leaves.
    keys: Vec<K>,
    /// Each id's slot in `order`, `OUT` when not held.
    slots: Vec<u32>,
    rule: PhantomData<O>,
}

impl<O: Order<K>, K: Copy + Default> Default for IndexedHeap<O, K> {
    fn default() -> Self {
        Self::new(0)
    }
}

impl<O: Order<K>, K: Copy + Default> IndexedHeap<O, K> {
    /// An empty heap for the ids under `count`; an id past it grows the heap's tables.
    pub fn new(count: usize) -> Self {
        Self {
            order: Vec::with_capacity(count),
            keys: vec![K::default(); count],
            slots: vec![OUT; count],
            rule: PhantomData,
        }
    }

    pub fn contains(&self, id: u32) -> bool {
        self.slots.get(id as usize).is_some_and(|&s| s != OUT)
    }

    pub fn is_empty(&self) -> bool {
        self.order.is_empty()
    }

    /// `id`'s key, the last it was given.
    pub fn key(&self, id: u32) -> K {
        self.keys[id as usize]
    }

    /// The id on top, left in place.
    pub fn top(&self) -> Option<u32> {
        self.order.first().copied()
    }

    /// The key on top and its id, left in place.
    pub fn peek(&self) -> Option<(K, u32)> {
        self.top().map(|id| (self.keys[id as usize], id))
    }

    /// Leaves every id out.
    pub fn reset(&mut self) {
        for &id in &self.order {
            self.slots[id as usize] = OUT;
        }
        self.order.clear();
    }

    /// `id`, which the heap does not hold, put in with `key`.
    pub fn insert(&mut self, id: u32, key: K) {
        let i = id as usize;
        if i >= self.slots.len() {
            self.slots.resize(i + 1, OUT);
            self.keys.resize(i + 1, K::default());
        }
        self.keys[i] = key;
        self.order.push(id);
        self.up(self.order.len() - 1);
    }

    /// `id`, which the heap holds, given `key`: raised or sunk as `Order::rises` says.
    pub fn update(&mut self, id: u32, key: K) {
        let old = self.keys[id as usize];
        let at = self.slots[id as usize] as usize;
        self.keys[id as usize] = key;
        let parent =
            (O::READS_PARENT && at > 0).then(|| self.keys[self.order[(at - 1) / 2] as usize]);
        if O::rises(key, old, parent) {
            self.up(at);
        } else {
            self.down(at);
        }
    }

    /// `id` given `key`, put in when the heap does not hold it.
    pub fn set(&mut self, id: u32, key: K) {
        if self.contains(id) {
            self.update(id, key);
        } else {
            self.insert(id, key);
        }
    }

    /// The id on top, taken out: the last entry fills the top and sinks.
    pub fn pop(&mut self) -> Option<u32> {
        let top = self.top()?;
        if self.take_out(0).is_some() {
            self.down(0);
        }
        Some(top)
    }

    /// `id` taken out when the heap holds it: the last entry fills its slot, then sinks when the
    /// key removed comes strictly before its own, else rises.
    pub fn remove(&mut self, id: u32) {
        if !self.contains(id) {
            return;
        }
        let at = self.slots[id as usize] as usize;
        if let Some(last) = self.take_out(at) {
            if O::before(self.keys[id as usize], self.keys[last as usize]) {
                self.down(at);
            } else {
                self.up(at);
            }
        }
    }

    /// The entry at `at` taken out and the last entry put in its slot, unless it was the last:
    /// that entry, to sift.
    fn take_out(&mut self, at: usize) -> Option<u32> {
        let gone = self.order[at];
        self.slots[gone as usize] = OUT;
        let last = self.order.pop().expect("an entry at that slot");
        (at < self.order.len()).then(|| {
            self.place(at, last);
            last
        })
    }

    fn up(&mut self, mut at: usize) {
        let id = self.order[at];
        let key = self.keys[id as usize];
        while at > 0 {
            let parent = (at - 1) / 2;
            if !O::before(key, self.keys[self.order[parent] as usize]) {
                break;
            }
            self.place(at, self.order[parent]);
            at = parent;
        }
        self.place(at, id);
    }

    fn down(&mut self, mut at: usize) {
        let id = self.order[at];
        let key = self.keys[id as usize];
        let n = self.order.len();
        loop {
            let left = 2 * at + 1;
            if left >= n {
                break;
            }
            let key_at = |slot: usize| self.keys[self.order[slot] as usize];
            let right = (left + 1 < n).then(|| key_at(left + 1));
            let Some(side) = O::sink(key, key_at(left), right) else {
                break;
            };
            let child = left + side;
            self.place(at, self.order[child]);
            at = child;
        }
        self.place(at, id);
    }

    fn place(&mut self, at: usize, id: u32) {
        self.order[at] = id;
        self.slots[id as usize] = at as u32;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One run of inserts, updates and removals with tied keys on a `GreatestWeighingLeft` heap of
    /// `u32` keys, left to be emptied.
    fn weighing_left_run() -> IndexedHeap<GreatestWeighingLeft, u32> {
        let mut heap = IndexedHeap::new(8);
        for (id, key) in [5, 3, 5, 7, 3, 5, 1, 7].into_iter().enumerate() {
            heap.insert(id as u32, key);
        }
        heap.update(1, 7); // rises past its tied keys
        heap.update(3, 2); // sinks
        heap.update(2, 5); // the same key: sinks, nowhere to go
        heap.remove(5);
        heap.insert(8, 5);
        heap.set(6, 5);
        heap
    }

    /// The ids in the order they leave, each taken by `take`.
    fn drain(
        mut heap: IndexedHeap<GreatestWeighingLeft, u32>,
        take: impl Fn(&mut IndexedHeap<GreatestWeighingLeft, u32>) -> Option<u32>,
    ) -> Vec<(u32, u32)> {
        std::iter::from_fn(|| take(&mut heap).map(|id| (id, heap.key(id)))).collect()
    }

    // Behaviour: the greatest key leaves first and the order among equal keys is the one the
    // rules fix, the same whether the top is popped or removed by its id.
    #[test]
    fn greatest_weighing_left_pops_in_a_fixed_order() {
        let expected = [
            (7, 7),
            (1, 7),
            (6, 5),
            (8, 5),
            (0, 5),
            (2, 5),
            (4, 3),
            (3, 2),
        ];
        let popped = drain(weighing_left_run(), IndexedHeap::pop);
        assert_eq!(popped, expected);
        let removed = drain(weighing_left_run(), |heap| {
            let top = heap.top()?;
            heap.remove(top);
            Some(top)
        });
        assert_eq!(removed, expected);
    }
}
