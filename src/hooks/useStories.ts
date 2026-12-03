import {
  useCallback,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import type { CreateStoryPayload, StoryItem } from "../lib/api/stories.api";
import { type StoriesStoreState, storiesStore } from "../lib/stories/storiesStore";

export function useStoriesStore(): StoriesStoreState {
  return useSyncExternalStore(
    storiesStore.subscribe,
    storiesStore.getState,
    storiesStore.getState,
  );
}

export function useStoriesFeed({ autoFetch = true }: { autoFetch?: boolean } = {}) {
  const s = useStoriesStore();

  useEffect(() => {
    if (autoFetch) {
      void storiesStore.fetchFeed({ silent: s.feedLoaded }).catch(() => {});
      void storiesStore.fetchMyStories({ silent: s.myLoaded }).catch(() => {});
    }
  }, [autoFetch]);

  const selfGroup = useMemo(
    () => s.feed.find((g) => g.isSelf) ?? null,
    [s.feed],
  );

  const otherGroups = useMemo(
    () => s.feed.filter((g) => !g.isSelf),
    [s.feed],
  );

  const unseenUsersCount = useMemo(
    () => otherGroups.filter((g) => g.hasUnseen).length,
    [otherGroups],
  );

  const refresh = useCallback(async () => {
    const [feed] = await Promise.all([
      storiesStore.fetchFeed({ refresh: true }),
      storiesStore.fetchMyStories({ silent: true }).catch(() => []),
    ]);
    return feed;
  }, []);

  const openCreator = useCallback(() => {
    storiesStore.setCreatorOpen(true);
  }, []);

  const openMyStories = useCallback(() => {
    storiesStore.setMyStoriesOpen(true);
  }, []);

  const openFeedViewer = useCallback((userIndex: number, storyIndex = 0) => {
    storiesStore.openFeedViewer(userIndex, storyIndex);
  }, []);

  const openMyStoryViewer = useCallback((storyId?: string) => {
    storiesStore.openMyStoryViewer(storyId);
  }, []);

  const openUserStories = useCallback(
    (
      userId: string,
      hint?: Partial<{ fullName: string; username?: string; avatar?: string | null }>,
    ) => storiesStore.openUserStories(userId, hint),
    [],
  );

  return {
    feed: s.feed,
    selfGroup,
    otherGroups,
    myStories: s.myStories,
    unseenUsersCount,
    loading: s.loadingFeed,
    refreshing: s.refreshingFeed,
    loaded: s.feedLoaded,
    disabled: s.storiesDisabled,
    offline: s.offline,
    error: s.feedError,
    refresh,
    openCreator,
    openMyStories,
    openFeedViewer,
    openMyStoryViewer,
    openUserStories,
  };
}

export function useMyStories({ autoFetch = true }: { autoFetch?: boolean } = {}) {
  const s = useStoriesStore();

  useEffect(() => {
    if (autoFetch && !s.myLoaded) {
      void storiesStore.fetchMyStories().catch(() => {});
    }
  }, [autoFetch, s.myLoaded]);

  const refresh = useCallback(() => storiesStore.fetchMyStories(), []);

  const createStory = useCallback(
    (payload: CreateStoryPayload) => storiesStore.createStory(payload),
    [],
  );

  const deleteStory = useCallback(
    (storyId: string) => storiesStore.deleteStory(storyId),
    [],
  );

  const openViewers = useCallback(
    (story: StoryItem) => storiesStore.fetchStoryViewers(story, 1),
    [],
  );

  return {
    myStories: s.myStories,
    loading: s.loadingMy,
    loaded: s.myLoaded,
    creating: s.creating,
    uploadProgress: s.uploadProgress,
    deletingIds: s.deletingIds,
    refresh,
    createStory,
    deleteStory,
    openViewers,
  };
}
