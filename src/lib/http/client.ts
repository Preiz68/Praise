export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;

  constructor(message: string, status: number, code = "API_ERROR", requestId?: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

let isRedirectingToAuth = false;

export async function apiFetch<T>(input: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(input, {
      cache: init?.cache ?? "no-store",
      credentials: init?.credentials ?? "include",
      ...init,
      headers: {
        ...(init?.body && !(init.body instanceof FormData)
          ? { "Content-Type": "application/json" }
          : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiClientError(
      "Network connection error. Please check your connection and retry.",
      0,
      "NETWORK_ERROR"
    );
  }

  const requestId = res.headers.get("x-request-id") ?? undefined;
  let payload: unknown = null;
  const contentType = res.headers.get("content-type") ?? "";

  if (contentType.includes("application/json")) {
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
  }

  if (!res.ok) {
    const errObj = (payload ?? {}) as { error?: string; code?: string };
    const code = errObj.code || "HTTP_ERROR";

    // Automatically route expired/revoked/deactivated sessions back to login via cookie cleanup
    if (
      typeof window !== "undefined" &&
      !isRedirectingToAuth &&
      !window.location.pathname.startsWith("/login") &&
      !window.location.pathname.startsWith("/register") &&
      (res.status === 401 || (res.status === 403 && code === "ACCOUNT_INACTIVE"))
    ) {
      isRedirectingToAuth = true;
      const reason = code === "ACCOUNT_INACTIVE" ? "account_inactive" : "session_expired";
      const next = `${window.location.pathname}${window.location.search}`;
      window.location.assign(
        `/login?error=${encodeURIComponent(reason)}&next=${encodeURIComponent(next)}`
      );
    }

    throw new ApiClientError(
      errObj.error || `Request failed (${res.status})`,
      res.status,
      code,
      requestId
    );
  }

  return payload as T;
}
