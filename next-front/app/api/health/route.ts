export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ ok: true, service: "sparkos-next", runtime: "nodejs", timestamp: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
