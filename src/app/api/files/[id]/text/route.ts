import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/lib/http";
import { textPreview } from "@/lib/drive/files";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/files/[id]/text">) {
  const { id } = await ctx.params;
  return withUser(request, async (user) => {
    const preview = await textPreview(user.id, id, request.nextUrl.searchParams.get("version"));
    return NextResponse.json(preview, { headers: { "Cache-Control": "no-store" } });
  });
}
