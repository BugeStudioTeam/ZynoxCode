class LRUCache<K, V>(private val capacity: Int) {
    private val map = LinkedHashMap<K, V>(capacity, 0.75f, true)

    fun get(key: K): V? = map[key]

    fun put(key: K, value: V) {
        map[key] = value
        if (map.size > capacity) {
            val iterator = map.entries.iterator()
            iterator.next()
            iterator.remove()
        }
    }
}

fun main() {
    val cache = LRUCache<String, Int>(2)
    cache.put("a", 1)
    cache.put("b", 2)
    cache.put("c", 3)
    println("${cache.get("a")} ${cache.get("b")}")
}
