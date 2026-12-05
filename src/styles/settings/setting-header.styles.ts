import { RADIUS } from "../../theme/radius";
import { StyleSheet } from "react-native";
import { fonts, radius, secondaryFonts, space } from "../../components/ui";

export const s = StyleSheet.create({
  wrap: {
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topRow: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space.screen,
  },
  titleBlock: { flex: 1, minWidth: 0, marginRight: 12 },
  title: {
    fontFamily: fonts.semiBold,
    fontSize: 21,
    lineHeight: 27,
    letterSpacing: -0.2,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: secondaryFonts.regular,
    fontSize: 12,
    lineHeight: 17,
    includeFontPadding: false,
  },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    position: "absolute",
    top: 8,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: RADIUS.full,
    borderWidth: 1.5,
  },
  badge: {
    position: "absolute",
    top: -3,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: RADIUS.global,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    fontFamily: fonts.bold,
    fontSize: 9,
    lineHeight: 12,
    color: "#FFFFFF",
    includeFontPadding: false,
  },
  search: {
    height: 42,
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: space.screen,
    paddingHorizontal: 12,
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  input: {
    flex: 1,
    fontFamily: secondaryFonts.regular,
    fontSize: 14,
    paddingVertical: 0,
    includeFontPadding: false,
  },
});
