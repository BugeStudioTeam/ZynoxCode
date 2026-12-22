fun multiply(a: Array<IntArray>, b: Array<IntArray>): Array<IntArray> {
    val rows = a.size
    val cols = b[0].size
    val common = b.size
    val result = Array(rows) { IntArray(cols) }
    for (i in 0 until rows) {
        for (k in 0 until common) {
            if (a[i][k] == 0) continue
            for (j in 0 until cols) {
                result[i][j] += a[i][k] * b[k][j]
            }
        }
    }
    return result
}

fun main() {
    val a = arrayOf(intArrayOf(1, 2), intArrayOf(3, 4))
    val b = arrayOf(intArrayOf(5, 6), intArrayOf(7, 8))
    multiply(a, b).forEach { println(it.joinToString()) }
}
