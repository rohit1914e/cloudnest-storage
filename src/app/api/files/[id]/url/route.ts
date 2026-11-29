import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/lib/http";
import { contentUrl } from "@/lib/drive/files";

/** A short-lived inline URL for the previewer to hand to <img>, <video>, <audio> or the PDF frame. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/files/[id]/url">) {
  const { id } = await ctx.params;
  return withUser(request, async (user) => {
    const url = await contentUrl(user.id, id, { versionId: request.nextUrl.searchParams.get("version"), inline: true });
    return NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } });
  });
}
