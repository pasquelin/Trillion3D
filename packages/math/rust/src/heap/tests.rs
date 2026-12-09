use super::*;

type Heap = IndexedHeap<GreatestWeighingLeft, u32>;

/// One run of inserts, updates and removals with tied keys on a `GreatestWeighingLeft` heap of
/// `u32` keys, left to be emptied.
fn weighing_left_run() -> Heap {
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
fn drain(mut heap: Heap, take: impl Fn(&mut Heap) -> Option<u32>) -> Vec<(u32, u32)> {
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

// Behaviour: a NaN key on top is where a pop and a removal of the top part: a pop sinks the last
// entry put on top past a child greater than it, a removal sinks it only when the key taken comes
// strictly before its own — never after a NaN — and leaves it on top. The spectral charts' queues
// (`ranked.rs` of the compiler) pop by removal and keep that order.
#[test]
fn a_nan_on_top_parts_a_pop_from_a_removal_of_the_top() {
    let run = || {
        let mut heap = IndexedHeap::<GreatestWeighingLeft, f64>::new(3);
        for (id, key) in [f64::NAN, 5.0, 1.0].into_iter().enumerate() {
            heap.insert(id as u32, key);
        }
        heap
    };
    let mut popped = run();
    let popped: Vec<u32> = std::iter::from_fn(|| popped.pop()).collect();
    assert_eq!(popped, [0, 1, 2]);
    let mut removed = run();
    let removed: Vec<u32> = std::iter::from_fn(|| {
        let top = removed.top()?;
        removed.remove(top);
        Some(top)
    })
    .collect();
    assert_eq!(removed, [0, 2, 1]);
}
