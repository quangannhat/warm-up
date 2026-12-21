#include <windows.h>
#include <stdio.h>
static volatile LONG counter = 0;
static DWORD WINAPI increment(LPVOID arg) {
    (void)arg;
    for (int i = 0; i < 1000000; i++) InterlockedIncrement(&counter);
    return 0;
}
int main(void) {
    HANDLE threads[2];
    threads[0] = CreateThread(NULL, 0, increment, NULL, 0, NULL);
    threads[1] = CreateThread(NULL, 0, increment, NULL, 0, NULL);
    if (!threads[0] || !threads[1]) {
        for (int i = 0; i < 2; i++) if (threads[i]) { WaitForSingleObject(threads[i], INFINITE); CloseHandle(threads[i]); }
        return 1;
    }
    DWORD result = WaitForMultipleObjects(2, threads, TRUE, INFINITE);
    CloseHandle(threads[0]); CloseHandle(threads[1]);
    if (result == WAIT_FAILED) return 1;
    printf("counter=%ld expected=2000000\n", (long)counter);
}
