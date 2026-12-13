/**
 * 验证聊天工作台的发送确认、撤回以及会话未读状态更新。
 */
import {
  expect,
  test
} from "vitest";

import type {
  IDataConversationListItem,
  IDataMessage
} from "~/api";
import {
  markMessageFailed,
  mergeMessage,
  updateConversationSummary,
  updateConversationUnreadState
} from "~/pages/home/utils";

/**
 * 创建测试使用的文本消息。
 * @param id 消息 ID，负数表示临时消息。
 * @param overrides 需要覆盖的消息字段，默认使用同一会话的普通文本消息。
 * @returns 可直接传给工作台消息工具的消息。
 */
function message(id: number, overrides: Partial<IDataMessage> = {}): IDataMessage {
  return {
    content: {
      text: `消息 ${id}`
    },
    conversation_id: 1,
    id,
    message_type: "text",
    sender_id: 2,
    status: "normal",
    ...overrides
  };
}

/**
 * 创建测试使用的会话列表项。
 * @param overrides 需要覆盖的字段，默认返回尚无消息的群聊。
 * @returns 可直接传给会话更新工具的列表项。
 */
function conversation(overrides: Partial<IDataConversationListItem> = {}): IDataConversationListItem {
  return {
    id: 1,
    type: "group",
    ...overrides
  };
}

test("发送确认替换临时消息，重复投递去重且保留另一条待发送消息", () => {
  const pending = message(-1, {
    client_msg_id: "send-1",
    status: "sending"
  });

  const otherPending = message(-2, {
    client_msg_id: "send-2",
    status: "sending"
  });

  const earlier = message(10);

  const later = message(30);

  const confirmed = message(20, {
    client_msg_id: "send-1"
  });

  const merged = mergeMessage([
    later,
    pending,
    earlier,
    otherPending
  ], confirmed);

  expect(merged).toEqual([
    earlier,
    confirmed,
    later,
    otherPending
  ]);

  const delivered = message(20);

  expect(mergeMessage(merged, delivered)).toEqual([
    earlier,
    delivered,
    later,
    otherPending
  ]);
});

test("相同客户端消息 ID 的其他发送者或会话不会被确认消息替换", () => {
  const otherSender = message(-1, {
    client_msg_id: "reused-id",
    sender_id: 3,
    status: "sending"
  });

  const otherConversation = message(-2, {
    client_msg_id: "reused-id",
    conversation_id: 2,
    status: "sending"
  });

  const confirmed = message(20, {
    client_msg_id: "reused-id"
  });

  expect(mergeMessage([
    otherSender,
    otherConversation
  ], confirmed)).toEqual([
    confirmed,
    otherSender,
    otherConversation
  ]);
});

test("撤回只移除相应的消息，也不会插入此前未收到的撤回消息", () => {
  const otherMessage = message(10);

  const remaining = mergeMessage([
    otherMessage,
    message(20)
  ], message(20, {
    status: "recalled"
  }));

  expect(remaining).toEqual([
    otherMessage
  ]);
  expect(mergeMessage(remaining, message(30, {
    status: "recalled"
  }))).toEqual([
    otherMessage
  ]);
});

test("发送失败只更新对应且尚未确认的发送中消息", () => {
  const pending = message(-1, {
    client_msg_id: "send-1",
    status: "sending"
  });

  const otherPending = message(-2, {
    client_msg_id: "send-2",
    status: "sending"
  });

  const storedMessage = message(20, {
    client_msg_id: "send-1",
    status: "sending"
  });

  const alreadyFailed = message(-3, {
    client_msg_id: "send-1",
    status: "failed"
  });

  const messages = markMessageFailed([
    pending,
    otherPending,
    storedMessage,
    alreadyFailed
  ], "send-1");

  expect(messages).toEqual([
    {
      ...pending,
      status: "failed"
    },
    otherPending,
    storedMessage,
    alreadyFailed
  ]);
  expect(messages.at(-1)).toBe(alreadyFailed);
  expect(pending.status).toBe("sending");
});

test("晚到的旧版未读状态不会回滚当前会话状态", () => {
  const currentState = {
    last_message_id: 20,
    last_read_message_id: 19,
    unread_count: 1,
    unread_revision: 8
  };

  const recent = conversation(currentState);

  expect(updateConversationUnreadState([
    recent
  ], {
    conversation_id: recent.id,
    last_message_id: 18,
    last_read_message_id: 15,
    revision: 7,
    unread_count: 3
  })).toEqual([
    conversation(currentState)
  ]);
});

test("最后消息未变时保留摘要，游标推进时清理过时摘要", () => {
  const sentAt = "2026-01-01T00:00:00Z";

  const current = conversation({
    last_message: message(20),
    last_message_at: sentAt,
    last_message_id: 20,
    last_read_message_id: 19,
    unread_count: 1,
    unread_revision: 8
  });

  const other = conversation({
    id: 2,
    unread_count: 4
  });

  const synchronized = updateConversationUnreadState([
    current,
    other
  ], {
    conversation_id: current.id,
    last_read_message_id: 20,
    revision: 8,
    unread_count: 0
  });

  expect(synchronized).toEqual([
    {
      ...current,
      last_read_message_id: 20,
      unread_count: 0
    },
    other
  ]);

  expect(updateConversationUnreadState(synchronized, {
    conversation_id: current.id,
    last_message_id: 21,
    revision: 9,
    unread_count: 1
  })).toEqual([
    {
      ...current,
      last_message: undefined,
      last_message_at: undefined,
      last_message_id: 21,
      last_read_message_id: 20,
      unread_count: 1,
      unread_revision: 9
    },
    other
  ]);
});

test("只有非当前会话收到的他人新消息增加未读数", () => {
  const sentAt = "2026-01-01T00:00:00Z";

  const unread = conversation({
    unread_count: 2
  });

  const incoming = message(20, {
    sent_at: sentAt
  });

  const other = conversation({
    id: 2,
    unread_count: 5
  });

  expect(updateConversationSummary([
    unread,
    other
  ], incoming, {
    activeConversationId: other.id,
    currentUserId: 1
  })).toEqual([
    {
      ...unread,
      last_message: incoming,
      last_message_at: sentAt,
      last_message_id: incoming.id,
      unread_count: 3
    },
    other
  ]);
  expect(updateConversationSummary([
    unread
  ], incoming, {
    activeConversationId: unread.id,
    currentUserId: 1
  })[0].unread_count).toBe(2);
  expect(updateConversationSummary([
    unread
  ], incoming, {
    activeConversationId: other.id,
    currentUserId: incoming.sender_id
  })[0].unread_count).toBe(2);
});

test("重复投递不重复计数，旧消息和撤回事件不覆盖会话摘要", () => {
  const latest = message(20, {
    client_msg_id: "send-1"
  });

  const unread = conversation({
    last_message: latest,
    last_message_id: latest.id,
    unread_count: 2
  });

  const options = {
    activeConversationId: null,
    currentUserId: 1
  };

  const conversations = [
    unread
  ];

  const previousSummary = {
    ...unread
  };

  expect(updateConversationSummary(conversations, message(20), options)[0].unread_count).toBe(2);
  expect(updateConversationSummary(conversations, message(21, {
    client_msg_id: latest.client_msg_id
  }), options)[0].unread_count).toBe(2);
  expect(updateConversationSummary(conversations, message(19), options)).toEqual([
    previousSummary
  ]);
  expect(updateConversationSummary(conversations, message(22, {
    status: "recalled"
  }), options)).toEqual([
    previousSummary
  ]);
});
