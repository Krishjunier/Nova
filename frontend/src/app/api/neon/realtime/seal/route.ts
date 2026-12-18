import { NextResponse } from "next/server";
import { sealRealtimeHeartbeat } from "@/lib/neon/services";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const payload = await sealRealtimeHeartbeat();
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
