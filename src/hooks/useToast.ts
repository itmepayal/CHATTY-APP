import { useToastContext } from "../components/toast/ToastProvider";
import type { ToastController } from "../components/toast/toast.types";

/**
 * Access the global centralized toast controller anywhere under <ToastProvider>.
 * Returns a callable controller with `.show()`, `.success()`, `.error()`,
 * `.warning()`, `.info()`, `.loading()`, `.update()`, `.dismiss()`,
 * `.dismissAll()`, and `.promise()`.
 */
export function useToast(): ToastController {
  const { controller } = useToastContext();
  return controller;
}

export { toast } from "../components/toast/toastService";
export type {
  ShowToastInput,
  ToastAction,
  ToastController,
  ToastOptions,
  ToastPosition,
  ToastPromiseMessages,
  ToastType,
} from "../components/toast/toast.types";
