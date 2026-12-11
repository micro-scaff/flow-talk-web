import {
  Button,
  Space,
  Typography
} from "antd";
import type {
  ReactElement
} from "react";

import type {
  IDataMessage
} from "~/api";

import type {
  IHomeWorkbenchActions
} from "../../type";
import {
  formatDateTime,
  readMessageText
} from "../../utils";

const {
  Text
} = Typography;

interface IMessageSearchResultsProps {
  actions: IHomeWorkbenchActions;
  hasMore: boolean;
  loading: boolean;
  messages: IDataMessage[];
  query: string;
}

function MessageSearchResults({
  actions,
  hasMore,
  loading,
  messages,
  query
}: IMessageSearchResultsProps): ReactElement | null {
  if (messages.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      className="flow-search-results border-b px-6 py-3"
      role="status">
      <Space
        className="w-full"
        orientation="vertical">
        <div className="flex items-center justify-between">
          <Text strong>
            找到
            {" "}
            {messages.length}
            {" "}
            条消息
          </Text>

          <Button
            size="small"
            type="text"
            onClick={() => {
              return actions.handleSearchTextChange("");
            }}>
            清空
          </Button>
        </div>

        {messages.map(item => {
          return (
            <button
              key={item.id}
              className="flow-search-result-item flex w-full items-center justify-between gap-4 text-left"
              type="button"
              onClick={() => {
                return actions.handleOpenSearchResult(item);
              }}>
              <Text ellipsis>
                {readMessageText(item)}
              </Text>

              <time>
                {formatDateTime(item.sent_at)}
              </time>
            </button>
          );
        })}

        {hasMore && (
          <Button
            loading={loading}
            onClick={() => {
              return void actions.handleSearch(query, true);
            }}>
            加载更多结果
          </Button>
        )}
      </Space>
    </div>
  );
}

export { MessageSearchResults };
