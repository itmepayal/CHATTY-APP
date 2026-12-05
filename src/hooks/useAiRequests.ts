import { useCallback, useEffect, useRef, useState } from "react";
import { authState } from "../lib/storage/authState";

type ApiErrorLike = {
  response?: { status?: number; data?: { message?: unknown } };
  code?: string;
  name?: string;
  message?: string;
};

function getMessage(error: unknown): string {
  const err = error as ApiErrorLike;
  if (err?.code === "ERR_CANCELED" || err?.name === "CanceledError") return "";
  const status = err?.response?.status;
  const serverMsg =
    typeof err?.response?.data?.message === "string" &&
    err.response.data.message.trim()
      ? err.response.data.message.trim()
      : "";

  if (status === 400) return serverMsg || "Invalid request. Check your input.";
  if (status === 401) return "Your session expired. Sign in again to use AI.";
  if (status === 403) {
    return serverMsg || "You do not have permission for this AI action.";
  }
  if (status === 404) {
    return (
      serverMsg ||
      "This AI resource was not found. Refresh the screen and try again."
    );
  }
  if (status === 422) {
    return serverMsg || "The AI request contained invalid parameters.";
  }
  if (status === 429) {
    return serverMsg || "AI is busy. Wait a moment and retry.";
  }
  if (typeof status === "number" && status >= 500) {
    return "The AI service is temporarily unavailable. Try again.";
  }
  if (
    !err?.response &&
    (err?.code === "ERR_NETWORK" || err?.message === "Network Error")
  ) {
    return "No internet connection. Check your connection and retry.";
  }
  return serverMsg || err?.message || "The AI request failed. Try again.";
}

export function useAiRequests() {
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const active = useRef(new Map<string, AbortController>());
  const mounted = useRef(true);

  const cancel = useCallback((key: string) => {
    active.current.get(key)?.abort();
    active.current.delete(key);
    if (mounted.current) {
      setLoading((current) => ({ ...current, [key]: false }));
    }
  }, []);

  const run = useCallback(
    async <T,>(key: string, request: (signal: AbortSignal) => Promise<T>) => {
      active.current.get(key)?.abort();
      const controller = new AbortController();
      active.current.set(key, controller);
      if (mounted.current) {
        setLoading((current) => ({ ...current, [key]: true }));
        setErrors((current) => ({ ...current, [key]: "" }));
      }
      try {
        const result = await request(controller.signal);
        if (!controller.signal.aborted && mounted.current) return result;
        return null;
      } catch (error) {
        const message = getMessage(error);
        if (
          !controller.signal.aborted &&
          mounted.current &&
          message
        ) {
          setErrors((current) => ({ ...current, [key]: message }));
        }
        throw error;
      } finally {
        if (active.current.get(key) === controller) {
          active.current.delete(key);
          if (mounted.current) {
            setLoading((current) => ({ ...current, [key]: false }));
          }
        }
      }
    },
    [],
  );

  useEffect(() => {
    mounted.current = true;
    const activeRequests = active.current;
    const unsubscribe = authState.subscribe((authenticated) => {
      if (authenticated === false) {
        activeRequests.forEach((controller) => controller.abort());
        activeRequests.clear();
        if (mounted.current) {
          setLoading({});
          setErrors({});
        }
      }
    });
    return () => {
      mounted.current = false;
      unsubscribe();
      activeRequests.forEach((controller) => controller.abort());
      activeRequests.clear();
    };
  }, []);

  return { loading, errors, run, cancel };
}
