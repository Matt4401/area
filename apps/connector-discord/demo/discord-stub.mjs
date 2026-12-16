// Discord on demand for the retry demo (#284). Not part of the default stack: it runs only with
// the `demo` Compose profile (see ../README.md#retry-demo).
//
// :8080 stands in front of the Discord API. In `ok` mode it forwards each call to the real API
// (DISCORD_STUB_UPSTREAM), so the demo workflow really posts; in `fail` mode it answers 503, so
// the engine retries, then dead-letters. The connector's code is unchanged: only its
// DISCORD_API_URL points here.
//
// :8081 switches the mode, reached with `docker compose exec` only (never published):
//   POST /fail, POST /ok, GET /  ->  { "mode": "ok" | "fail", "failed": <503s sent> }
import { createServer } from 'node:http';

const upstream = (process.env.DISCORD_STUB_UPSTREAM ?? 'https://discord.com/api/v10').replace(
  /\/$/,
  '',
);
let mode = 'ok';
let failed = 0;

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

const readBody = async (req) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return chunks.length ? Buffer.concat(chunks) : undefined;
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://stub');
  if (!url.pathname.startsWith('/api/v10/')) return json(res, 404, { code: 0 });
  if (mode === 'fail') {
    failed++;
    console.log(`503 ${req.method} ${url.pathname}`);
    return json(res, 503, { message: 'Discord is down (AREA retry demo)', code: 0 });
  }
  try {
    const body = req.method === 'GET' ? undefined : await readBody(req);
    const answer = await fetch(upstream + url.pathname.slice('/api/v10'.length) + url.search, {
      method: req.method,
      headers: {
        authorization: req.headers.authorization ?? '',
        'user-agent': req.headers['user-agent'] ?? 'DiscordBot (area-discord-stub, 0.1.0)',
        ...(req.headers['content-type'] ? { 'content-type': req.headers['content-type'] } : {}),
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    console.log(`${answer.status} ${req.method} ${url.pathname}`);
    const headers = { 'content-type': answer.headers.get('content-type') ?? 'application/json' };
    const retryAfter = answer.headers.get('retry-after');
    if (retryAfter) headers['retry-after'] = retryAfter;
    res.writeHead(answer.status, headers);
    res.end(Buffer.from(await answer.arrayBuffer()));
  } catch {
    json(res, 502, { message: 'the stub could not reach Discord', code: 0 });
  }
}).listen(8080);

createServer((req, res) => {
  if (req.method === 'POST' && (req.url === '/fail' || req.url === '/ok')) {
    mode = req.url.slice(1);
    if (mode === 'ok') failed = 0;
    console.log(`mode: ${mode}`);
  } else if (req.method !== 'GET') {
    return json(res, 405, {});
  }
  json(res, 200, { mode, failed });
}).listen(8081);

console.log(`discord-stub: API on :8080 -> ${upstream}, control on :8081, mode ${mode}`);
