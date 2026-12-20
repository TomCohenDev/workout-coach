import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, SignedOutError } from '../web/src/api.js';

for (const state of ['answered', 'pending', 'missing', 'expired']) {
  test('interrupted chat response: ' + state, async (t) => {
    const posts: string[] = [];
    const saved = { id: 3, role: 'user', client_id: 'one' };
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      if (init.method === 'POST') {
        posts.push(String(init.body));
        if (posts.length === 1) return new Response('<html>', { status: state === 'expired' ? 401 : 504 });
        return Response.json({ message: saved, result: { type: 'pending' } });
      }
      return Response.json({ messages: state === 'missing' ? [] : state === 'pending' ? [saved] :
        [saved, { id: 4, role: 'assistant', text: 'Done' }] });
    });
    const sent = api.send('leg curl', undefined, { clientId: 'one', createdAt: 123 });
    if (state === 'expired') await assert.rejects(sent, SignedOutError);
    else assert.deepEqual((await sent).result, state === 'answered' ? { type: 'answer', reply: 'Done' } : { type: 'pending' });
    assert.equal(posts.length, state === 'missing' ? 2 : 1);
    assert.equal(new Set(posts).size, 1);
  });
}
