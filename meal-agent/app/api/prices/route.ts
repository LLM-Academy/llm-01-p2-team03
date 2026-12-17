import { loadSnapshot, priceKey, refreshSnapshot } from "@/lib/priceStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** 저장된 주재료 단가. connected = 공공데이터포털 인증키가 들어 있는가 */
export async function GET() {
  return Response.json({ connected: priceKey() !== null, snapshot: loadSnapshot() }, { headers: { "Cache-Control": "no-store" } });
}

/** KAMIS 가격 API로 단가를 새로 받아 저장한다 */
export async function POST() {
  try {
    return Response.json({ connected: true, snapshot: await refreshSnapshot() });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
