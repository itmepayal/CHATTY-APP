import { AppState, type AppStateStatus } from "react-native";
import { normalizeMessagesError } from "../api/messages.api";
import {
  type CreateStoryPayload,
  type StoryFeedGroup,
  type StoryItem,
  type StoryReplyResponse,
  type StoryViewerEntry,
  normalizeStoryItem,
  normalizeStoryUser,
  storiesApi,
} from "../api/stories.api";
import { messagesStore } from "../messages/messagesStore";
import { notificationSocket } from "../realtime/notificationSocket";
import { authState } from "../storage/authState";
import { tokenStorage } from "../storage/tokenStorage";

const EXPIRATION_SWEEP_MS = 15_000;

export type ViewerSource = "feed" | "my" | "user";

export type StoriesStoreState = {
  activeUserId: string | null;
  feed: StoryFeedGroup[];
  myStories: StoryItem[];
  loadingFeed: boolean;
  refreshingFeed: boolean;
  feedLoaded: boolean;
  feedError?: string;
  loadingMy: boolean;
  myLoaded: boolean;
  storiesDisabled: boolean;
  offline: boolean;

  // Story viewer state
  viewerOpen: boolean;
  viewerSource: ViewerSource;
  viewerGroups: StoryFeedGroup[];
  activeUserIndex: number;
  activeStoryIndex: number;
  isPaused: boolean;
  loadingUserStories: boolean;
  reacting: boolean;
  sendingReply: boolean;

  // Viewers sheet state
  viewersOpen: boolean;
  storyForViewers: StoryItem | null;
  viewersList: StoryViewerEntry[];
  viewersTotalCount: number;
  viewersPage: number;
  viewersHasMore: boolean;
  loadingViewers: boolean;
  loadingMoreViewers: boolean;
  viewersError?: string;

  // Creator state
  creatorOpen: boolean;
  myStoriesOpen: boolean;
  creating: boolean;
  uploadProgress: number;
  createError?: string;
  deletingIds: string[];
};

const createInitialState = (
  activeUserId: string | null = null,
): StoriesStoreState => ({
  activeUserId,
  feed: [],
  myStories: [],
  loadingFeed: false,
  refreshingFeed: false,
  feedLoaded: false,
  feedError: undefined,
  loadingMy: false,
  myLoaded: false,
  storiesDisabled: false,
  offline: false,
  viewerOpen: false,
  viewerSource: "feed",
  viewerGroups: [],
  activeUserIndex: 0,
  activeStoryIndex: 0,
  isPaused: false,
  loadingUserStories: false,
  reacting: false,
  sendingReply: false,
  viewersOpen: false,
  storyForViewers: null,
  viewersList: [],
  viewersTotalCount: 0,
  viewersPage: 1,
  viewersHasMore: false,
  loadingViewers: false,
  loadingMoreViewers: false,
  viewersError: undefined,
  creatorOpen: false,
  myStoriesOpen: false,
  creating: false,
  uploadProgress: 0,
  createError: undefined,
  deletingIds: [],
});

let state: StoriesStoreState = createInitialState(null);
const listeners = new Set<() => void>();
const pendingViews = new Map<string, Promise<void>>();
const pendingDeletes = new Set<string>();

let feedInFlight: Promise<StoryFeedGroup[]> | null = null;
let myInFlight: Promise<StoryItem[]> | null = null;
let createUploadController: AbortController | null = null;
let lifecycleInitialized = false;
let socketUnsubscribe: (() => void) | null = null;
let tokenUnsubscribe: (() => void) | null = null;
let authUnsubscribe: (() => void) | null = null;
let appStateSub: { remove?: () => void } | null = null;
let expirationInterval: ReturnType<typeof setInterval> | null = null;

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {}
  }
}

function setState(
  updater:
    | Partial<StoriesStoreState>
    | ((prev: StoriesStoreState) => StoriesStoreState),
) {
  state =
    typeof updater === "function" ? updater(state) : { ...state, ...updater };
  notify();
}

const sameId = (a: unknown, b: unknown): boolean =>
  Boolean(a && b && String(a) === String(b));

export function isStoryExpired(story: Pick<StoryItem, "expiresAt">, nowMs = Date.now()): boolean {
  if (!story?.expiresAt) return false;
  const ts = new Date(story.expiresAt).getTime();
  return Number.isFinite(ts) && ts <= nowMs;
}

/** The backend orders each owner's playback sequence oldest-first. */
export function getFirstActiveStory(stories: StoryItem[], nowMs = Date.now()): StoryItem | null {
  return stories.find((story) => !isStoryExpired(story, nowMs)) ?? null;
}

export function formatStoryTimeAgo(iso?: string | null, nowMs = Date.now()): string {
  if (!iso) return "";
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return "Yesterday";
}

export function formatStoryRemaining(expiresAt?: string | null, nowMs = Date.now()): string {
  if (!expiresAt) return "24h";
  const diff = Math.max(0, new Date(expiresAt).getTime() - nowMs);
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

function extractUserIdFromJwt(token: string | null): string | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, "=");
    const atobFn =
      typeof globalThis.atob === "function"
        ? globalThis.atob
        : (s: string) => {
            const B = (globalThis as {
              Buffer?: {
                from: (v: string, enc: string) => { toString: (enc: string) => string };
              };
            }).Buffer;
            return B ? B.from(s, "base64").toString("utf8") : "";
          };
    const parsed = JSON.parse(atobFn(padded));
    const uid = parsed?.userId ?? parsed?.id ?? parsed?._id ?? parsed?.sub;
    return uid ? String(uid) : null;
  } catch {
    return null;
  }
}

async function resolveCurrentUserId(): Promise<string | null> {
  const tok = await tokenStorage.get().catch(() => null);
  return extractUserIdFromJwt(tok);
}

function filterActiveGroups(
  groups: StoryFeedGroup[],
  nowMs = Date.now(),
): StoryFeedGroup[] {
  const out: StoryFeedGroup[] = [];
  for (const g of groups) {
    const active = (g.stories || []).filter((s) => !isStoryExpired(s, nowMs));
    if (active.length === 0) continue;
    out.push({
      ...g,
      stories: active,
      hasUnseen: g.isSelf ? false : active.some((s) => !s.hasViewed),
    });
  }
  return out;
}

function syncMyStoriesIntoFeed(
  feed: StoryFeedGroup[],
  myStories: StoryItem[],
): StoryFeedGroup[] {
  if (!myStories.length) return feed;
  const byId = new Map(myStories.map((s) => [String(s._id), s]));
  return feed.map((g) => {
    if (!g.isSelf) return g;
    return {
      ...g,
      stories: g.stories.map((s) => {
        const mine = byId.get(String(s._id));
        if (!mine) return s;
        return {
          ...s,
          viewCount: mine.viewCount ?? s.viewCount,
          uniqueViewers: mine.uniqueViewers ?? s.uniqueViewers,
          reactionCounts: mine.reactionCounts ?? s.reactionCounts,
        };
      }),
    };
  });
}

function patchStoryEverywhere(
  storyId: string,
  updater: (story: StoryItem) => StoryItem | null,
) {
  const sid = String(storyId);
  const applyToGroups = (groups: StoryFeedGroup[]): StoryFeedGroup[] => {
    const next: StoryFeedGroup[] = [];
    for (const g of groups) {
      const updatedStories: StoryItem[] = [];
      for (const s of g.stories) {
        if (sameId(s._id, sid)) {
          const res = updater(s);
          if (res) updatedStories.push(res);
        } else {
          updatedStories.push(s);
        }
      }
      if (updatedStories.length === 0) continue;
      next.push({
        ...g,
        stories: updatedStories,
        hasUnseen: g.isSelf ? false : updatedStories.some((s) => !s.hasViewed),
      });
    }
    return next;
  };

  setState((prev) => {
    const nextFeed = applyToGroups(prev.feed);
    const nextViewerGroups = applyToGroups(prev.viewerGroups);
    const nextMy: StoryItem[] = [];
    for (const s of prev.myStories) {
      if (sameId(s._id, sid)) {
        const res = updater(s);
        if (res) nextMy.push(res);
      } else {
        nextMy.push(s);
      }
    }
    const viewersStory =
      prev.storyForViewers && sameId(prev.storyForViewers._id, sid)
        ? updater(prev.storyForViewers)
        : prev.storyForViewers;

    let viewerOpen = prev.viewerOpen;
    let activeUserIndex = prev.activeUserIndex;
    let activeStoryIndex = prev.activeStoryIndex;

    if (viewerOpen) {
      if (nextViewerGroups.length === 0) {
        viewerOpen = false;
        activeUserIndex = 0;
        activeStoryIndex = 0;
      } else {
        activeUserIndex = Math.min(activeUserIndex, nextViewerGroups.length - 1);
        const curStories = nextViewerGroups[activeUserIndex]?.stories || [];
        if (curStories.length === 0) {
          viewerOpen = false;
        } else {
          activeStoryIndex = Math.min(activeStoryIndex, curStories.length - 1);
        }
      }
    }

    return {
      ...prev,
      feed: nextFeed,
      myStories: nextMy,
      viewerGroups: nextViewerGroups,
      viewerOpen,
      activeUserIndex,
      activeStoryIndex,
      storyForViewers: viewersStory,
      ...(viewersStory === null
        ? { viewersOpen: false, viewersList: [] }
        : {}),
    };
  });
}

function startExpirationSweepIfNeeded() {
  if (expirationInterval || listeners.size === 0) return;
  expirationInterval = setInterval(() => {
    storiesStore.purgeExpired();
  }, EXPIRATION_SWEEP_MS);
}

function stopExpirationSweepIfIdle() {
  if (listeners.size === 0 && expirationInterval) {
    clearInterval(expirationInterval);
    expirationInterval = null;
  }
}

function isFeatureDisabledError(err: unknown): boolean {
  const anyErr = err as {
    response?: { status?: number; data?: { code?: string; feature?: string } };
    code?: string;
    status?: number;
  };
  const code = anyErr?.response?.data?.code || anyErr?.code;
  const feature = anyErr?.response?.data?.feature;
  return (
    code === "FEATURE_DISABLED" &&
    (!feature || feature === "storiesEnabled")
  );
}

export function ensureStoriesLifecycleInitialized() {
  if (lifecycleInitialized) return;
  lifecycleInitialized = true;

  void resolveCurrentUserId().then((uid) => {
    if (uid && !state.activeUserId) {
      setState({ activeUserId: uid });
    }
  });

  tokenUnsubscribe = tokenStorage.subscribe(() => {
    void resolveCurrentUserId().then((nextUid) => {
      if (!nextUid) {
        storiesStore.reset();
      } else if (state.activeUserId && state.activeUserId !== nextUid) {
        storiesStore.reset();
        setState({ activeUserId: nextUid });
        void storiesStore.fetchFeed({ silent: true }).catch(() => {});
        void storiesStore.fetchMyStories({ silent: true }).catch(() => {});
      } else if (!state.activeUserId && nextUid) {
        setState({ activeUserId: nextUid });
      }
    });
  });

  if (typeof authState?.subscribe === "function") {
    authUnsubscribe = authState.subscribe((isAuthed) => {
      if (!isAuthed) {
        storiesStore.reset();
      }
    });
  }

  if (AppState?.addEventListener) {
    appStateSub = AppState.addEventListener("change", (next: AppStateStatus) => {
      if (next === "active" && state.activeUserId) {
        storiesStore.purgeExpired();
        void storiesStore.fetchFeed({ silent: true }).catch(() => {});
        void storiesStore.fetchMyStories({ silent: true }).catch(() => {});
      }
    });
  }

  socketUnsubscribe = notificationSocket.subscribe({
    onConnected: () => {
      if (!state.activeUserId) return;
      void storiesStore.fetchFeed({ silent: true }).catch(() => {});
      void storiesStore.fetchMyStories({ silent: true }).catch(() => {});
      if (state.viewersOpen && state.storyForViewers?._id) {
        void storiesStore
          .fetchStoryViewers(state.storyForViewers, 1)
          .catch(() => {});
      }
    },
    onStoryNew: () => {
      void storiesStore.fetchFeed({ silent: true }).catch(() => {});
      void storiesStore.fetchMyStories({ silent: true }).catch(() => {});
    },
    onStoryDeleted: ({ storyId }) => {
      if (!storyId) return;
      patchStoryEverywhere(storyId, () => null);
    },
    onStoryViewed: ({ storyId, viewer, viewedAt, viewCount, uniqueViewers }) => {
      if (!storyId) return;
      patchStoryEverywhere(storyId, (s) => ({
        ...s,
        viewCount:
          typeof viewCount === "number"
            ? viewCount
            : typeof uniqueViewers === "number"
              ? uniqueViewers
              : (s.viewCount ?? 0) + 1,
        uniqueViewers:
          typeof uniqueViewers === "number"
            ? uniqueViewers
            : typeof viewCount === "number"
              ? viewCount
              : (s.uniqueViewers ?? 0) + 1,
      }));
      if (
        state.viewersOpen &&
        state.storyForViewers &&
        sameId(state.storyForViewers._id, storyId) &&
        viewer
      ) {
        const normViewer = normalizeStoryUser(viewer);
        setState((prev) => {
          const exists = prev.viewersList.some((v) =>
            sameId(v.user._id, normViewer._id),
          );
          const total =
            typeof uniqueViewers === "number"
              ? uniqueViewers
              : typeof viewCount === "number"
                ? viewCount
                : prev.viewersTotalCount + (exists ? 0 : 1);
          return {
            ...prev,
            viewersTotalCount: total,
            viewersList: exists
              ? prev.viewersList
              : [
                  {
                    user: normViewer,
                    viewedAt: viewedAt || new Date().toISOString(),
                    reaction: null,
                  },
                  ...prev.viewersList,
                ],
          };
        });
      }
    },
    onStoryReaction: ({ storyId, viewer, emoji, reactedAt, viewCount, uniqueViewers }) => {
      if (!storyId) return;
      patchStoryEverywhere(storyId, (s) => {
        const nextCounts = { ...(s.reactionCounts || {}) };
        if (emoji) nextCounts[emoji] = (nextCounts[emoji] || 0) + 1;
        return {
          ...s,
          reactionCounts: nextCounts,
          ...(typeof uniqueViewers === "number"
            ? { uniqueViewers }
            : typeof viewCount === "number"
              ? { uniqueViewers: viewCount }
              : {}),
          ...(typeof viewCount === "number" ? { viewCount } : {}),
        };
      });
      if (
        state.viewersOpen &&
        state.storyForViewers &&
        sameId(state.storyForViewers._id, storyId) &&
        viewer
      ) {
        const normViewer = normalizeStoryUser(viewer);
        setState((prev) => {
          const idx = prev.viewersList.findIndex((v) =>
            sameId(v.user._id, normViewer._id),
          );
          let nextList: StoryViewerEntry[];
          if (idx !== -1) {
            nextList = prev.viewersList.map((v, i) =>
              i === idx
                ? { ...v, reaction: emoji, reactedAt: reactedAt || v.reactedAt }
                : v,
            );
          } else {
            nextList = [
              {
                user: normViewer,
                viewedAt: reactedAt || new Date().toISOString(),
                reaction: emoji,
                reactedAt,
              },
              ...prev.viewersList,
            ];
          }
          return {
            ...prev,
            viewersList: nextList,
            viewersTotalCount:
              typeof viewCount === "number"
                ? viewCount
                : idx === -1
                  ? prev.viewersTotalCount + 1
                  : prev.viewersTotalCount,
          };
        });
      }
    },
    onContactBlocked: ({ userId }) => {
      if (userId) storiesStore.removeUserFromFeed(userId);
      void storiesStore.fetchFeed({ silent: true }).catch(() => {});
    },
    onContactRemoved: ({ contactId }) => {
      if (contactId) storiesStore.removeUserFromFeed(contactId);
      void storiesStore.fetchFeed({ silent: true }).catch(() => {});
    },
    onRelationshipInvalidated: ({ userId }) => {
      if (userId) storiesStore.removeUserFromFeed(userId);
      void storiesStore.fetchFeed({ silent: true }).catch(() => {});
    },
    onRelationsUpdated: ({ blockedUsers }) => {
      if (Array.isArray(blockedUsers)) {
        for (const uid of blockedUsers) {
          storiesStore.removeUserFromFeed(uid);
        }
      }
      void storiesStore.fetchFeed({ silent: true }).catch(() => {});
    },
  });
}

export const storiesStore = {
  getState(): StoriesStoreState {
    return state;
  },

  subscribe(listener: () => void): () => void {
    ensureStoriesLifecycleInitialized();
    listeners.add(listener);
    startExpirationSweepIfNeeded();
    return () => {
      listeners.delete(listener);
      stopExpirationSweepIfIdle();
    };
  },

  removeUserFromFeed(userId: string) {
    const cleanId = userId.trim();
    if (!cleanId) return;
    setState((prev) => {
      const nextFeed = prev.feed.filter((g) => !sameId(g.user._id, cleanId));
      const nextViewerGroups = prev.viewerGroups.filter(
        (g) => !sameId(g.user._id, cleanId),
      );
      const activeGroup = prev.viewerGroups[prev.activeUserIndex];
      const viewingRemoved =
        prev.viewerOpen && activeGroup && sameId(activeGroup.user._id, cleanId);
      return {
        ...prev,
        feed: nextFeed,
        viewerGroups: nextViewerGroups,
        ...(viewingRemoved
          ? { viewerOpen: false, activeUserIndex: 0, activeStoryIndex: 0 }
          : {}),
      };
    });
  },

  reset() {
    pendingViews.clear();
    pendingDeletes.clear();
    feedInFlight = null;
    myInFlight = null;
    state = createInitialState(null);
    notify();
  },

  purgeExpired() {
    const nowMs = Date.now();
    const nextFeed = filterActiveGroups(state.feed, nowMs);
    const nextMy = state.myStories.filter((s) => !isStoryExpired(s, nowMs));
    const nextViewerGroups = filterActiveGroups(state.viewerGroups, nowMs);

    const feedChanged = nextFeed.length !== state.feed.length ||
      nextFeed.some((g, i) => g.stories.length !== state.feed[i]?.stories.length);
    const myChanged = nextMy.length !== state.myStories.length;
    const viewerChanged = nextViewerGroups.length !== state.viewerGroups.length ||
      nextViewerGroups.some(
        (g, i) => g.stories.length !== state.viewerGroups[i]?.stories.length,
      );

    if (!feedChanged && !myChanged && !viewerChanged) return;

    let viewerOpen = state.viewerOpen;
    let activeUserIndex = state.activeUserIndex;
    let activeStoryIndex = state.activeStoryIndex;

    if (viewerOpen && viewerChanged) {
      if (nextViewerGroups.length === 0) {
        viewerOpen = false;
        activeUserIndex = 0;
        activeStoryIndex = 0;
      } else {
        activeUserIndex = Math.min(activeUserIndex, nextViewerGroups.length - 1);
        const len = nextViewerGroups[activeUserIndex]?.stories.length || 0;
        if (len === 0) {
          viewerOpen = false;
        } else {
          activeStoryIndex = Math.min(activeStoryIndex, len - 1);
        }
      }
    }

    setState({
      feed: nextFeed,
      myStories: nextMy,
      viewerGroups: nextViewerGroups,
      viewerOpen,
      activeUserIndex,
      activeStoryIndex,
    });
  },

  async fetchFeed(opts?: {
    refresh?: boolean;
    silent?: boolean;
  }): Promise<StoryFeedGroup[]> {
    ensureStoriesLifecycleInitialized();
    if (feedInFlight && !opts?.refresh) return feedInFlight;

    const uid = state.activeUserId || (await resolveCurrentUserId());
    if (uid && !state.activeUserId) setState({ activeUserId: uid });

    if (!opts?.silent) {
      setState({
        loadingFeed: !state.feedLoaded,
        refreshingFeed: Boolean(opts?.refresh),
        feedError: undefined,
      });
    }

    feedInFlight = (async () => {
      try {
        const raw = await storiesApi.getStoryFeed();
        const active = filterActiveGroups(raw);
        const synced = syncMyStoriesIntoFeed(active, state.myStories);
        setState({
          feed: synced,
          feedLoaded: true,
          loadingFeed: false,
          refreshingFeed: false,
          storiesDisabled: false,
          offline: false,
          feedError: undefined,
        });
        return synced;
      } catch (err) {
        const disabled = isFeatureDisabledError(err);
        const normalized = normalizeMessagesError(err);
        const offline =
          normalized.code === "NETWORK_ERROR" || normalized.code === "TIMEOUT";
        setState({
          loadingFeed: false,
          refreshingFeed: false,
          storiesDisabled: disabled,
          offline,
          feedError: disabled ? undefined : normalized.message,
          ...(disabled ? { feed: [], myStories: [] } : {}),
        });
        if (disabled) return [];
        throw normalized;
      } finally {
        feedInFlight = null;
      }
    })();

    return feedInFlight;
  },

  async fetchMyStories(opts?: { silent?: boolean }): Promise<StoryItem[]> {
    ensureStoriesLifecycleInitialized();
    if (myInFlight) return myInFlight;

    if (!opts?.silent) {
      setState({ loadingMy: true });
    }

    myInFlight = (async () => {
      try {
        const list = await storiesApi.getMyStories();
        const active = list.filter((s) => !isStoryExpired(s));
        setState((prev) => ({
          ...prev,
          myStories: active,
          myLoaded: true,
          loadingMy: false,
          storiesDisabled: false,
          feed: syncMyStoriesIntoFeed(prev.feed, active),
        }));
        return active;
      } catch (err) {
        const disabled = isFeatureDisabledError(err);
        setState({
          loadingMy: false,
          storiesDisabled: disabled,
          ...(disabled ? { myStories: [] } : {}),
        });
        if (disabled) return [];
        throw normalizeMessagesError(err);
      } finally {
        myInFlight = null;
      }
    })();

    return myInFlight;
  },

  async openUserStories(
    userId: string,
    userHint?: Partial<{ fullName: string; username?: string; avatar?: string | null }>,
  ): Promise<boolean> {
    const uid = String(userId || "").trim();
    if (!uid) return false;
    setState({ loadingUserStories: true });
    try {
      const stories = (await storiesApi.getUserStories(uid)).filter(
        (s) => !isStoryExpired(s),
      );
      if (stories.length === 0) {
        setState({ loadingUserStories: false });
        return false;
      }
      const currentUid = state.activeUserId || (await resolveCurrentUserId());
      const firstOwner =
        typeof stories[0].userId === "object"
          ? normalizeStoryUser(stories[0].userId)
          : {
              _id: uid,
              id: uid,
              fullName: userHint?.fullName || userHint?.username || "User",
              username: userHint?.username,
              avatar: userHint?.avatar ?? null,
            };
      const isSelf = sameId(uid, currentUid);
      const group: StoryFeedGroup = {
        user: firstOwner,
        isSelf,
        stories,
        hasUnseen: !isSelf && stories.some((s) => !s.hasViewed),
        latestStoryAt: stories[stories.length - 1]?.createdAt ?? null,
      };
      const startIndex = !isSelf
        ? Math.max(
            0,
            stories.findIndex((s) => !s.hasViewed),
          )
        : 0;

      setState({
        loadingUserStories: false,
        viewerOpen: true,
        viewerSource: "user",
        viewerGroups: [group],
        activeUserIndex: 0,
        activeStoryIndex: startIndex,
        isPaused: false,
      });

      const target = stories[startIndex];
      if (target && !isSelf && !target.hasViewed) {
        void storiesStore.recordView(target._id);
      }
      return true;
    } catch (err) {
      if (isFeatureDisabledError(err)) {
        setState({
          loadingUserStories: false,
          storiesDisabled: true,
          feed: [],
          myStories: [],
        });
        return false;
      }
      setState({ loadingUserStories: false });
      throw normalizeMessagesError(err);
    }
  },

  openFeedViewer(userIndex: number, storyIndex = 0) {
    const activeGroups = filterActiveGroups(state.feed);
    if (userIndex < 0 || userIndex >= activeGroups.length) return;
    const targetGroup = activeGroups[userIndex];
    if (!targetGroup?.stories.length) return;

    let resolvedStoryIndex = Math.max(
      0,
      Math.min(storyIndex, targetGroup.stories.length - 1),
    );
    setState({
      feed: activeGroups,
      viewerOpen: true,
      viewerSource: "feed",
      viewerGroups: activeGroups,
      activeUserIndex: userIndex,
      activeStoryIndex: resolvedStoryIndex,
      isPaused: false,
    });

    const target = targetGroup.stories[resolvedStoryIndex];
    if (target && !targetGroup.isSelf && !target.hasViewed) {
      void storiesStore.recordView(target._id);
    }
  },

  openMyStoryViewer(storyId?: string) {
    const active = state.myStories.filter((s) => !isStoryExpired(s));
    if (active.length === 0) {
      const selfIdx = state.feed.findIndex((g) => g.isSelf);
      if (selfIdx !== -1) {
        storiesStore.openFeedViewer(selfIdx, 0);
      }
      return;
    }

    const first = active[0];
    const selfFeed = state.feed.find((g) => g.isSelf);
    const ownerUser =
      selfFeed?.user ??
      (typeof first.userId === "object"
        ? normalizeStoryUser(first.userId)
        : {
            _id: String(first.userId || state.activeUserId || ""),
            fullName: "Your Story",
          });

    const myGroup: StoryFeedGroup = {
      user: ownerUser,
      isSelf: true,
      stories: active,
      hasUnseen: false,
      latestStoryAt: active[0]?.createdAt ?? null,
    };

    const idx = storyId
      ? Math.max(
          0,
          active.findIndex((s) => sameId(s._id, storyId)),
        )
      : 0;

    setState({
      viewerOpen: true,
      viewerSource: "my",
      viewerGroups: [myGroup],
      activeUserIndex: 0,
      activeStoryIndex: idx,
      myStoriesOpen: false,
      isPaused: false,
    });
  },

  closeViewer() {
    setState({
      viewerOpen: false,
      isPaused: false,
    });
  },

  setPaused(paused: boolean) {
    setState({ isPaused: paused });
  },

  nextStory(): boolean {
    const groups = filterActiveGroups(state.viewerGroups);
    const curGroup = groups[state.activeUserIndex];
    if (!curGroup) {
      storiesStore.closeViewer();
      return false;
    }

    if (state.activeStoryIndex < curGroup.stories.length - 1) {
      const nextIdx = state.activeStoryIndex + 1;
      setState({ viewerGroups: groups, activeStoryIndex: nextIdx, isPaused: false });
      const st = curGroup.stories[nextIdx];
      if (st && !curGroup.isSelf && !st.hasViewed) {
        void storiesStore.recordView(st._id);
      }
      return true;
    }

    if (state.activeUserIndex < groups.length - 1) {
      const nextUserIdx = state.activeUserIndex + 1;
      const nextGroup = groups[nextUserIdx];
      const nextIdx = !nextGroup.isSelf
        ? Math.max(
            0,
            nextGroup.stories.findIndex((s) => !s.hasViewed),
          )
        : 0;
      setState({
        viewerGroups: groups,
        activeUserIndex: nextUserIdx,
        activeStoryIndex: nextIdx,
        isPaused: false,
      });
      const st = nextGroup.stories[nextIdx];
      if (st && !nextGroup.isSelf && !st.hasViewed) {
        void storiesStore.recordView(st._id);
      }
      return true;
    }

    storiesStore.closeViewer();
    return false;
  },

  prevStory(): boolean {
    const groups = filterActiveGroups(state.viewerGroups);
    const curGroup = groups[state.activeUserIndex];
    if (!curGroup) {
      storiesStore.closeViewer();
      return false;
    }

    if (state.activeStoryIndex > 0) {
      const prevIdx = state.activeStoryIndex - 1;
      setState({ viewerGroups: groups, activeStoryIndex: prevIdx, isPaused: false });
      return true;
    }

    if (state.activeUserIndex > 0) {
      const prevUserIdx = state.activeUserIndex - 1;
      const prevGroup = groups[prevUserIdx];
      const prevIdx = Math.max(0, prevGroup.stories.length - 1);
      setState({
        viewerGroups: groups,
        activeUserIndex: prevUserIdx,
        activeStoryIndex: prevIdx,
        isPaused: false,
      });
      return true;
    }

    return false;
  },

  setCreatorOpen(open: boolean) {
    setState({
      creatorOpen: open,
      ...(!open ? { createError: undefined, uploadProgress: 0 } : {}),
    });
  },

  setMyStoriesOpen(open: boolean) {
    setState({ myStoriesOpen: open });
    if (open) {
      void storiesStore.fetchMyStories().catch(() => {});
    }
  },

  closeViewersSheet() {
    setState({
      viewersOpen: false,
      storyForViewers: null,
      viewersList: [],
      viewersError: undefined,
      isPaused: false,
    });
  },

  cancelCreateStory() {
    if (createUploadController) {
      createUploadController.abort();
      createUploadController = null;
    }
    setState({
      creating: false,
      uploadProgress: 0,
      createError: undefined,
    });
  },

  async createStory(payload: CreateStoryPayload): Promise<StoryItem> {
    if (state.creating) {
      throw new Error("Story upload is already in progress.");
    }
    const controller = new AbortController();
    createUploadController = controller;
    setState({ creating: true, uploadProgress: 5, createError: undefined });
    try {
      const created = await storiesApi.createStory(payload, {
        signal: controller.signal,
        onProgress: (percent) => {
          setState({ uploadProgress: percent });
        },
      });
      const normalized = normalizeStoryItem(created);
      setState((prev) => ({
        ...prev,
        uploadProgress: 100,
        creating: false,
        creatorOpen: false,
        myStories: [
          normalized,
          ...prev.myStories.filter((s) => !sameId(s._id, normalized._id)),
        ],
      }));
      void Promise.all([
        storiesStore.fetchFeed({ refresh: true, silent: true }).catch(() => []),
        storiesStore.fetchMyStories({ silent: true }).catch(() => []),
      ]);
      return normalized;
    } catch (err: any) {
      const canceled =
        controller.signal.aborted ||
        err?.code === "ERR_CANCELED" ||
        err?.name === "CanceledError";
      if (canceled) {
        setState({
          creating: false,
          uploadProgress: 0,
          createError: undefined,
        });
        const abortErr = new Error("Story upload canceled.");
        (abortErr as Error & { code?: string }).code = "ERR_CANCELED";
        throw abortErr;
      }
      const normalized = normalizeMessagesError(err);
      setState({
        creating: false,
        uploadProgress: 0,
        createError: normalized.message,
      });
      throw normalized;
    } finally {
      if (createUploadController === controller) {
        createUploadController = null;
      }
    }
  },

  async recordView(storyId: string): Promise<void> {
    const sid = String(storyId || "").trim();
    if (!sid) return;
    const existing = pendingViews.get(sid);
    if (existing) return existing;
    const task = (async () => {
      try {
        const res = await storiesApi.recordStoryView(sid);
        patchStoryEverywhere(sid, (s) => ({
          ...s,
          hasViewed: true,
          ...(s.viewCount !== undefined || res.isOwner
            ? { viewCount: res.viewCount, uniqueViewers: res.uniqueViewers }
            : {}),
        }));
      } catch {
        // Do not mark viewed if request failed; allow retry on next view
      } finally {
        pendingViews.delete(sid);
      }
    })();
    pendingViews.set(sid, task);
    return task;
  },

  async reactToStory(storyId: string, emoji: string): Promise<void> {
    const sid = String(storyId || "").trim();
    if (!sid || state.reacting) return;
    setState({ reacting: true });
    try {
      await storiesApi.reactToStory(sid, emoji);
      patchStoryEverywhere(sid, (s) => ({
        ...s,
        hasViewed: true,
        reactionCounts: {
          ...(s.reactionCounts || {}),
          [emoji]: ((s.reactionCounts || {})[emoji] ?? 0) + 1,
        },
      }));
      void storiesStore.recordView(sid);
    } catch (err) {
      throw normalizeMessagesError(err);
    } finally {
      setState({ reacting: false });
    }
  },

  async replyToStory(
    storyId: string,
    text: string,
    ownerId?: string,
  ): Promise<{ reply: StoryReplyResponse; peerId: string }> {
    const sid = String(storyId || "").trim();
    const clean = String(text || "").trim();
    if (!sid || !clean) {
      throw new Error("Reply message cannot be empty.");
    }
    if (state.sendingReply) {
      throw new Error("Reply is already sending.");
    }
    setState({ sendingReply: true });
    try {
      const reply = await storiesApi.replyToStory(sid, clean);
      patchStoryEverywhere(sid, (s) => ({ ...s, hasViewed: true }));
      const resolvedPeer = String(
        reply?.payload?.receiverId || ownerId || "",
      );
      void messagesStore.fetchSidebar({ silent: true }).catch(() => {});
      return { reply, peerId: resolvedPeer };
    } catch (err) {
      throw normalizeMessagesError(err);
    } finally {
      setState({ sendingReply: false });
    }
  },

  async fetchStoryViewers(
    story: StoryItem,
    page = 1,
  ): Promise<void> {
    const sid = String(story._id || story.id || "");
    if (!sid) return;
    setState({
      viewersOpen: true,
      storyForViewers: story,
      isPaused: state.viewerOpen ? true : state.isPaused,
      loadingViewers: page === 1,
      loadingMoreViewers: page > 1,
      viewersError: undefined,
      ...(page === 1
        ? {
            viewersList: [],
            viewersPage: 1,
            viewersHasMore: false,
            viewersTotalCount: story.viewCount ?? story.uniqueViewers ?? 0,
          }
        : {}),
    });

    try {
      const res = await storiesApi.getStoryViewers(sid, { page, limit: 50 });
      const total = res.totalViews ?? res.uniqueViewers ?? res.viewers.length;
      setState((prev) => {
        const merged =
          page === 1
            ? res.viewers
            : [
                ...prev.viewersList,
                ...res.viewers.filter(
                  (nv) =>
                    !prev.viewersList.some((ov) =>
                      sameId(ov.user._id, nv.user._id),
                    ),
                ),
              ];
        return {
          ...prev,
          viewersList: merged,
          viewersTotalCount: total,
          viewersPage: res.page,
          viewersHasMore: res.hasMore,
          loadingViewers: false,
          loadingMoreViewers: false,
          viewersError: undefined,
        };
      });
      patchStoryEverywhere(sid, (s) => ({
        ...s,
        viewCount: total,
        uniqueViewers: res.uniqueViewers ?? total,
      }));
    } catch (err) {
      const normalized = normalizeMessagesError(err);
      setState({
        loadingViewers: false,
        loadingMoreViewers: false,
        viewersError: normalized.message,
      });
      throw normalized;
    }
  },

  async loadMoreViewers(): Promise<void> {
    if (
      !state.storyForViewers ||
      state.loadingViewers ||
      state.loadingMoreViewers ||
      !state.viewersHasMore
    ) {
      return;
    }
    await storiesStore.fetchStoryViewers(
      state.storyForViewers,
      state.viewersPage + 1,
    );
  },

  async deleteStory(storyId: string): Promise<void> {
    const sid = String(storyId || "").trim();
    if (!sid || pendingDeletes.has(sid)) return;
    pendingDeletes.add(sid);
    setState((prev) => ({
      ...prev,
      deletingIds: [...prev.deletingIds, sid],
    }));

    try {
      await storiesApi.deleteStory(sid);
      patchStoryEverywhere(sid, () => null);
      void Promise.all([
        storiesStore.fetchFeed({ silent: true }).catch(() => []),
        storiesStore.fetchMyStories({ silent: true }).catch(() => []),
      ]);
    } catch (err) {
      throw normalizeMessagesError(err);
    } finally {
      pendingDeletes.delete(sid);
      setState((prev) => ({
        ...prev,
        deletingIds: prev.deletingIds.filter((id) => !sameId(id, sid)),
      }));
    }
  },

  _teardownForTests() {
    if (createUploadController) {
      createUploadController.abort();
      createUploadController = null;
    }
    if (expirationInterval) {
      clearInterval(expirationInterval);
      expirationInterval = null;
    }
    socketUnsubscribe?.();
    tokenUnsubscribe?.();
    authUnsubscribe?.();
    appStateSub?.remove?.();
    socketUnsubscribe = null;
    tokenUnsubscribe = null;
    authUnsubscribe = null;
    appStateSub = null;
    lifecycleInitialized = false;
  },
};

export default storiesStore;
