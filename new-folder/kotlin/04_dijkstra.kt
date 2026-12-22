import java.util.PriorityQueue

data class Edge(val to: String, val weight: Int)

fun dijkstra(graph: Map<String, List<Edge>>, start: String): Map<String, Int> {
    val distances = mutableMapOf<String, Int>()
    graph.keys.forEach { distances[it] = Int.MAX_VALUE }
    distances[start] = 0
    val queue = PriorityQueue<Pair<String, Int>>(compareBy { it.second })
    queue.add(start to 0)
    while (queue.isNotEmpty()) {
        val (node, dist) = queue.poll()
        if (dist > distances.getValue(node)) continue
        for (edge in graph[node].orEmpty()) {
            val next = dist + edge.weight
            if (next < distances.getValue(edge.to)) {
                distances[edge.to] = next
                queue.add(edge.to to next)
            }
        }
    }
    return distances
}

fun main() {
    val graph = mapOf(
        "a" to listOf(Edge("b", 1), Edge("c", 4)),
        "b" to listOf(Edge("c", 2), Edge("d", 5)),
        "c" to listOf(Edge("d", 1)),
        "d" to emptyList()
    )
    println(dijkstra(graph, "a"))
}
