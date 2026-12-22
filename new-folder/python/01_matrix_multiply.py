def strassen(a, b):
    if len(a) == 1:
        return [[a[0][0] * b[0][0]]]
    n = len(a)
    h = n // 2
    a11 = [row[:h] for row in a[:h]]
    a12 = [row[h:] for row in a[:h]]
    a21 = [row[:h] for row in a[h:]]
    a22 = [row[h:] for row in a[h:]]
    b11 = [row[:h] for row in b[:h]]
    b12 = [row[h:] for row in b[:h]]
    b21 = [row[:h] for row in b[h:]]
    b22 = [row[h:] for row in b[h:]]

    def add(x, y):
        return [[x[i][j] + y[i][j] for j in range(len(x))] for i in range(len(x))]

    def sub(x, y):
        return [[x[i][j] - y[i][j] for j in range(len(x))] for i in range(len(x))]

    m1 = strassen(add(a11, a22), add(b11, b22))
    m2 = strassen(add(a21, a22), b11)
    m3 = strassen(a11, sub(b12, b22))
    m4 = strassen(a22, sub(b21, b11))
    m5 = strassen(add(a11, a12), b22)
    m6 = strassen(sub(a21, a11), add(b11, b12))
    m7 = strassen(sub(a12, a22), add(b21, b22))

    c11 = add(sub(add(m1, m4), m5), m7)
    c12 = add(m3, m5)
    c21 = add(m2, m4)
    c22 = add(sub(add(m1, m3), m2), m6)
    return [c11[i] + c12[i] for i in range(h)] + [c21[i] + c22[i] for i in range(h)]


if __name__ == "__main__":
    a = [[1, 2], [3, 4]]
    b = [[5, 6], [7, 8]]
    print(strassen(a, b))
