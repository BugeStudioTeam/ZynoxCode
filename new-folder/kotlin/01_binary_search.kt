fun binarySearch(values: IntArray, target: Int): Int {
    var low = 0
    var high = values.size - 1
    while (low <= high) {
        val mid = low + (high - low) / 2
        when {
            values[mid] == target -> return mid
            values[mid] < target -> low = mid + 1
            else -> high = mid - 1
        }
    }
    return -1
}

fun main() {
    println(binarySearch(intArrayOf(1, 3, 5, 7, 9), 7))
}
