import { createRealtime, rawSql } from "@neon/realtime/server";

export interface NeonServiceCheck {
  configured: boolean;
  ok: boolean;
  status?: number;
  detail?: unknown;
  error?: string;
}

export function getNeonFunctionUrl(slug: string): string {
  const branchId = process.env.NEON_BRANCH_ID;
  const suffix = process.env.NEON_FUNCTION_HOST_SUFFIX;
  if (!branchId || !suffix) {
    throw new Error("Missing NEON_BRANCH_ID or NEON_FUNCTION_HOST_SUFFIX");
  }
  const normalizedSuffix = suffix.replace(/^\.+/, "");
  return `https://${branchId}-${slug}.${normalizedSuffix}/`;
}

export function getNeonRealtimeServer() {
  const secret = process.env.NEON_REALTIME_SECRET;
  if (!secret) {
    throw new Error("Missing NEON_REALTIME_SECRET");
  }
  return createRealtime({
    secret,
    db: "neondb",
  });
}

export async function sealRealtimeHeartbeat() {
  const realtime = getNeonRealtimeServer();
  const query = rawSql<{ ok: number; db: string }>(
    "SELECT 1 AS ok, current_database() AS db",
    []
  );
  const sealed = await realtime.seal({ query });
  return {
    realtimeUrl: process.env.NEON_REALTIME_URL || null,
    sealed,
  };
}

export async function checkNeonAuth(cookieHeader?: string): Promise<NeonServiceCheck> {
  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  const jwksUrl = process.env.NEON_AUTH_JWKS_URL;
  if (!baseUrl || !jwksUrl) {
    return { configured: false, ok: false, error: "Missing NEON_AUTH_BASE_URL or NEON_AUTH_JWKS_URL" };
  }
  try {
    const [jwksRes, sessionRes] = await Promise.all([
      fetch(jwksUrl, { cache: "no-store" }),
      fetch(`${baseUrl}/get-session`, {
        headers: cookieHeader ? { cookie: cookieHeader } : {},
        cache: "no-store",
      }),
    ]);
    const jwks = jwksRes.ok ? await jwksRes.json() : null;
    const session = sessionRes.ok ? await sessionRes.json().catch(() => null) : null;
    return {
      configured: true,
      ok: jwksRes.ok && sessionRes.ok,
      status: sessionRes.status,
      detail: {
        jwksKeys: Array.isArray(jwks?.keys) ? jwks.keys.length : 0,
        hasSession: Boolean(session?.user || session?.session),
      },
      error: !jwksRes.ok
        ? `JWKS HTTP ${jwksRes.status}`
        : !sessionRes.ok
          ? `get-session HTTP ${sessionRes.status}`
          : undefined,
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function checkNeonAiGateway(): Promise<NeonServiceCheck> {
  const baseUrl = process.env.NEON_AI_GATEWAY_BASE_URL;
  const token = process.env.NEON_AI_GATEWAY_TOKEN;
  if (!baseUrl || !token) {
    return { configured: false, ok: false, error: "Missing NEON_AI_GATEWAY_BASE_URL or NEON_AI_GATEWAY_TOKEN" };
  }
  try {
    const res = await fetch(`${baseUrl}/v1/models`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const body = await res.json().catch(() => null);
    const models = Array.isArray(body?.data) ? body.data : [];
    const enabledCount = models.filter((m: { enabled?: boolean }) => m?.enabled).length;
    return {
      configured: true,
      ok: res.ok && enabledCount > 0,
      status: res.status,
      detail: {
        totalModels: models.length,
        enabledModels: enabledCount,
        unavailableReason: models[0]?.unavailable_reason || null,
      },
      error: !res.ok
        ? `HTTP ${res.status}`
        : enabledCount === 0
          ? `0 enabled models (${models[0]?.unavailable_reason || "no credits"})`
          : undefined,
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function invokeNeonFunction(slug: string): Promise<NeonServiceCheck> {
  try {
    const url = getNeonFunctionUrl(slug);
    const res = await fetch(url, { cache: "no-store" });
    const text = await res.text();
    return {
      configured: true,
      ok: res.ok,
      status: res.status,
      detail: { url, body: text },
      error: res.ok ? undefined : `HTTP ${res.status}: ${text}`,
    };
  } catch (err) {
    return {
      configured: false,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
