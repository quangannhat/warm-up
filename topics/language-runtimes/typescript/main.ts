import { performance } from "node:perf_hooks";
const N = 500_000;
function measure(label: string, fn: () => number) {
  const start = performance.now();
  const checksum = fn();
  console.log(label, { ms: performance.now() - start, checksum, memory: process.memoryUsage() });
}
measure("objects", () => {
  const a = Array.from({ length: N }, (_, x) => ({ x }));
  return a.reduce((s, p) => s + p.x, 0);
});
measure("typed array", () => {
  const a = new Uint32Array(N);
  let sum = 0;
  for (let i = 0; i < N; i++) { a[i] = i; sum += a[i]; }
  return sum;
});
// Run each variant separately for a fair comparison; use --trace-gc for GC observations.
