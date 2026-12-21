// SPDX-License-Identifier: AGPL-3.0-only

import test from 'node:test'
import assert from 'node:assert/strict'
import { parts } from '../docs/app/web-links.js'
function links(input) {
  const out = parts(input)
  assert.equal(out.map((part) => part.text ?? part).join(''), input)
  return out.filter((part) => part.href).map((part) => part.href)
}

test('plain text keeps its punctuation and only explicit web addresses become links', () => {
  assert.deepEqual(
    links(
      'News (https://example.org/wiki/Foo_(bar)).\n<http://localhost:3020/>\n“HTTPS://EXAMPLE.ORG?v=1&t=2#hi”',
    ),
    [
      'https://example.org/wiki/Foo_(bar)',
      'http://localhost:3020/',
      'https://example.org/?v=1&t=2#hi',
    ],
  )
  assert.deepEqual(links('请看（https://例子.测试/你好）。'), [
    new URL('https://例子.测试/你好').href,
  ])
  assert.deepEqual(links('https://[::1]:3020/ and http://[::1]'), [
    'https://[::1]:3020/',
    'http://[::1]/',
  ])
  for (const value of [
    'data:text/html,hello file:///home/about',
    'javascript:alert(1)',
    'https://',
    'https:///not-a-name',
    'https://a@b.org',
    'http://@example.org',
    'https://one.example\\@two.example/',
    'https://%65xample.org',
    'https://test.example/\u202ehello',
    'wordhttps://example.org',
    'https://example.org/' + 'w'.repeat(4100),
  ])
    assert.deepEqual(links(value), [])
})
test('a link-heavy letter stays whole with a finite number of link controls', () => {
  assert.ok(links('https://example.org/ '.repeat(2000)).length <= 81)
})
