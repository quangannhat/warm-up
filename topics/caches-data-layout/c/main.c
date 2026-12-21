#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <time.h>
#define N (1u << 22)
typedef struct { uint32_t x, y, z, w; } Point;
int main(void) {
    Point *a = malloc(N * sizeof(*a));
    uint32_t *x = malloc(N * sizeof(*x));
    if (!a || !x) { free(a); free(x); return 1; }
    for (size_t i = 0; i < N; i++) {
        a[i] = (Point){(uint32_t)i, 2, 3, 4};
        x[i] = (uint32_t)i;
    }
    uint64_t s1 = 0, s2 = 0;
    clock_t t = clock();
    for (size_t i = 0; i < N; i++) s1 += a[i].x;
    double aos = (double)(clock()-t)/CLOCKS_PER_SEC;
    t = clock();
    for (size_t i = 0; i < N; i++) s2 += x[i];
    double soa = (double)(clock()-t)/CLOCKS_PER_SEC;
    printf("AoS %.6fs SoA %.6fs sums %llu %llu\n", aos, soa, (unsigned long long)s1, (unsigned long long)s2);
    free(a); free(x);
}
