import {
  App,
  Form
} from "antd";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import {
  useNavigate,
  useParams
} from "react-router";

import {
  dataAddGroupMembers,
  dataBatchPresence,
  dataConversationDetail,
  dataConversationList,
  dataCreateDirectConversation,
  dataCreateGroupConversation,
  dataDeleteDevice,
  dataDeviceList,
  dataGetCurrentUser,
  dataLeaveGroup,
  dataMarkConversationRead,
  dataMarkMessageRead,
  dataMessageList,
  dataMessageSearch,
  dataRecallMessage,
  dataRemoveGroupMember,
  dataSendMessage,
  dataUpdateGroupProfile,
  dataUpdateMemberRole,
  dataUploadResource,
  dataUpsertDevice
} from "~/api";
import type {
  IDataConversation,
  IDataConversationListItem,
  IDataDevice,
  IDataGetCurrentUser,
  IDataListUsers,
  IDataMessage,
  IDataPresence
} from "~/api";
import {
  clearMediaSession
} from "~/request";
import {
  useWebSocketHook
} from "~/hooks/use-websocket-hook";
import {
  clearSession,
  createClientMessageId,
  getDeviceId,
  getDevicePlatform,
  getSession
} from "~/utils";

import type {
  IAddMemberFormValues,
  IGroupFormValues,
  IGroupProfileFormValues,
  IHomeWorkbenchActions,
  IHomeWorkbenchDialogs,
  IHomeWorkbenchForms,
  IHomeWorkbenchState,
  IHomeWorkbenchViewModel,
  IUserOption
} from "../type";
import {
  getActionErrorMessage,
  getConversationTitle,
  getUserName,
  createLocalSendingMessage,
  isFormValidationError,
  markMessageFailed,
  mergeMessage,
  mergePresence,
  pickWsMessage,
  shouldRefreshForRealtimeMessage,
  updateConversationSummary,
  updateConversationUnreadState
} from "../utils";
import {
  useConversationCacheHook
} from "./use-conversation-cache-hook";
import {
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
} from "./use-home-workbench-helpers";
import type {
  IPendingMessage
} from "./use-home-workbench-helpers";
import {
  usePendingMessageHook
} from "./use-pending-message-hook";

function useHomeWorkbenchHook(): IHomeWorkbenchViewModel {
  const {
    message
  } = App.useApp();

  const params = useParams();

  const navigate = useNavigate();

  const session = getSession();

  const deviceId = useMemo(() => {
    return getDeviceId();
  }, []);

  const wsState = useWebSocketHook(session?.token || "", deviceId);

  const {
    drainEvents,
    lastEvent,
    sendJson,
    status: wsStatus
  } = wsState;

  // WebSocket 事件回调需要读取最新状态，用 ref 避免把大数组放入 effect 依赖后频繁重建监听逻辑。
  const messagesRef = useRef<IDataMessage[]>([]);

  const conversationsRef = useRef<IDataConversationListItem[]>([]);

  const usersRef = useRef<IDataListUsers>([]);

  const refreshConversationsTimerRef = useRef<null | number>(null);

  const nextBeforeMessageIdRef = useRef<number | null>(null);

  const hasOpenedWebSocketRef = useRef(false);

  const activeConversationRequestRef = useRef(0);

  // UI 当前选择与异步请求的目标独立记录。回包必须验证归属，避免串入新会话。
  // 撤回与投递可能走不同的 Redis 频道。记录近期失效 ID，防止迟到的投递或回包恢复正文。
  const unavailableMessageIdsRef = useRef(new Set<number>());

  const rememberUnavailableMessages = useCallback((ids: number[]): void => {
    const unavailable = unavailableMessageIdsRef.current;

    for (const id of ids) {
      unavailable.delete(id);
      unavailable.add(id);
    }

    while (unavailable.size > 1000) {
      const oldest = unavailable.values().next().value;

      if (oldest !== undefined) {
        unavailable.delete(oldest);
      }
    }
  }, []);

  const selectedConversationRef = useRef<number | null>(null);

  // 搜索定位只展示历史窗口。该窗口有意省略之后的消息，不能写进连续时间线缓存。
  const historyConversationRef = useRef<number | null>(null);

  const conversationListRequestRef = useRef(0);

  const groupCreateRequestRef = useRef<{ fingerprint: string;
id: string; } | null>(null);

  const groupCreateInFlightRef = useRef(false);

  const [
    groupCreating,
    setGroupCreating
  ] = useState(false);

  const messageSearchRequestRef = useRef(0);

  const preloadedConversationIdRef = useRef<number | null>(null);

  const reconcileInFlightRef = useRef<Promise<void> | null>(null);

  const userListRefreshInFlightRef = useRef<Promise<IDataListUsers | null> | null>(null);

  // 退出登录会清除 token；异步初始化链在每次继续请求前通过此标记及时停止。
  const isLoggingOutRef = useRef(false);

  const [
    currentUser,
    setCurrentUser
  ] = useState<IDataGetCurrentUser | null>(session?.user || null);

  const [
    users,
    setUsers
  ] = useState<IDataListUsers>([]);

  const [
    conversations,
    setConversations
  ] = useState<IDataConversationListItem[]>([]);

  const [
    activeConversationId,
    setActiveConversationId
  ] = useState<number | null>(null);

  const [
    contactListVisible,
    setContactListVisible
  ] = useState(!params.conversationId);

  const [
    conversationOpening,
    setConversationOpening
  ] = useState(false);

  const [
    activeConversation,
    setActiveConversation
  ] = useState<IDataConversation | null>(null);

  const [
    messages,
    setMessages
  ] = useState<IDataMessage[]>([]);

  const [
    devices,
    setDevices
  ] = useState<IDataDevice[]>([]);

  const [
    presences,
    setPresences
  ] = useState<Record<number, IDataPresence>>({});

  const [
    searchResults,
    setSearchResults
  ] = useState<IDataMessage[]>([]);

  const [
    messageFocusId,
    setMessageFocusId
  ] = useState<number | null>(null);

  const searchTargetRef = useRef<{ conversationId: number;
id: number; } | null>(null);

  const [
    searchHasMore,
    setSearchHasMore
  ] = useState(false);

  const [
    searching,
    setSearching
  ] = useState(false);

  const submittedSearchRef = useRef("");

  const [
    searchText,
    setSearchText
  ] = useState("");

  const [
    draftText,
    setDraftText
  ] = useState("");

  const [
    errorNotice,
    setErrorNotice
  ] = useState("");

  const [
    loading,
    setLoading
  ] = useState(true);

  const [
    messageLoading,
    setMessageLoading
  ] = useState(false);

  const [
    loadingMoreMessages,
    setLoadingMoreMessages
  ] = useState(false);

  const [
    hasMoreMessages,
    setHasMoreMessages
  ] = useState(false);

  const [
    sending,
    setSending
  ] = useState(false);

  const [
    groupAvatarUploading,
    setGroupAvatarUploading
  ] = useState(false);

  const [
    resourceUploading,
    setResourceUploading
  ] = useState(false);

  const [
    directModalOpen,
    setDirectModalOpen
  ] = useState(false);

  const [
    groupModalOpen,
    setGroupModalOpen
  ] = useState(false);

  const [
    memberModalOpen,
    setMemberModalOpen
  ] = useState(false);

  const [
    profileModalOpen,
    setProfileModalOpen
  ] = useState(false);

  const [
    devicesOpen,
    setDevicesOpen
  ] = useState(false);

  const [
    detailsOpen,
    setDetailsOpen
  ] = useState(false);

  const [
    selectedDirectUserId,
    setSelectedDirectUserId
  ] = useState<number | null>(null);

  const [
    groupForm
  ] = Form.useForm<IGroupFormValues>();

  const [
    addMemberForm
  ] = Form.useForm<IAddMemberFormValues>();

  const [
    profileForm
  ] = Form.useForm<IGroupProfileFormValues>();

  const syncNextBeforeMessageId = useCallback((nextBeforeMessageId: number | null): void => {
    nextBeforeMessageIdRef.current = nextBeforeMessageId;
  }, []);

  const {
    clearPendingMessage,
    findPendingMessageByClientId,
    isRecentlyAckedMessage,
    pendingMessagesRef,
    rememberAckedMessage
  } = usePendingMessageHook();

  const {
    applyConversationCache,
    conversationCacheRef,
    writeConversationCache
  } = useConversationCacheHook({
    conversationsRef,
    setActiveConversation,
    setHasMoreMessages,
    setMessages,
    syncNextBeforeMessageId
  });

  const userOptions = useMemo<IUserOption[]>(() => {
    return users.
        filter(user => {
          return Boolean(user.id) && user.id !== currentUser?.id;
        }).
        map(user => {
          return {
            label: `${getUserName(user)}${user.username ? ` (${user.username})` : ""}`,
            value: user.id as number
          };
        });
  }, [
    currentUser?.id,
    users
  ]);

  const activeConversationListItem = useMemo(() => {
    return conversations.find(conversation => {
      return conversation.id === activeConversationId;
    }) || null;
  }, [
    activeConversationId,
    conversations
  ]);

  const activeTitle = getConversationTitle(activeConversation || activeConversationListItem);

  const reportError = useCallback((error: unknown, fallback: string): void => {
    if (isLoggingOutRef.current || isFormValidationError(error)) {
      return;
    }

    setErrorNotice(getActionErrorMessage(error, fallback));
  }, []);

  const loadConversations = useCallback(async (): Promise<IDataConversationListItem[]> => {
    const sequence = ++conversationListRequestRef.current;

    const conversationList = await dataConversationList();

    if (conversationListRequestRef.current !== sequence || isLoggingOutRef.current) {
      return conversationsRef.current;
    }

    const currentById = new Map(conversationsRef.current.map(item => {
      return [
        item.id,
        item
      ];
    }));

    const mergedList = conversationList.map(item => {
      const current = currentById.get(item.id);

      return current && (current.unread_revision ?? 0) > (item.unread_revision ?? 0)
        ? {
          ...item,
          last_message: current.last_message,
          last_message_id: current.last_message_id,
          last_message_at: current.last_message_at,
          last_read_message_id: current.last_read_message_id,
          unread_count: current.unread_count,
          unread_revision: current.unread_revision
        }
        : item;
    });

    // 同步更新 ref，保证紧接着发生的路由加载或 WebSocket 事件读取到最新快照。
    conversationsRef.current = mergedList;
    setConversations(mergedList);

    return mergedList;
  }, []);

  const applyUserList = useCallback((userList: IDataListUsers, force = false): boolean => {
    const hasChanged = force || getUserListSignature(usersRef.current) !== getUserListSignature(userList);

    if (!hasChanged) {
      return false;
    }

    usersRef.current = userList;
    setUsers(userList);

    return true;
  }, []);

  const scheduleConversationRefresh = useCallback((fallback: string): void => {
    if (refreshConversationsTimerRef.current) {
      window.clearTimeout(refreshConversationsTimerRef.current);
    }

    refreshConversationsTimerRef.current = window.setTimeout(() => {
      refreshConversationsTimerRef.current = null;

      void loadConversations().catch(error => {
        reportError(error, fallback);
      });
    }, REALTIME_REFRESH_DEBOUNCE_MS);
  }, [
    loadConversations,
    reportError
  ]);

  const markPendingMessageFailed = useCallback((pendingMessage: IPendingMessage): void => {
    const {
      clientMsgId, conversationId
    } = pendingMessage;

    const cached = conversationCacheRef.current.get(conversationId);

    if (cached) {
      writeConversationCache(conversationId, {
        messages: markMessageFailed(cached.messages, clientMsgId)
      });
    }

    if (selectedConversationRef.current === conversationId) {
      setMessages(currentMessages => {
        return markMessageFailed(currentMessages, clientMsgId);
      });
    }
  }, [
    conversationCacheRef,
    writeConversationCache
  ]);

  const sendMessageByHttp = useCallback(async (pendingMessage: IPendingMessage): Promise<void> => {
    setSending(true);

    try {

      // HTTP 发送是 WebSocket 不可用或 ack 超时后的兜底路径，必须复用同一个 client_msg_id。
      const response = await dataSendMessage({
        client_msg_id: pendingMessage.clientMsgId,
        content: pendingMessage.content || {},
        conversation_id: pendingMessage.conversationId,
        message_type: pendingMessage.messageType || "text"
      });

      const confirmed = unavailableMessageIdsRef.current.has(response.id) ? {
        ...response,
        status: "recalled"
      } : response;

      const cached = conversationCacheRef.current.get(pendingMessage.conversationId);

      if (cached) {
        writeConversationCache(pendingMessage.conversationId, {
          messages: mergeMessage(cached.messages, confirmed)
        });
      }

      if (selectedConversationRef.current === pendingMessage.conversationId) {
        setMessages(currentMessages => {
          return mergeMessage(currentMessages, confirmed);
        });
      }

      setConversations(currentConversations => {
        return updateConversationSummary(currentConversations, confirmed, {
          activeConversationId: document.visibilityState === "visible" && historyConversationRef.current !== selectedConversationRef.current
            ? selectedConversationRef.current
            : null,
          currentUserId: currentUser?.id
        });
      });
    } catch (error) {
      markPendingMessageFailed(pendingMessage);
      reportError(error, "消息发送失败");
    } finally {
      setSending(false);
    }
  }, [
    conversationCacheRef,
    currentUser?.id,
    markPendingMessageFailed,
    reportError,
    writeConversationCache
  ]);

  const loadDevices = useCallback(async (): Promise<void> => {
    if (isLoggingOutRef.current) {
      return;
    }

    const deviceList = await dataDeviceList();

    if (isLoggingOutRef.current) {
      return;
    }

    setDevices(deviceList);
  }, []);

  const upsertCurrentDevice = useCallback(async (showSuccess: boolean, userId = currentUser?.id): Promise<void> => {
    if (!userId || isLoggingOutRef.current) {
      return;
    }

    try {

      // 设备 data 允许后端透传 JSON，前端保留平台和本地 deviceId 便于调试多端在线。
      await dataUpsertDevice({
        data: {
          app_version: "1.0.0",
          device_id: deviceId,
          platform: getDevicePlatform()
        },
        user_id: userId
      });

      if (isLoggingOutRef.current) {
        return;
      }

      await loadDevices();

      if (showSuccess && !isLoggingOutRef.current) {
        message.success("当前设备已上报");
      }
    } catch (error) {
      if (showSuccess) {
        reportError(error, "上报设备失败");
      }
    }
  }, [
    currentUser?.id,
    deviceId,
    loadDevices,
    message,
    reportError
  ]);

  const loadPresence = useCallback(async (userList: IDataListUsers): Promise<void> => {
    if (isLoggingOutRef.current) {
      return;
    }

    const userIds = userList.
        map(user => {
          return user.id;
        }).
        filter((userId): userId is number => {
          return Boolean(userId);
        });

    if (userIds.length === 0) {
      return;
    }

    const presenceList: IDataPresence[] = [];

    // 按页查询在线状态，避免为大型通讯录一次发送巨大的 ID 列表。
    for (let offset = 0; offset < userIds.length && !isLoggingOutRef.current; offset += 200) {

      // 顺序查询批次，避免大型通讯录重连时对服务端同时发出大量在线请求。
      // eslint-disable-next-line no-await-in-loop
      presenceList.push(...await dataBatchPresence({
        user_ids: userIds.slice(offset, offset + 200)
      }));
    }

    if (isLoggingOutRef.current) {
      return;
    }

    setPresences(Object.fromEntries(presenceList.map(item => {
      return [
        item.user_id,
        item
      ];
    })));
  }, []);

  const refreshAllUserList = useCallback((refreshPresence = false): Promise<IDataListUsers | null> => {
    if (isLoggingOutRef.current) {
      return Promise.resolve(null);
    }

    if (userListRefreshInFlightRef.current) {
      return userListRefreshInFlightRef.current;
    }

    const refreshTask = (async (): Promise<IDataListUsers | null> => {

      // 只有 all=true 的 /api/users 全量通讯录请求，才参与自动及时刷新。
      const userList = await dataListAllUsers();

      if (isLoggingOutRef.current) {
        return null;
      }

      const hasChanged = applyUserList(userList);

      if (hasChanged || refreshPresence) {
        await loadPresence(userList);
      }

      return userList;
    })();

    userListRefreshInFlightRef.current = refreshTask;

    return refreshTask.finally(() => {
      if (userListRefreshInFlightRef.current === refreshTask) {
        userListRefreshInFlightRef.current = null;
      }
    });
  }, [
    applyUserList,
    loadPresence
  ]);

  const loadInitialData = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    setErrorNotice("");

    try {

      // 首页首屏需要三个互不依赖的数据源；并发加载能减少进入工作台的等待时间。
      const [
        userData,
        ,
        userList
      ] = await Promise.all([
        dataGetCurrentUser(),
        loadConversations(),
        dataListAllUsers()
      ]);

      if (isLoggingOutRef.current) {
        return false;
      }

      setCurrentUser(userData);
      applyUserList(userList, true);

      // 在线状态和设备上报不阻塞首屏；设备上报成功后会顺带刷新设备列表。
      void loadPresence(userList).catch(error => {
        reportError(error, "在线状态加载失败");
      });
      void upsertCurrentDevice(false, userData.id);
    } catch (error) {
      if (isLoggingOutRef.current) {
        return false;
      }

      reportError(error, "工作台数据加载失败");

      return false;
    } finally {
      if (!isLoggingOutRef.current) {
        setLoading(false);
      }
    }

    return true;
  }, [
    loadConversations,
    loadPresence,
    applyUserList,
    reportError,
    upsertCurrentDevice
  ]);

  const handleSearchTextChange = useCallback((value: string): void => {
    setSearchText(value);

    if (!value.trim()) {
      messageSearchRequestRef.current += 1;
      submittedSearchRef.current = "";
      setSearching(false);
      setSearchHasMore(false);
      setSearchResults([]);
    }
  }, []);

  const closeUnavailableConversation = useCallback((conversationId: number): void => {
    conversationCacheRef.current.delete(conversationId);

    if (selectedConversationRef.current !== conversationId) {
      return;
    }

    activeConversationRequestRef.current += 1;
    preloadedConversationIdRef.current = null;
    selectedConversationRef.current = null;
    historyConversationRef.current = null;
    searchTargetRef.current = null;
    nextBeforeMessageIdRef.current = null;
    setConversationOpening(false);
    setMessageLoading(false);
    setContactListVisible(true);
    setMessageFocusId(null);
    setActiveConversationId(null);
    setActiveConversation(null);
    setMessages([]);
    setHasMoreMessages(false);
    handleSearchTextChange("");
    setDetailsOpen(false);
    setMemberModalOpen(false);
    setProfileModalOpen(false);
    setDraftText("");
    navigate("/", {
      replace: true
    });
  }, [
    conversationCacheRef,
    handleSearchTextChange,
    navigate
  ]);

  const markConversationMessagesRead = useCallback((
      conversationId: number,
      lastMessageId: number,
      receiptMessageIds: number[]
  ): void => {
    void dataMarkConversationRead({
      conversation_id: conversationId,
      last_read_message_id: lastMessageId,
      receipt_message_ids: receiptMessageIds
    }).
        then(readState => {
          setConversations(currentConversations => {
            return updateConversationUnreadState(currentConversations, readState);
          });
        }).
        catch(error => {
          reportError(error, "标记会话已读失败");
        });
  }, [
    reportError
  ]);

  const markHistoryMessagesRead = useCallback((messageIds: number[]): void => {
    if (messageIds.length === 0) {
      return;
    }

    // 搜索历史窗口可跨过未读消息；单条回执不会移动会话游标。
    void Promise.all(messageIds.map(messageId => {
      return dataMarkMessageRead({
        message_id: messageId
      });
    })).catch(error => {
      reportError(error, "标记消息已读失败");
    });
  }, [
    reportError
  ]);

  const loadActiveConversation = useCallback(async (conversationId: number): Promise<boolean> => {
    if (selectedConversationRef.current !== conversationId) {
      return false;
    }

    const target = searchTargetRef.current?.conversationId === conversationId ? searchTargetRef.current : null;

    const startingCache = conversationCacheRef.current.get(conversationId);

    const knownCacheIds = (startingCache?.messages ?? []).filter(item => {
      return item.id > 0;
    }).slice(-1000).map(item => {
      return item.id;
    });

    const startingMessageId = knownCacheIds.at(-1) ?? 0;

    const requestSequence = activeConversationRequestRef.current + 1;

    activeConversationRequestRef.current = requestSequence;

    const hasCachedConversation = !target && applyConversationCache(conversationId);

    const pendingConversationSummary = conversationsRef.current.find(conversation => {
      return conversation.id === conversationId;
    });

    if (!hasCachedConversation && pendingConversationSummary) {
      setActiveConversation(pendingConversationSummary);
    }

    setMessageLoading(!hasCachedConversation);

    try {
      const [
        detail,
        messagePage
      ] = await Promise.all([
        dataConversationDetail({
          conversation_id: conversationId
        }),
        dataMessageList({
          around_id: target?.id,
          conversation_id: conversationId,
          known_ids: knownCacheIds.length > 0 ? knownCacheIds : undefined,
          limit: 30
        })
      ]);

      if (activeConversationRequestRef.current !== requestSequence) {
        return false;
      }

      rememberUnavailableMessages(messagePage.unavailable_ids ?? []);

      const unavailable = unavailableMessageIdsRef.current;

      const validatedCachedIds = new Set(knownCacheIds);

      const latestPage = sortMessagesById(messagePage.items.filter(item => {
        return !unavailable.has(item.id);
      }));

      const cached = conversationCacheRef.current.get(conversationId);

      const oldest = messagePage.next_before_id || null;

      const newest = messagePage.items[0]?.id ?? null;

      const previousFirst = startingCache?.snapshotFirstMessageId;

      const previousLast = startingCache?.snapshotLastMessageId;

      // 实时缓存可能包含不连续的消息。只有与 HTTP 已验证的消息区间重叠时，才能接上旧历史。
      const overlapsSnapshot = oldest !== null && previousFirst != null && previousLast != null &&
        oldest >= previousFirst && oldest <= previousLast &&
        validatedCachedIds.has(oldest) && !unavailable.has(oldest);

      const previousPage = (cached?.messages ?? []).filter(item => {
        return overlapsSnapshot && item.id >= previousFirst && item.id < oldest &&
          validatedCachedIds.has(item.id) && !unavailable.has(item.id);
      });

      const nextMessages = target ? latestPage : mergeMessagePage([
        ...previousPage,
        ...(cached?.messages ?? []).filter(item => {
          if (item.id <= 0) {
            return !item.client_msg_id || latestPage.every(saved => {
              return !(saved.sender_id === item.sender_id && saved.client_msg_id === item.client_msg_id);
            });
          }

          return item.id > (newest ?? 0) && item.status === "normal" && !unavailable.has(item.id) &&
            (item.id > startingMessageId || validatedCachedIds.has(item.id));
        })
      ], latestPage);

      const conversationSummary = conversationsRef.current.find(conversation => {
        return conversation.id === conversationId;
      });

      const nextConversation = {
        ...conversationSummary,
        ...detail
      };

      const retainedFirst = target ? null : previousPage[0]?.id ?? null;

      const nextBeforeMessageId = retainedFirst ?? oldest;

      const hasMore = retainedFirst === null
        ? messagePage.has_more
        : Boolean(startingCache?.hasMoreMessages || (previousFirst != null && retainedFirst > previousFirst));

      historyConversationRef.current = target ? conversationId : null;

      if (!target) {
        writeConversationCache(conversationId, {
          conversation: nextConversation,
          hasMoreMessages: hasMore,
          isLoaded: true,
          messages: nextMessages,
          nextBeforeMessageId,
          snapshotFirstMessageId: nextBeforeMessageId,
          snapshotLastMessageId: newest
        });
      }

      setActiveConversation(nextConversation);
      setMessages(nextMessages);
      setMessageFocusId(target?.id ?? null);

      if (target && searchTargetRef.current === target) {
        searchTargetRef.current = null;
      }

      setHasMoreMessages(hasMore);
      nextBeforeMessageIdRef.current = nextBeforeMessageId;

      if (document.visibilityState === "visible") {
        if (target) {
          markHistoryMessagesRead(getReceiptMessageIds(latestPage.filter(item => {
            return item.id === target.id;
          }), currentUser?.id));
        } else if (latestPage.length > 0 && newest !== null) {
          markConversationMessagesRead(conversationId, newest, getReceiptMessageIds(latestPage, currentUser?.id));
        }
      }

      return true;
    } catch (error) {
      if (activeConversationRequestRef.current === requestSequence) {
        const status = (error as { response?: { status?: number };
code?: number; })?.response?.status ??
          (error as { code?: number })?.code;

        if (status === 404 && target && searchTargetRef.current === target) {
          searchTargetRef.current = null;
          reportError(error, "目标消息已不可用");

          return loadActiveConversation(conversationId);
        }

        if (status === 403 || status === 404) {
          closeUnavailableConversation(conversationId);
        }

        reportError(error, "会话详情或消息加载失败");
      }

      return false;
    } finally {
      if (activeConversationRequestRef.current === requestSequence) {
        setMessageLoading(false);
      }
    }
  }, [
    applyConversationCache,
    closeUnavailableConversation,
    conversationCacheRef,
    currentUser?.id,
    markConversationMessagesRead,
    markHistoryMessagesRead,
    rememberUnavailableMessages,
    reportError,
    writeConversationCache
  ]);

  const handleLoadMoreMessages = useCallback(async (): Promise<void> => {
    const beforeId = nextBeforeMessageIdRef.current;

    if (!activeConversationId || !beforeId || !hasMoreMessages || loadingMoreMessages) {
      return;
    }

    const requestSequence = activeConversationRequestRef.current;

    const historyMode = historyConversationRef.current === activeConversationId;

    setLoadingMoreMessages(true);

    try {
      const messagePage = await dataMessageList({
        before_id: beforeId,
        conversation_id: activeConversationId,
        limit: 30
      });

      if (activeConversationRequestRef.current !== requestSequence || selectedConversationRef.current !== activeConversationId ||
        nextBeforeMessageIdRef.current !== beforeId || (historyConversationRef.current === activeConversationId) !== historyMode) {
        return;
      }

      const nextBeforeMessageId = messagePage.next_before_id || null;

      const page = messagePage.items.filter(item => {
        return !unavailableMessageIdsRef.current.has(item.id);
      });

      setMessages(currentMessages => {
        return mergeMessagePage(currentMessages, page);
      });
      setHasMoreMessages(messagePage.has_more);
      nextBeforeMessageIdRef.current = nextBeforeMessageId;

      if (!historyMode && nextBeforeMessageId !== null) {
        writeConversationCache(activeConversationId, {
          snapshotFirstMessageId: nextBeforeMessageId
        });
      }

      if (document.visibilityState === "visible" && page.length > 0) {
        const receiptMessageIds = getReceiptMessageIds(page, currentUser?.id);

        if (historyMode) {
          markHistoryMessagesRead(receiptMessageIds);
        } else if (receiptMessageIds.length > 0) {
          markConversationMessagesRead(activeConversationId, page[0].id, receiptMessageIds);
        }
      }
    } catch (error) {
      reportError(error, "加载更早消息失败");
    } finally {
      setLoadingMoreMessages(false);
    }
  }, [
    activeConversationId,
    currentUser?.id,
    hasMoreMessages,
    loadingMoreMessages,
    markConversationMessagesRead,
    markHistoryMessagesRead,
    reportError,
    writeConversationCache
  ]);

  const handleSelectConversation = useCallback(async (conversationId: number): Promise<void> => {
    if (selectedConversationRef.current === conversationId && historyConversationRef.current === conversationId) {
      await loadActiveConversation(conversationId);

      return;
    }

    if (selectedConversationRef.current !== conversationId) {
      setDraftText("");
      setMessageFocusId(null);
    }

    selectedConversationRef.current = conversationId;
    activeConversationRequestRef.current += 1;

    // 消息搜索结果只属于发起搜索时的会话；切换会话前立即清空，避免路由
    // 更新和异步详情加载之间短暂展示上一会话的内容。
    handleSearchTextChange("");

    const hasCachedConversation = applyConversationCache(conversationId);

    const conversationSummary = conversationsRef.current.find(conversation => {
      return conversation.id === conversationId;
    });

    if (hasCachedConversation) {
      setMessageLoading(false);
    } else {
      if (conversationSummary) {
        setActiveConversation(conversationSummary);
      }

      setMessageLoading(true);
      setMessages([]);
      setHasMoreMessages(false);
      nextBeforeMessageIdRef.current = null;
    }

    if (isMobileWorkbenchViewport()) {
      if (hasCachedConversation) {
        preloadedConversationIdRef.current = conversationId;
        setConversationOpening(false);
        setActiveConversationId(conversationId);
        setContactListVisible(false);
        navigate(`/conversations/${conversationId}`);
        void loadActiveConversation(conversationId);

        return;
      }

      setConversationOpening(true);

      const loaded = await loadActiveConversation(conversationId);

      if (!loaded) {
        setConversationOpening(false);

        return;
      }

      preloadedConversationIdRef.current = conversationId;
      setActiveConversationId(conversationId);
      setContactListVisible(false);
      navigate(`/conversations/${conversationId}`);
      window.requestAnimationFrame(() => {
        setConversationOpening(false);
      });

      return;
    }

    setContactListVisible(false);
    setActiveConversationId(conversationId);
    navigate(`/conversations/${conversationId}`);
  }, [
    applyConversationCache,
    handleSearchTextChange,
    loadActiveConversation,
    navigate
  ]);

  const handleReturnToLatest = useCallback(async (): Promise<void> => {
    const conversationId = selectedConversationRef.current;

    if (conversationId) {
      searchTargetRef.current = null;
      await loadActiveConversation(conversationId);
    }
  }, [
    loadActiveConversation
  ]);

  const handleBackToContactList = useCallback((): void => {
    selectedConversationRef.current = null;
    historyConversationRef.current = null;
    setMessageFocusId(null);
    activeConversationRequestRef.current += 1;
    setConversationOpening(false);
    setContactListVisible(true);
    setActiveConversationId(null);
    navigate("/");
  }, [
    navigate
  ]);

  const handleRefresh = useCallback(async (): Promise<void> => {
    try {
      const refreshed = await loadInitialData();

      if (!refreshed) {
        return;
      }

      if (activeConversationId && !await loadActiveConversation(activeConversationId)) {
        return;
      }

      message.success("已刷新会话数据");
    } catch (error) {
      reportError(error, "刷新会话失败");
    }
  }, [
    activeConversationId,
    loadActiveConversation,
    loadInitialData,
    message,
    reportError
  ]);

  const handleCreateDirect = useCallback(async (): Promise<void> => {
    if (!selectedDirectUserId) {
      message.warning("请选择一个用户");

      return;
    }

    try {
      const conversation = await dataCreateDirectConversation({
        target_user_id: selectedDirectUserId
      });

      setDirectModalOpen(false);
      setSelectedDirectUserId(null);
      await loadConversations();
      await handleSelectConversation(conversation.id);
    } catch (error) {
      reportError(error, "创建单聊失败");
    }
  }, [
    handleSelectConversation,
    loadConversations,
    message,
    reportError,
    selectedDirectUserId
  ]);

  const handleCreateDirectWithUser = useCallback(async (userId: number): Promise<void> => {
    try {
      const conversation = await dataCreateDirectConversation({
        target_user_id: userId
      });

      await loadConversations();
      await handleSelectConversation(conversation.id);
    } catch (error) {
      reportError(error, "创建单聊失败");
    }
  }, [
    handleSelectConversation,
    loadConversations,
    reportError
  ]);

  const handleOpenGroupCreate = useCallback((): void => {
    groupCreateRequestRef.current = null;
    groupForm.setFieldsValue({
      avatarUrl: "",
      memberIds: [],
      title: ""
    });
    setGroupModalOpen(true);
  }, [
    groupForm
  ]);

  const handleCreateGroup = useCallback(async (): Promise<void> => {
    if (groupCreateInFlightRef.current) {
      return;
    }

    groupCreateInFlightRef.current = true;
    setGroupCreating(true);

    try {
      const values = await groupForm.validateFields();

      // 保留同一次建群操作的请求 ID。若请求超时但已经入库，重试会返回同一个群。
      const fingerprint = JSON.stringify(values);

      if (groupCreateRequestRef.current?.fingerprint !== fingerprint) {
        groupCreateRequestRef.current = {
          fingerprint,
          id: createClientMessageId()
        };
      }

      const conversation = await dataCreateGroupConversation({
        avatar_url: values.avatarUrl,
        member_ids: values.memberIds,
        request_id: groupCreateRequestRef.current.id,
        title: values.title
      });

      groupCreateRequestRef.current = null;
      groupForm.resetFields();
      setGroupModalOpen(false);
      await loadConversations();
      await handleSelectConversation(conversation.id);
    } catch (error) {
      reportError(error, "创建群聊失败");
    } finally {
      groupCreateInFlightRef.current = false;
      setGroupCreating(false);
    }
  }, [
    groupForm,
    handleSelectConversation,
    loadConversations,
    reportError
  ]);

  const handleUploadGroupAvatar = useCallback(async (file: File, target: "create" | "profile"): Promise<void> => {
    if (!file.type.startsWith("image/")) {
      message.warning("请选择图片文件");

      return;
    }

    setGroupAvatarUploading(true);

    try {
      const resource = await dataUploadResource({
        file,
        purpose: "avatar",
        type: "image"
      });

      const targetForm = target === "create" ? groupForm : profileForm;

      targetForm.setFieldValue("avatarUrl", resource.url);
      message.success("群头像上传成功");
    } catch (error) {
      reportError(error, "群头像上传失败");
    } finally {
      setGroupAvatarUploading(false);
    }
  }, [
    groupForm,
    message,
    profileForm,
    reportError
  ]);

  const handleAddMembers = useCallback(async (): Promise<void> => {
    if (!activeConversationId) {
      message.warning("请先选择一个群聊");

      return;
    }

    try {
      const values = await addMemberForm.validateFields();

      await dataAddGroupMembers({
        conversation_id: activeConversationId,
        user_ids: values.userIds
      });

      addMemberForm.resetFields();
      setMemberModalOpen(false);
      await loadConversations();
      await loadActiveConversation(activeConversationId);
      message.success("已添加群成员");
    } catch (error) {
      reportError(error, "添加群成员失败");
    }
  }, [
    activeConversationId,
    addMemberForm,
    loadActiveConversation,
    loadConversations,
    message,
    reportError
  ]);

  const handleOpenGroupProfile = useCallback((): void => {
    profileForm.setFieldsValue({
      avatarUrl: activeConversation?.avatar_url || "",
      title: activeConversation?.title || ""
    });
    setProfileModalOpen(true);
  }, [
    activeConversation?.avatar_url,
    activeConversation?.title,
    profileForm
  ]);

  const handleUpdateGroupProfile = useCallback(async (): Promise<void> => {
    if (!activeConversationId) {
      message.warning("请先选择一个群聊");

      return;
    }

    try {
      const values = await profileForm.validateFields();

      const response = await dataUpdateGroupProfile({
        avatar_url: values.avatarUrl,
        conversation_id: activeConversationId,
        title: values.title
      });

      const updatedConversation: IDataConversation = {
        ...activeConversation,
        ...response
      };

      setActiveConversation(updatedConversation);
      writeConversationCache(activeConversationId, {
        conversation: updatedConversation
      });
      setProfileModalOpen(false);
      await loadConversations();
      message.success("群资料已更新");
    } catch (error) {
      reportError(error, "更新群资料失败");
    }
  }, [
    activeConversation,
    activeConversationId,
    loadConversations,
    message,
    profileForm,
    reportError,
    writeConversationCache
  ]);

  const handleRemoveMember = useCallback(async (userId: number): Promise<void> => {
    if (!activeConversationId) {
      message.warning("请先选择一个群聊");

      return;
    }

    try {
      await dataRemoveGroupMember({
        conversation_id: activeConversationId,
        user_id: userId
      });

      await loadConversations();
      await loadActiveConversation(activeConversationId);
      message.success("成员已移除");
    } catch (error) {
      reportError(error, "移除群成员失败");
    }
  }, [
    activeConversationId,
    loadActiveConversation,
    loadConversations,
    message,
    reportError
  ]);

  const handleUpdateMemberRole = useCallback(async (userId: number, role: string): Promise<void> => {
    if (!activeConversationId) {
      message.warning("请先选择一个群聊");

      return;
    }

    try {
      await dataUpdateMemberRole({
        conversation_id: activeConversationId,
        role,
        user_id: userId
      });

      await loadActiveConversation(activeConversationId);
      message.success("成员角色已更新");
    } catch (error) {
      reportError(error, "更新成员角色失败");
    }
  }, [
    activeConversationId,
    loadActiveConversation,
    message,
    reportError
  ]);

  const handleLeaveGroup = useCallback(async (): Promise<void> => {
    if (!activeConversationId) {
      message.warning("请先选择一个群聊");

      return;
    }

    try {
      await dataLeaveGroup({
        conversation_id: activeConversationId
      });

      await loadConversations();
      setActiveConversationId(null);
      navigate("/");
      message.success("已退出群聊");
    } catch (error) {
      reportError(error, "退出群聊失败");
    }
  }, [
    activeConversationId,
    loadConversations,
    message,
    navigate,
    reportError
  ]);

  const sendOptimisticMessage = useCallback(async (
      content: IDataMessage["content"],
      messageType: IDataMessage["message_type"] = "text"
  ): Promise<void> => {
    if (!activeConversationId || !currentUser?.id || !content) {
      return;
    }

    const clientMsgId = createClientMessageId();

    const requestId = `message-${clientMsgId}`;

    const pendingMessage: IPendingMessage = {
      clientMsgId,
      content,
      conversationId: activeConversationId,
      messageType: messageType || "text"
    };

    const localMessage = createLocalSendingMessage({
      clientMsgId,
      content,
      conversationId: activeConversationId,
      messageType: messageType || "text",
      senderId: currentUser.id
    });

    // 先乐观插入本地消息，保证回车后界面即时响应。
    setSending(true);
    const cache = conversationCacheRef.current.get(activeConversationId);

    if (cache) {
      writeConversationCache(activeConversationId, {
        messages: mergeMessage(cache.messages, localMessage)
      });
    }

    if (selectedConversationRef.current === activeConversationId) {
      setMessages(currentMessages => {
        return mergeMessage(currentMessages, localMessage);
      });
    }

    const sentByWebSocket = sendJson({
      payload: {
        client_msg_id: clientMsgId,
        content,
        conversation_id: activeConversationId,
        message_type: messageType || "text"
      },
      request_id: requestId,
      type: "message.send"
    });

    if (sentByWebSocket) {

      // 超过 ack 等待时间后走 HTTP 兜底，避免消息一直卡在 sending。
      pendingMessage.timeoutId = window.setTimeout(() => {
        const timedOutMessage = clearPendingMessage(requestId);

        if (timedOutMessage) {
          void sendMessageByHttp(timedOutMessage);
        }
      }, MESSAGE_ACK_TIMEOUT_MS);
      pendingMessagesRef.current[requestId] = pendingMessage;

      return;
    }

    await sendMessageByHttp(pendingMessage);
  }, [
    activeConversationId,
    clearPendingMessage,
    conversationCacheRef,
    currentUser?.id,
    pendingMessagesRef,
    sendMessageByHttp,
    sendJson,
    writeConversationCache
  ]);

  const handleSendMessage = useCallback(async (): Promise<void> => {
    const trimmedText = draftText.trim();

    if (!trimmedText) {
      return;
    }

    setDraftText("");
    await sendOptimisticMessage({
      text: trimmedText
    }, "text");
  }, [
    draftText,
    sendOptimisticMessage
  ]);

  const handleSendResource = useCallback(async (file: File): Promise<void> => {
    if (!activeConversationId) {
      message.warning("请先选择一个会话");

      return;
    }

    const resourceType = pickUploadResourceType(file);

    if (!resourceType) {
      message.warning("当前只支持发送 jpg、png、gif、webp、mp4、mov、webm");

      return;
    }

    if (file.size >= 100 * 1024 * 1024) {
      message.warning("文件大小必须小于 100 MB");

      return;
    }

    setResourceUploading(true);

    try {
      const resource = await dataUploadResource({
        conversation_id: activeConversationId,
        file,
        purpose: "attachment",
        type: resourceType
      });

      await sendOptimisticMessage({
        name: file.name,
        size: file.size,
        type: resource.type,
        url: resource.url
      }, resource.type === "image" ? "image" : "file");
    } catch (error) {
      reportError(error, "文件发送失败");
    } finally {
      setResourceUploading(false);
    }
  }, [
    activeConversationId,
    message,
    reportError,
    sendOptimisticMessage
  ]);

  const handleRetryMessage = useCallback(async (messageItem: IDataMessage): Promise<void> => {
    if (
      !messageItem.client_msg_id ||
      messageItem.status !== "failed" ||
      !messageItem.content ||
      ![
        "file",
        "image",
        "text"
      ].includes(messageItem.message_type || "text")
    ) {
      return;
    }

    setMessages(currentMessages => {
      return currentMessages.map(item => {
        return item.client_msg_id === messageItem.client_msg_id ? {
          ...item,
          status: "sending"
        } : item;
      });
    });

    await sendMessageByHttp({
      clientMsgId: messageItem.client_msg_id,
      content: messageItem.content,
      conversationId: messageItem.conversation_id,
      messageType: messageItem.message_type || "text"
    });
  }, [
    sendMessageByHttp
  ]);

  const handleRecallMessage = useCallback(async (messageItem: IDataMessage): Promise<void> => {
    if (
      !messageItem.id ||
      messageItem.id <= 0 ||
      messageItem.sender_id !== currentUser?.id ||
      messageItem.status !== "normal"
    ) {
      return;
    }

    try {
      await dataRecallMessage({
        message_id: messageItem.id
      });

      rememberUnavailableMessages([
        messageItem.id
      ]);

      setMessages(currentMessages => {
        return currentMessages.filter(item => {
          return item.id !== messageItem.id;
        });
      });
      setSearchResults(currentResults => {
        return currentResults.filter(item => {
          return item.id !== messageItem.id;
        });
      });

      await loadConversations();
      message.success("消息已撤回");
    } catch (error) {
      reportError(error, "撤回消息失败");
    }
  }, [
    currentUser?.id,
    loadConversations,
    message,
    rememberUnavailableMessages,
    reportError
  ]);

  const handleSearch = useCallback(async (query: string, loadMore = false): Promise<void> => {
    const keyword = query.trim();

    if (!keyword) {
      handleSearchTextChange(query);

      return;
    }

    if (loadMore && (keyword !== submittedSearchRef.current || searchResults.length === 0)) {
      return;
    }

    if (!loadMore) {
      setSearchHasMore(false);
      setSearchResults([]);
      submittedSearchRef.current = keyword;
    }

    const requestSequence = messageSearchRequestRef.current + 1;

    messageSearchRequestRef.current = requestSequence;

    setSearching(true);

    try {
      const results = await dataMessageSearch({
        before_id: loadMore ? searchResults.at(-1)?.id : undefined,
        conversation_id: activeConversationId || undefined,
        keyword,
        limit: 20
      });

      if (messageSearchRequestRef.current !== requestSequence) {
        return;
      }

      setSearchResults(previous => {
        return (loadMore ? [
          ...previous,
          ...results
        ] : results);
      });
      setSearchHasMore(results.length === 20);

      if (results.length === 0 && !loadMore) {
        message.info("未找到相关消息");
      }
    } catch (error) {
      if (messageSearchRequestRef.current !== requestSequence) {
        return;
      }

      reportError(error, "消息搜索失败");
    } finally {
      if (messageSearchRequestRef.current === requestSequence) {
        setSearching(false);
      }
    }
  }, [
    activeConversationId,
    handleSearchTextChange,
    message,
    reportError,
    searchResults
  ]);

  const handleOpenSearchResult = useCallback((messageItem: IDataMessage): void => {
    handleSearchTextChange("");
    searchTargetRef.current = {
      conversationId: messageItem.conversation_id,
      id: messageItem.id
    };

    if (selectedConversationRef.current === messageItem.conversation_id) {
      void loadActiveConversation(messageItem.conversation_id);

      return;
    }

    void handleSelectConversation(messageItem.conversation_id);
  }, [
    handleSearchTextChange,
    handleSelectConversation,
    loadActiveConversation
  ]);

  const handleUpsertDevice = useCallback(async (): Promise<void> => {
    await upsertCurrentDevice(true);
  }, [
    upsertCurrentDevice
  ]);

  const handleDeleteDevice = useCallback(async (targetDeviceId: string): Promise<void> => {
    try {
      await dataDeleteDevice(targetDeviceId);

      await loadDevices();
    } catch (error) {
      reportError(error, "删除设备失败");
    }
  }, [
    loadDevices,
    reportError
  ]);

  const handleLogout = useCallback(async (): Promise<void> => {
    isLoggingOutRef.current = true;

    if (refreshConversationsTimerRef.current) {
      window.clearTimeout(refreshConversationsTimerRef.current);
      refreshConversationsTimerRef.current = null;
    }

    setErrorNotice("");
    clearSession();

    // 媒体凭据为 HttpOnly，退出时由服务端清除。网络失败仍应完成本地退出。
    await clearMediaSession().catch(() => {
      return undefined;
    });
    navigate("/login", {
      replace: true
    });
  }, [
    navigate
  ]);

  const reconcileRealtimeSnapshots = useCallback((): Promise<void> => {

    if (isLoggingOutRef.current) {
      return Promise.resolve();
    }

    // 重连和 visibilitychange 可能同时触发；共享同一个任务可以避免重复拉取整套 HTTP 快照。
    if (reconcileInFlightRef.current) {
      return reconcileInFlightRef.current;
    }

    const reconcileTask = (async (): Promise<void> => {
      try {
        const [
          refreshedConversations,
          userList
        ] = await Promise.all([
          loadConversations(),
          dataListAllUsers()
        ]);

        if (isLoggingOutRef.current) {
          return;
        }

        applyUserList(userList, true);
        await loadPresence(userList);

        const conversationId = selectedConversationRef.current;

        if (conversationId && !isLoggingOutRef.current &&
          (historyConversationRef.current !== conversationId || refreshedConversations.every(item => {
            return item.id !== conversationId;
          }))) {
          await loadActiveConversation(conversationId);
        }
      } catch (error) {
        reportError(error, "实时状态校准失败");
      }
    })();

    reconcileInFlightRef.current = reconcileTask;

    return reconcileTask.finally(() => {
      if (reconcileInFlightRef.current === reconcileTask) {
        reconcileInFlightRef.current = null;
      }
    });
  }, [
    loadActiveConversation,
    loadConversations,
    loadPresence,
    applyUserList,
    reportError
  ]);

  const reconcileChangedConversation = useCallback(async (conversationId: number): Promise<void> => {
    if (isLoggingOutRef.current) {
      return;
    }

    try {
      const refreshedConversations = await loadConversations();

      if (isLoggingOutRef.current) {
        return;
      }

      const remainsAccessible = refreshedConversations.some(conversation => {
        return conversation.id === conversationId;
      });

      if (!remainsAccessible) {
        closeUnavailableConversation(conversationId);

        return;
      }

      if (selectedConversationRef.current === conversationId && historyConversationRef.current !== conversationId) {
        await loadActiveConversation(conversationId);
      }
    } catch (error) {
      reportError(error, "同步会话变更失败");
    }
  }, [
    closeUnavailableConversation,
    loadActiveConversation,
    loadConversations,
    reportError
  ]);

  useEffect(() => {
    isLoggingOutRef.current = false;

    void loadInitialData();
  }, [
    loadInitialData
  ]);

  useEffect(() => {
    if (wsStatus !== "open") {
      return;
    }

    if (!hasOpenedWebSocketRef.current) {
      hasOpenedWebSocketRef.current = true;

      return;
    }

    void reconcileRealtimeSnapshots();
  }, [
    reconcileRealtimeSnapshots,
    wsStatus
  ]);

  useEffect(() => {
    const handleVisibilityChange = (): void => {
      if (document.visibilityState === "visible" && !isLoggingOutRef.current) {
        void reconcileRealtimeSnapshots();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [
    reconcileRealtimeSnapshots
  ]);

  useEffect(() => {
    if (!currentUser?.id) {
      return undefined;
    }

    const refreshTimer = window.setInterval(() => {
      if (document.visibilityState !== "visible" || isLoggingOutRef.current) {
        return;
      }

      // 周期校准补偿 Redis、慢连接或短暂断网期间可能丢失的通知。
      void reconcileRealtimeSnapshots();
    }, USER_LIST_REFRESH_INTERVAL_MS);

    return () => {
      window.clearInterval(refreshTimer);
    };
  }, [
    currentUser?.id,
    reconcileRealtimeSnapshots
  ]);

  useEffect(() => {
    const parsedConversationId = params.conversationId ? Number(params.conversationId) : null;

    const routeConversationId = parsedConversationId && Number.isSafeInteger(parsedConversationId) && parsedConversationId > 0 ? parsedConversationId : null;

    setContactListVisible(routeConversationId === null);
    handleSearchTextChange("");

    if (selectedConversationRef.current !== routeConversationId) {
      activeConversationRequestRef.current += 1;
      setDraftText("");
      setMessageFocusId(null);
    }

    selectedConversationRef.current = routeConversationId;
    setActiveConversationId(currentConversationId => {
      if (routeConversationId === currentConversationId) {
        return currentConversationId;
      }

      return routeConversationId;
    });
  }, [
    handleSearchTextChange,
    params.conversationId
  ]);

  useEffect(() => {
    if (activeConversationId) {
      if (preloadedConversationIdRef.current === activeConversationId) {
        preloadedConversationIdRef.current = null;

        return;
      }

      void loadActiveConversation(activeConversationId);
    } else {
      activeConversationRequestRef.current += 1;
      setActiveConversation(null);
      setDetailsOpen(false);
      setMessages([]);
      setHasMoreMessages(false);
      nextBeforeMessageIdRef.current = null;
    }
  }, [
    activeConversationId,
    loadActiveConversation
  ]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [
    messages
  ]);

  useEffect(() => {
    if (!activeConversationId || messageFocusId !== null || historyConversationRef.current === activeConversationId ||
      activeConversation?.id !== activeConversationId || !conversationCacheRef.current.has(activeConversationId)) {
      return;
    }

    writeConversationCache(activeConversationId, {
      conversation: activeConversation,
      hasMoreMessages,
      messages,
      nextBeforeMessageId: nextBeforeMessageIdRef.current
    });
  }, [
    activeConversation,
    activeConversationId,
    conversationCacheRef,
    hasMoreMessages,
    messageFocusId,
    messages,
    writeConversationCache
  ]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [
    conversations
  ]);

  useEffect(() => {
    usersRef.current = users;
  }, [
    users
  ]);

  useEffect(() => {
    if (isLoggingOutRef.current) {
      return;
    }

    if (!lastEvent) {
      return;
    }

    const handleEvent = (wsEvent: typeof lastEvent): void => {
      if (wsEvent?.type === "presence.changed") {
        const presence = pickWsPresence(wsEvent.payload);

        if (presence) {
          setPresences(currentPresences => {
            return mergePresence(currentPresences, presence);
          });

          const isKnownUser = usersRef.current.some(user => {
            return user.id === presence.user_id;
          });

          if (!isKnownUser) {
            void refreshAllUserList(true).catch(error => {
              reportError(error, "用户列表自动更新失败");
            });
          }
        }

        return;
      }

      if (wsEvent?.type === "conversation.unread.changed") {
        const unreadState = pickWsUnreadState(wsEvent.payload);

        if (unreadState) {
          setConversations(currentConversations => {
            return updateConversationUnreadState(currentConversations, unreadState);
          });
        }

        return;
      }

      if (wsEvent?.type === "conversation.changed") {
        const change = pickWsConversationChanged(wsEvent.payload);

        if (change) {
          const recalledId = change.message_id;

          if (recalledId) {
            rememberUnavailableMessages([
              recalledId
            ]);
            const cached = conversationCacheRef.current.get(change.conversation_id);

            if (cached) {
              writeConversationCache(change.conversation_id, {
                messages: cached.messages.filter(item => {
                  return item.id !== recalledId;
                })
              });
            }

            if (selectedConversationRef.current === change.conversation_id) {
              setMessages(current => {
                return current.filter(item => {
                  return item.id !== recalledId;
                });
              });
            }

            setSearchResults(current => {
              return current.filter(item => {
                return item.id !== recalledId;
              });
            });
          }

          void reconcileChangedConversation(change.conversation_id);
        }

        return;
      }

      if (wsEvent?.type === "error") {

        // 服务端返回 error 时优先定位对应 request_id，把本地 sending 消息标记失败。
        const pendingMessage = wsEvent.requestId ? clearPendingMessage(wsEvent.requestId) : null;

        if (pendingMessage) {
          markPendingMessageFailed(pendingMessage);
          setSending(false);
        }

        const errorMessage = getActionErrorMessage(wsEvent.payload, "消息发送失败");

        setErrorNotice(errorMessage);

        return;
      }

      const received = pickWsMessage(wsEvent?.payload);

      const realtimeMessage = received && unavailableMessageIdsRef.current.has(received.id) ? {
        ...received,
        status: "recalled"
      } : received;

      if (!realtimeMessage) {
        return;
      }

      if (wsEvent?.type === "message.ack") {

        // ack 只确认发送方本地消息；真正的广播还可能随后以 deliver 到达。
        const pendingByRequestId = wsEvent.requestId ? clearPendingMessage(wsEvent.requestId) : null;

        if (!pendingByRequestId) {
          const pendingByClientId = findPendingMessageByClientId(realtimeMessage.client_msg_id);

          if (pendingByClientId) {
            clearPendingMessage(pendingByClientId[0]);
          }
        }

        setSending(false);
        rememberAckedMessage(realtimeMessage);

        const cached = conversationCacheRef.current.get(realtimeMessage.conversation_id);

        if (cached) {
          writeConversationCache(realtimeMessage.conversation_id, {
            messages: mergeMessage(cached.messages, realtimeMessage)
          });
        }

        if (realtimeMessage.conversation_id === selectedConversationRef.current && historyConversationRef.current !== realtimeMessage.conversation_id) {
          setMessages(currentMessages => {
            return mergeMessage(currentMessages, realtimeMessage);
          });
        }

        return;
      }

      if (realtimeMessage.status === "recalled") {
        return;
      }

      const isRecentlyAcked = isRecentlyAckedMessage(realtimeMessage);

      const shouldRefreshIfMissing = !isRecentlyAcked && shouldRefreshForRealtimeMessage(wsEvent?.type, realtimeMessage, messagesRef.current);

      const cachedRealtimeConversation = conversationCacheRef.current.get(realtimeMessage.conversation_id);

      if (cachedRealtimeConversation?.isLoaded) {
        writeConversationCache(realtimeMessage.conversation_id, {
          messages: mergeMessage(cachedRealtimeConversation.messages, realtimeMessage)
        });
      }

      if (realtimeMessage.conversation_id === selectedConversationRef.current && historyConversationRef.current !== realtimeMessage.conversation_id) {
        setMessages(currentMessages => {
          return mergeMessage(currentMessages, realtimeMessage);
        });

        if (realtimeMessage.id > 0 && realtimeMessage.sender_id !== currentUser?.id && document.visibilityState === "visible") {
          void dataMarkConversationRead({
            conversation_id: realtimeMessage.conversation_id,
            last_read_message_id: realtimeMessage.id,
            receipt_message_ids: [
              realtimeMessage.id
            ]
          }).
              then(readState => {
                setConversations(currentConversations => {
                  return updateConversationUnreadState(currentConversations, readState);
                });
              }).
              catch(error => {
                reportError(error, "标记会话已读失败");
              });
        }
      }

      const conversationExists = conversationsRef.current.some(conversation => {
        return conversation.id === realtimeMessage.conversation_id;
      });

      setConversations(currentConversations => {
        return updateConversationSummary(currentConversations, realtimeMessage, {
          activeConversationId: document.visibilityState === "visible" && historyConversationRef.current !== selectedConversationRef.current
            ? selectedConversationRef.current
            : null,
          currentUserId: currentUser?.id
        });
      });

      if (!conversationExists && shouldRefreshIfMissing) {
        scheduleConversationRefresh("实时消息后刷新会话列表失败");
      }
    };

    for (const wsEvent of drainEvents()) {
      handleEvent(wsEvent);
    }
  }, [
    clearPendingMessage,
    conversationCacheRef,
    currentUser?.id,
    drainEvents,
    findPendingMessageByClientId,
    isRecentlyAckedMessage,
    lastEvent,
    markPendingMessageFailed,
    rememberAckedMessage,
    rememberUnavailableMessages,
    refreshAllUserList,
    reconcileChangedConversation,
    reportError,
    scheduleConversationRefresh,
    writeConversationCache
  ]);

  useEffect(() => {
    return () => {
      isLoggingOutRef.current = true;

      if (refreshConversationsTimerRef.current) {
        window.clearTimeout(refreshConversationsTimerRef.current);
      }

      for (const pendingMessage of Object.values(pendingMessagesRef.current)) {
        if (pendingMessage.timeoutId) {
          window.clearTimeout(pendingMessage.timeoutId);
        }
      }

      pendingMessagesRef.current = {};
    };
  }, [
    pendingMessagesRef
  ]);

  const state: IHomeWorkbenchState = {
    activeConversation,
    activeConversationId,
    activeTitle,
    contactListVisible,
    conversationOpening,
    conversations,
    currentUser,
    deviceId,
    devices,
    draftText,
    errorNotice,
    groupAvatarUploading,
    groupCreating,
    hasMoreMessages,
    loading,
    loadingMoreMessages,
    messageLoading,
    messageFocusId,
    messages,
    presences,
    resourceUploading,
    searchHasMore,
    searchResults,
    searching,
    searchText,
    selectedDirectUserId,
    sending,
    users,
    wsStatus
  };

  const dialogs: IHomeWorkbenchDialogs = {
    detailsOpen,
    devicesOpen,
    directModalOpen,
    groupModalOpen,
    memberModalOpen,
    profileModalOpen
  };

  const forms: IHomeWorkbenchForms = {
    addMemberForm,
    groupForm,
    profileForm
  };

  const actions: IHomeWorkbenchActions = {
    handleBackToContactList,
    clearErrorNotice: () => {
      return setErrorNotice("");
    },
    handleAddMembers,
    handleCreateDirect,
    handleCreateDirectWithUser,
    handleCreateGroup,
    handleDeleteDevice,
    handleLeaveGroup,
    handleLoadMoreMessages,
    handleOpenGroupCreate,
    handleOpenSearchResult,
    handleLogout,
    handleOpenGroupProfile,
    handleRefresh,
    handleRecallMessage,
    handleReturnToLatest,
    handleRemoveMember,
    handleSearch,
    handleSearchTextChange,
    handleSelectConversation,
    handleSendResource,
    handleSendMessage,
    handleRetryMessage,
    handleUpdateGroupProfile,
    handleUpdateMemberRole,
    handleUploadGroupAvatar,
    handleUpsertDevice,
    setDevicesOpen,
    setDetailsOpen,
    setDirectModalOpen,
    setDraftText,
    setGroupModalOpen,
    setMemberModalOpen,
    setProfileModalOpen,
    setSelectedDirectUserId
  };

  return {
    actions,
    dialogs,
    forms,
    state,
    userOptions
  };
}

export { useHomeWorkbenchHook };
