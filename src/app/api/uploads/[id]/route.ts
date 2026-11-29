import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/lib/http";
import { abortUpload } from "@/lib/drive/uploads";

/** Cancels an upload and releases its reserved quota. */
export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/uploads/[id]">) {
  const { id } = await ctx.params;
  return withUser(request, async (user) => {
    await abortUpload(user.id, id);
    return NextResponse.json({ ok: true });
  });
}
