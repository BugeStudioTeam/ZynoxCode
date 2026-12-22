import java.util.ArrayDeque

class Dinic(private val n: Int) {
    private class Edge(val to: Int, var capacity: Int, var reverse: Int)

    private val graph = Array(n) { mutableListOf<Edge>() }
    private lateinit var level: IntArray
    private lateinit var iter: IntArray

    fun addEdge(from: Int, to: Int, capacity: Int) {
        graph[from].add(Edge(to, capacity, graph[to].size))
        graph[to].add(Edge(from, 0, graph[from].size - 1))
    }

    private fun bfs(source: Int, sink: Int): Boolean {
        level = IntArray(n) { -1 }
        level[source] = 0
        val queue = ArrayDeque<Int>()
        queue.add(source)
        while (queue.isNotEmpty()) {
            val u = queue.removeFirst()
            for (edge in graph[u]) {
                if (edge.capacity > 0 && level[edge.to] == -1) {
                    level[edge.to] = level[u] + 1
                    queue.add(edge.to)
                }
            }
        }
        return level[sink] != -1
    }

    private fun dfs(u: Int, sink: Int, flow: Int): Int {
        if (u == sink) return flow
        while (iter[u] < graph[u].size) {
            val edge = graph[u][iter[u]]
            if (edge.capacity > 0 && level[edge.to] == level[u] + 1) {
                val pushed = dfs(edge.to, sink, minOf(flow, edge.capacity))
                if (pushed > 0) {
                    edge.capacity -= pushed
                    graph[edge.to][edge.reverse].capacity += pushed
                    return pushed
                }
            }
            iter[u]++
        }
        return 0
    }

    fun maxFlow(source: Int, sink: Int): Int {
        var flow = 0
        while (bfs(source, sink)) {
            iter = IntArray(n)
            while (true) {
                val pushed = dfs(source, sink, Int.MAX_VALUE)
                if (pushed == 0) break
                flow += pushed
            }
        }
        return flow
    }
}

fun main() {
    val dinic = Dinic(4)
    dinic.addEdge(0, 1, 3)
    dinic.addEdge(0, 2, 2)
    dinic.addEdge(1, 2, 5)
    dinic.addEdge(1, 3, 2)
    dinic.addEdge(2, 3, 3)
    println(dinic.maxFlow(0, 3))
}
