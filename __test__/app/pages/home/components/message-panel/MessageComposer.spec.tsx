// @vitest-environment jsdom

/**
 * 验证真实聊天输入区的键盘、发送按钮和上传中交互。
 */
import {
  useRef,
  useState
} from "react";
import type {
  ReactElement
} from "react";

import {
  cleanup,
  render,
  screen
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  TextAreaRef
} from "antd/es/input/TextArea";
import {
  afterAll,
  afterEach,
  beforeAll,
  expect,
  test,
  vi
} from "vitest";

import {
  MessageComposer
} from "~/pages/home/components/message-panel/MessageComposer";
import type {
  IHomeWorkbenchViewModel
} from "~/pages/home/type";

interface IComposerFixtureProps {
  initialDraft?: string;
  onSubmit: () => Promise<void>;
  resourceUploading?: boolean;
}

interface IComposerFixtureViewModel {
  actions: Pick<IHomeWorkbenchViewModel["actions"], "handleSendResource" | "setDraftText">;
  state: Pick<IHomeWorkbenchViewModel["state"], "draftText" | "resourceUploading" | "sending">;
}

class TestResizeObserver {
  disconnect = vi.fn();

  observe = vi.fn();

  unobserve = vi.fn();
}

/**
 * 像工作台一样保存输入值，仅提供发送框读取的状态和动作。
 */
function ComposerFixture({
  initialDraft = "",
  onSubmit,
  resourceUploading = false
}: IComposerFixtureProps): ReactElement {
  const [
    draftText,
    setDraftText
  ] = useState(initialDraft);

  const inputRef = useRef<TextAreaRef>(null);

  const viewModel: IComposerFixtureViewModel = {
    actions: {
      handleSendResource: vi.fn<(file: File) => Promise<void>>().mockResolvedValue(undefined),
      setDraftText
    },
    state: {
      draftText,
      resourceUploading,
      sending: false
    }
  };

  return (
    <MessageComposer
      inputRef={inputRef}
      onSubmit={onSubmit}
      viewModel={viewModel as IHomeWorkbenchViewModel} />
  );
}

beforeAll(() => {

  // Ant Design 订阅布局变化，jsdom 不提供 ResizeObserver。
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
});
afterEach(cleanup);
afterAll(() => {
  vi.unstubAllGlobals();
});

test("输入消息后按 Enter 提交且不插入换行", async () => {
  const user = userEvent.setup();

  const submit = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

  render(<ComposerFixture onSubmit={submit} />);

  const input = screen.getByRole("textbox", {
    name: "流言内容"
  });

  await user.type(input, "hello");
  expect(input).toHaveProperty("value", "hello");

  await user.keyboard("{Enter}");
  expect(submit).toHaveBeenCalledTimes(1);
  expect(input).toHaveProperty("value", "hello");
});

test("Shift+Enter 在草稿中换行，随后点击发送才提交", async () => {
  const user = userEvent.setup();

  const submit = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

  render(<ComposerFixture onSubmit={submit} />);

  const input = screen.getByRole("textbox", {
    name: "流言内容"
  });

  await user.type(input, "first{Shift>}{Enter}{/Shift}second");
  expect(input).toHaveProperty("value", "first\nsecond");
  expect(submit).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", {
    name: "发送消息"
  }));
  expect(submit).toHaveBeenCalledTimes(1);
});

test("纯空白草稿时点击发送按钮无法提交", async () => {
  const user = userEvent.setup();

  const submit = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

  render(<ComposerFixture
    initialDraft="   "
    onSubmit={submit} />);

  const send = screen.getByRole("button", {
    name: "发送消息"
  });

  expect(send).toHaveProperty("disabled", true);

  await user.click(send);
  expect(submit).not.toHaveBeenCalled();
});

test("资源上传时不能编辑草稿或点击发送", async () => {
  const user = userEvent.setup();

  const submit = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

  render(<ComposerFixture
    resourceUploading
    initialDraft="待发送"
    onSubmit={submit} />);

  const input = screen.getByRole("textbox", {
    name: "流言内容"
  });

  const send = screen.getByRole("button", {
    name: "发送消息"
  });

  expect(input).toHaveProperty("disabled", true);
  expect(send).toHaveProperty("disabled", true);

  await user.type(input, "extra");
  await user.click(send);
  expect(input).toHaveProperty("value", "待发送");
  expect(submit).not.toHaveBeenCalled();
});
