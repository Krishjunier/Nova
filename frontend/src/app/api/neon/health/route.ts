import { NextRequest, NextResponse } from "next/server";
import { getNeonPool } from "@/lib/neon/db";
import {
  checkNeonAiGateway,
  checkNeonAuth,
  invokeNeonFunction,
  sealRealtimeHeartbeat,
  type NeonServiceCheck,
} from "@/lib/neon/services";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let postgres: NeonServiceCheck;
  try {
    const pool = getNeonPool();
    const result = await pool.query<{ ok: number; db: string; now: string }>(
      "SELECT 1 AS ok, current_database() AS db, now()::text AS now"
    );
    postgres = {
      configured: true,
      ok: result.rows[0]?.ok === 1,
      detail: result.rows[0],
    };
  } catch (err) {
    postgres = {
      configured: Boolean(process.env.DATABASE_URL),
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  let realtime: NeonServiceCheck;
  try {
    const sealed = await sealRealtimeHeartbeat();
    realtime = {
      configured: Boolean(process.env.NEON_REALTIME_URL && process.env.NEON_REALTIME_SECRET),
      ok: Boolean(sealed.realtimeUrl && sealed.sealed),
      detail: {
        realtimeUrl: sealed.realtimeUrl,
        sealedKeys: Object.keys(sealed.sealed || {}),
      },
    };
  } catch (err) {
    realtime = {
      configured: Boolean(process.env.NEON_REALTIME_URL && process.env.NEON_REALTIME_SECRET),
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const [auth, aiGateway, functions] = await Promise.all([
    checkNeonAuth(req.headers.get("cookie") || undefined),
    checkNeonAiGateway(),
    invokeNeonFunction("hello"),
  ]);

  return NextResponse.json({
    branch: process.env.NEON_BRANCH || null,
    branchId: process.env.NEON_BRANCH_ID || null,
    services: {
      postgres,
      auth,
      aiGateway,
      functions,
      realtime,
    },
  });
}
