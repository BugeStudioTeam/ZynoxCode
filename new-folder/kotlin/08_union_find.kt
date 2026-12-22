class UnionFind(size: Int) {
    private val parent = IntArray(size) { it }
    private val rank = IntArray(size)

    fun find(x: Int): Int {
        if (parent[x] != x) parent[x] = find(parent[x])
        return parent[x]
    }

    fun union(a: Int, b: Int): Boolean {
        val ra = find(a)
        val rb = find(b)
        if (ra == rb) return false
        if (rank[ra] < rank[rb]) parent[ra] = rb
        else {
            parent[rb] = ra
            if (rank[ra] == rank[rb]) rank[ra]++
        }
        return true
    }
}

fun main() {
    val uf = UnionFind(5)
    println("${uf.union(0, 1)} ${uf.union(1, 2)} ${uf.union(3, 4)}")
    println("${uf.find(0)} ${uf.find(2)}")
}
