import { useCallback, useEffect, useRef, useState } from "react";
import { authState } from "../lib/storage/authState";

function getMessage(error: any) {
  const status = error?.response?.status;
  if (status === 401) return "Your session expired. Sign in again to use AI.";
  if (status === 403) return error?.response?.data?.message || "You do not have permission for this AI action.";
  if (status === 404) return error?.response?.data?.message || "This AI resource was not found. Refresh the screen and try again.";
  if (status === 429) return error?.response?.data?.message || "AI is busy. Wait a moment and retry.";
  if (status >= 500) return "The AI service is temporarily unavailable. Try again.";
  if (!error?.response && (error?.code === "ERR_NETWORK" || error?.message === "Network Error")) return "No internet connection. Check your connection and retry.";
  if (error?.code === "ERR_CANCELED" || error?.name === "CanceledError") return "";
  return error?.response?.data?.message || error?.message || "The AI request failed. Try again.";
}

export function useAiRequests() {
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const active = useRef(new Map<string, AbortController>());
  const mounted = useRef(true);

  const cancel = useCallback((key: string) => {
    active.current.get(key)?.abort();
    active.current.delete(key);
    if (mounted.current) setLoading((current) => ({ ...current, [key]: false }));
  }, []);

  const run = useCallback(async <T,>(key: string, request: (signal: AbortSignal) => Promise<T>) => {
    active.current.get(key)?.abort();
    const controller = new AbortController();
    active.current.set(key, controller);
    setLoading((current) => ({ ...current, [key]: true }));
    setErrors((current) => ({ ...current, [key]: "" }));
    try {
      const result = await request(controller.signal);
      if (!controller.signal.aborted) return result;
      return null;
    } catch (error) {
      const message = getMessage(error);
      if (!controller.signal.aborted && message) setErrors((current) => ({ ...current, [key]: message }));
      throw error;
    } finally {
      if (active.current.get(key) === controller) {
        active.current.delete(key);
        setLoading((current) => ({ ...current, [key]: false }));
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = authState.subscribe((authenticated) => {
      if (authenticated === false) {
        active.current.forEach((controller) => controller.abort());
        active.current.clear();
        setLoading({});
        setErrors({});
      }
    });
    return () => {
      mounted.current = false;
      unsubscribe();
      active.current.forEach((controller) => controller.abort());
      active.current.clear();
    };
  }, []);

  return { loading, errors, run, cancel };
}
