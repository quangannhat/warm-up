import { performance } from "node:perf_hooks";

const data = new Int32Array(100_000).fill(1);
function work() {
  let sum = 0;
  for (const x of data) sum += x;
  return sum;
}
let checksum = 0;
for (let i = 0; i < 100; i++) checksum += work();
const samples: number[] = [];
for (let i = 0; i < 500; i++) {
  const start = performance.now();
  checksum += work();
  samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);
const percentile = (p: number) => samples[Math.ceil(p * samples.length) - 1];
console.log({ p50: percentile(.5), p95: percentile(.95), p99: percentile(.99), checksum });
