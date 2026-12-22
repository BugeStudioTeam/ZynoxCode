fun solveNQueens(n: Int): List<List<Int>> {
    val solutions = mutableListOf<List<Int>>()
    val cols = mutableSetOf<Int>()
    val diag1 = mutableSetOf<Int>()
    val diag2 = mutableSetOf<Int>()
    val placement = mutableListOf<Int>()

    fun backtrack(row: Int) {
        if (row == n) {
            solutions.add(placement.toList())
            return
        }
        for (col in 0 until n) {
            if (col in cols || (row - col) in diag1 || (row + col) in diag2) continue
            cols.add(col)
            diag1.add(row - col)
            diag2.add(row + col)
            placement.add(col)
            backtrack(row + 1)
            placement.removeAt(placement.lastIndex)
            cols.remove(col)
            diag1.remove(row - col)
            diag2.remove(row + col)
        }
    }

    backtrack(0)
    return solutions
}

fun main() {
    println(solveNQueens(8).size)
}
