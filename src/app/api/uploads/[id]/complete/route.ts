import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/lib/http";
import { completeUpload } from "@/lib/drive/uploads";

/** Step 3: verify the stored object matches what was declared, then create the file or version. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/uploads/[id]/complete">) {
  const { id } = await ctx.params;
  return withUser(request, async (user) => {
    const file = await completeUpload(user.id, id);
    return NextResponse.json({ id: file.id, name: file.name });
  });
}
