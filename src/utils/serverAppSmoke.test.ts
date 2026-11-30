import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';
import { createApiApp, createVercelHandler } from '../../serverApp';

test('createApiApp serves /api/health with Groq prioritized when GROQ_API_KEY is present', async () => {
  const prevGroq = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'gsk_test_vercel_smoke_key_123456';

  const app = createApiApp();
  const server = http.createServer(app);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const port = (server.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      ok?: boolean;
      groqConfigured?: boolean;
      aiConfigured?: boolean;
      pennyConfigured?: boolean;
      pennyModel?: string;
      groqKeySource?: string | null;
    };
    assert.equal(data.ok, true);
    assert.equal(data.groqConfigured, true);
    assert.equal(data.aiConfigured, true);
    assert.equal(data.pennyConfigured, true);
    assert.equal(data.pennyModel, 'llama-3.3-70b-versatile');
    assert.equal(data.groqKeySource, 'GROQ_API_KEY');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevGroq === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = prevGroq;
    }
  }
});

test('createVercelHandler handles stripped URLs and Vercel pre-parsed req.body without hanging', async () => {
  const healthHandler = createVercelHandler('/api/health');

  // Test 1: GET /api/health via createVercelHandler on real HTTP server with stripped req.url
  const healthServer = http.createServer((req, res) => {
    req.url = '/?foo=bar';
    void healthHandler(req, res);
  });
  await new Promise<void>((resolve) => healthServer.listen(0, '127.0.0.1', resolve));

  try {
    const port = (healthServer.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as { ok?: boolean };
    assert.equal(data.ok, true);
  } finally {
    await new Promise<void>((resolve) => healthServer.close(() => resolve()));
  }

  // Test 2: POST /api/penny-chat where Vercel already populated req.body before Express runs
  const chatHandler = createVercelHandler('/api/penny-chat');
  const chatServer = http.createServer((req, res) => {
    // Simulate Vercel's runtime attaching pre-parsed req.body while draining/leaving stream open
    (req as http.IncomingMessage & { body?: unknown }).body = {
      question: '   ',
      context: {},
    };
    void chatHandler(req, res);
  });
  await new Promise<void>((resolve) => chatServer.listen(0, '127.0.0.1', resolve));

  try {
    const port = (chatServer.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/penny-chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'ignored-because-pre-parsed', context: {} }),
    });
    // Expect clean 400 validation JSON (meaning Express read pre-parsed req.body instead of hanging)
    assert.equal(res.status, 400);
    const data = (await res.json()) as { error?: string };
    assert.match(data.error ?? '', /enter a message/i);
  } finally {
    await new Promise<void>((resolve) => chatServer.close(() => resolve()));
  }

  // Test 3: Verify empty PassThrough socket reference doesn't fail import
  assert.ok(PassThrough);
});
