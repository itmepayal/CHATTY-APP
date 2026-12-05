import { RADIUS } from "../theme/radius";
import { SairaText } from "../components/ui/SairaText";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, SectionList, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import PhotoPickerSheet from "../components/common/PhotoPickerSheet";
import {
  Avatar,
  BG,
  EmptyState,
  Field,
  FieldLabel,
  HeaderButton,
  LINE,
  ListRow,
  MUTED,
  PreviewText,
  PrimaryButton,
  RowMeta,
  Screen,
  ScreenTop,
  SearchBar,
  SectionHeader,
  Separator,
  StripItem,
  StripSection,
  Text,
  colors,
  fonts,
  listContentStyle,
  space,
  useReduceMotion,
  useScrolled,
  TEXT,
} from "../components/ui";
import { useContactsList } from "../hooks/useContacts";
import { useToast } from "../hooks/useToast";
import {
  getAvatarTint,
  getContactDisplayName,
} from "../lib/contacts/contactHelpers";
import { groupsStore } from "../lib/groups/groupsStore";

type Step = "select" | "details";

export default function NewGroup() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();

  const reduceMotion = useReduceMotion();
  const { scrolled, onScroll } = useScrolled();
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
      <Screen>
        <ScreenTop
          title="Group details"
          subtitle={`${selected.length} ${
            selected.length === 1 ? "member" : "members"
          }`}
          scrolled={scrolled}
          actions={
            <HeaderButton
              icon="arrow-back"
              label="Back to members"
              onPress={() => setStep("select")}
            />
          }
        />

        <KeyboardAvoidingView
          style={local.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <ScrollView
            onScroll={onScroll}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={local.detailsContent}
          >
            <View style={local.hero}>
              <Pressable
                onPress={() => setPhotoSheetOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Choose group photo"
                style={local.avatarBtn}
              >
                <Avatar
                  name={name.trim() || undefined}
                  uri={avatarFile?.uri ?? null}
                  icon={avatarFile ? undefined : "people"}
                  tint={["#EDE9FE", "#6D28D9"]}
                  size={76}
                />
                <View style={local.camBadge}>
                  <Ionicons name="camera" size={14} color="#FFFFFF" />
                </View>
              </Pressable>
              <SairaText style={local.heroText} numberOfLines={1}>
                {name.trim() || "Your new group"}
              </SairaText>
            </View>

            <View style={local.nameWrap}>
              <FieldLabel>Group name</FieldLabel>
              <Field
                value={name}
                onChangeText={setName}
                placeholder="e.g. Project Team"
                maxLength={50}
                autoFocus
                returnKeyType="done"
                accessibilityLabel="Group name"
              />
            </View>

            <SectionHeader title="Members" count={selectedContacts.length} />
            {selectedContacts.map((c, i) => {
              const display = getContactDisplayName(c, c.nickname);
              return (
                <React.Fragment key={c.id}>
                  {i > 0 && <Separator />}
                  <ListRow
                    avatar={
                      <Avatar
                        name={display}
                        uri={!c.isPhotoRestricted ? c.avatar?.url : null}
                        tint={getAvatarTint(c.id)}
                      />
                    }
                    title={display}
                    onPress={() => removeMember(c.id)}
                    accessibilityHint="Tap to remove from group"
                    accessibilityLabel={`${display}. Remove from group`}
                  >
                    <PreviewText>@{c.username}</PreviewText>
                    <RowMeta>
                      <Ionicons name="close-circle" size={20} color={MUTED} />
                    </RowMeta>
                  </ListRow>
                </React.Fragment>
              );
            })}
          </ScrollView>

          <View
            style={[local.bottomBar, { paddingBottom: insets.bottom + 12 }]}
          >
            <PrimaryButton
              label={creating ? "Creating..." : "Create group"}
              icon={creating ? undefined : "checkmark"}
              onPress={() => void create()}
            />
          </View>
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
      </Screen>
    );
  }

  return (
    <Screen>
      <ScreenTop
        title="New group"
        subtitle={
          selected.length > 0
            ? `${selected.length} selected`
            : "Add members to your group"
        }
        scrolled={scrolled}
        actions={
          <HeaderButton
            icon="close"
            label="Close"
            onPress={() => router.back()}
          />
        }
      >
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder="Search contacts"
          label="Search contacts"
        />
      </ScreenTop>

      <SectionList
        sections={sections}
        keyExtractor={(c) => c.id}
        stickySectionHeadersEnabled={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={listContentStyle}
        ListHeaderComponent={
          selectedContacts.length > 0 ? (
            <StripSection title={`Selected · ${selectedContacts.length}`}>
              {selectedContacts.map((c) => {
                const display = getContactDisplayName(c, c.nickname);
                return (
                  <StripItem
                    key={c.id}
                    label={display.split(" ")[0]}
                    accessibilityLabel={`Remove ${display}`}
                    onPress={() => toggle(c.id)}
                    avatar={
                      <Avatar
                        name={display}
                        uri={!c.isPhotoRestricted ? c.avatar?.url : null}
                        tint={getAvatarTint(c.id)}
                        size={46}
                      />
                    }
                  />
                );
              })}
            </StripSection>
          ) : undefined
        }
        renderSectionHeader={({ section }) => (
          <SectionHeader title={section.title} />
        )}
        renderItem={({ item, index }) => {
          const on = selected.includes(item.id);
          const display = getContactDisplayName(item, item.nickname);
          return (
            <ListRow
              index={index}
              reduceMotion={reduceMotion}
              avatar={
                <Avatar
                  name={display}
                  uri={!item.isPhotoRestricted ? item.avatar?.url : null}
                  tint={getAvatarTint(item.id)}
                  online={Boolean(item.isOnline)}
                />
              }
              title={display}
              titleStrong={on}
              onPress={() => toggle(item.id)}
              accessibilityHint={on ? "Tap to remove" : "Tap to add"}
              accessibilityLabel={`${display}. ${on ? "Selected" : "Not selected"}`}
            >
              <PreviewText accent={Boolean(item.isOnline)}>
                {item.isOnline ? "Online" : `@${item.username}`}
              </PreviewText>
              <RowMeta>
                <Ionicons
                  name={on ? "checkmark-circle" : "ellipse-outline"}
                  size={22}
                  color={on ? colors.primary : MUTED}
                />
              </RowMeta>
            </ListRow>
          );
        }}
        ItemSeparatorComponent={Separator}
        ListEmptyComponent={
          <EmptyState
            icon="search"
            title={q ? `No results for “${query.trim()}”` : "No contacts yet"}
            subtitle={
              q
                ? "Check the spelling or try a different name."
                : "Add contacts first to create a group."
            }
          />
        }
      />

      <View style={[local.bottomBar, { paddingBottom: insets.bottom + 12 }]}>
        <PrimaryButton
          label={selected.length > 0 ? `Next (${selected.length})` : "Next"}
          icon="arrow-forward"
          onPress={next}
        />
      </View>
    </Screen>
  );
}

const local = StyleSheet.create({
  flex: { flex: 1 },
  detailsContent: { paddingBottom: 24 },
  hero: {
    alignItems: "center",
    paddingTop: 20,
    paddingHorizontal: space.screen,
  },
  avatarBtn: {
    position: "relative",
  },
  camBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 26,
    height: 26,
    borderRadius: RADIUS.global,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: BG,
  },
  heroText: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    lineHeight: 20,
    color: TEXT,
    marginTop: 10,
    includeFontPadding: false,
  },
  nameWrap: { paddingHorizontal: space.screen, paddingTop: 20 },
  bottomBar: {
    paddingTop: 12,
    paddingHorizontal: space.screen,
    backgroundColor: BG,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: LINE,
  },
});
