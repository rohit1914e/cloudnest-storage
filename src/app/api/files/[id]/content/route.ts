import { type NextRequest } from "next/server";
import { jsonError, redirectToStorage, withUser } from "@/lib/http";
import { contentUrl } from "@/lib/drive/files";

/** Download (default) or inline preview (?inline=1) of a file the user may read, via a short-lived presigned URL. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/files/[id]/content">) {
  const { id } = await ctx.params;
  const sp = request.nextUrl.searchParams;
  return withUser(request, async (user) => {
    const url = await contentUrl(user.id, id, { versionId: sp.get("version"), inline: sp.get("inline") === "1" });
    return redirectToStorage(url);
  }).catch(() => jsonError(500, "Something went wrong."));
}
