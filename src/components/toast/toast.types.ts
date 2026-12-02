export type ToastType = "success" | "error" | "warning" | "info" | "loading";

export type ToastPosition = "top" | "bottom";

export type ToastAction = {
  label: string;
  onPress: () => void;
  primary?: boolean;
  autoDismiss?: boolean;
};

export type ToastOptions = {
  id?: string;
  type?: ToastType;
  title?: string;
  message?: string;
  duration?: number;
  dismissible?: boolean;
  position?: ToastPosition;
  action?: ToastAction | ToastAction[];
  dedupKey?: string;
};

export type ShowToastInput = string | ToastOptions;

export type ToastRecord = {
  id: string;
  type: ToastType;
  title: string;
  message: string;
  duration: number;
  dismissible: boolean;
  position: ToastPosition;
  action: ToastAction | ToastAction[] | null;
  createdAt: number;
  pausedAt: number | null;
  resumedAt?: number;
  remainingTime: number;
  exiting: boolean;
  updatedAt: number;
};

export type ToastPromiseMessages<T> = {
  loading?: string;
  success?: string | ((data: T) => string);
  error?: string | ((err: unknown) => string);
};

export interface ToastController {
  (input: ShowToastInput, options?: ToastOptions): string;
  show: (input: ShowToastInput, options?: ToastOptions) => string;
  success: (message: string, options?: Omit<ToastOptions, "type">) => string;
  error: (message: string, options?: Omit<ToastOptions, "type">) => string;
  warning: (message: string, options?: Omit<ToastOptions, "type">) => string;
  info: (message: string, options?: Omit<ToastOptions, "type">) => string;
  loading: (message: string, options?: Omit<ToastOptions, "type">) => string;
  update: (id: string, options: Partial<ToastOptions>) => string | undefined;
  dismiss: (id?: string) => void;
  dismissAll: () => void;
  promise: <T>(
    promise: Promise<T>,
    messages: ToastPromiseMessages<T>,
    options?: Omit<ToastOptions, "type">,
  ) => Promise<T>;
}
