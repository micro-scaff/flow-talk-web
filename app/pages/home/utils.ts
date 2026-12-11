import type {
  IDataConversation,
  IDataConversationListItem,
  IDataGetCurrentUser,
  IDataMessage,
  IDataPresence,
  IDataReadState
} from "~/api";

interface ICreateLocalMessageParams {
  clientMsgId: string;
  content: IDataMessage["content"];
  conversationId: number;
  messageType: IDataMessage["message_type"];
  senderId: number;
}

interface IUpdateConversationSummaryOptions {
  activeConversationId: null | number;
  currentUserId?: null | number;
}

type TNamedUser = Pick<IDataGetCurrentUser, "id" | "nickname" | "username">;

type TConversationUser = Pick<IDataGetCurrentUser, "avatar_url" | "id" | "nickname" | "username">;

function createLocalMessageId(): number {

  // 本地临时消息使用负数 ID，避免和后端自增正数 ID 冲突。
  return -(Date.now() + Math.floor(Math.random() * 1000));
}

function getUserName(user?: null | TNamedUser): string {
  return user?.nickname || user?.username || (user?.id ? `用户 ${user.id}` : "未命名用户");
}

function getConversationTitle(conversation?: IDataConversation | IDataConversationListItem | null): string {
  if (!conversation) {
    return "选择一个会话";
  }

  return conversation.title || (conversation.type === "direct" ? "单聊会话" : "群聊会话");
}

function getDirectConversationPeerId(
    conversation: IDataConversation | IDataConversationListItem,
    currentUserId?: number
): number | undefined {
  const memberUserId = conversation.members?.find(member => {
    return member.status === "active" && member.user_id !== currentUserId;
  })?.user_id;

  if (memberUserId) {
    return memberUserId;
  }

  // 列表接口可能只返回 direct_key；用它兜底可确保单聊仍能显示正确联系人。
  return conversation.direct_key?.
      split(":").
      map(Number).
      find(userId => {
        return Number.isFinite(userId) && userId !== currentUserId;
      });
}

function getDirectConversationPeer(
    conversation: IDataConversation | IDataConversationListItem,
    currentUserId: number | undefined,
    users: readonly TConversationUser[]
): TConversationUser | undefined {
  const peerUserId = getDirectConversationPeerId(conversation, currentUserId);

  return users.find(user => {
    return user.id === peerUserId;
  });
}

function getConversationDisplayTitle(
    conversation: IDataConversation | IDataConversationListItem,
    currentUserId: number | undefined,
    users: readonly TConversationUser[]
): string {
  if (conversation.type !== "direct") {
    return getConversationTitle(conversation);
  }

  const peer = getDirectConversationPeer(conversation, currentUserId, users);

  if (peer) {
    return getUserName(peer);
  }

  const peerUserId = getDirectConversationPeerId(conversation, currentUserId);

  return conversation.title || (peerUserId ? `用户 ${peerUserId}` : "单聊会话");
}

function formatDateTime(value?: string): string {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("zh-CN", {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "2-digit"
  });
}

function isTextMessage(messageItem: IDataMessage): boolean {
  return (messageItem.message_type || "text") === "text" && typeof messageItem.content?.text === "string";
}

function isImageMessage(messageItem: IDataMessage): boolean {
  return messageItem.message_type === "image" && typeof messageItem.content?.url === "string";
}

function isFileMessage(messageItem: IDataMessage): boolean {
  return messageItem.message_type === "file" && typeof messageItem.content?.url === "string";
}

function isVideoMessage(messageItem: IDataMessage): boolean {
  return messageItem.message_type === "video" && typeof messageItem.content?.url === "string";
}

function isRenderableMessage(messageItem: IDataMessage): boolean {
  if (messageItem.status === "recalled") {
    return false;
  }

  return isTextMessage(messageItem) || isImageMessage(messageItem) || isFileMessage(messageItem) || isVideoMessage(messageItem);
}

function readMessageText(messageItem?: IDataMessage): string {
  if (!messageItem?.content) {
    return "[空消息]";
  }

  if (typeof messageItem.content.text === "string") {
    return messageItem.content.text;
  }

  if (messageItem.message_type === "image" && typeof messageItem.content.url === "string") {
    return "[图片]";
  }

  if (messageItem.message_type === "file" && typeof messageItem.content.url === "string") {
    return `[文件] ${typeof messageItem.content.name === "string" ? messageItem.content.name : "资源文件"}`;
  }

  if (messageItem.message_type === "video" && typeof messageItem.content.url === "string") {
    return `[视频] ${typeof messageItem.content.name === "string" ? messageItem.content.name : "视频资源"}`;
  }

  return "[空消息]";
}

function pickWsMessage(payload: unknown): IDataMessage | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  if ("id" in payload && "conversation_id" in payload) {

    // message.ack/message.deliver 当前直接把 Message 放在 payload 中。
    return payload as IDataMessage;
  }

  if ("message" in payload) {

    // 兼容后续可能扩展成 { message } 包裹结构的实时事件。
    const eventPayload = payload as {
      message?: IDataMessage;
    };

    return eventPayload.message || null;
  }

  return null;
}

function createLocalSendingMessage(params: ICreateLocalMessageParams): IDataMessage {
  const {
    clientMsgId,
    content,
    conversationId,
    messageType,
    senderId
  } = params;

  // 乐观 UI 先插入 sending 消息；收到 ack 后用同一个 client_msg_id 替换。
  const message: IDataMessage = {
    client_msg_id: clientMsgId,
    content,
    conversation_id: conversationId,
    id: createLocalMessageId(),
    message_type: messageType,
    sender_id: senderId,
    sent_at: new Date().toISOString(),
    status: "sending"
  };

  return message;
}

function isSameMessage(source: IDataMessage, target: IDataMessage): boolean {
  if (source.id === target.id && source.id > 0) {
    return true;
  }

  // 发送中和后端确认消息的 id 不同，client_msg_id 是幂等去重的稳定依据。
  return Boolean(source.sender_id === target.sender_id && source.conversation_id === target.conversation_id &&
    source.client_msg_id && source.client_msg_id === target.client_msg_id);
}

function hasMessage(currentMessages: IDataMessage[], nextMessage: IDataMessage): boolean {
  return currentMessages.some(item => {
    return isSameMessage(item, nextMessage);
  });
}

function mergeMessage(currentMessages: IDataMessage[], nextMessage: IDataMessage): IDataMessage[] {
  const messageIndex = currentMessages.findIndex(item => {
    return isSameMessage(item, nextMessage);
  });

  // 服务端 ID 顺序独立于事件到达顺序。临时消息留在已入库消息之后。
  const merged = currentMessages.filter((_item, index) => {
    return index !== messageIndex;
  });

  if (nextMessage.status !== "recalled") {
    merged.push(nextMessage);
  }

  // merged 是本次创建的新数组，原地排序兼容项目目标浏览器。
  // eslint-disable-next-line unicorn/no-array-sort
  return merged.sort((left, right) => {
    return (left.id > 0 ? left.id : Number.MAX_SAFE_INTEGER) -
      (right.id > 0 ? right.id : Number.MAX_SAFE_INTEGER);
  });
}

function updateConversationSummary(
    currentConversations: IDataConversationListItem[],
    messageItem: IDataMessage,
    options: IUpdateConversationSummaryOptions
): IDataConversationListItem[] {
  return currentConversations.map(conversation => {
    if (conversation.id !== messageItem.conversation_id || messageItem.status === "recalled" ||
      (conversation.last_message_id ?? 0) > messageItem.id) {
      return conversation;
    }

    const isSameClientMessage = Boolean(conversation.last_message && isSameMessage(conversation.last_message, messageItem));

    const isRepeatedMessage = conversation.last_message_id === messageItem.id || isSameClientMessage;

    // 当前会话内的消息已经被用户看到，不增加未读；自己发出的消息也不增加未读。
    const shouldIncreaseUnread = !isRepeatedMessage && messageItem.conversation_id !== options.activeConversationId && messageItem.sender_id !== options.currentUserId;

    return {
      ...conversation,
      last_message: messageItem,
      last_message_at: messageItem.sent_at || conversation.last_message_at,
      last_message_id: messageItem.id,
      unread_count: (conversation.unread_count || 0) + (shouldIncreaseUnread ? 1 : 0)
    };
  });
}

function updateConversationUnreadState(
    currentConversations: IDataConversationListItem[],
    readState: IDataReadState
): IDataConversationListItem[] {
  return currentConversations.map(conversation => {
    if (conversation.id !== readState.conversation_id) {
      return conversation;
    }

    if (readState.revision !== undefined && conversation.unread_revision !== undefined && readState.revision < conversation.unread_revision) {
      return conversation;
    }

    const lastMessageId = readState.last_message_id ?? conversation.last_message_id;

    const hasCurrentPreview = conversation.last_message?.id === lastMessageId;

    return {
      ...conversation,
      last_message_id: lastMessageId,
      last_message: hasCurrentPreview ? conversation.last_message : undefined,
      last_message_at: hasCurrentPreview ? conversation.last_message_at : undefined,
      last_read_message_id: readState.last_read_message_id ?? conversation.last_read_message_id,
      unread_count: readState.unread_count ?? conversation.unread_count,
      unread_revision: readState.revision ?? conversation.unread_revision
    };
  });
}

function mergePresence(
    currentPresences: Record<number, IDataPresence>,
    nextPresence: IDataPresence
): Record<number, IDataPresence> {
  const currentPresence = currentPresences[nextPresence.user_id];

  if (nextPresence.revision && currentPresence?.revision && nextPresence.revision < currentPresence.revision) {
    return currentPresences;
  }

  return {
    ...currentPresences,
    [nextPresence.user_id]: {
      ...currentPresence,
      ...nextPresence
    }
  };
}

function shouldRefreshForRealtimeMessage(
    eventType: string | undefined,
    messageItem: IDataMessage,
    currentMessages: IDataMessage[]
): boolean {
  if (eventType === "message.ack") {
    return false;
  }

  // deliver 可能来自一个本地还没加载过的会话，此时需要刷新会话列表补齐入口。
  return !hasMessage(currentMessages, messageItem);
}

function markMessageFailed(currentMessages: IDataMessage[], clientMsgId: string): IDataMessage[] {
  return currentMessages.map(item => {
    if (item.id > 0 || item.status !== "sending" || item.client_msg_id !== clientMsgId) {
      return item;
    }

    return {
      ...item,
      status: "failed"
    };
  });
}

function isFormValidationError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "errorFields" in error;
}

function getActionErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null && "message" in error) {
    const errorMessage = String((error as {
      message?: unknown;
    }).message || "");

    if (errorMessage) {
      return errorMessage;
    }
  }

  return fallback;
}

export {
  createLocalSendingMessage,
  formatDateTime,
  getActionErrorMessage,
  getConversationDisplayTitle,
  getConversationTitle,
  getDirectConversationPeer,
  getDirectConversationPeerId,
  getUserName,
  hasMessage,
  isFileMessage,
  isFormValidationError,
  isImageMessage,
  isRenderableMessage,
  isTextMessage,
  isVideoMessage,
  markMessageFailed,
  mergeMessage,
  mergePresence,
  pickWsMessage,
  readMessageText,
  shouldRefreshForRealtimeMessage,
  updateConversationSummary,
  updateConversationUnreadState
};
