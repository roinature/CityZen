import test from 'node:test';
import assert from 'node:assert/strict';
import { serverReason } from '../src/agent/llm.ts';

test('a failed model answer reads as its reason, not its JSON or HTML', () => {
  assert.equal(serverReason('{"error":{"message":"model not found","type":"invalid_request"}}'), ': model not found');
  assert.equal(serverReason('{"error":"bad key"}'), ': bad key');
  assert.equal(serverReason('<!DOCTYPE html><html><head><title>502 Bad Gateway</title></head><body><h1>502</h1></body></html>'), ': 502 Bad Gateway');
  assert.equal(serverReason('<html><body><h1>Not found</h1><p>No such   route</p></body></html>'), ': Not found No such route');
  assert.equal(serverReason(''), '');
});
