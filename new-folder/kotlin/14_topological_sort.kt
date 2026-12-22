import java.util.ArrayDeque

fun topologicalSort(graph: Map<String, List<String>>): List<String> {
    val indegree = mutableMapOf<String, Int>()
    graph.keys.forEach { indegree[it] = 0 }
    for (neighbors in graph.values) {
        for (neighbor in neighbors) indegree[neighbor] = (indegree[neighbor] ?: 0) + 1
    }
    val queue = ArrayDeque(indegree.filterValues { it == 0 }.keys)
    val order = mutableListOf<String>()
    while (queue.isNotEmpty()) {
        val node = queue.removeFirst()
        order.add(node)
        for (neighbor in graph[node].orEmpty()) {
            indegree[neighbor] = indegree.getValue(neighbor) - 1
            if (indegree.getValue(neighbor) == 0) queue.add(neighbor)
        }
    }
    check(order.size == indegree.size) { "Graph contains a cycle" }
    return order
}

fun main() {
    val graph = mapOf("a" to listOf("b", "c"), "b" to listOf("d"), "c" to listOf("d"), "d" to emptyList())
    println(topologicalSort(graph))
}
