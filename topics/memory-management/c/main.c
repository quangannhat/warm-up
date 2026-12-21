#include <windows.h>
#include <stdio.h>
#include <stddef.h>

int main(void) {
    SYSTEM_INFO info;
    GetSystemInfo(&info);
    size_t page = info.dwPageSize;
    size_t capacity = 16 * page, committed = 0, used = 0;
    unsigned char *base = VirtualAlloc(NULL, capacity, MEM_RESERVE, PAGE_READWRITE);
    if (!base) return 1;
    // Bump allocation of byte buffers, with lazy page commitment.
    for (int i = 0; i < 8; i++) {
        size_t bytes = 1000;
        if (bytes > capacity - used) break;
        size_t end = used + bytes;
        size_t need = ((end + page - 1) / page) * page;
        if (need > committed) {
            if (!VirtualAlloc(base + committed, need - committed, MEM_COMMIT, PAGE_READWRITE)) {
                VirtualFree(base, 0, MEM_RELEASE);
                return 1;
            }
            committed = need;
        }
        unsigned char *p = base + used;
        used = end;
        p[0] = 42;
        printf("allocation=%p used=%zu committed=%zu\n", (void *)p, used, committed);
    }
    VirtualFree(base, 0, MEM_RELEASE);
    return 0;
}
