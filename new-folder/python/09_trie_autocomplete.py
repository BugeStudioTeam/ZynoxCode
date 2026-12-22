class TrieNode:
    def __init__(self):
        self.children = {}
        self.end = False


class Trie:
    def __init__(self):
        self.root = TrieNode()

    def insert(self, word):
        node = self.root
        for char in word:
            node = node.children.setdefault(char, TrieNode())
        node.end = True

    def search(self, word):
        node = self.root
        for char in word:
            if char not in node.children:
                return False
            node = node.children[char]
        return node.end

    def autocomplete(self, prefix):
        node = self.root
        for char in prefix:
            if char not in node.children:
                return []
            node = node.children[char]
        results = []

        def dfs(current, path):
            if current.end:
                results.append(path)
            for char, child in current.children.items():
                dfs(child, path + char)

        dfs(node, prefix)
        return results


if __name__ == "__main__":
    trie = Trie()
    for w in ["car", "cart", "cat", "dog"]:
        trie.insert(w)
    print(trie.search("cat"), trie.autocomplete("ca"))
