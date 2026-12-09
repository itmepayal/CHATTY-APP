/**
 * Extracts a password-reset token from incoming custom scheme or web deep links.
 * Supports:
 * - chatty://auth/new-password?token=<token>
 * - https://<host>/api/v1/auth/open-app/reset-password/<token>
 * - https://<host>/reset-password/<token>
 */
export const extractResetTokenFromDeepLink = (url: string): string | null => {
  if (!url || typeof url !== "string") return null;

  try {
    const parsed = new URL(url);
    const fullPath = `${parsed.host ? `/${parsed.host}` : ""}${parsed.pathname}`
      .replace(/^\/+/, "");
    const queryToken = parsed.searchParams.get("token");

    if (
      queryToken &&
      (fullPath.includes("new-password") || fullPath.includes("reset-password"))
    ) {
      return queryToken;
    }

    const pathMatch = fullPath.match(
      /(?:auth\/open-app\/)?reset-password\/([^/?#]+)$/i,
    );
    if (pathMatch?.[1]) {
      return decodeURIComponent(pathMatch[1]);
    }
  } catch {
    const queryMatch = url.match(
      /(?:new-password|reset-password)[^?]*\?[^#]*token=([^&#]+)/i,
    );
    if (queryMatch?.[1]) {
      return decodeURIComponent(queryMatch[1]);
    }
    const pathMatch = url.match(
      /(?:auth\/open-app\/)?reset-password\/([^/?#]+)$/i,
    );
    if (pathMatch?.[1]) {
      return decodeURIComponent(pathMatch[1]);
    }
  }

  return null;
};

const PROTECTED_DEEP_LINK_PREFIXES = [
  "chats",
  "chat/",
  "chat-info/",
  "chat-thread/",
  "groups",
  "group/",
  "group-info/",
  "group-thread/",
  "favorites",
  "new-chat",
  "new-group",
  "requests",
  "calls",
  "call/",
  "video-call/",
  "notifications",
  "saved",
  "scheduled",
  "contact/",
  "contact-requests",
  "settings",
] as const;

/**
 * Extracts an internal protected route (e.g. "/chat/123", "/chats") from an incoming deep link.
 * Returns null for public/reset-password/unknown URLs.
 */
export const extractProtectedRouteFromDeepLink = (url: string): string | null => {
  if (!url || typeof url !== "string") return null;
  if (extractResetTokenFromDeepLink(url)) return null;

  try {
    const parsed = new URL(url);
    const rawHost = parsed.host ? parsed.host.replace(/^\/+|\/+$/g, "") : "";
    const rawPath = parsed.pathname.replace(/^\/+/, "");
    const combined =
      parsed.protocol === "chatty:"
        ? [rawHost, rawPath].filter(Boolean).join("/")
        : rawPath;

    if (!combined) return null;
    const isProtected = PROTECTED_DEEP_LINK_PREFIXES.some(
      (prefix) => combined === prefix.replace(/\/$/, "") || combined.startsWith(prefix),
    );
    if (!isProtected) return null;
    return `/${combined}${parsed.search || ""}`;
  } catch {
    return null;
  }
};
