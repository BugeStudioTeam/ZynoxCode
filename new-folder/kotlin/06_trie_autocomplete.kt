class TrieNode {
    val children = mutableMapOf<Char, TrieNode>()
    var isEnd = false
}

class Trie {
    private val root = TrieNode()

    fun insert(word: String) {
        var node = root
        for (char in word) {
            node = node.children.getOrPut(char) { TrieNode() }
        }
        node.isEnd = true
    }

    fun search(word: String): Boolean {
        var node = root
        for (char in word) node = node.children[char] ?: return false
        return node.isEnd
    }

    fun autocomplete(prefix: String): List<String> {
        var node = root
        for (char in prefix) node = node.children[char] ?: return emptyList()
        val results = mutableListOf<String>()
        fun dfs(current: TrieNode, path: String) {
            if (current.isEnd) results.add(path)
            for ((char, child) in current.children) dfs(child, path + char)
        }
        dfs(node, prefix)
        return results
    }
}

fun main() {
    val trie = Trie()
    listOf("car", "cart", "cat", "dog").forEach { trie.insert(it) }
    println("${trie.search("cat")} ${trie.autocomplete("ca")}")
}
