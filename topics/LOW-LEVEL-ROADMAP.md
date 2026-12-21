# Low-level systems experiments

Goal: understand execution costs while keeping TS/JS as the primary stack. One small starter per milestone; not complete implementations or performance claims.

[Living roadmap](https://chatgpt.com/space/page_a93c7cda28ec81918ac0387664f1b75a)

| Milestone | Starter | Run |
| --- | --- | --- |
| Measurement | [TypeScript](measurement/typescript/main.ts) | `npx tsx topics/measurement/typescript/main.ts` |
| Memory | [C](memory-management/c/main.c) | `clang -O2 topics/memory-management/c/main.c -o memory.exe` (Windows) |
| Caches/layout | [C](caches-data-layout/c/main.c) | `clang -O2 topics/caches-data-layout/c/main.c -o caches.exe` |
| OS/storage | [TypeScript](os-storage/typescript/main.ts) | `npx tsx topics/os-storage/typescript/main.ts` |
| Concurrency | [C](low-level-concurrency/c/main.c) | `clang -O2 topics/low-level-concurrency/c/main.c -o concurrency.exe` (Windows) |
| Networking | [TypeScript](networking/typescript/main.ts) | `npx tsx topics/networking/typescript/main.ts` |
| Runtimes | [TypeScript](language-runtimes/typescript/main.ts) | `npx tsx topics/language-runtimes/typescript/main.ts` |
| Applied performance | [TypeScript](applied-performance/typescript/main.ts) | `npx tsx topics/applied-performance/typescript/main.ts` |

Run C executables after compiling. On Linux choose executable names without `.exe`; Windows-specific examples need Win32. TypeScript examples require a recent Node.js and tsx; use the repository's module configuration or rename the networking file to `.mts` if top-level await is unsupported.

## Follow-up experiments

- Measurement: compare warm/cold runs, alternate variants and increase sample counts; p99 from a small sample is noisy.
- Memory: add alignment, VirtualQuery and QueryWorkingSetEx; compare RSS and heapUsed in Node.
- Caches: alternate order, repeat trials, add dependent pointer chasing and a typed-array equivalent; inspect compiler output.
- Storage: compare buffer sizes and durability boundaries; fsync batching changes durability timing.
- Concurrency: compare per-thread counters and shared atomic increments, then explore false sharing.
- Networking: add a slow reader and observe backpressure; build blocking and IOCP C servers separately.
- Runtimes: run variants in isolated processes, trace GC, inspect JIT behavior and compare allocation sizes.
- Applied: replace the synthetic lookup workload with a real workload, capture a CPU profile, measure latency distribution and verify correctness.

No benchmark results are claimed. Run on your machine, record environment and repeat measurements before interpreting them.
