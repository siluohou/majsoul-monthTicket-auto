const assert = require('node:assert/strict');
const test = require('node:test');

const { buildAuthorization, PLATFORMS, renewToken } = require('../src/yostar-session');

const base = { serverKey: 'jp', uid: '123', token: 'old', deviceId: 'device' };
const reply = body => async () => ({ json: async () => body });

test('quick-login signature matches the official formula', () => {
  const auth = JSON.parse(
    buildAuthorization({ platform: PLATFORMS.jp, ...base, now: 1700000000000 }, {})
  );
  assert.equal(auth.Sign, '41107B2A3B8D39DEBEAAB40C023A9B20');
});

test('renewed token keeps the configured token when nothing changed', async () => {
  const fetchImpl = reply({ Code: 200, Data: { UserInfo: { ID: '123', Token: 'old' } } });
  assert.deepEqual(await renewToken({ ...base, fetchImpl }), {
    status: 'renewed',
    replacementToken: null
  });
});

test('a different token is offered only for the same account', async () => {
  const same = reply({ Code: 200, Data: { UserInfo: { ID: '123', Token: 'new' } } });
  const other = reply({ Code: 200, Data: { UserInfo: { ID: '999', Token: 'new' } } });
  assert.equal((await renewToken({ ...base, fetchImpl: same })).replacementToken, 'new');
  assert.equal((await renewToken({ ...base, fetchImpl: other })).replacementToken, null);
});

test('expired, refused and unreachable never throw', async () => {
  let calls = 0;
  const down = async () => {
    calls += 1;
    throw new Error('down');
  };
  assert.equal((await renewToken({ ...base, fetchImpl: reply({ Code: 100403 }) })).status, 'expired');
  assert.equal((await renewToken({ ...base, fetchImpl: reply({ Code: 100310 }) })).status, 'refused');
  assert.equal((await renewToken({ ...base, fetchImpl: down })).status, 'unreachable');
  assert.equal(calls, PLATFORMS.jp.hosts.length);
});

test('does nothing without a device id or on other servers', async () => {
  const fetchImpl = async () => assert.fail('must not be called');
  assert.equal((await renewToken({ ...base, deviceId: '', fetchImpl })).status, 'no_device_id');
  assert.equal((await renewToken({ ...base, serverKey: 'en', fetchImpl })).status, 'unsupported');
});
