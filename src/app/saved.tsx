import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ActionSheet,
  BottomSheet,
  EmptyState,
  HeaderButton,
  PrimaryButton,
  Screen,
  SearchBar,
  SheetAction,
} from "../components/ui";
import { ChatHeader } from "../components/chat/ChatHeader";
import { E2EEInfoBanner } from "../components/security/E2EEInfoBanner";
import { ChatConversationSkeleton } from "../components/chat/ChatSkeleton";
import { Composer } from "../components/chat/Composer";
import { DateSeparator } from "../components/chat/DateSeparator";
import { MessageBubble } from "../components/chat/MessageBubble";
import { SavedItemEditorSheet } from "../components/chat/SavedItemEditorSheet";
import {
  dateDayKey,
  formatDateLabel,
  isSameGroupCluster,
  useChatTokens,
} from "../components/chat/chatTokens";
import { useContactChats, useContactsList } from "../hooks/useContacts";
import { useGroupsList } from "../hooks/useGroups";
import { useSavedMessages } from "../hooks/useSavedMessages";
import { useToast } from "../hooks/useToast";
import {
  DEFAULT_SAVED_CATEGORIES,
  type SavedMessageRecord,
} from "../lib/api/savedMessages.api";
import { getContactDisplayName } from "../lib/contacts/contactHelpers";
import { groupsStore } from "../lib/groups/groupsStore";
import { messagesStore, type ChatMessage } from "../lib/messages/messagesStore";
import {
  buildSavedTimelineEntry,
  type SavedContactInfo,
  type SavedGroupInfo,
  type SavedTimelineEntry,
} from "../lib/saved/savedBubbleAdapter";
import { alpha } from "../theme/theme";
import { fonts, secondaryFonts } from "../theme/themes";

const noopVoid = () => {};

export default function SavedMessagesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tokens = useChatTokens();
  const toast = useToast();

  const { contacts } = useContactsList({ autoFetch: true });
  const { chats } = useContactChats();
  const { groups } = useGroupsList({ autoFetch: true });

  const {
    items,
    meta,
    filters,
    decryptedSnippetByMessageId,
    hasMore,
    loading,
    refreshing,
    loadingMore,
    loaded,
    error,
    inFlightById,
    setFilter,
    resetFilters,
    refresh,
    loadMore,
    createNote,
    updateItem,
    removeItem,
  } = useSavedMessages();

  const listRef = useRef<FlatList<SavedTimelineEntry>>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState(filters.searchQuery || "");
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const [actionEntry, setActionEntry] = useState<SavedTimelineEntry | null>(
    null,
  );
  const [editingEntry, setEditingEntry] = useState<ChatMessage | null>(null);
  const [editingSavedRecord, setEditingSavedRecord] =
    useState<SavedMessageRecord | null>(null);
  const [editorMode, setEditorMode] = useState<"create-note" | "edit" | null>(
    null,
  );
  const [sheetTargetItem, setSheetTargetItem] =
    useState<SavedMessageRecord | null>(null);
  const [previewImageUri, setPreviewImageUri] = useState<string | null>(null);
  const [showScrollFab, setShowScrollFab] = useState(false);
  const [expandedMessageIds, setExpandedMessageIds] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const toggleExpandedMessage = useCallback((messageId: string) => {
    setExpandedMessageIds((current) => {
      const next = new Set(current);
      if (next.has(messageId)) next.delete(messageId);
      else next.add(messageId);
      return next;
    });
  }, []);

  const currentUserId = useMemo(
    () => messagesStore.getState().activeUserId,
    [],
  );

  useFocusEffect(
    useCallback(() => {
      void refresh().catch(() => {});
    }, [refresh]),
  );

  useEffect(() => {
    const t = setTimeout(() => {
      const normalized = searchInput.trim();
      if (normalized !== filters.searchQuery) {
        setFilter("searchQuery", normalized);
      }
    }, 240);
    return () => clearTimeout(t);
  }, [filters.searchQuery, searchInput, setFilter]);

  const contactById = useMemo(() => {
    const map = new Map<string, SavedContactInfo>();
    for (const c of contacts) {
      map.set(String(c.id), {
        id: String(c.id),
        name: getContactDisplayName(c, c.nickname),
        avatarUrl: c.avatar?.url ?? null,
      });
    }
    for (const chat of chats) {
      if (!map.has(String(chat.user.id))) {
        map.set(String(chat.user.id), {
          id: String(chat.user.id),
          name: getContactDisplayName(chat.user, chat.nickname),
          avatarUrl: chat.user.avatar?.url ?? null,
        });
      }
    }
    return map;
  }, [contacts, chats]);

  const groupById = useMemo(() => {
    const map = new Map<string, SavedGroupInfo>();
    for (const g of groups) {
      map.set(String(g._id), {
        id: String(g._id),
        name: g.name,
        avatarUrl: g.avatar ?? null,
      });
    }
    return map;
  }, [groups]);

  const dmConversations = messagesStore.getState().conversations;
  const groupMessagesByGroup = groupsStore.getState().messagesByGroup;

  // Build chronological timeline entries (oldest -> newest) then invert for Single Chat FlatList
  const chronologicalEntries = useMemo(() => {
    const built: SavedTimelineEntry[] = [];
    for (const item of items) {
      const entry = buildSavedTimelineEntry({
        item,
        currentUserId,
        contactById,
        groupById,
        decryptedSnippetByMessageId,
        dmConversations,
        groupMessagesByGroup,
      });
      if (entry) built.push(entry);
    }
    built.sort(
      (a, b) =>
        new Date(a.timelineIso).getTime() - new Date(b.timelineIso).getTime(),
    );
    return built;
  }, [
    contactById,
    currentUserId,
    decryptedSnippetByMessageId,
    dmConversations,
    groupById,
    groupMessagesByGroup,
    items,
  ]);

  const invertedEntries = useMemo(
    () => [...chronologicalEntries].reverse(),
    [chronologicalEntries],
  );

  const pinnedEntries = useMemo(
    () => chronologicalEntries.filter((e) => e.record.isPinned),
    [chronologicalEntries],
  );

  const latestPinned =
    pinnedEntries.length > 0 ? pinnedEntries[pinnedEntries.length - 1] : null;

  const availableCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_SAVED_CATEGORIES);
    for (const c of meta.categories) {
      if (c.name) set.add(c.name);
    }
    return ["All", ...Array.from(set)];
  }, [meta.categories]);

  const availableFolders = useMemo(() => {
    const set = new Set<string>(["General", "Notes"]);
    for (const f of meta.folders) {
      if (f) set.add(f);
    }
    for (const it of items) {
      if (it?.folder) set.add(it.folder);
    }
    return Array.from(set);
  }, [items, meta.folders]);

  const filterFolders = useMemo(
    () => ["All", ...availableFolders],
    [availableFolders],
  );

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const t of meta.tags) {
      if (t) set.add(t);
    }
    for (const it of items) {
      for (const tg of it?.tags || []) {
        if (tg) set.add(tg);
      }
    }
    return Array.from(set);
  }, [items, meta.tags]);

  const hasActiveFilters = Boolean(
    filters.chatType !== "all" ||
    filters.category !== "All" ||
    filters.folder !== "All" ||
    filters.tag ||
    filters.pinnedOnly ||
    filters.searchQuery,
  );

  const headerSubtitle = useMemo(() => {
    if (!hasActiveFilters) return "Your personal message space";
    const parts: string[] = [];
    if (filters.chatType !== "all") {
      parts.push(
        filters.chatType === "note"
          ? "Notes"
          : filters.chatType === "group"
            ? "Groups"
            : "Direct",
      );
    }
    if (filters.category !== "All") parts.push(filters.category);
    if (filters.folder !== "All") parts.push(filters.folder);
    if (filters.tag) parts.push(`#${filters.tag}`);
    if (filters.pinnedOnly) parts.push("Pinned");
    return parts.length > 0
      ? `${parts.join(" · ")} · ${chronologicalEntries.length}`
      : "Your personal message space";
  }, [chronologicalEntries.length, filters, hasActiveFilters]);

  const jumpToSavedId = useCallback(
    (savedId: string) => {
      const idx = invertedEntries.findIndex((e) => e.record._id === savedId);
      if (idx >= 0) {
        listRef.current?.scrollToIndex({ index: idx, animated: true });
      }
    },
    [invertedEntries],
  );

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      setShowScrollFab(event.nativeEvent.contentOffset.y > 180);
    },
    [],
  );

  const handleOpenOriginalConversation = useCallback(
    (entry: SavedTimelineEntry) => {
      if (entry.isNote) return;
      if (entry.isGroup) {
        if (!entry.groupId) {
          toast.info("Original group conversation is no longer available.");
          return;
        }
        router.push(`/group/${encodeURIComponent(entry.groupId)}` as never);
        return;
      }
      if (!entry.peerId) {
        toast.info("Original conversation is no longer available.");
        return;
      }
      router.push(`/chat/${encodeURIComponent(entry.peerId)}` as never);
    },
    [router, toast],
  );

  const handleTogglePin = useCallback(
    (entry: SavedTimelineEntry) => {
      if (inFlightById[entry.record._id]) return;
      void updateItem(entry.record._id, { isPinned: !entry.record.isPinned })
        .then(() => {
          toast.success(entry.record.isPinned ? "Unpinned" : "Pinned");
        })
        .catch((err: any) => {
          toast.error(err?.message || "Failed to update pin");
        });
    },
    [inFlightById, toast, updateItem],
  );

  const confirmRemove = useCallback(
    (entry: SavedTimelineEntry) => {
      if (inFlightById[entry.record._id]) return;
      const isNote = entry.isNote;
      Alert.alert(
        isNote ? "Delete Personal Note?" : "Remove from Saved Messages?",
        isNote
          ? "This personal note will be permanently deleted."
          : "This removes the saved copy from Saved Messages. The original message in chat will remain untouched.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: isNote ? "Delete" : "Remove",
            style: "destructive",
            onPress: () => {
              void removeItem(entry.record._id)
                .then(() => {
                  toast.success(
                    isNote ? "Note deleted" : "Removed from Saved Messages",
                  );
                })
                .catch((err: any) => {
                  toast.error(err?.message || "Failed to remove item");
                });
            },
          },
        ],
      );
    },
    [inFlightById, removeItem, toast],
  );

  const handleSendNoteFromComposer = useCallback(
    async (text: string) => {
      try {
        await createNote({
          note: text,
          category: filters.category !== "All" ? filters.category : "Personal",
          folder: filters.folder !== "All" ? filters.folder : "Notes",
          tags: filters.tag ? [filters.tag] : [],
        });
        toast.success("Note saved");
        listRef.current?.scrollToOffset({ offset: 0, animated: true });
      } catch (err: any) {
        const msg = err?.message || "Failed to save personal note";
        if (err?.status === 409 || err?.code === "CONFLICT") {
          const existingNote =
            items.find((i) => i?.chatType === "note") ?? null;
          Alert.alert("Existing Personal Note", msg, [
            { text: "Close", style: "cancel" },
            ...(existingNote
              ? [
                  {
                    text: "Edit Note",
                    onPress: () => {
                      setSheetTargetItem(existingNote);
                      setEditorMode("edit");
                    },
                  },
                ]
              : []),
          ]);
          return;
        }
        toast.error(msg);
      }
    },
    [createNote, filters.category, filters.folder, filters.tag, items, toast],
  );

  const handleSaveInlineNoteEdit = useCallback(
    async (savedId: string, nextText: string) => {
      try {
        await updateItem(savedId, { note: nextText });
        setEditingEntry(null);
        setEditingSavedRecord(null);
        toast.success("Note updated");
      } catch (err: any) {
        toast.error(err?.message || "Could not update note");
      }
    },
    [toast, updateItem],
  );

  const renderMessageRow = useCallback(
    ({ item: entry, index }: { item: SavedTimelineEntry; index: number }) => {
      const prevChrono = invertedEntries[index + 1]?.bubbleMessage;
      const nextChrono = invertedEntries[index - 1]?.bubbleMessage;
      const prevEntry = invertedEntries[index + 1];

      const groupedTop =
        prevChrono !== undefined &&
        prevEntry?.isNote === entry.isNote &&
        isSameGroupCluster(entry.bubbleMessage, prevChrono);
      const groupedBottom =
        nextChrono !== undefined &&
        invertedEntries[index - 1]?.isNote === entry.isNote &&
        isSameGroupCluster(nextChrono, entry.bubbleMessage);

      const showDateAbove =
        dateDayKey(entry.timelineIso) !== dateDayKey(prevEntry?.timelineIso);

      return (
        <View>
          {showDateAbove && (
            <DateSeparator
              label={formatDateLabel(entry.timelineIso)}
              tokens={tokens}
            />
          )}
          <MessageBubble
            message={entry.bubbleMessage}
            isMine={entry.isMine}
            currentUserId={currentUserId}
            groupedTop={groupedTop}
            groupedBottom={groupedBottom}
            searchQuery={searchOpen ? searchInput : undefined}
            contextLabel={entry.contextLabel}
            contextIcon={entry.contextIcon}
            annotationText={entry.annotationText}
            footerMetaLabel={entry.footerMetaLabel}
            statusIcon={entry.isNote ? "bookmark" : undefined}
            subtleAccentBorder={entry.isNote}
            disableSwipe
            tokens={tokens}
            onPressBubble={() => setActionEntry(entry)}
            onReplySwipe={noopVoid}
            onLongPress={() => setActionEntry(entry)}
            onPressReplyQuote={noopVoid}
            onOpenThread={noopVoid}
            onToggleReaction={noopVoid}
            onOpenReactionDetails={noopVoid}
            onVotePoll={noopVoid}
            onClosePoll={noopVoid}
            onOpenPollVoters={noopVoid}
            onOpenViewOnce={noopVoid}
            onOpenImagePreview={setPreviewImageUri}
            onRetrySend={noopVoid}
            expandedMessageIds={expandedMessageIds}
            onToggleExpandedMessage={toggleExpandedMessage}
            maxTextLines={3}
          />
        </View>
      );
    },
    [
      currentUserId,
      invertedEntries,
      searchInput,
      searchOpen,
      tokens,
      expandedMessageIds,
      toggleExpandedMessage,
    ],
  );

  return (
    <Screen>
      <ChatHeader
        mode="conversation"
        avatarIcon="bookmark"
        peerName="Saved Messages"
        peerAvatar={null}
        peerTint={[tokens.primary, tokens.primary]}
        subtitle={headerSubtitle}
        subtitleAccent={hasActiveFilters}
        onBack={() => router.back()}
        backLabel="Back to chats"
        onPressPeer={() => setOrganizeOpen(true)}
        rightActions={
          <>
            <HeaderButton
              icon={searchOpen ? "close" : "search-outline"}
              label={searchOpen ? "Close search" : "Search saved messages"}
              onPress={() => {
                setSearchOpen((v) => !v);
                if (searchOpen) {
                  setSearchInput("");
                  setFilter("searchQuery", "");
                }
              }}
            />
            <HeaderButton
              icon="options-outline"
              label="Organize folders, categories and tags"
              onPress={() => setOrganizeOpen(true)}
            />
          </>
        }
      />

      <E2EEInfoBanner />

      {searchOpen && (
        <View
          style={[
            s.searchBarWrap,
            {
              backgroundColor: tokens.headerBg,
              borderBottomColor: tokens.headerBorder,
            },
          ]}
        >
          <SearchBar
            value={searchInput}
            onChangeText={setSearchInput}
            placeholder="Search saved messages & notes..."
            label="Search saved messages"
            autoFocus
          />
        </View>
      )}

      {latestPinned && (
        <Pressable
          onPress={() => jumpToSavedId(latestPinned.record._id)}
          accessibilityRole="button"
          accessibilityLabel="Jump to pinned saved item"
          style={({ pressed }) => [
            s.pinnedBar,
            {
              backgroundColor: tokens.headerBg,
              borderBottomColor: tokens.headerBorder,
              borderLeftColor: tokens.primary,
            },
            pressed && { opacity: 0.84 },
          ]}
        >
          <View
            style={[
              s.pinnedIconTile,
              { backgroundColor: alpha(tokens.primary, 0.14) },
            ]}
          >
            <Ionicons name="pin" size={14} color={tokens.primary} />
          </View>
          <View style={s.pinnedBody}>
            <SairaText style={[s.pinnedTitle, { color: tokens.primary }]}>
              Pinned Saved Item
              {pinnedEntries.length > 1 ? ` · ${pinnedEntries.length}` : ""}
            </SairaText>
            <SairaText
              style={[s.pinnedSub, { color: tokens.text }]}
              numberOfLines={1}
            >
              {latestPinned.bubbleMessage.text || "Saved attachment"}
            </SairaText>
          </View>
          <Ionicons name="chevron-forward" size={16} color={tokens.muted} />
        </Pressable>
      )}

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
        keyboardVerticalOffset={0}
      >
        {loading && chronologicalEntries.length === 0 ? (
          <ChatConversationSkeleton />
        ) : error && chronologicalEntries.length === 0 ? (
          <View style={[s.centerFill, { backgroundColor: tokens.bg }]}>
            <EmptyState
              icon="alert-circle-outline"
              title="Couldn't load saved messages"
              subtitle={error}
              action={
                <PrimaryButton
                  label="Retry"
                  icon="refresh"
                  onPress={() => void refresh()}
                />
              }
            />
          </View>
        ) : (
          <View style={[{ flex: 1 }, { backgroundColor: tokens.bg }]}>
            <FlatList
              ref={listRef}
              data={invertedEntries}
              inverted={invertedEntries.length > 0}
              keyExtractor={(entry) => String(entry.record._id)}
              renderItem={renderMessageRow}
              onScroll={handleScroll}
              scrollEventThrottle={16}
              onEndReached={() => {
                if (hasMore && !loadingMore) void loadMore();
              }}
              onEndReachedThreshold={0.4}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => void refresh()}
                  tintColor={tokens.primary}
                />
              }
              ListFooterComponent={
                hasMore ? (
                  <Pressable
                    onPress={() => void loadMore()}
                    disabled={loadingMore}
                    accessibilityRole="button"
                    accessibilityLabel="Load older saved messages"
                    style={[
                      s.loadMoreBtn,
                      {
                        backgroundColor: tokens.card,
                        borderColor: tokens.border,
                      },
                    ]}
                  >
                    {loadingMore ? (
                      <ActivityIndicator size="small" color={tokens.primary} />
                    ) : (
                      <SairaText
                        style={[s.loadMoreText, { color: tokens.primary }]}
                      >
                        Load older saved items
                      </SairaText>
                    )}
                  </Pressable>
                ) : undefined
              }
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={s.listContent}
              ListEmptyComponent={
                <EmptyState
                  icon="bookmark-outline"
                  title={
                    hasActiveFilters
                      ? "No matching saved messages"
                      : "Your personal message space"
                  }
                  subtitle={
                    hasActiveFilters
                      ? "Try clearing filters or searching with different keywords."
                      : "Save important chat messages or write quick personal notes right here."
                  }
                  action={
                    hasActiveFilters ? (
                      <PrimaryButton
                        label="Clear Filters"
                        icon="refresh"
                        onPress={() => {
                          setSearchInput("");
                          resetFilters();
                        }}
                      />
                    ) : undefined
                  }
                />
              }
            />

            {showScrollFab && (
              <Pressable
                onPress={() =>
                  listRef.current?.scrollToOffset({ offset: 0, animated: true })
                }
                accessibilityRole="button"
                accessibilityLabel="Scroll to latest saved item"
                style={[
                  s.scrollFab,
                  tokens.elevationSm,
                  {
                    backgroundColor: tokens.card,
                    borderColor: tokens.border,
                  },
                ]}
              >
                <Ionicons name="chevron-down" size={20} color={tokens.text} />
              </Pressable>
            )}
          </View>
        )}

        <Composer
          replyingTo={null}
          editingMessage={editingEntry}
          editTitle={
            editingSavedRecord?.chatType === "note"
              ? "Editing personal note"
              : "Editing saved note"
          }
          placeholder="Saved a message..."
          attachIcon="folder-open-outline"
          attachLabel="Create note with folder, category or tags"
          sendLabel="Save personal note"
          bottomInset={insets.bottom}
          onClearReply={noopVoid}
          onCancelEdit={() => {
            setEditingEntry(null);
            setEditingSavedRecord(null);
          }}
          onOpenAttachments={() => {
            setSheetTargetItem(null);
            setEditorMode("create-note");
          }}
          onOpenScheduledList={noopVoid}
          onSendText={(t) => void handleSendNoteFromComposer(t)}
          onLongPressSchedule={noopVoid}
          onSaveEdit={(id, t) => void handleSaveInlineNoteEdit(id, t)}
        />
      </KeyboardAvoidingView>

      <ActionSheet
        visible={Boolean(actionEntry)}
        onClose={() => setActionEntry(null)}
      >
        {actionEntry ? (
          <View>
            <View
              style={[
                s.sheetPreview,
                {
                  backgroundColor: tokens.elevatedBg,
                  borderColor: tokens.divider,
                },
              ]}
            >
              <SairaText
                style={[s.sheetPreviewContext, { color: tokens.primary }]}
                numberOfLines={1}
              >
                {actionEntry.contextLabel}
              </SairaText>
              <SairaText
                style={[s.sheetPreviewBody, { color: tokens.text }]}
                numberOfLines={2}
              >
                {actionEntry.bubbleMessage.text}
              </SairaText>
            </View>

            {actionEntry.canOpenOriginal && (
              <SheetAction
                icon="chatbubble-ellipses-outline"
                label="Open Original Conversation"
                onPress={() => {
                  const target = actionEntry;
                  setActionEntry(null);
                  handleOpenOriginalConversation(target);
                }}
              />
            )}

            <SheetAction
              icon="create-outline"
              label={
                actionEntry.isNote ? "Edit Note" : "Edit Note / Annotation"
              }
              onPress={() => {
                const target = actionEntry;
                setActionEntry(null);
                if (target.isNote) {
                  setEditingSavedRecord(target.record);
                  setEditingEntry(target.bubbleMessage);
                } else {
                  setSheetTargetItem(target.record);
                  setEditorMode("edit");
                }
              }}
            />

            <SheetAction
              icon="folder-outline"
              label="Organize (Folder, Category & Tags)"
              onPress={() => {
                const target = actionEntry;
                setActionEntry(null);
                setSheetTargetItem(target.record);
                setEditorMode("edit");
              }}
            />

            <SheetAction
              icon={actionEntry.record.isPinned ? "pin-outline" : "pin"}
              label={actionEntry.record.isPinned ? "Unpin" : "Pin to Top"}
              onPress={() => {
                const target = actionEntry;
                setActionEntry(null);
                handleTogglePin(target);
              }}
            />

            <SheetAction
              icon="copy-outline"
              label="Copy Text"
              onPress={() => {
                const copyText = actionEntry.bubbleMessage.text || "";
                setActionEntry(null);
                if (copyText) {
                  void Clipboard.setStringAsync(copyText)
                    .then(() => toast.success("Copied to clipboard"))
                    .catch(() => toast.error("Could not copy text"));
                }
              }}
            />

            <SheetAction
              icon="trash-outline"
              label={actionEntry.isNote ? "Delete Note" : "Remove from Saved"}
              danger
              onPress={() => {
                const target = actionEntry;
                setActionEntry(null);
                confirmRemove(target);
              }}
            />
          </View>
        ) : (
          <View />
        )}
      </ActionSheet>

      {/* Saved Organization / Filter Bottom Sheet */}
      <BottomSheet
        visible={organizeOpen}
        onClose={() => setOrganizeOpen(false)}
      >
        <View style={s.orgHeader}>
          <View style={{ flex: 1 }}>
            <SairaText style={[s.orgTitle, { color: tokens.text }]}>
              Filter & Organize
            </SairaText>
            <SairaText style={[s.orgSub, { color: tokens.muted }]}>
              Folders, categories and tags stay synced across devices
            </SairaText>
          </View>
          {hasActiveFilters && (
            <Pressable
              onPress={() => {
                setSearchInput("");
                resetFilters();
              }}
              hitSlop={8}
            >
              <SairaText style={[s.resetLink, { color: tokens.primary }]}>
                Reset
              </SairaText>
            </Pressable>
          )}
        </View>

        <ScrollView
          style={{ maxHeight: 420 }}
          showsVerticalScrollIndicator={false}
        >
          <SairaText style={[s.orgSection, { color: tokens.muted }]}>
            TYPE
          </SairaText>
          <View style={s.chipWrap}>
            {(
              [
                { id: "all", label: "All" },
                { id: "direct", label: "Direct Chats" },
                { id: "group", label: "Groups" },
                { id: "note", label: "Personal Notes" },
              ] as const
            ).map((opt) => {
              const active = filters.chatType === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setFilter("chatType", opt.id)}
                  style={[
                    s.filterChip,
                    {
                      backgroundColor: active
                        ? alpha(tokens.primary, 0.16)
                        : tokens.card,
                      borderColor: active ? tokens.primary : tokens.divider,
                    },
                  ]}
                >
                  <SairaText
                    style={[
                      s.filterChipText,
                      { color: active ? tokens.primary : tokens.text },
                    ]}
                  >
                    {opt.label}
                  </SairaText>
                </Pressable>
              );
            })}
            <Pressable
              onPress={() => setFilter("pinnedOnly", !filters.pinnedOnly)}
              style={[
                s.filterChip,
                {
                  backgroundColor: filters.pinnedOnly
                    ? alpha(tokens.primary, 0.16)
                    : tokens.card,
                  borderColor: filters.pinnedOnly
                    ? tokens.primary
                    : tokens.divider,
                },
              ]}
            >
              <Ionicons
                name="pin"
                size={13}
                color={filters.pinnedOnly ? tokens.primary : tokens.muted}
              />
              <SairaText
                style={[
                  s.filterChipText,
                  { color: filters.pinnedOnly ? tokens.primary : tokens.text },
                ]}
              >
                Pinned Only
              </SairaText>
            </Pressable>
          </View>

          <SairaText style={[s.orgSection, { color: tokens.muted }]}>
            CATEGORIES
          </SairaText>
          <View style={s.chipWrap}>
            {availableCategories.map((cat) => {
              const active = filters.category === cat;
              return (
                <Pressable
                  key={cat}
                  onPress={() => setFilter("category", cat)}
                  style={[
                    s.filterChip,
                    {
                      backgroundColor: active
                        ? alpha(tokens.primary, 0.16)
                        : tokens.card,
                      borderColor: active ? tokens.primary : tokens.divider,
                    },
                  ]}
                >
                  <SairaText
                    style={[
                      s.filterChipText,
                      { color: active ? tokens.primary : tokens.text },
                    ]}
                  >
                    {cat}
                  </SairaText>
                </Pressable>
              );
            })}
          </View>

          <SairaText style={[s.orgSection, { color: tokens.muted }]}>
            FOLDERS
          </SairaText>
          <View style={s.chipWrap}>
            {filterFolders.map((folderName) => {
              const active = filters.folder === folderName;
              return (
                <Pressable
                  key={folderName}
                  onPress={() => setFilter("folder", folderName)}
                  style={[
                    s.filterChip,
                    {
                      backgroundColor: active
                        ? alpha(tokens.primary, 0.16)
                        : tokens.card,
                      borderColor: active ? tokens.primary : tokens.divider,
                    },
                  ]}
                >
                  <SairaText
                    style={[
                      s.filterChipText,
                      { color: active ? tokens.primary : tokens.text },
                    ]}
                  >
                    {folderName}
                  </SairaText>
                </Pressable>
              );
            })}
          </View>

          {availableTags.length > 0 && (
            <>
              <SairaText style={[s.orgSection, { color: tokens.muted }]}>
                TAGS
              </SairaText>
              <View style={s.chipWrap}>
                {availableTags.map((tg) => {
                  const active = filters.tag === tg;
                  return (
                    <Pressable
                      key={tg}
                      onPress={() => setFilter("tag", active ? null : tg)}
                      style={[
                        s.filterChip,
                        {
                          backgroundColor: active
                            ? alpha(tokens.primary, 0.16)
                            : tokens.card,
                          borderColor: active ? tokens.primary : tokens.divider,
                        },
                      ]}
                    >
                      <SairaText
                        style={[
                          s.filterChipText,
                          { color: active ? tokens.primary : tokens.text },
                        ]}
                      >
                        #{tg}
                      </SairaText>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}
        </ScrollView>

        <View style={{ marginTop: 14 }}>
          <PrimaryButton label="Done" onPress={() => setOrganizeOpen(false)} />
        </View>
      </BottomSheet>

      {/* Structured Create Note / Organize Metadata Sheet */}
      <SavedItemEditorSheet
        visible={Boolean(editorMode)}
        mode={editorMode || "create-note"}
        item={sheetTargetItem}
        availableFolders={availableFolders}
        availableTags={availableTags}
        onClose={() => {
          setEditorMode(null);
          setSheetTargetItem(null);
        }}
        onCreateNote={async (payload) => {
          await createNote(payload);
          toast.success("Note saved");
        }}
        onUpdateItem={async (savedId, updates) => {
          await updateItem(savedId, updates);
          toast.success("Saved item updated");
        }}
      />

      {/* Fullscreen Image Preview Modal matching Single Chat */}
      <Modal
        visible={Boolean(previewImageUri)}
        transparent={false}
        animationType="fade"
        onRequestClose={() => setPreviewImageUri(null)}
      >
        <View style={s.lightbox}>
          <Pressable
            onPress={() => setPreviewImageUri(null)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close photo preview"
            style={s.lightboxClose}
          >
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>
          {previewImageUri && (
            <Image
              source={{ uri: previewImageUri }}
              style={s.lightboxImg}
              contentFit="contain"
            />
          )}
        </View>
      </Modal>
    </Screen>
  );
}

const s = StyleSheet.create({
  searchBarWrap: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pinnedBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
  },
  pinnedIconTile: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  pinnedBody: {
    flex: 1,
    minWidth: 0,
  },
  pinnedTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },
  pinnedSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12.5,
    marginTop: 1,
    includeFontPadding: false,
  },
  centerFill: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  listContent: {
    paddingTop: 16,
    paddingBottom: 18,
    paddingHorizontal: 2,
    flexGrow: 1,
  },
  scrollFab: {
    position: "absolute",
    right: 14,
    bottom: 14,
    width: 44,
    height: 44,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  loadMoreBtn: {
    alignSelf: "center",
    marginVertical: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  loadMoreText: {
    fontFamily: fonts.semiBold,
    fontSize: 12.5,
  },
  sheetPreview: {
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
    gap: 3,
  },
  sheetPreviewContext: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  sheetPreviewBody: {
    fontFamily: secondaryFonts.regular,
    fontSize: 13.5,
    lineHeight: 19,
  },
  orgHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 12,
  },
  orgTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    includeFontPadding: false,
  },
  orgSub: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    marginTop: 2,
  },
  resetLink: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  orgSection: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    letterSpacing: 0.5,
    marginTop: 10,
    marginBottom: 6,
  },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  filterChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterChipText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  lightbox: {
    flex: 1,
    backgroundColor: "#000000",
    justifyContent: "center",
  },
  lightboxClose: {
    position: "absolute",
    top: 48,
    right: 16,
    zIndex: 10,
    width: 44,
    height: 44,
    borderRadius: RADIUS.global,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  lightboxImg: {
    width: "100%",
    height: "100%",
  },
});
