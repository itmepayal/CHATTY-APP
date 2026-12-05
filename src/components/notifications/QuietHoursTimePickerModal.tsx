import { RADIUS } from "../../theme/radius";
import { SairaText } from "../ui/SairaText";
import React, { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { alpha } from "../../theme/theme";
import {
  formatScheduleTime,
  parseMinutesFromHHMM,
} from "../../lib/notifications/notificationHelpers";
import { Text, fonts, usePalette } from "../ui";
import { ActionButton } from "../settings/settings";

type Props = {
  visible: boolean;
  title: string;
  initialTime: string;
  onCancel: () => void;
  onConfirm: (nextHHMM: string) => void;
};

const PRESETS = [
  "21:00",
  "22:00",
  "23:00",
  "06:00",
  "07:00",
  "08:00",
] as const;

const toHHMM = (hour: number, minute: number) =>
  `${String(((hour % 24) + 24) % 24).padStart(2, "0")}:${String(((minute % 60) + 60) % 60).padStart(2, "0")}`;

export function QuietHoursTimePickerModal({
  visible,
  title,
  initialTime,
  onCancel,
  onConfirm,
}: Props) {
  const p = usePalette();
  const total = parseMinutesFromHHMM(initialTime);
  const [hour, setHour] = useState(Math.floor(total / 60));
  const [minute, setMinute] = useState(total % 60);

  useEffect(() => {
    if (!visible) return;
    const m = parseMinutesFromHHMM(initialTime);
    setHour(Math.floor(m / 60));
    setMinute(m % 60);
  }, [visible, initialTime]);

  const currentHHMM = toHHMM(hour, minute);
  const isPM = hour >= 12;
  const displayHour12 = hour % 12 === 0 ? 12 : hour % 12;

  const shiftHour = (delta: number) => {
    setHour((cur) => ((cur + delta) % 24 + 24) % 24);
  };

  const shiftMinute = (delta: number) => {
    setMinute((cur) => ((cur + delta) % 60 + 60) % 60);
  };

  const togglePeriod = () => {
    setHour((cur) => (cur >= 12 ? cur - 12 : cur + 12));
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <Pressable style={st.backdrop} onPress={onCancel}>
        <Pressable
          style={[
            st.card,
            { backgroundColor: p.card, borderColor: p.line },
          ]}
          onPress={(e) => e.stopPropagation?.()}
        >
          <View style={st.header}>
            <SairaText style={[st.title, { color: p.text }]}>{title}</SairaText>
            <SairaText style={[st.sub, { color: p.muted }]}>
              {formatScheduleTime(currentHHMM)} ({currentHHMM})
            </SairaText>
          </View>

          <View style={st.stepperRow}>
            <View style={st.col}>
              <Pressable
                onPress={() => shiftHour(1)}
                accessibilityRole="button"
                accessibilityLabel="Increase hour"
                style={[st.arrowBtn, { backgroundColor: p.surface }]}
              >
                <Ionicons name="chevron-up" size={20} color={p.text} />
              </Pressable>
              <SairaText style={[st.digit, { color: p.text }]}>
                {String(displayHour12).padStart(2, "0")}
              </SairaText>
              <Pressable
                onPress={() => shiftHour(-1)}
                accessibilityRole="button"
                accessibilityLabel="Decrease hour"
                style={[st.arrowBtn, { backgroundColor: p.surface }]}
              >
                <Ionicons name="chevron-down" size={20} color={p.text} />
              </Pressable>
            </View>

            <SairaText style={[st.colon, { color: p.muted }]}>:</SairaText>

            <View style={st.col}>
              <Pressable
                onPress={() => shiftMinute(15)}
                accessibilityRole="button"
                accessibilityLabel="Increase minutes by 15"
                style={[st.arrowBtn, { backgroundColor: p.surface }]}
              >
                <Ionicons name="chevron-up" size={20} color={p.text} />
              </Pressable>
              <SairaText style={[st.digit, { color: p.text }]}>
                {String(minute).padStart(2, "0")}
              </SairaText>
              <Pressable
                onPress={() => shiftMinute(-15)}
                accessibilityRole="button"
                accessibilityLabel="Decrease minutes by 15"
                style={[st.arrowBtn, { backgroundColor: p.surface }]}
              >
                <Ionicons name="chevron-down" size={20} color={p.text} />
              </Pressable>
            </View>

            <Pressable
              onPress={togglePeriod}
              accessibilityRole="button"
              accessibilityLabel={`Switch AM or PM, currently ${isPM ? "PM" : "AM"}`}
              style={[
                st.periodBtn,
                {
                  backgroundColor: alpha(p.primary, 0.12),
                  borderColor: alpha(p.primary, 0.3),
                },
              ]}
            >
              <SairaText style={[st.periodText, { color: p.primary }]}>
                {isPM ? "PM" : "AM"}
              </SairaText>
            </Pressable>
          </View>

          <View style={st.presetWrap}>
            {PRESETS.map((preset) => {
              const selected = preset === currentHHMM;
              return (
                <Pressable
                  key={preset}
                  onPress={() => {
                    const m = parseMinutesFromHHMM(preset);
                    setHour(Math.floor(m / 60));
                    setMinute(m % 60);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  style={[
                    st.presetChip,
                    {
                      backgroundColor: selected ? p.primary : p.surface,
                    },
                  ]}
                >
                  <SairaText
                    style={[
                      st.presetText,
                      { color: selected ? p.onPrimary : p.text2 },
                    ]}
                  >
                    {formatScheduleTime(preset)}
                  </SairaText>
                </Pressable>
              );
            })}
          </View>

          <View style={st.actions}>
            <ActionButton
              label="Cancel"
              variant="ghost"
              flex={1}
              onPress={onCancel}
            />
            <ActionButton
              label="Set time"
              variant="primary"
              flex={1}
              onPress={() => onConfirm(currentHHMM)}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.48)",
    justifyContent: "center",
    padding: 20,
  },
  card: {
    borderRadius: RADIUS.global,
    borderWidth: 1,
    padding: 18,
    gap: 16,
  },
  header: {
    gap: 2,
  },
  title: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
  },
  sub: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
  },
  stepperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingVertical: 4,
  },
  col: {
    alignItems: "center",
    gap: 8,
  },
  arrowBtn: {
    width: 48,
    height: 36,
    borderRadius: RADIUS.global,
    alignItems: "center",
    justifyContent: "center",
  },
  digit: {
    fontFamily: fonts.bold,
    fontSize: 28,
    lineHeight: 34,
    includeFontPadding: false,
  },
  colon: {
    fontFamily: fonts.bold,
    fontSize: 26,
    marginBottom: 4,
  },
  periodBtn: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: RADIUS.global,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 4,
  },
  periodText: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    includeFontPadding: false,
  },
  presetWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "center",
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
  },
  presetText: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
  },
});
