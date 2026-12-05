import { RADIUS } from "../../theme/radius";
import React, { useCallback } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { BadgeArtwork } from "./BadgeArtwork";
import { SairaText } from "../ui/SairaText";
import { fonts, usePalette } from "../ui";
import { badgesStore } from "../../lib/badges/badgesStore";
import { useBadges } from "../../lib/badges/useBadges";
import { alpha } from "../../theme/theme";

const VISIBILITY_LABEL: Record<string, string> = {
  public: "Public",
  contacts: "Contacts",
  private: "Private",
};

export function ProfileBadgesPreview() {
  const p = usePalette();
  const router = useRouter();
  const state = useBadges();
  useFocusEffect(
    useCallback(() => {
      void badgesStore.loadOverview();
    }, []),
  );
  const earned = state.myBadges
    .filter((row) => row && typeof row === "object")
    .slice(0, 4);
  const featured = state.featuredBadge;
  const visibilityText = VISIBILITY_LABEL[state.visibility] || "Public";

  return (
    <View
      style={{
        gap: 11,
        padding: 14,
        borderRadius: RADIUS.global,
        borderWidth: 1,
        borderColor: p.line,
        backgroundColor: p.card,
      }}
    >
      <Pressable
        onPress={() => router.navigate("/badges")}
        accessibilityRole="button"
        accessibilityLabel="Open badges and achievements"
        style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
      >
        <Ionicons name="trophy-outline" size={19} color={p.primary} />
        <SairaText
          style={{
            flex: 1,
            color: p.text,
            fontFamily: fonts.bold,
            fontSize: 15,
          }}
        >
          Badges & achievements
        </SairaText>
        <View
          style={{
            paddingHorizontal: 8,
            paddingVertical: 2,
            borderRadius: RADIUS.global,
            backgroundColor: alpha(p.primary, 0.1),
          }}
        >
          <SairaText
            style={{
              color: p.primary,
              fontFamily: fonts.semiBold,
              fontSize: 10,
            }}
          >
            {visibilityText}
          </SairaText>
        </View>
        <SairaText
          style={{
            color: p.primary,
            fontFamily: fonts.semiBold,
            fontSize: 12,
          }}
        >
          View all
        </SairaText>
      </Pressable>
      {featured ? (
        <Pressable
          onPress={() =>
            router.push({
              pathname: "/badge/[badgeId]",
              params: { badgeId: String(featured.slug || featured._id) },
            })
          }
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingVertical: 3,
          }}
        >
          <BadgeArtwork badge={featured} size={42} />
          <View style={{ flex: 1 }}>
            <SairaText
              style={{
                color: p.primary,
                fontSize: 10,
                fontFamily: fonts.bold,
                letterSpacing: 0.7,
              }}
            >
              FEATURED
            </SairaText>
            <SairaText
              style={{ color: p.text, fontFamily: fonts.semiBold }}
              numberOfLines={1}
            >
              {featured.name || "Featured badge"}
            </SairaText>
          </View>
        </Pressable>
      ) : null}
      {state.loadingMine && !earned.length ? (
        <ActivityIndicator size="small" color={p.primary} />
      ) : earned.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {earned.map((award, index) => {
            const badge = award.badge ?? award;
            const id =
              badge.slug || badge._id || award.badgeSlug || award.badgeId;
            return (
              <Pressable
                key={String(award._id || id || index)}
                onPress={() =>
                  id &&
                  router.push({
                    pathname: "/badge/[badgeId]",
                    params: { badgeId: String(id) },
                  })
                }
                style={{ width: 64, alignItems: "center", gap: 3 }}
                accessibilityRole="button"
                accessibilityLabel={`Open ${badge.name || "earned badge"}`}
              >
                <BadgeArtwork badge={badge} size={40} />
                <SairaText
                  style={{ color: p.text2, fontSize: 10, textAlign: "center" }}
                  numberOfLines={2}
                >
                  {badge.name || "Badge"}
                </SairaText>
              </Pressable>
            );
          })}
        </View>
      ) : state.errors.mine ? (
        <SairaText style={{ color: p.muted, fontSize: 12 }}>
          {state.errors.mine}
        </SairaText>
      ) : (
        <SairaText style={{ color: p.muted, fontSize: 12 }}>
          Your earned badges will appear here.
        </SairaText>
      )}
    </View>
  );
}
