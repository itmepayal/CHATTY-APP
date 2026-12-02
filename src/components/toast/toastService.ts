import type {
  ShowToastInput,
  ToastController,
  ToastOptions,
  ToastPosition,
  ToastPromiseMessages,
  ToastRecord,
  ToastType,
} from "./toast.types";

const DEFAULT_DURATIONS: Record<ToastType, number> = {
  success: 3500,
  error: 5000,
  warning: 4500,
  info: 3500,
  loading: Infinity,
};

export const MAX_TOASTS = 4;
export const DEDUP_WINDOW_MS = 1500;
export const EXIT_ANIM_MS = 180;

type Listener = (toasts: ToastRecord[]) => void;

const sanitizeText = (raw: unknown): string => {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim();
};

class ToastService {
  private toasts: ToastRecord[] = [];
  private listeners = new Set<Listener>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private exitTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private recentKeys = new Map<string, { timestamp: number; id: string }>();
  private idCounter = 0;

  private generateId(): string {
    this.idCounter += 1;
    return `toast-${Date.now()}-${this.idCounter}`;
  }

  private notify(): void {
    const snapshot = [...this.toasts];
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // Ignore broken listener
      }
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener([...this.toasts]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getToasts(): ToastRecord[] {
    return [...this.toasts];
  }

  private clearTimer(id: string): void {
    const t = this.timers.get(id);
    if (t !== undefined) {
      clearTimeout(t);
      this.timers.delete(id);
    }
  }

  private clearExitTimer(id: string): void {
    const t = this.exitTimers.get(id);
    if (t !== undefined) {
      clearTimeout(t);
      this.exitTimers.delete(id);
    }
  }

  private scheduleTimer(id: string, duration: number): void {
    this.clearTimer(id);
    if (duration === Infinity || duration <= 0 || !Number.isFinite(duration)) {
      return;
    }
    const timer = setTimeout(() => {
      this.dismiss(id);
    }, duration);
    this.timers.set(id, timer);
  }

  private removeImmediately(id: string): void {
    this.clearTimer(id);
    this.clearExitTimer(id);
    const prev = this.toasts.length;
    this.toasts = this.toasts.filter((t) => t.id !== id);
    if (this.toasts.length !== prev) {
      this.notify();
    }
  }

  show(input: ShowToastInput, extraOptions: ToastOptions = {}): string {
    const merged: ToastOptions =
      typeof input === "string"
        ? { ...extraOptions, message: input }
        : { ...input, ...extraOptions };

    const type: ToastType = merged.type ?? "info";
    const title = sanitizeText(merged.title);
    const message = sanitizeText(merged.message);
    if (!title && !message) return "";

    const duration =
      merged.duration !== undefined
        ? merged.duration
        : (DEFAULT_DURATIONS[type] ?? DEFAULT_DURATIONS.info);

    const position: ToastPosition = merged.position ?? "top";
    const now = Date.now();
    const hasExplicitId = typeof merged.id === "string" && merged.id.length > 0;
    const dedupKey = merged.dedupKey || `${type}:${title}:${message}`;

    // Skip rapid identical non-updated toasts inside dedup window
    if (!hasExplicitId) {
      const activeSame = this.toasts.find(
        (t) => !t.exiting && `${t.type}:${t.title}:${t.message}` === dedupKey,
      );
      if (activeSame) {
        this.scheduleTimer(activeSame.id, duration);
        this.recentKeys.set(dedupKey, { timestamp: now, id: activeSame.id });
        return activeSame.id;
      }

      const last = this.recentKeys.get(dedupKey);
      if (last && now - last.timestamp < DEDUP_WINDOW_MS) {
        return last.id;
      }
    }

    const toastId = hasExplicitId ? (merged.id as string) : this.generateId();
    this.recentKeys.set(dedupKey, { timestamp: now, id: toastId });

    if (this.recentKeys.size > 50) {
      for (const [k, entry] of this.recentKeys.entries()) {
        if (now - entry.timestamp > DEDUP_WINDOW_MS * 2) {
          this.recentKeys.delete(k);
        }
      }
    }

    this.clearExitTimer(toastId);
    const existingIndex = this.toasts.findIndex((t) => t.id === toastId);

    const record: ToastRecord = {
      id: toastId,
      type,
      title,
      message,
      duration,
      dismissible: merged.dismissible !== false,
      position,
      action: merged.action ?? null,
      createdAt: now,
      pausedAt: null,
      remainingTime: duration,
      exiting: false,
      updatedAt: now,
    };

    if (existingIndex >= 0) {
      this.clearTimer(toastId);
      const nextList = [...this.toasts];
      nextList[existingIndex] = record;
      this.toasts = nextList;
    } else {
      const visible = this.toasts.filter((t) => !t.exiting);
      if (visible.length >= MAX_TOASTS) {
        const oldestAuto = visible.find(
          (t) => t.type !== "loading" && Number.isFinite(t.duration),
        );
        const evictId = oldestAuto?.id ?? visible[0]?.id;
        if (evictId) {
          this.removeImmediately(evictId);
        }
      }
      this.toasts = [...this.toasts, record];
    }

    if (Number.isFinite(duration) && duration > 0) {
      this.scheduleTimer(toastId, duration);
    }

    this.notify();
    return toastId;
  }

  success(message: string, options: Omit<ToastOptions, "type"> = {}): string {
    return this.show(message, { ...options, type: "success" });
  }

  error(message: string, options: Omit<ToastOptions, "type"> = {}): string {
    return this.show(message, { ...options, type: "error" });
  }

  warning(message: string, options: Omit<ToastOptions, "type"> = {}): string {
    return this.show(message, { ...options, type: "warning" });
  }

  info(message: string, options: Omit<ToastOptions, "type"> = {}): string {
    return this.show(message, { ...options, type: "info" });
  }

  loading(message: string, options: Omit<ToastOptions, "type"> = {}): string {
    return this.show(message, {
      duration: Infinity,
      dismissible: false,
      ...options,
      type: "loading",
    });
  }

  update(id: string, options: Partial<ToastOptions>): string | undefined {
    const existing = this.toasts.find((t) => t.id === id);
    if (!existing) return undefined;

    return this.show({
      id,
      type: options.type ?? existing.type,
      title: options.title !== undefined ? options.title : existing.title,
      message: options.message !== undefined ? options.message : existing.message,
      duration: options.duration,
      dismissible: options.dismissible ?? existing.dismissible,
      position: options.position ?? existing.position,
      action: options.action !== undefined ? options.action : existing.action ?? undefined,
    });
  }

  pause(id: string): void {
    const target = this.toasts.find((t) => t.id === id);
    if (
      !target ||
      target.exiting ||
      !Number.isFinite(target.duration) ||
      target.pausedAt
    ) {
      return;
    }

    this.clearTimer(id);
    const now = Date.now();
    const elapsed = now - (target.resumedAt ?? target.createdAt);
    target.remainingTime = Math.max(0, target.remainingTime - elapsed);
    target.pausedAt = now;
    this.notify();
  }

  resume(id: string): void {
    const target = this.toasts.find((t) => t.id === id);
    if (
      !target ||
      target.exiting ||
      !Number.isFinite(target.duration) ||
      !target.pausedAt
    ) {
      return;
    }

    const remaining = target.remainingTime > 0 ? target.remainingTime : 800;
    target.pausedAt = null;
    target.resumedAt = Date.now();
    this.scheduleTimer(id, remaining);
    this.notify();
  }

  dismiss(id?: string): void {
    if (!id) {
      this.dismissAll();
      return;
    }

    const target = this.toasts.find((t) => t.id === id);
    if (!target || target.exiting) return;

    this.clearTimer(id);
    this.toasts = this.toasts.map((t) =>
      t.id === id ? { ...t, exiting: true } : t,
    );
    this.notify();

    this.clearExitTimer(id);
    const exitTimer = setTimeout(() => {
      this.removeImmediately(id);
    }, EXIT_ANIM_MS);
    this.exitTimers.set(id, exitTimer);
  }

  dismissAll(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    for (const timer of this.exitTimers.values()) clearTimeout(timer);
    this.exitTimers.clear();
    if (this.toasts.length > 0) {
      this.toasts = [];
      this.notify();
    }
  }

  /** Clears all active toasts and deduplication cache cleanly (e.g. on reset/tests). */
  reset(): void {
    this.dismissAll();
    this.recentKeys.clear();
  }

  async promise<T>(
    promise: Promise<T>,
    messages: ToastPromiseMessages<T>,
    options: Omit<ToastOptions, "type"> = {},
  ): Promise<T> {
    const id = this.loading(messages.loading || "Working…", options);
    try {
      const data = await promise;
      const okMsg =
        typeof messages.success === "function"
          ? messages.success(data)
          : messages.success || "Completed successfully";
      this.update(id, { type: "success", message: okMsg, dismissible: true });
      return data;
    } catch (err: unknown) {
      const errMsg =
        typeof messages.error === "function"
          ? messages.error(err)
          : messages.error || "Something went wrong";
      this.update(id, { type: "error", message: errMsg, dismissible: true });
      throw err;
    }
  }
}

export const toastService = new ToastService();

export const toast: ToastController = Object.assign(
  (input: ShowToastInput, options?: ToastOptions) =>
    toastService.show(input, options),
  {
    show: (input: ShowToastInput, options?: ToastOptions) =>
      toastService.show(input, options),
    success: (message: string, options?: Omit<ToastOptions, "type">) =>
      toastService.success(message, options),
    error: (message: string, options?: Omit<ToastOptions, "type">) =>
      toastService.error(message, options),
    warning: (message: string, options?: Omit<ToastOptions, "type">) =>
      toastService.warning(message, options),
    info: (message: string, options?: Omit<ToastOptions, "type">) =>
      toastService.info(message, options),
    loading: (message: string, options?: Omit<ToastOptions, "type">) =>
      toastService.loading(message, options),
    update: (id: string, options: Partial<ToastOptions>) =>
      toastService.update(id, options),
    dismiss: (id?: string) => toastService.dismiss(id),
    dismissAll: () => toastService.dismissAll(),
    promise: <T,>(
      p: Promise<T>,
      messages: ToastPromiseMessages<T>,
      options?: Omit<ToastOptions, "type">,
    ) => toastService.promise(p, messages, options),
  },
);
