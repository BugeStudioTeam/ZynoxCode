import heapq


def shortest_path_grid(grid, start, end):
    rows, cols = len(grid), len(grid[0])
    inf = float("inf")
    dist = [[inf] * cols for _ in range(rows)]
    dist[start[0]][start[1]] = 0
    heap = [(0, start[0], start[1])]
    while heap:
        cost, r, c = heapq.heappop(heap)
        if (r, c) == end:
            return cost
        if cost > dist[r][c]:
            continue
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nr, nc = r + dr, c + dc
            if 0 <= nr < rows and 0 <= nc < cols and grid[nr][nc] != "#":
                new_cost = cost + int(grid[nr][nc])
                if new_cost < dist[nr][nc]:
                    dist[nr][nc] = new_cost
                    heapq.heappush(heap, (new_cost, nr, nc))
    return -1


if __name__ == "__main__":
    grid = [
        ["1", "2", "#", "1"],
        ["1", "1", "1", "1"],
        ["1", "#", "1", "1"],
    ]
    print(shortest_path_grid(grid, (0, 0), (2, 3)))
