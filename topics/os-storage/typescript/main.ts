import { openSync, writeSync, fsyncSync, closeSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
const dir = mkdtempSync(join(tmpdir(), "io-demo-"));
try {
  for (const batch of [1, 64]) {
    const fd = openSync(join(dir, "data"), "w");
    const buffer = Buffer.alloc(4096, 1);
    const start = performance.now();
    try {
      for (let i = 0; i < 256; i++) {
        let offset = 0;
        while (offset < buffer.length) offset += writeSync(fd, buffer, offset, buffer.length - offset);
        if ((i + 1) % batch === 0) fsyncSync(fd);
      }
      fsyncSync(fd);
      console.log({ batch, ms: performance.now() - start });
    } finally { closeSync(fd); }
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
