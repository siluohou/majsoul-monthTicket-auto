const { createHash } = require('node:crypto');

// 공식 WebSDK(StreamingAssets/WebGL/YoStarSDK/index.js.txt)가 게임을 켤 때마다
// 보내는 quick-login 요청과 같은 꼴입니다. 이 요청이 로그인 토큰의 수명을 늘려 줍니다.
const SDK_VERSION = '4.16.0';
const SIGNING_SALT = '347467131a466f6865d7f2662e38841fbe2adb23';
const REQUEST_TIMEOUT_MS = 10000;

const CODE_OK = 200;
const CODE_NOT_LOGIN = 100401;
const CODE_LOGIN_EXPIRED = 100403;

const PLATFORMS = {
  jp: {
    hosts: ['https://jp-sdk-api.yostarplat.com', 'https://jp-sdk-api-bk.yostarplat.com'],
    region: 'JP',
    pid: 'JP-MJ',
    lang: 'jp'
  }
};

function sign(head, body) {
  return createHash('md5')
    .update(`${JSON.stringify(head)}${JSON.stringify(body)}${SIGNING_SALT}`)
    .digest('hex')
    .toUpperCase();
}

function buildAuthorization({ platform, uid, token, deviceId, now = Date.now() }, body) {
  const head = {
    Region: platform.region,
    PID: platform.pid,
    Channel: 'web',
    Platform: 'pc',
    Version: SDK_VERSION,
    Lang: platform.lang,
    DeviceID: deviceId,
    UID: String(uid),
    Token: token,
    Time: Math.floor(now / 1000)
  };
  return JSON.stringify({ Head: head, Sign: sign(head, body) });
}

// 토큰 수명을 늘립니다. 실패해도 던지지 않고 까닭만 돌려줍니다.
// 네트워크가 잠깐 나빴다고 멀쩡한 토큰으로 하는 출석까지 막으면 안 되기 때문입니다.
async function renewToken({ serverKey, uid, token, deviceId, fetchImpl = fetch }) {
  const platform = PLATFORMS[serverKey];
  if (!platform) {
    return { status: 'unsupported' };
  }
  if (!deviceId) {
    return { status: 'no_device_id' };
  }

  const body = {};
  let reason = 'unknown';

  for (const host of platform.hosts) {
    try {
      const response = await fetchImpl(`${host}/user/quick-login`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: buildAuthorization({ platform, uid, token, deviceId }, body)
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
      const result = await response.json();
      const code = Number(result?.Code ?? 0);

      if (code === CODE_OK) {
        const info = result?.Data?.UserInfo;
        const sameAccount = String(info?.ID ?? '') === String(uid);
        return {
          status: 'renewed',
          replacementToken: sameAccount && info?.Token && info.Token !== token ? info.Token : null
        };
      }
      if (code === CODE_LOGIN_EXPIRED || code === CODE_NOT_LOGIN) {
        return { status: 'expired', reason: `code ${code}` };
      }
      // 그 밖의 거절(사람 확인 요구 포함)은 다시 두드리지 않습니다.
      return { status: 'refused', reason: `code ${code}` };
    } catch (error) {
      reason = error?.message || String(error);
    }
  }

  return { status: 'unreachable', reason };
}

module.exports = { PLATFORMS, SIGNING_SALT, buildAuthorization, renewToken, sign };
