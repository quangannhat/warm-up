import { createServer, createConnection } from "node:net";
import { once } from "node:events";

const server = createServer(socket => {
  // pipe propagates backpressure rather than accumulating unbounded writes.
  socket.on("error", () => socket.destroy());
  socket.pipe(socket);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
if (!address || typeof address === "string") throw Error("no TCP address");
const client = createConnection(address.port, "127.0.0.1");
try {
  await once(client, "connect");
  client.end("hello");
  for await (const chunk of client) console.log(chunk.toString());
} finally {
  client.destroy();
  server.close();
}
