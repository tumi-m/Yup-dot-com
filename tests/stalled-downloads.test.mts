// A site that takes the connection and then says nothing used to hold a
// download until the platform killed it five minutes later, with the
// download still counted. And a Slides deck Google broke off part way was
// never given back. Real local servers, short waits.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { handleSlidesExport, SLIDES_WAIT } from "../lib/google-slides.ts";
import { answerWithin, passThrough, StalledError } from "../lib/stall.ts";
import { expandTikTokShortUrl, resolveTikTok } from "../lib/social/tiktok.ts";
import { DirectResolveError } from "../lib/social/types.ts";

let failed = 0;
function check(name: string, ok: boolean, detail: unknown = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail !== "" ? ` (${JSON.stringify(detail)})` : ""}`);
  if (!ok) failed++;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

let closed = 0;
const server = http.createServer((req, res) => {
  res.on("close", () => { closed++; });
  const chunk = Buffer.alloc(1000, 65);
  const head = { "content-type": PPTX, "content-length": "5000" };
  if (req.url === "/silent") return;
  if (req.url === "/stops") return void res.writeHead(200, head).write(chunk);
  if (req.url === "/breaks") return void (res.writeHead(200, head).write(chunk), setTimeout(() => res.destroy(), 20));
  res.writeHead(200, head);
  // A slow file that keeps coming, for longer in all than any one wait.
  let n = 0;
  const t = setInterval(() => (++n === 5 ? (clearInterval(t), res.end(chunk)) : res.write(chunk)), req.url === "/slow" ? 60 : 1);
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const at = (path: string) => `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`;
const read = async (body: ReadableStream<Uint8Array>) => {
  try {
    return (await new Response(body).arrayBuffer()).byteLength;
  } catch (e) {
    return (e as Error).name;
  }
};

// ---------- the guards ----------
{
  const from = performance.now();
  const err = await answerWithin(80, undefined, (signal) => fetch(at("/silent"), { signal })).catch((e) => e);
  check("no answer: ended after the wait", err instanceof StalledError && performance.now() - from < 1000, String(err));
  await wait(30);
  check("and the connection is closed", closed >= 1, closed);
  const visitor = new AbortController();
  setTimeout(() => visitor.abort(), 20);
  const left = await answerWithin(5000, visitor.signal, (signal) => fetch(at("/silent"), { signal })).catch((e) => e);
  check("a visitor who leaves isn't a stall", !(left instanceof StalledError) && left.name === "AbortError", String(left));

  let broke = 0;
  const run = async (path: string, idleMs: number, visitorSignal = new AbortController().signal) => {
    const res = await answerWithin(1000, visitorSignal, (signal) => fetch(at(path), { signal }));
    return read(passThrough(res.body!, { idleMs, visitor: visitorSignal, onBreak: async () => broke++ }));
  };
  check("a whole file passes through", (await run("/ok", 500)) === 5000 && broke === 0);
  check("a slow one too, longer in all than the wait", (await run("/slow", 150)) === 5000 && broke === 0);
  check("one that goes quiet is ended, and counted as broken", (await run("/stops", 80)) !== 5000 && broke === 1, broke);
  check("as is one cut off", (await run("/breaks", 500)) !== 5000 && broke === 2, broke);

  // The visitor reads slowly: the site isn't the one being quiet.
  const res = await fetch(at("/ok"));
  const reader = passThrough(res.body!, { idleMs: 60, visitor: new AbortController().signal, onBreak: async () => broke++ }).getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.byteLength;
    await wait(100);
  }
  check("a visitor on a slow line is never cut off", got === 5000 && broke === 2, { got, broke });
}

// ---------- Google Slides ----------
{
  const run = async (path: string, visitor?: AbortController) => {
    let spent = 0, back = 0;
    const url = `http://x/api/slides/export?format=pptx&url=${encodeURIComponent("https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd/edit")}`;
    const res = await handleSlidesExport(new Request(url, { signal: visitor?.signal }), {
      fetcher: (_u, init) => fetch(at(path), init),
      resolveTier: async () => ({ user: null, tier: "guest" }), usageSubject: () => "ip:a", claimFetch: () => true,
      consumeDaily: (_s, bucket) => (bucket === "slides" ? spent++ : 0, 5), refundDaily: () => { back++; },
    });
    const size = res.ok ? await read(res.body!) : (await res.json()).error;
    return { status: res.status, size, spent, back };
  };
  const warn = console.warn;
  console.warn = () => {};
  Object.assign(SLIDES_WAIT, { answerMs: 120, idleMs: 120 });
  const ok = await run("/ok");
  check("a deck that arrives is counted once", ok.size === 5000 && ok.spent === 1 && ok.back === 0, ok);
  const cut = await run("/breaks");
  check("one Google breaks off is given back", cut.size !== 5000 && cut.back === 1, cut);
  const stop = await run("/stops");
  check("as is one that goes quiet part way", stop.size !== 5000 && stop.back === 1, stop);
  const silent = await run("/silent");
  check("and one Google never starts sending", silent.status === 502 && silent.back === 1, silent);
  const visitor = new AbortController();
  setTimeout(() => visitor.abort(), 40);
  const gone = await run("/stops", visitor);
  check("not when the visitor cancelled", gone.back === 0, gone);
  console.warn = warn;
}

// ---------- TikTok ----------
{
  // Each request answers just inside its own limit; together they passed the route's 30 s.
  const real = Date.now;
  let now = real();
  Date.now = () => now;
  let calls = 0;
  const slow = async (url: string) => {
    calls++;
    now += 7_500;
    return new Response(null, { status: 302, headers: { location: url.includes("/t/") ? "https://www.tiktok.com/t/abcdefg/" : "https://www.tiktok.com/@a/video/1" } });
  };
  const kind = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof DirectResolveError ? e.kind : String(e)));
  const short = await kind(expandTikTokShortUrl("https://www.tiktok.com/t/abcdefg/", slow as typeof fetch));
  check("TikTok: a slow short link stops within the lookup's 20 s", short === "unreachable" && calls === 3, { short, calls });
  calls = 0;
  const post = await kind(resolveTikTok({ id: "7301234567890123456", user: "a", short: "https://www.tiktok.com/t/abcdefg/" }, slow as typeof fetch));
  check("TikTok: the page shares the short link's time", post === "unreachable" && calls === 3, { post, calls });
  Date.now = real;
}

server.closeAllConnections();
server.close();
if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll stalled download checks passed.");
