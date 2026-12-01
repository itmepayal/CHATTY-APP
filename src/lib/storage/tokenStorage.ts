import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";

const ACCESS_TOKEN_KEY = "chatty_token";
const REFRESH_TOKEN_KEY = "chatty_refresh_token";

const useSecure = Platform.OS !== "web";

let accessMemory: string | null = null;
let refreshMemory: string | null = null;
const tokenListeners = new Set<() => void>();

const notifyTokenUpdate = () => {
  for (const listener of tokenListeners) {
    try {
      listener();
    } catch {}
  }
};

async function readKey(key: string): Promise<string | null> {
  return useSecure
    ? SecureStore.getItemAsync(key)
    : AsyncStorage.getItem(key);
}

async function writeKey(key: string, value: string): Promise<void> {
  if (useSecure) await SecureStore.setItemAsync(key, value);
  else await AsyncStorage.setItem(key, value);
}

async function removeKey(key: string): Promise<void> {
  if (useSecure) await SecureStore.deleteItemAsync(key);
  else await AsyncStorage.removeItem(key);
}

export const tokenStorage = {
  async get(): Promise<string | null> {
    if (accessMemory) return accessMemory;
    try {
      const v = await readKey(ACCESS_TOKEN_KEY);
      accessMemory = v;
      return v;
    } catch {
      return accessMemory;
    }
  },

  subscribe(listener: () => void): () => void {
    tokenListeners.add(listener);
    return () => tokenListeners.delete(listener);
  },

  async set(token: string): Promise<void> {
    accessMemory = token;
    notifyTokenUpdate();
    try {
      await writeKey(ACCESS_TOKEN_KEY, token);
    } catch {
      // keep in-memory token if storage write fails
    }
  },

  async getRefreshToken(): Promise<string | null> {
    if (refreshMemory) return refreshMemory;
    try {
      const v = await readKey(REFRESH_TOKEN_KEY);
      refreshMemory = v;
      return v;
    } catch {
      return refreshMemory;
    }
  },

  async setRefreshToken(token: string): Promise<void> {
    refreshMemory = token;
    try {
      await writeKey(REFRESH_TOKEN_KEY, token);
    } catch {
      // keep in-memory refresh token if storage write fails
    }
  },

  async setTokens(tokens: {
    accessToken?: string | null;
    refreshToken?: string | null;
  }): Promise<void> {
    if (tokens.accessToken) {
      await tokenStorage.set(tokens.accessToken);
    }
    if (tokens.refreshToken) {
      await tokenStorage.setRefreshToken(tokens.refreshToken);
    }
  },

  async clear(): Promise<void> {
    accessMemory = null;
    refreshMemory = null;
    try {
      await Promise.all([
        removeKey(ACCESS_TOKEN_KEY),
        removeKey(REFRESH_TOKEN_KEY),
      ]);
    } catch {
      // ignore cleanup failures
    }
  },
};
