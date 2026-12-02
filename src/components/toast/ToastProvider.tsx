import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ToastItem } from "./ToastItem";
import { toast, toastService } from "./toastService";
import type { ToastController, ToastRecord } from "./toast.types";

type ToastContextValue = {
  toasts: ToastRecord[];
  controller: ToastController;
};

const ToastContext = createContext<ToastContextValue>({
  toasts: [],
  controller: toast,
});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const [toasts, setToasts] = useState<ToastRecord[]>(() =>
    toastService.getToasts(),
  );

  useEffect(() => {
    const unsub = toastService.subscribe((next) => {
      setToasts(next);
    });
    return () => {
      unsub();
    };
  }, []);

  const topToasts = useMemo(
    () => toasts.filter((t) => t.position !== "bottom"),
    [toasts],
  );
  const bottomToasts = useMemo(
    () => toasts.filter((t) => t.position === "bottom"),
    [toasts],
  );

  const ctxValue = useMemo<ToastContextValue>(
    () => ({
      toasts,
      controller: toast,
    }),
    [toasts],
  );

  return (
    <ToastContext.Provider value={ctxValue}>
      {children}

      {topToasts.length > 0 ? (
        <View
          pointerEvents="box-none"
          style={[
            st.viewport,
            st.viewportTop,
            { top: Math.max(insets.top, 10) + 8 },
          ]}
        >
          {topToasts.map((item) => (
            <ToastItem
              key={item.id}
              item={item}
              onDismiss={(id) => toastService.dismiss(id)}
              onPause={(id) => toastService.pause(id)}
              onResume={(id) => toastService.resume(id)}
            />
          ))}
        </View>
      ) : null}

      {bottomToasts.length > 0 ? (
        <View
          pointerEvents="box-none"
          style={[
            st.viewport,
            st.viewportBottom,
            { bottom: Math.max(insets.bottom, 12) + 82 },
          ]}
        >
          {bottomToasts.map((item) => (
            <ToastItem
              key={item.id}
              item={item}
              onDismiss={(id) => toastService.dismiss(id)}
              onPause={(id) => toastService.pause(id)}
              onResume={(id) => toastService.resume(id)}
            />
          ))}
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToastContext(): ToastContextValue {
  return useContext(ToastContext);
}

const st = StyleSheet.create({
  viewport: {
    position: "absolute",
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    gap: 8,
    zIndex: 9999,
    elevation: 9999,
  },
  viewportTop: {
    alignItems: "center",
  },
  viewportBottom: {
    alignItems: "center",
  },
});
