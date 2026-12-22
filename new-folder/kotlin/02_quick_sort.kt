fun quickSort(values: IntArray, low: Int = 0, high: Int = values.size - 1) {
    if (low >= high) return
    val pivot = values[(low + high) / 2]
    var i = low
    var j = high
    while (i <= j) {
        while (values[i] < pivot) i++
        while (values[j] > pivot) j--
        if (i <= j) {
            val temp = values[i]
            values[i] = values[j]
            values[j] = temp
            i++
            j--
        }
    }
    quickSort(values, low, j)
    quickSort(values, i, high)
}

fun main() {
    val arr = intArrayOf(9, 4, 7, 1, 3)
    quickSort(arr)
    println(arr.joinToString())
}
