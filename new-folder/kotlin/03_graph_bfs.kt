import java.util.ArrayDeque

fun shortestPath(graph: Map<String, List<String>>, start: String, end: String): Int {
    val queue = ArrayDeque<Pair<String, Int>>()
    val visited = mutableSetOf(start)
    queue.add(start to 0)
    while (queue.isNotEmpty()) {
        val (node, distance) = queue.removeFirst()
        if (node == end) return distance
        for (neighbor in graph[node].orEmpty()) {
            if (visited.add(neighbor)) queue.add(neighbor to distance + 1)
        }
    }
    return -1
}

fun main() {
    val graph = mapOf("a" to listOf("b", "c"), "b" to listOf("d"), "c" to listOf("d"), "d" to emptyList())
    println(shortestPath(graph, "a", "d"))
}
