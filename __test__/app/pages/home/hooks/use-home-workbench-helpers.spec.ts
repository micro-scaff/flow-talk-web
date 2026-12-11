/**
 * 验证实时消息与历史页合并，以及补齐历史页后的已读回执筛选。
 */
import {
  expect,
  test
} from "vitest";

import type {
  IDataMessage
} from "~/api";
import {
  getReceiptMessageIds,
  mergeMessagePage
} from "~/pages/home/hooks/use-home-workbench-helpers";

/**
 * 提供来自同一会话的可渲染文本消息，允许覆盖特定边界字段。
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
    ...overrides
  };
}

test("历史页与实时消息重叠时按 ID 升序合并，并采用历史页中的同 ID 内容", () => {
  const current = [
    message(31),
    message(30, {
      content: {
        text: "实时版本"
      }
    })
  ];

  const updated = message(30, {
    content: {
      text: "历史页版本"
    }
  });

  const older = message(29);

  const oldest = message(28);

  const history = [
    updated,
    older,
    oldest,
    older
  ];

  expect(mergeMessagePage(current, history)).toEqual([
    oldest,
    older,
    updated,
    current[0]
  ]);
  expect(current.map(item => {
    return item.id;
  })).toEqual([
    31,
    30
  ]);
  expect(history.map(item => {
    return item.id;
  })).toEqual([
    30,
    29,
    28,
    29
  ]);
});

test("补齐的旧消息仍生成回执，排除自己的、已撤回、不可渲染和本地临时消息", () => {
  const currentUserId = 1;

  const history = [
    message(29),
    message(28, {
      sender_id: currentUserId
    }),
    message(27, {
      status: "recalled"
    }),
    message(26, {
      content: {}
    }),
    message(-1),
    message(24)
  ];

  expect(getReceiptMessageIds(history, currentUserId)).toEqual([
    29,
    24
  ]);
});
