import { performance } from "node:perf_hooks";
const rows = Array.from({ length: 20000 }, (_, id) => ({ id, value: id * 2 }));
const keys = Array.from({ length: 1000 }, (_, i) => i * 13);
function measure(label: string, fn: () => number) {
  const samples: number[] = [];
  let checksum = 0;
  for (let i = 0; i < 5; i++) checksum = fn();
  for (let i = 0; i < 30; i++) {
    const start = performance.now();
    checksum = fn();
    samples.push(performance.now() - start);
  }
  samples.sort((a,b) => a-b);
  console.log(label, { p50: samples[14], p95: samples[28], checksum });
}
measure("scan", () => keys.reduce((s, id) => s + (rows.find(r => r.id === id)?.value ?? 0), 0));
measure("index including build", () => {
  const map = new Map(rows.map(r => [r.id, r.value]));
  return keys.reduce((s, id) => s + (map.get(id) ?? 0), 0);
});
