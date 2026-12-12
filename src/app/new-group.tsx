import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import PhotoPickerSheet from "../components/common/PhotoPickerSheet";
import { Avatar, EmptyState, fonts, usePalette } from "../components/ui";
import { SairaText } from "../components/ui/SairaText";
import { useContactsList } from "../hooks/useContacts";
import { useToast } from "../hooks/useToast";
import {
  getAvatarTint,
  getContactDisplayName,
} from "../lib/contacts/contactHelpers";
import { groupsStore } from "../lib/groups/groupsStore";
import { alpha } from "../theme/theme";
import { RADIUS } from "../theme/radius";

type Step = "select" | "details";

function Header({
  title,
  subtitle,
  icon,
  backLabel,
  onBack,
}: {
  title: string;
  subtitle: string;
  icon: "arrow-back" | "close";
  backLabel: string;
  onBack: () => void;
}) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.header,
        { paddingTop: insets.top + 8, borderBottomColor: p.line },
      ]}
    >
      <Pressable
        onPress={onBack}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={backLabel}
        style={({ pressed }) => [
          styles.headerButton,
          {
            backgroundColor: pressed ? p.pressed : p.card,
            borderColor: p.line,
          },
        ]}
      >
        <Ionicons name={icon} size={21} color={p.text} />
      </Pressable>
      <View style={styles.headerCopy}>
        <SairaText
          style={[styles.headerTitle, { color: p.text }]}
          numberOfLines={1}
        >
          {title}
        </SairaText>
        <SairaText
          style={[styles.headerSubtitle, { color: p.muted }]}
          numberOfLines={1}
        >
          {subtitle}
        </SairaText>
      </View>
    </View>
  );
}

function BottomButton({
  label,
  icon,
  disabled,
  loading = false,
  onPress,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  disabled: boolean;
  loading?: boolean;
  onPress: () => void;
}) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.bottomBar,
        {
          paddingBottom: insets.bottom + 12,
          backgroundColor: p.bg,
          borderTopColor: p.line,
        },
      ]}
    >
      <Pressable
        onPress={onPress}
        disabled={disabled || loading}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: disabled || loading, busy: loading }}
        style={({ pressed }) => [
          styles.button,
          {
            backgroundColor: p.primary,
            opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
          },
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={p.onPrimary} />
        ) : (
          <>
            <SairaText style={[styles.buttonText, { color: p.onPrimary }]}>
              {label}
            </SairaText>
            <Ionicons name={icon} size={18} color={p.onPrimary} />
          </>
        )}
      </Pressable>
    </View>
  );
}

export default function NewGroup() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const p = usePalette();
  const toast = useToast();

  const { contacts } = useContactsList();

  const [step, setStep] = useState<Step>("select");
  const [name, setName] = useState("");
  const [avatarFile, setAvatarFile] = useState<{
    uri: string;
    name: string;
    type: string;
  } | null>(null);
  const [photoSheetOpen, setPhotoSheetOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const q = query.trim().toLowerCase();

  const pickGroupAvatar = useCallback(
    async (source: "library" | "camera") => {
      setPhotoSheetOpen(false);
      try {
        const perm =
          source === "camera"
            ? await ImagePicker.requestCameraPermissionsAsync()
            : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          toast.error("Permission required to choose a group photo.");
          return;
        }
        const res =
          source === "camera"
            ? await ImagePicker.launchCameraAsync({
                allowsEditing: true,
                aspect: [1, 1],
                quality: 0.85,
              })
            : await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ["images"],
                allowsEditing: true,
                aspect: [1, 1],
                quality: 0.85,
              });
        if (res.canceled || !res.assets?.length) return;
        const asset = res.assets[0];
        setAvatarFile({
          uri: asset.uri,
          name: asset.fileName || `group-avatar-${Date.now()}.jpg`,
          type: asset.mimeType || "image/jpeg",
        });
      } catch {
        toast.error("Could not load photo");
      }
    },
    [toast],
  );

  useEffect(() => {
    if (step !== "details") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setStep("select");
      return true;
    });
    return () => sub.remove();
  }, [step]);

  const toggle = useCallback((id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }, []);

  const selectedContacts = useMemo(
    () => contacts.filter((c) => selected.includes(c.id)),
    [contacts, selected],
  );

  const sections = useMemo(() => {
    const filtered = contacts.filter((c) => {
      if (!q) return true;
      const display = getContactDisplayName(c, c.nickname).toLowerCase();
      return display.includes(q) || c.username.toLowerCase().includes(q);
    });
    const buckets = new Map<string, typeof filtered>();
    for (const c of filtered) {
      const display = getContactDisplayName(c, c.nickname);
      const letter = (display[0] || "#").toUpperCase();
      const key = /[A-Z]/.test(letter) ? letter : "#";
      const arr = buckets.get(key) || [];
      arr.push(c);
      buckets.set(key, arr);
    }
    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([title, data]) => ({ title, data }));
  }, [contacts, q]);

  const next = () => {
    if (selected.length === 0) {
      Alert.alert("Add members", "Select at least one person for the group.");
      return;
    }
    setQuery("");
    setStep("details");
  };

  const removeMember = (id: string) => {
    const left = selected.filter((x) => x !== id);
    setSelected(left);
    if (left.length === 0) setStep("select");
  };

  const create = async () => {
    if (creating) return;
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      Alert.alert(
        "Group name required",
        "Please enter at least 2 characters for your group name.",
      );
      return;
    }
    setCreating(true);
    try {
      const created = await groupsStore.createGroup({
        name: trimmed,
        memberIds: selected,
        e2ee: true,
        ...(avatarFile ? { avatar: avatarFile } : {}),
      });
      toast.success("Group created");
      router.replace(`/group/${encodeURIComponent(created.id)}` as never);
    } catch (err: any) {
      toast.error(err?.message || "Failed to create group");
    } finally {
      setCreating(false);
    }
  };

  if (step === "details") {
    return (
      <View style={[styles.screen, { backgroundColor: p.bg }]}>
        <StatusBar style={p.isDarkBg ? "light" : "dark"} />
        <Header
          title="Group details"
          subtitle="Add a name and photo"
          icon="arrow-back"
          backLabel="Back to members"
          onBack={() => setStep("select")}
        />

        <KeyboardAvoidingView
          style={styles.screen}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.content}
          >
            <Pressable
              onPress={() => setPhotoSheetOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Choose group photo"
              style={styles.photo}
            >
              <View>
                <Avatar
                  name={name.trim() || undefined}
                  uri={avatarFile?.uri ?? null}
                  icon={avatarFile ? undefined : "people"}
                  tint={[alpha(p.primary, 0.14), p.primary]}
                  size={96}
                />
                <View
                  style={[
                    styles.cameraBadge,
                    { backgroundColor: p.primary, borderColor: p.bg },
                  ]}
                >
                  <Ionicons name="camera" size={15} color={p.onPrimary} />
                </View>
              </View>
              <SairaText style={[styles.link, { color: p.primary }]}>
                {avatarFile ? "Change photo" : "Add group photo"}
              </SairaText>
            </Pressable>

            <SairaText style={[styles.sectionTitle, { color: p.muted }]}>
              Group name
            </SairaText>
            <View
              style={[
                styles.input,
                { backgroundColor: p.card, borderColor: p.line },
              ]}
            >
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="e.g. Project Team"
                placeholderTextColor={p.muted}
                selectionColor={p.primary}
                maxLength={50}
                autoFocus
                returnKeyType="done"
                accessibilityLabel="Group name"
                style={[styles.inputText, { color: p.text }]}
              />
              <SairaText style={[styles.counter, { color: p.muted }]}>
                {name.length}/50
              </SairaText>
            </View>

            <SairaText style={[styles.sectionTitle, { color: p.muted }]}>
              Members · {selectedContacts.length}
            </SairaText>
            <View
              style={[
                styles.card,
                { backgroundColor: p.card, borderColor: p.line },
              ]}
            >
              {selectedContacts.map((c, i) => {
                const display = getContactDisplayName(c, c.nickname);
                return (
                  <View key={c.id} style={styles.row}>
                    <Avatar
                      name={display}
                      uri={!c.isPhotoRestricted ? c.avatar?.url : null}
                      tint={getAvatarTint(c.id)}
                      size={44}
                    />
                    <View style={styles.copy}>
                      <SairaText
                        style={[styles.title, { color: p.text }]}
                        numberOfLines={1}
                      >
                        {display}
                      </SairaText>
                      <SairaText
                        style={[styles.subtitle, { color: p.muted }]}
                        numberOfLines={1}
                      >
                        @{c.username}
                      </SairaText>
                    </View>
                    <Pressable
                      onPress={() => removeMember(c.id)}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${display} from group`}
                    >
                      <Ionicons name="close" size={20} color={p.muted} />
                    </Pressable>
                    {i < selectedContacts.length - 1 && (
                      <View
                        style={[styles.divider, { backgroundColor: p.line }]}
                      />
                    )}
                  </View>
                );
              })}
            </View>
          </ScrollView>

          <BottomButton
            label="Create group"
            icon="checkmark"
            disabled={name.trim().length < 2}
            loading={creating}
            onPress={() => void create()}
          />
        </KeyboardAvoidingView>

        <PhotoPickerSheet
          visible={photoSheetOpen}
          hasPhoto={Boolean(avatarFile)}
          onClose={() => setPhotoSheetOpen(false)}
          onGallery={() => void pickGroupAvatar("library")}
          onCamera={() => void pickGroupAvatar("camera")}
          onRemove={() => {
            setAvatarFile(null);
            setPhotoSheetOpen(false);
          }}
        />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: p.bg }]}>
      <StatusBar style={p.isDarkBg ? "light" : "dark"} />
      <Header
        title="New group"
        subtitle={
          selected.length > 0 ? `${selected.length} selected` : "Add members"
        }
        icon="close"
        backLabel="Close"
        onBack={() => router.back()}
      />

      <KeyboardAvoidingView
        style={styles.screen}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View
          style={[
            styles.input,
            styles.search,
            { backgroundColor: p.card, borderColor: p.line },
          ]}
        >
          <Ionicons name="search" size={18} color={p.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search contacts"
            placeholderTextColor={p.muted}
            selectionColor={p.primary}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Search contacts"
            style={[styles.inputText, { color: p.text }]}
          />
          {query ? (
            <Pressable
              onPress={() => setQuery("")}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={p.muted} />
            </Pressable>
          ) : null}
        </View>

        <SectionList
          sections={sections}
          keyExtractor={(c) => c.id}
          extraData={selected}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.content}
          ListHeaderComponent={
            selectedContacts.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.strip}
              >
                {selectedContacts.map((c) => {
                  const display = getContactDisplayName(c, c.nickname);
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => toggle(c.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${display}`}
                      style={styles.stripItem}
                    >
                      <View>
                        <Avatar
                          name={display}
                          uri={!c.isPhotoRestricted ? c.avatar?.url : null}
                          tint={getAvatarTint(c.id)}
                          size={50}
                        />
                        <View
                          style={[
                            styles.badge,
                            { backgroundColor: p.muted, borderColor: p.bg },
                          ]}
                        >
                          <Ionicons name="close" size={11} color={p.bg} />
                        </View>
                      </View>
                      <SairaText
                        style={[styles.stripName, { color: p.text }]}
                        numberOfLines={1}
                      >
                        {display.split(" ")[0]}
                      </SairaText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null
          }
          renderSectionHeader={({ section }) => (
            <SairaText style={[styles.sectionTitle, { color: p.muted }]}>
              {section.title}
            </SairaText>
          )}
          renderItem={({ item, index, section }) => {
            const on = selected.includes(item.id);
            const online = Boolean(item.isOnline);
            const display = getContactDisplayName(item, item.nickname);
            const first = index === 0;
            const last = index === section.data.length - 1;
            return (
              <Pressable
                onPress={() => toggle(item.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={display}
                style={({ pressed }) => [
                  styles.row,
                  styles.cardSides,
                  first && styles.cardTop,
                  last && styles.cardBottom,
                  {
                    backgroundColor: pressed ? p.pressed : p.card,
                    borderColor: p.line,
                  },
                ]}
              >
                <Avatar
                  name={display}
                  uri={!item.isPhotoRestricted ? item.avatar?.url : null}
                  tint={getAvatarTint(item.id)}
                  online={online}
                  size={44}
                />
                <View style={styles.copy}>
                  <SairaText
                    style={[styles.title, { color: p.text }]}
                    numberOfLines={1}
                  >
                    {display}
                  </SairaText>
                  <SairaText
                    style={[
                      styles.subtitle,
                      { color: online ? p.primary : p.muted },
                    ]}
                    numberOfLines={1}
                  >
                    {online ? "Online" : `@${item.username}`}
                  </SairaText>
                </View>
                <View
                  style={[
                    styles.check,
                    {
                      borderColor: on ? p.primary : p.muted,
                      backgroundColor: on ? p.primary : "transparent",
                    },
                  ]}
                >
                  {on && (
                    <Ionicons name="checkmark" size={14} color={p.onPrimary} />
                  )}
                </View>
                {!last && (
                  <View style={[styles.divider, { backgroundColor: p.line }]} />
                )}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              icon={q ? "search" : "people-outline"}
              title={q ? `No results for “${query.trim()}”` : "No contacts yet"}
              subtitle={
                q
                  ? "Check the spelling or try a different name."
                  : "Add contacts first to create a group."
              }
            />
          }
        />

        <BottomButton
          label={selected.length > 0 ? `Next (${selected.length})` : "Next"}
          icon="arrow-forward"
          disabled={selected.length === 0}
          onPress={next}
        />
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.global,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: { flex: 1, minWidth: 0 },
  headerTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 19,
    lineHeight: 25,
    includeFontPadding: false,
  },
  headerSubtitle: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    includeFontPadding: false,
  },
  content: { paddingBottom: 24 },
  input: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 48,
    marginHorizontal: 16,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
  },
  search: { marginTop: 12, marginBottom: 4 },
  inputText: {
    flex: 1,
    height: "100%",
    paddingVertical: 0,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  counter: { fontFamily: fonts.regular, fontSize: 11 },
  sectionTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginTop: 20,
    marginBottom: 8,
    paddingHorizontal: 22,
    includeFontPadding: false,
  },
  strip: { gap: 14, paddingHorizontal: 20, paddingTop: 14 },
  stripItem: { alignItems: "center", gap: 5, width: 56 },
  stripName: { fontFamily: fonts.medium, fontSize: 11, maxWidth: 56 },
  badge: {
    position: "absolute",
    right: -3,
    bottom: -2,
    width: 19,
    height: 19,
    borderRadius: RADIUS.full,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    marginHorizontal: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.global,
    overflow: "hidden",
  },
  cardSides: {
    marginHorizontal: 16,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  cardTop: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: RADIUS.global,
    borderTopRightRadius: RADIUS.global,
  },
  cardBottom: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomLeftRadius: RADIUS.global,
    borderBottomRightRadius: RADIUS.global,
  },
  row: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    minHeight: 66,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  copy: { flex: 1, minWidth: 0, marginLeft: 12, marginRight: 10, gap: 2 },
  title: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    includeFontPadding: false,
  },
  divider: {
    position: "absolute",
    left: 70,
    right: 14,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
  check: {
    width: 22,
    height: 22,
    borderRadius: RADIUS.full,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  photo: { alignSelf: "center", alignItems: "center", gap: 10, marginTop: 24 },
  cameraBadge: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: RADIUS.full,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  link: { fontFamily: fonts.medium, fontSize: 13 },
  bottomBar: {
    paddingTop: 12,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 50,
    borderRadius: RADIUS.global,
  },
  buttonText: { fontFamily: fonts.semiBold, fontSize: 15 },
});
