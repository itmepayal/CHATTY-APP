import { RADIUS } from "../../theme/radius";
import { SairaText } from "../../components/ui/SairaText";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Platform, RefreshControl, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { alpha } from "../../theme/theme";
import { UiPalette, fonts, usePalette, secondaryFonts } from "../../components/ui";
import AppAlert from "../../components/common/AppAlert";
import {
  ActionButton,
  Banner,
  DANGER,
  Page,
  SUCCESS,
  SectionTitle,
} from "../../components/settings/settings";
import { SecurityOverviewCard } from "../../components/sessions/SecurityOverviewCard";
import { SessionCard } from "../../components/sessions/SessionCard";
import { SkeletonCard } from "../../components/sessions/SessionSkeletons";
import { authApi, apiErrorMessage } from "../../lib/api/auth.api";
import {
  openLocationSettings,
  SessionLocationState,
  updateCurrentSessionLocation as syncCurrentSessionLocation,
} from "../../lib/sessions/sessionLocation";
import {
  MappedSession,
  SessionErrorKind,
  classifySessionError,
  mapSessionItem,
  sortMappedSessions,
} from "../../lib/sessions/sessionHelpers";

export default function Sessions() {
  const p = usePalette();
  const router = useRouter();
  const st = useMemo(() => makeStyles(p), [p]);

  const [list, setList] = useState<MappedSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingAll, setRevokingAll] = useState(false);

  const [err, setErr] = useState<string | undefined>();
  const [errorKind, setErrorKind] = useState<SessionErrorKind>("server");
  const [msg, setMsg] = useState<string | undefined>();

  const [target, setTarget] = useState<MappedSession | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [locationState, setLocationState] =
    useState<SessionLocationState>("not-captured");
  const [locationBusy, setLocationBusy] = useState(false);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const locationAutoAttemptedRef = useRef(new Set<string>());

  const busy = Boolean(revokingId) || revokingAll;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async ({ isRefresh = false } = {}) => {
    const seq = ++loadSeqRef.current;
    if (isRefresh) {
      setRefreshing(true);
    }
    setErr(undefined);
    try {
      const data = await authApi.getSessions();
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      const mapped = sortMappedSessions(data.map(mapSessionItem));
      setList(mapped);
    } catch (e: unknown) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setErrorKind(classifySessionError(e));
      setErr(apiErrorMessage(e, "Could not load sessions"));
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  // Load fresh active sessions whenever screen comes into focus
  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      setMsg(undefined);
      load();
    }, [load]),
  );

  // Auto-dismiss transient success feedback after 4s
  useEffect(() => {
    if (!msg) return;
    const timer = setTimeout(() => setMsg(undefined), 4000);
    return () => clearTimeout(timer);
  }, [msg]);

  const current = useMemo(() => list.find((x) => x.current), [list]);
  const others = useMemo(() => list.filter((x) => !x.current), [list]);

  const captureCurrentLocation = useCallback(
    async (allowPrompt: boolean) => {
      if (!current || locationBusy) return;
      setLocationBusy(true);
      setLocationState("loading");
      try {
        const result = await syncCurrentSessionLocation({ allowPrompt });
        setLocationState(result === "captured" ? "not-captured" : result);
        if (result === "captured") await load({ isRefresh: true });
        if (result === "permission-denied") {
          setMsg("Location permission is off. Enable it in settings to add this device's location.");
        }
      } catch (e: unknown) {
        setLocationState("temporary-unavailable");
        if (allowPrompt) {
          setErrorKind("server");
          setErr(apiErrorMessage(e, "Could not update this device's location."));
        }
      } finally {
        if (mountedRef.current) setLocationBusy(false);
      }
    },
    [current, load, locationBusy],
  );

  useEffect(() => {
    if (!current) return;
    if (locationAutoAttemptedRef.current.has(current.id)) return;
    const capturedAt = current.locationCapturedAt
      ? new Date(current.locationCapturedAt).getTime()
      : 0;
    const recentlyCaptured =
      Number.isFinite(capturedAt) && Date.now() - capturedAt < 24 * 60 * 60 * 1000;
    if (recentlyCaptured) return;
    locationAutoAttemptedRef.current.add(current.id);
    void Promise.resolve().then(() => captureCurrentLocation(false));
  }, [captureCurrentLocation, current]);

  /* DELETE /auth/sessions/{sessionId} */
  const revokeOne = async () => {
    if (!target || busy) return;
    const s = target;

    setRevokingId(s.id);
    setErr(undefined);
    setMsg(undefined);

    try {
      const res = await authApi.revokeSession(s.id, { isCurrent: s.current });
      if (!mountedRef.current) return;

      if (res?.currentRevoked || s.current) {
        setTarget(null);
        router.replace("/auth/login" as never);
        return;
      }

      setList((prev) => prev.filter((x) => x.id !== s.id));
      setMsg(`${s.title} has been signed out.`);
      await load();
    } catch (e: unknown) {
      if (!mountedRef.current) return;
      const kind = classifySessionError(e);
      setErrorKind(kind);
      setErr(apiErrorMessage(e, "Could not sign out this device"));
      const status = (e as { response?: { status?: number } })?.response?.status;
      if (status === 404 || status === 409) {
        await load();
      }
    } finally {
      if (mountedRef.current) {
        setRevokingId(null);
        setTarget(null);
      }
    }
  };

  /* POST /auth/sessions/revoke-others */
  const revokeAll = async () => {
    if (busy) return;

    setRevokingAll(true);
    setErr(undefined);
    setMsg(undefined);

    try {
      const revokedCount = await authApi.revokeOtherSessions();
      if (!mountedRef.current) return;
      await load();
      if (!mountedRef.current) return;
      setMsg(
        revokedCount > 0
          ? `Signed out of ${revokedCount} other ${revokedCount === 1 ? "device" : "devices"}.`
          : "No other devices were signed in.",
      );
    } catch (e: unknown) {
      if (!mountedRef.current) return;
      setErrorKind(classifySessionError(e));
      setErr(apiErrorMessage(e, "Could not sign out other devices"));
    } finally {
      if (mountedRef.current) {
        setRevokingAll(false);
        setConfirmAll(false);
      }
    }
  };

  const handleRetry = () => {
    if (errorKind === "unauthorized") {
      router.replace("/auth/login" as never);
      return;
    }
    setLoading(true);
    load();
  };

  const emptyErrorCopy = (() => {
    if (errorKind === "unauthorized") {
      return {
        icon: "lock-closed" as const,
        title: "Session expired",
        body: "Your session is no longer valid. Sign in again to view and manage active devices.",
        actionLabel: "Sign in again",
        actionIcon: "log-in-outline" as const,
      };
    }
    if (errorKind === "network") {
      return {
        icon: "cloud-offline" as const,
        title: "Connection problem",
        body: "Check your internet connection and try loading your active sessions again.",
        actionLabel: "Retry",
        actionIcon: "refresh-outline" as const,
      };
    }
    return {
      icon: "alert-circle" as const,
      title: "Couldn't load sessions",
      body: "We couldn't load active sessions right now. Pull down or tap Retry to try again.",
      actionLabel: "Retry",
      actionIcon: "refresh-outline" as const,
    };
  })();

  return (
    <Page
      icon="shield-checkmark-outline"
      title="Active Sessions"
      subtitle="Manage devices signed in to your account"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => load({ isRefresh: true })}
          tintColor={p.primary}
          colors={[p.primary]}
        />
      }
      footer={
        <View style={st.footerCol}>
          <ActionButton
            label={
              revokingAll
                ? "Signing out..."
                : "Sign out of all other devices"
            }
            variant="danger"
            icon="log-out-outline"
            loading={revokingAll}
            disabled={loading || refreshing || busy || others.length === 0}
            onPress={() => setConfirmAll(true)}
          />
        </View>
      }
    >
      <View style={st.stack}>
        <SecurityOverviewCard
          loading={loading}
          hasError={Boolean(err)}
          totalCount={list.length}
          otherCount={others.length}
          currentSession={current}
        />

        {!!err && <Banner tone="danger" text={err} />}
        {!!msg && <Banner tone="success" text={msg} />}

        {loading && list.length === 0 ? (
          <View style={st.section}>
            <SectionTitle title="This device" icon="checkmark-circle-outline" />
            <SkeletonCard p={p} />
            <View style={{ height: 14 }} />
            <SectionTitle title="Other devices" icon="phone-portrait-outline" />
            <View style={st.list}>
              <SkeletonCard p={p} />
              <SkeletonCard p={p} />
            </View>
          </View>
        ) : err && list.length === 0 ? (
          <View style={st.stateBox}>
            <View
              style={[
                st.stateIcon,
                { backgroundColor: alpha(DANGER, 0.14) },
              ]}
            >
              <Ionicons name={emptyErrorCopy.icon} size={26} color={DANGER} />
            </View>
            <SairaText style={st.stateTitle}>{emptyErrorCopy.title}</SairaText>
            <SairaText style={st.stateBody}>{emptyErrorCopy.body}</SairaText>
            <View style={st.stateActionWrap}>
              <ActionButton
                label={emptyErrorCopy.actionLabel}
                icon={emptyErrorCopy.actionIcon}
                onPress={handleRetry}
              />
            </View>
          </View>
        ) : list.length === 0 ? (
          <View style={st.stateBox}>
            <View style={st.stateIcon}>
              <Ionicons
                name="phone-portrait-outline"
                size={26}
                color={SUCCESS}
              />
            </View>
            <SairaText style={st.stateTitle}>No active sessions</SairaText>
            <SairaText style={st.stateBody}>
              No active sessions were returned for your account.
            </SairaText>
          </View>
        ) : (
          <>
            <View style={st.section}>
              <SectionTitle
                title="This device"
                icon="checkmark-circle-outline"
              />
              {current ? (
                <SessionCard
                  session={current}
                  onRevoke={setTarget}
                  busy={busy}
                  revokingThis={revokingId === current.id}
                  locationState={locationState}
                  locationBusy={locationBusy}
                  onCaptureLocation={() => void captureCurrentLocation(true)}
                  onOpenLocationSettings={
                    Platform.OS === "web" ? undefined : openLocationSettings
                  }
                />
              ) : (
                <View style={st.unidentifiedBox}>
                  <Ionicons
                    name="information-circle-outline"
                    size={18}
                    color={p.muted}
                  />
                  <SairaText style={st.unidentifiedText}>
                    Current device could not be identified.
                  </SairaText>
                </View>
              )}
            </View>

            <View style={st.section}>
              <SectionTitle
                title="Other devices"
                icon="phone-portrait-outline"
                hint={others.length ? String(others.length) : undefined}
              />
              {others.length === 0 ? (
                <View style={st.stateBox}>
                  <View style={st.stateIcon}>
                    <Ionicons
                      name="shield-checkmark"
                      size={26}
                      color={SUCCESS}
                    />
                  </View>
                  <SairaText style={st.stateTitle}>No Other Active Sessions</SairaText>
                  <SairaText style={st.stateBody}>
                    Your account is not signed in on any other devices.
                  </SairaText>
                </View>
              ) : (
                <View style={st.list}>
                  {others.map((s) => (
                    <SessionCard
                      key={s.id}
                      session={s}
                      onRevoke={setTarget}
                      busy={busy}
                      revokingThis={revokingId === s.id}
                    />
                  ))}
                </View>
              )}
            </View>
          </>
        )}
      </View>

      <AppAlert
        visible={!!target}
        type="warning"
        title={
          target?.current ? "Sign out current device?" : "Terminate This Session?"
        }
        message={
          target?.current
            ? "You're currently using this device. Signing it out will end this session and return you to login."
            : "This device will be signed out of your account."
        }
        dismissible={!busy}
        buttons={[
          {
            text: busy ? "Terminating..." : target?.current ? "Sign out" : "Terminate Session",
            variant: "primary",
            onPress: revokeOne,
          },
          {
            text: "Cancel",
            variant: "secondary",
            onPress: () => !busy && setTarget(null),
          },
        ]}
        onClose={() => !busy && setTarget(null)}
      />

      <AppAlert
        visible={confirmAll}
        type="warning"
        title="Sign out all other devices?"
        message={`${others.length} other ${others.length === 1 ? "device" : "devices"} will be signed out immediately. Your session on this device will remain active.`}
        dismissible={!busy}
        buttons={[
          {
            text: busy ? "Signing out..." : "Sign out all",
            variant: "primary",
            onPress: revokeAll,
          },
          {
            text: "Cancel",
            variant: "secondary",
            onPress: () => !busy && setConfirmAll(false),
          },
        ]}
        onClose={() => !busy && setConfirmAll(false)}
      />
    </Page>
  );
}

const makeStyles = (p: UiPalette) =>
  StyleSheet.create({
    stack: { gap: 20 },
    section: { gap: 6 },
    list: { gap: 12 },
    footerCol: { gap: 10, width: "100%" },

    stateBox: {
      alignItems: "center",
      gap: 6,
      paddingVertical: 28,
      paddingHorizontal: 18,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderStyle: "dashed",
      borderColor: p.line,
      backgroundColor: alpha(p.card, 0.7),
    },
    stateIcon: {
      width: 52,
      height: 52,
      borderRadius: RADIUS.global,
      backgroundColor: alpha(SUCCESS, 0.14),
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 4,
    },
    stateTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 15,
      lineHeight: 20,
      color: p.text,
      includeFontPadding: false,
    },
    stateBody: {
      fontFamily: secondaryFonts.regular,
      fontSize: 13,
      lineHeight: 19,
      color: p.muted,
      textAlign: "center",
      includeFontPadding: false,
    },
    stateActionWrap: {
      width: 170,
      marginTop: 10,
    },
    unidentifiedBox: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      padding: 14,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
      backgroundColor: p.card,
    },
    unidentifiedText: {
      flex: 1,
      fontFamily: secondaryFonts.regular,
      fontSize: 13,
      lineHeight: 18,
      color: p.muted,
      includeFontPadding: false,
    },
  });
