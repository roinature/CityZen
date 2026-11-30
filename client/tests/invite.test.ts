import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PUBLIC_WEB_URL, buildInviteLink, inviteBaseUrl, parseInvite } from '../src/network/p2p/invite.ts';

const location = (href: string) => new URL(href);

test('web builds share their own address', () => {
  assert.equal(inviteBaseUrl(location('https://example.test/CityZen/?world=abcd1234'), false), 'https://example.test/CityZen/');
  assert.equal(inviteBaseUrl(location('http://localhost:5173/'), false), 'http://localhost:5173/');
});

test('desktop windows share the public web build', () => {
  for (const href of ['wails://wails.localhost/', 'wails://localhost/', 'http://wails.localhost/']) {
    assert.equal(inviteBaseUrl(location(href), false), DEFAULT_PUBLIC_WEB_URL, href);
  }
  assert.equal(inviteBaseUrl(location('http://localhost:9245/'), true), DEFAULT_PUBLIC_WEB_URL);
  assert.equal(inviteBaseUrl(location('wails://localhost/'), true, 'https://play.example.test/'), 'https://play.example.test/');
});

test('invite links round-trip', () => {
  const invite = { worldId: 'abcd1234', cityId: 'city-1' };
  const link = buildInviteLink(DEFAULT_PUBLIC_WEB_URL, invite);
  assert.equal(link, 'https://roinature.github.io/CityZen/?world=abcd1234&cityId=city-1');
  assert.deepEqual(parseInvite(link), invite);
  assert.deepEqual(parseInvite(buildInviteLink(DEFAULT_PUBLIC_WEB_URL, { worldId: 'abcd1234' })), { worldId: 'abcd1234' });
});

test('parseInvite accepts IDs, pasted links and cityzen links', () => {
  const expected = { worldId: 'abcd1234' };
  for (const input of [
    'abcd1234',
    '  abcd1234\n',
    'roinature.github.io/CityZen/?world=abcd1234',
    'http://localhost:5173/?room=abcd1234',
    'cityzen://?world=abcd1234',
    'cityzen://join?world=abcd1234',
  ]) {
    assert.deepEqual(parseInvite(input), expected, input);
  }
});

test('parseInvite rejects anything else', () => {
  for (const input of [
    '',
    'abc',
    'two words',
    'a'.repeat(65),
    'https://example.test/',
    'https://example.test/?world=no',
    'cityzen://?world=%3Cscript%3E',
    'javascript:alert(1)//?world=abcd1234',
    'file:///tmp/?world=abcd1234',
  ]) {
    assert.equal(parseInvite(input), null, input);
  }
});

test('parseInvite drops a malformed city ID but keeps the world', () => {
  assert.deepEqual(parseInvite('cityzen://?world=abcd1234&cityId=%2F..'), { worldId: 'abcd1234' });
});
