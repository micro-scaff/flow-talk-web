import {
  dataListUsers
} from "~/api";
import type {
  IDataConversationChanged,
  IDataListUsers,
  IDataMessage,
  IDataPresence
} from "~/api";

import {
  isRenderableMessage
} from "../utils";

const MESSAGE_ACK_TIMEOUT_MS = 8000;

// 多条实时消息连续到达时合并刷新会话列表，避免短时间内重复打接口。
const REALTIME_REFRESH_DEBOUNCE_MS = 200;

// 后端当前没有 user.created 实时事件；页面可见时轻量校准通讯录，补齐新注册用户。
const USER_LIST_REFRESH_INTERVAL_MS = 60_000;

const SUPPORTED_IMAGE_EXTENSIONS = new Set([
  "gif",
  "jpeg",
  "jpg",
  "png",
  "webp"
]);

const SUPPORTED_VIDEO_EXTENSIONS = new Set([
  "mov",
  "mp4",
  "webm"
]);

interface IPendingMessage {
  clientMsgId: string;
  content: IDataMessage["content"];
  conversationId: number;
  messageType: IDataMessage["message_type"];
  timeoutId?: number;
}

function pickWsConversationChanged(payload: unknown): IDataConversationChanged | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  if (!("conversation_id" in payload) || !("change_type" in payload)) {
    return null;
  }

  const change = payload as Partial<IDataConversationChanged>;

  if (typeof change.conversation_id !== "number" || !Number.isSafeInteger(change.conversation_id) || change.conversation_id <= 0 || typeof change.change_type !== "string") {
    return null;
  }

  return change as IDataConversationChanged;
}

function getFileExtension(filename: string): string {
  return filename.split(".").at(-1)?.toLocaleLowerCase("en-US") || "";
}

function pickUploadResourceType(file: File): "image" | "video" | null {
  if (file.type.startsWith("image/")) {
    return "image";
  }

  if (file.type.startsWith("video/")) {
    return "video";
  }

  const extension = getFileExtension(file.name);

  if (SUPPORTED_IMAGE_EXTENSIONS.has(extension)) {
    return "image";
  }

  if (SUPPORTED_VIDEO_EXTENSIONS.has(extension)) {
    return "video";
  }

  return null;
}

function getUserListSignature(userList: IDataListUsers): string {
  return userList.map(user => {
    return [
      user.id,
      user.username || "",
      user.nickname || "",
      user.avatar_url || "",
      user.status || 0
    ].join(":");
  }).join("|");
}

async function dataListAllUsers(): Promise<IDataListUsers> {

  // 通讯录使用有上限的页面，单个响应的大小不会随用户总数无限增长。
  const limit = 200;

  const users: IDataListUsers = [];

  let beforeId: number | undefined;

  for (;;) {

    // 下一页依赖上一页的最后 ID，顺序请求可保持稳定分页。
    // eslint-disable-next-line no-await-in-loop
    const page = await dataListUsers({
      before_id: beforeId,
      limit
    });

    users.push(...page);

    beforeId = page.at(-1)?.id;

    if (page.length < limit || !beforeId) {
      return users;
    }
  }
}

function isMobileWorkbenchViewport(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 820px)").matches;
}

// 消息接口按倒序分页返回，视图层统一使用升序，避免多个调用点各自维护排序规则。
function sortMessagesById(messages: IDataMessage[]): IDataMessage[] {
  return [
    ...messages
  // eslint-disable-next-line unicorn/no-array-sort
  ].sort((source, target) => {
    return source.id - target.id;
  });
}

// 使用 Map 合并分页数据，把原先逐项 findIndex 的 O(n²) 去重降为 O(n)。
function mergeMessagePage(currentMessages: IDataMessage[], pageItems: IDataMessage[]): IDataMessage[] {
  const messagesById = new Map<number, IDataMessage>();

  for (const messageItem of [
    ...pageItems,
    ...currentMessages
  ]) {
    if (!messagesById.has(messageItem.id)) {
      messagesById.set(messageItem.id, messageItem);
    }
  }

  return sortMessagesById([
    ...messagesById.values()
  ]);
}

// 实时消息可以先推进会话游标，所以本次补齐的消息仍需单独写回执。
function getReceiptMessageIds(messages: IDataMessage[], currentUserId?: number): number[] {
  return messages.filter(item => {
    return item.id > 0 && item.sender_id !== currentUserId && isRenderableMessage(item);
  }).map(item => {
    return item.id;
  });
}

function pickWsPresence(payload: unknown): IDataPresence | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  if ("user_id" in payload && "online" in payload) {
    return payload as IDataPresence;
  }

  return null;
}

function pickWsUnreadState(payload: unknown): {
  ["conversation_id"]: number;
  ["last_message_id"]?: number;
  ["last_read_at"]?: string;
  ["last_read_message_id"]?: number;
  revision?: number;
  ["unread_count"]?: number;
} | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  if ("conversation_id" in payload && "unread_count" in payload) {
    return payload as {
      ["conversation_id"]: number;
      ["last_message_id"]?: number;
      ["last_read_at"]?: string;
      ["last_read_message_id"]?: number;
      revision?: number;
      ["unread_count"]?: number;
    };
  }

  return null;
}

export {
  dataListAllUsers,
  getUserListSignature,
  isMobileWorkbenchViewport,
  getReceiptMessageIds,
  mergeMessagePage,
  MESSAGE_ACK_TIMEOUT_MS,
  pickWsConversationChanged,
  pickUploadResourceType,
  pickWsPresence,
  pickWsUnreadState,
  REALTIME_REFRESH_DEBOUNCE_MS,
  sortMessagesById,
  USER_LIST_REFRESH_INTERVAL_MS
};
export type { IPendingMessage };
