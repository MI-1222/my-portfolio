/**
 * セッションの Cookie と、設定の読み取りのテスト。
 *
 * 期待値は、「Cookie にはセッション ID だけを入れる」「https では `__Host-` 付きの Secure の Cookie」
 * 「停止スイッチは、文字列の `true` のときだけ有効」という役割から手で書く。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClearCookie,
  buildSessionCookie,
  isLiveEnabled,
  normalizeCloudRunUrl,
  parseSessionId,
  sessionCookieName,
} from './session';

const SID = 'a'.repeat(64);

describe('sessionCookieName', () => {
  test('https は __Host- 付き、http (手元の開発) は付けない。', () => {
    assert.equal(sessionCookieName(true), '__Host-sokuto_session');
    assert.equal(sessionCookieName(false), 'sokuto_session');
  });
});

describe('buildSessionCookie / buildClearCookie', () => {
  test('https: HttpOnly、Secure、SameSite=Strict、Path=/、Domain なし。', () => {
    const cookie = buildSessionCookie(SID, true, 900);
    assert.equal(
      cookie,
      `__Host-sokuto_session=${SID}; Max-Age=900; Path=/; HttpOnly; Secure; SameSite=Strict`,
    );
    assert.ok(!cookie.includes('Domain'));
  });
  test('http: Secure を付けない (手元の開発サーバーが、Secure の Cookie を受け付けないブラウザがあるため)。', () => {
    assert.equal(
      buildSessionCookie(SID, false, 900),
      `sokuto_session=${SID}; Max-Age=900; Path=/; HttpOnly; SameSite=Strict`,
    );
  });
  test('消す Cookie は、値を空にして Max-Age を 0 にする。', () => {
    assert.equal(
      buildClearCookie(true),
      '__Host-sokuto_session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict',
    );
  });
  test('Max-Age は切り上げた整数にする。', () => {
    assert.ok(buildSessionCookie(SID, true, 899.2).includes('Max-Age=900;'));
  });
});

describe('parseSessionId', () => {
  const make = (cookie?: string) =>
    new Request('https://mi-1222.com/api/sokuto/status', {
      headers: cookie === undefined ? {} : { Cookie: cookie },
    });
  const cases: {
    name: string;
    cookie?: string;
    secure: boolean;
    expected: string | undefined;
  }[] = [
    { name: 'Cookie が無い', secure: true, expected: undefined },
    {
      name: '正しい Cookie',
      cookie: `__Host-sokuto_session=${SID}`,
      secure: true,
      expected: SID,
    },
    {
      name: '他の Cookie と並ぶ',
      cookie: `a=b; __Host-sokuto_session=${SID}; c=d`,
      secure: true,
      expected: SID,
    },
    {
      name: 'http では接頭辞なしの名前を読む',
      cookie: `sokuto_session=${SID}`,
      secure: false,
      expected: SID,
    },
    {
      name: 'https で接頭辞なしの名前は読まない',
      cookie: `sokuto_session=${SID}`,
      secure: true,
      expected: undefined,
    },
    {
      name: 'http で接頭辞付きの名前は読まない',
      cookie: `__Host-sokuto_session=${SID}`,
      secure: false,
      expected: undefined,
    },
    {
      name: '短い値',
      cookie: '__Host-sokuto_session=abc',
      secure: true,
      expected: undefined,
    },
    {
      name: '長い値',
      cookie: `__Host-sokuto_session=${SID}0`,
      secure: true,
      expected: undefined,
    },
    {
      name: '16 進数でない値',
      cookie: `__Host-sokuto_session=${'g'.repeat(64)}`,
      secure: true,
      expected: undefined,
    },
    {
      name: '大文字の 16 進数は別の値として拒否する',
      cookie: `__Host-sokuto_session=${'A'.repeat(64)}`,
      secure: true,
      expected: undefined,
    },
    {
      name: '空の値',
      cookie: '__Host-sokuto_session=',
      secure: true,
      expected: undefined,
    },
    {
      name: '名前が前方一致するだけ',
      cookie: `x__Host-sokuto_session=${SID}`,
      secure: true,
      expected: undefined,
    },
  ];
  for (const { name, cookie, secure, expected } of cases) {
    test(`${name}。`, () => {
      assert.equal(parseSessionId(make(cookie), secure), expected);
    });
  }
});

describe('isLiveEnabled', () => {
  const cases: [string | undefined, boolean][] = [
    ['true', true],
    ['TRUE', false],
    [' true ', false],
    ['1', false],
    ['false', false],
    ['0', false],
    ['', false],
    [undefined, false],
    ['yes', false],
    ['on', false],
  ];
  for (const [value, expected] of cases) {
    test(`${JSON.stringify(value)} は ${expected}。`, () => {
      assert.equal(isLiveEnabled(value), expected);
    });
  }
});

describe('normalizeCloudRunUrl', () => {
  const cases: [string | undefined, string | undefined][] = [
    ['https://sokuto-abc.a.run.app', 'https://sokuto-abc.a.run.app'],
    ['https://sokuto-abc.a.run.app/', 'https://sokuto-abc.a.run.app'],
    [' https://sokuto-abc.a.run.app ', 'https://sokuto-abc.a.run.app'],
    ['http://localhost:9000', 'http://localhost:9000'],
    ['http://127.0.0.1:9000/', 'http://127.0.0.1:9000'],
    ['http://sokuto-abc.a.run.app', undefined],
    ['https://sokuto-abc.a.run.app/path', undefined],
    ['https://sokuto-abc.a.run.app?x=1', undefined],
    ['https://sokuto-abc.a.run.app#frag', undefined],
    ['https://user:pass@sokuto-abc.a.run.app', undefined],
    ['http://localhost.evil.example', undefined],
    ['http://127.0.0.1.evil.example', undefined],
    ['ftp://example.com', undefined],
    ['not a url', undefined],
    ['', undefined],
    [undefined, undefined],
  ];
  for (const [value, expected] of cases) {
    test(`${JSON.stringify(value)} は ${JSON.stringify(expected)}。`, () => {
      assert.equal(normalizeCloudRunUrl(value), expected);
    });
  }
});
