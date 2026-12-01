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
