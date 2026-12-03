import { describe, expect, it } from 'vitest';

import { guardSeedAdmin } from '../src/seed-admin-guard';

const BASE = 'https://cms.example';

function req(method: string, path: string, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE}${path}`, { method, headers });
}

describe('guardSeedAdmin', () => {
  // The live hole is POST, but every method is refused: core has shifted
  // what mounts ahead of what under us before, and the cost of a wrong
  // method carve-out is a known-password admin. See the guard's doc comment.
  it.each([
    ['GET', '/auth/seed-admin'],
    ['POST', '/auth/seed-admin'],
    ['PUT', '/auth/seed-admin'],
    ['DELETE', '/auth/seed-admin'],
    ['PATCH', '/auth/seed-admin'],
    ['HEAD', '/auth/seed-admin'],
    ['OPTIONS', '/auth/seed-admin'],
  ])('returns 404 for %s %s', (method, path) => {
    expect(guardSeedAdmin(req(method, path))?.status).toBe(404);
  });

  // 404 with no body: identical semantics to "no such route", which is the
  // point — a prober must learn nothing about whether the route ever existed.
  it('returns an empty body', async () => {
    const res = guardSeedAdmin(req('POST', '/auth/seed-admin'));
    if (!res) throw new Error('expected the guard to refuse this');
    expect(await res.text()).toBe('');
  });

  // The handler answers every credential today, and no credential may ever
  // make the CMS serve this path — including a real admin session.
  it.each([
    ['no credential', {}],
    ['an admin session cookie', { cookie: 'auth_token=abc; csrf_token=def' }],
    ['an x-api-key header', { 'x-api-key': 'sk_live_whatever' }],
    ['an sk_ bearer token', { authorization: 'Bearer sk_live_whatever' }],
  ])('refuses the route presented with %s', (_label, headers) => {
    expect(guardSeedAdmin(req('POST', '/auth/seed-admin', headers))?.status).toBe(404);
  });

  it('refuses everything under the path too', () => {
    expect(guardSeedAdmin(req('POST', '/auth/seed-admin/'))?.status).toBe(404);
    expect(guardSeedAdmin(req('GET', '/auth/seed-admin/reset'))?.status).toBe(404);
  });

  it('leaves the rest of the auth surface alone', () => {
    expect(guardSeedAdmin(req('POST', '/auth/login'))).toBeNull();
    expect(guardSeedAdmin(req('POST', '/auth/sign-in/email-password'))).toBeNull();
    expect(guardSeedAdmin(req('POST', '/auth/register'))).toBeNull();
    expect(guardSeedAdmin(req('GET', '/admin/content'))).toBeNull();
    expect(guardSeedAdmin(req('POST', '/api/blog_post'))).toBeNull();
    expect(guardSeedAdmin(req('POST', '/mcp', { 'x-api-key': 'sk_key' }))).toBeNull();
  });

  it('matches on whole path segments, not string prefixes', () => {
    expect(guardSeedAdmin(req('POST', '/auth/seed-admin-export'))).toBeNull();
    expect(guardSeedAdmin(req('POST', '/auth/seed-administry'))).toBeNull();
  });
});
