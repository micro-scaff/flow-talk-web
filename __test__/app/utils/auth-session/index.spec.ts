/**
 * 验证浏览器登录会话存储、头像地址兼容和退出清理。
 */
import {
  afterEach,
  expect,
  test,
  vi
} from "vitest";

import type {
  IDataLogin
} from "~/api";
import {
  authTokenStorage
} from "~/request";
import {
  clearSession,
  getSession,
  saveSession
} from "~/utils/auth-session";

const SESSION_KEY = "flow-talk-auth-session";

const SIGNED_AT = "2026-01-01T00:00:00.000Z";

const LEGACY_AVATAR = "data:image/png;base64,b2xk";

/**
 * 使用独立的内存存储模拟当前用例所在的浏览器页面。
 * @returns 可预置和核对浏览器存储内容的键值表。
 */
function stubBrowserStorage(): Map<string, string> {
  const values = new Map<string, string>();

  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => {
        return values.get(key) ?? null;
      },
      removeItem: (key: string) => {
        values.delete(key);
      },
      setItem: (key: string, value: string) => {
        values.set(key, value);
      }
    }
  });

  return values;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("SSR 和未登录的浏览器均返回空会话", () => {
  expect(getSession()).toBeNull();

  stubBrowserStorage();

  expect(getSession()).toBeNull();
});

test("读取旧版会话时将本地头像转换为同源短地址", () => {
  const storage = stubBrowserStorage();

  const session = {
    signedAt: SIGNED_AT,
    token: "token-1",
    user: {
      auth_source: "local",
      avatar_url: LEGACY_AVATAR,
      id: 17
    }
  };

  storage.set(SESSION_KEY, JSON.stringify(session));

  expect(getSession()).toEqual({
    ...session,
    user: {
      ...session.user,
      avatar_url: "/api/static/user-avatars/17"
    }
  });
});

test("保存登录会话时写入令牌和短头像地址且保留原始响应", () => {
  const storage = stubBrowserStorage();

  vi.useFakeTimers();
  vi.setSystemTime(new Date(SIGNED_AT));

  const response: IDataLogin = {
    token: "token-1",
    user: {
      auth_source: "local",
      avatar_url: LEGACY_AVATAR,
      id: 17
    }
  };

  saveSession(response);

  expect(authTokenStorage.get()).toBe("token-1");
  expect(JSON.parse(storage.get(SESSION_KEY) ?? "null")).toEqual({
    signedAt: SIGNED_AT,
    token: "token-1",
    user: {
      auth_source: "local",
      avatar_url: "/api/static/user-avatars/17",
      id: 17
    }
  });
  expect(response.user?.avatar_url).toBe(LEGACY_AVATAR);
});

test("第三方用户的头像在写入和读取会话时保留原地址", () => {
  const storage = stubBrowserStorage();

  const response = {
    token: "token-1",
    user: {
      auth_source: "external",
      avatar_url: "https://avatar.example.test/image.png",
      id: 17
    }
  };

  saveSession(response);

  expect(JSON.parse(storage.get(SESSION_KEY) ?? "null")).toMatchObject(response);
  expect(getSession()).toMatchObject(response);
});

test("登录响应缺少令牌时保留已存在的令牌和会话", () => {
  const storage = stubBrowserStorage();

  saveSession({
    token: "original-token"
  });

  const current = storage.get(SESSION_KEY);

  expect(current).toBeDefined();
  saveSession({
    user: {
      id: 17
    }
  });

  expect(authTokenStorage.get()).toBe("original-token");
  expect(storage.get(SESSION_KEY)).toBe(current);
});

test("读取损坏的会话记录时清理该记录并返回空值", () => {
  const storage = stubBrowserStorage();

  storage.set(SESSION_KEY, "{broken-json");

  expect(getSession()).toBeNull();
  expect(storage.has(SESSION_KEY)).toBe(false);
});

test("退出时同时清除令牌与完整会话", () => {
  stubBrowserStorage();

  saveSession({
    token: "token-1"
  });
  expect(authTokenStorage.get()).toBe("token-1");
  expect(getSession()).toMatchObject({
    token: "token-1"
  });

  clearSession();

  expect(authTokenStorage.get()).toBeNull();
  expect(getSession()).toBeNull();
});
