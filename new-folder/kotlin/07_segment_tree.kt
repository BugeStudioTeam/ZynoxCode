class SegmentTree(private val values: IntArray) {
    private val tree = IntArray(4 * values.size)

    init {
        build(1, 0, values.size - 1)
    }

    private fun build(node: Int, left: Int, right: Int) {
        if (left == right) {
            tree[node] = values[left]
            return
        }
        val mid = (left + right) / 2
        build(node * 2, left, mid)
        build(node * 2 + 1, mid + 1, right)
        tree[node] = tree[node * 2] + tree[node * 2 + 1]
    }

    fun update(index: Int, value: Int) = update(1, 0, values.size - 1, index, value)

    private fun update(node: Int, left: Int, right: Int, index: Int, value: Int) {
        if (left == right) {
            tree[node] = value
            return
        }
        val mid = (left + right) / 2
        if (index <= mid) update(node * 2, left, mid, index, value)
        else update(node * 2 + 1, mid + 1, right, index, value)
        tree[node] = tree[node * 2] + tree[node * 2 + 1]
    }

    fun query(ql: Int, qr: Int): Int = query(1, 0, values.size - 1, ql, qr)

    private fun query(node: Int, left: Int, right: Int, ql: Int, qr: Int): Int {
        if (qr < left || right < ql) return 0
        if (ql <= left && right <= qr) return tree[node]
        val mid = (left + right) / 2
        return query(node * 2, left, mid, ql, qr) + query(node * 2 + 1, mid + 1, right, ql, qr)
    }
}

fun main() {
    val tree = SegmentTree(intArrayOf(5, 2, 7, 3, 9))
    println(tree.query(1, 3))
    tree.update(2, 10)
    println(tree.query(1, 3))
}
