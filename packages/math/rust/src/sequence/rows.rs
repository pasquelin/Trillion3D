//! Lists laid end to end, dealt to their places without a sort.

/// `rows` lists from the pairs `(list, item)`, each list holding its items in the order given: where
/// each list starts, then where the last ends, and the items, list `i` being
/// `items[starts[i]..starts[i + 1]]`.
pub fn deal<T: Copy + Default>(
    rows: usize,
    pairs: impl Iterator<Item = (usize, T)> + Clone,
) -> (Vec<u32>, Vec<T>) {
    let mut starts = vec![0u32; rows + 1];
    for (row, _) in pairs.clone() {
        starts[row + 1] += 1;
    }
    for row in 0..rows {
        starts[row + 1] += starts[row];
    }
    let mut next = starts.clone();
    let mut items = vec![T::default(); starts[rows] as usize];
    for (row, item) in pairs {
        items[next[row] as usize] = item;
        next[row] += 1;
    }
    (starts, items)
}

#[cfg(test)]
mod tests {
    use super::deal;

    #[test]
    fn each_list_keeps_its_items_in_the_order_given() {
        let pairs = [(2, 'a'), (0, 'b'), (2, 'c'), (0, 'd')];
        let (starts, items) = deal(3, pairs.iter().copied());
        assert_eq!(starts, [0, 2, 2, 4]);
        assert_eq!(items, ['b', 'd', 'a', 'c']);
    }

    #[test]
    fn no_pair_leaves_every_list_empty() {
        let (starts, items) = deal::<u32>(2, std::iter::empty());
        assert_eq!((starts, items), (vec![0, 0, 0], vec![]));
    }
}
