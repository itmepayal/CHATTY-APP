import type { IconName } from "../settings/settings";
import type {
  OnlineVisibilityLevel,
  PrivacySettings,
  StatusVisibilityLevel,
  VisibilityLevel,
} from "../../lib/api/privacy.api";
import type { BadgeVisibility } from "../../lib/api/badges.api";
import type { AppLockTimeout } from "../../lib/storage/appLockStorage";

export type ExclusionField =
  | "lastSeenExceptions"
  | "profilePhotoExceptions"
  | "aboutExceptions"
  | "statusExceptions"
  | "statusIncluded"
  | "groupAddExceptions";

export type AudienceOption = {
  value: string;
  label: string;
  hint: string;
  icon: IconName;
};

export type ListTarget = {
  field: ExclusionField;
  mode: "exclude" | "include";
  title: string;
  subtitle: string;
};

export const STANDARD_VISIBILITY_OPTIONS: readonly (AudienceOption & {
  value: VisibilityLevel;
})[] = [
  {
    value: "everyone",
    label: "Everyone",
    hint: "Visible to all Chatty users",
    icon: "globe-outline",
  },
  {
    value: "contacts",
    label: "My contacts",
    hint: "Visible only to people in your contacts",
    icon: "people-outline",
  },
  {
    value: "contacts_except",
    label: "My contacts, except…",
    hint: "Hide from specific people in your contacts",
    icon: "person-remove-outline",
  },
  {
    value: "nobody",
    label: "Nobody",
    hint: "Hidden from everyone",
    icon: "eye-off-outline",
  },
];

export const ONLINE_VISIBILITY_OPTIONS: readonly (AudienceOption & {
  value: OnlineVisibilityLevel;
})[] = [
  {
    value: "everyone",
    label: "Everyone",
    hint: "Anyone can see when you are actively online",
    icon: "globe-outline",
  },
  {
    value: "same_as_last_seen",
    label: "Same as last seen",
    hint: "Mirrors your Last seen privacy setting",
    icon: "time-outline",
  },
];

export const STATUS_VISIBILITY_OPTIONS: readonly (AudienceOption & {
  value: StatusVisibilityLevel;
})[] = [
  {
    value: "contacts",
    label: "My contacts",
    hint: "Share status updates and custom status with all saved contacts",
    icon: "people-outline",
  },
  {
    value: "contacts_except",
    label: "My contacts, except…",
    hint: "Share with contacts except excluded people",
    icon: "person-remove-outline",
  },
  {
    value: "only_share_with",
    label: "Only share with…",
    hint: "Share exclusively with selected contacts",
    icon: "people-circle-outline",
  },
];

export const BADGE_VISIBILITY_OPTIONS: readonly {
  value: BadgeVisibility;
  label: string;
  description: string;
  icon: IconName;
}[] = [
  {
    value: "public",
    label: "Everyone",
    description: "Anyone can view your earned badges.",
    icon: "globe-outline",
  },
  {
    value: "contacts",
    label: "Contacts",
    description: "Only people in your contacts can view your badges.",
    icon: "people-outline",
  },
  {
    value: "private",
    label: "Only me",
    description: "Your badges stay private.",
    icon: "lock-closed-outline",
  },
];

export const APP_LOCK_TIMEOUT_OPTIONS: readonly {
  value: AppLockTimeout;
  label: string;
  hint: string;
}[] = [
  {
    value: "immediately",
    label: "Immediately",
    hint: "Lock as soon as Chatty goes into the background",
  },
  {
    value: "30s",
    label: "30 seconds",
    hint: "Lock after 30 seconds of inactivity or background time",
  },
  {
    value: "1m",
    label: "1 minute",
    hint: "Lock after 1 minute of inactivity or background time",
  },
  {
    value: "5m",
    label: "5 minutes",
    hint: "Lock after 5 minutes of inactivity or background time",
  },
  {
    value: "15m",
    label: "15 minutes",
    hint: "Lock after 15 minutes of inactivity or background time",
  },
  {
    value: "1h",
    label: "1 hour",
    hint: "Lock after 1 hour of inactivity or background time",
  },
];

export const APP_LOCK_TIMEOUT_LABELS: Record<string, string> = {
  immediately: "Immediately",
  "30s": "After 30 sec",
  "1m": "After 1 min",
  "5m": "After 5 min",
  "15m": "After 15 min",
  "1h": "After 1 hour",
};

export function formatVisibilitySummary(
  value: string | undefined,
  privacy?: PrivacySettings,
  exceptionField?: ExclusionField,
  includeField?: ExclusionField,
): string {
  const val = String(value || "");
  if (val === "contacts_except") {
    const count = exceptionField ? ((privacy?.[exceptionField] as string[] | undefined)?.length ?? 0) : 0;
    return count > 0 ? `Except ${count}` : "My contacts, except…";
  }
  if (val === "only_share_with") {
    const count = includeField ? ((privacy?.[includeField] as string[] | undefined)?.length ?? 0) : 0;
    return count > 0 ? `${count} selected` : "Only share with…";
  }
  if (val === "same_as_last_seen") return "Same as last seen";
  if (val === "contacts") return "My contacts";
  if (val === "nobody") return "Nobody";
  if (val === "everyone") return "Everyone";
  return "Everyone";
}

export function formatBadgeVisibilitySummary(value?: BadgeVisibility): string {
  if (value === "contacts") return "Contacts";
  if (value === "private") return "Only me";
  return "Everyone";
}

export const EXCLUSION_META: Record<
  ExclusionField,
  {
    mode: "exclude" | "include";
    title: string;
    subtitle: string;
  }
> = {
  lastSeenExceptions: {
    mode: "exclude",
    title: "Hide last seen from…",
    subtitle: "Selected contacts won't see your last seen time",
  },
  profilePhotoExceptions: {
    mode: "exclude",
    title: "Hide profile photo from…",
    subtitle: "Selected contacts will see a default avatar instead",
  },
  aboutExceptions: {
    mode: "exclude",
    title: "Hide About from…",
    subtitle: "Selected contacts won't see your bio",
  },
  statusExceptions: {
    mode: "exclude",
    title: "Hide status from…",
    subtitle: "Selected contacts won't see your status updates or custom status",
  },
  statusIncluded: {
    mode: "include",
    title: "Only share status with…",
    subtitle: "Only selected contacts can see your status updates and custom status",
  },
  groupAddExceptions: {
    mode: "exclude",
    title: "Exclude from groups…",
    subtitle: "Selected contacts must invite you before adding you to a group",
  },
};
