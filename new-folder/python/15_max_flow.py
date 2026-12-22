from collections import defaultdict, deque


class Dinic:
    def __init__(self, n):
        self.n = n
        self.graph = defaultdict(list)

    def add_edge(self, u, v, capacity):
        self.graph[u].append([v, capacity, len(self.graph[v])])
        self.graph[v].append([u, 0, len(self.graph[u]) - 1])

    def bfs(self, source, sink):
        self.level = [-1] * self.n
        self.level[source] = 0
        queue = deque([source])
        while queue:
            u = queue.popleft()
            for v, capacity, _ in self.graph[u]:
                if capacity > 0 and self.level[v] == -1:
                    self.level[v] = self.level[u] + 1
                    queue.append(v)
        return self.level[sink] != -1

    def dfs(self, u, sink, flow):
        if u == sink:
            return flow
        while self.it[u] < len(self.graph[u]):
            edge = self.graph[u][self.it[u]]
            v, capacity, rev = edge
            if capacity > 0 and self.level[v] == self.level[u] + 1:
                pushed = self.dfs(v, sink, min(flow, capacity))
                if pushed:
                    edge[1] -= pushed
                    self.graph[v][rev][1] += pushed
                    return pushed
            self.it[u] += 1
        return 0

    def max_flow(self, source, sink):
        flow = 0
        while self.bfs(source, sink):
            self.it = [0] * self.n
            while True:
                pushed = self.dfs(source, sink, float("inf"))
                if pushed == 0:
                    break
                flow += pushed
        return flow


if __name__ == "__main__":
    dinic = Dinic(4)
    dinic.add_edge(0, 1, 3)
    dinic.add_edge(0, 2, 2)
    dinic.add_edge(1, 2, 5)
    dinic.add_edge(1, 3, 2)
    dinic.add_edge(2, 3, 3)
    print(dinic.max_flow(0, 3))
