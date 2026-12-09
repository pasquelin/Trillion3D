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
