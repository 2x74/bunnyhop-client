// A local stand-in for bunnyhop.lol while a budget is measured: GET answers are fetched once, kept on disk and played
// back, so runs compare and the network costs nothing. Nothing else reaches the site: other methods get an empty 204
// and sockets are refused.
//
//   bun site.ts KEPT_DIR CERT KEY        (point the name at this machine first: /etc/hosts)
import { Resolver } from "node:dns/promises";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";

const host = "bunnyhop.lol";
const [kept = "site", cert = "cert.pem", key = "key.pem"] = Bun.argv.slice(2);
await mkdir(kept, { recursive: true });
// /etc/hosts sends the name here, so ask a resolver for the real address.
const [address] = await new Resolver().resolve4(host);

/** The kept answer: its headers first, as curl writes them, and the body beside it. */
async function answer(path: string): Promise<Response> {
  const name = join(resolve(kept), new Bun.CryptoHasher("sha256").update(path).digest("hex"));
  if (!(await Bun.file(`${name}.head`).exists())) {
    const url = `https://${host}${path}`;
    const curl = Bun.spawn(
      ["curl", "-sS", "--compressed", "--max-time", "60", "--resolve", `${host}:443:${address}`].concat([
        "-D",
        `${name}.new`,
        "-o",
        `${name}.body`,
        url,
      ]),
    );
    if (await curl.exited) return new Response(null, { status: 502 });
    await Bun.write(`${name}.head`, `${path}\n${await Bun.file(`${name}.new`).text()}`);
    await Bun.file(`${name}.new`).delete();
  }
  const [, status, ...lines] = (await Bun.file(`${name}.head`).text()).split(/\r?\n/);
  const headers = new Headers();
  for (const line of lines) {
    const [, field, value] = line.match(/^([\w-]+):\s*(.*)$/) ?? [];
    if (field && /^(content-type|cache-control|etag|access-control-.*|cross-origin-.*)$/i.test(field))
      headers.set(field, value);
  }
  return new Response(Bun.file(`${name}.body`), { status: Number(status.split(" ")[1]), headers });
}

const server = Bun.serve({
  port: 443,
  idleTimeout: 60,
  tls: { cert: Bun.file(cert), key: Bun.file(key) },
  async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get("upgrade")) return new Response(null, { status: 503 });
    if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 204 });
    return answer(url.pathname + url.search);
  },
});
console.log(`Playing ${host} (${address}) from ${resolve(kept)} on port ${server.port}`);
