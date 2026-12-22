def permutation_rank(perm):
    n = len(perm)
    factorials = [1] * (n + 1)
    for i in range(1, n + 1):
        factorials[i] = factorials[i - 1] * i
    rank = 0
    remaining = sorted(perm)
    for value in perm:
        index = remaining.index(value)
        rank += index * factorials[n - 1]
        remaining.pop(index)
        n -= 1
    return rank


def permutation_unrank(rank, items):
    n = len(items)
    factorials = [1] * (n + 1)
    for i in range(1, n + 1):
        factorials[i] = factorials[i - 1] * i
    available = sorted(items)
    result = []
    while available:
        n -= 1
        index, rank = divmod(rank, factorials[n])
        result.append(available.pop(index))
    return result


if __name__ == "__main__":
    perm = [1, 0, 2]
    rank = permutation_rank(perm)
    print(rank, permutation_unrank(rank, perm))
