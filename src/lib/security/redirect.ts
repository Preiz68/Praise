/**
 * Validates an internal redirect target and prevents open-redirect attacks
 * (e.g. protocol-relative `//evil.com`, backslash `/\evil.com`, or external URLs).
 */
export function sanitizeRedirectPath(
  candidate: string | null | undefined,
  fallback = "/dashboard"
): string {
  if (!candidate || typeof candidate !== "string") {
    return fallback;
  }

  const trimmed = candidate.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }

  // Disallow embedded protocol schemes or control characters
  if (/[\u0000-\u001F\u007F]/.test(trimmed) || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return fallback;
  }

  return trimmed;
}
