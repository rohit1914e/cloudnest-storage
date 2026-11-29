import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/http";
import { initiateUpload } from "@/lib/drive/uploads";

const schema = z.object({
  folderId: z.string().min(1).nullable().default(null),
  fileId: z.string().min(1).nullable().default(null),
  name: z.string().min(1).max(255),
  size: z.number().int().min(0),
  type: z.string().max(255).default(""),
});

/** Step 1 of an upload: reserve quota and receive presigned URLs. The bytes never pass through this server. */
export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const input = schema.parse(await request.json().catch(() => ({})));
    const ticket = await initiateUpload(user.id, input);
    return NextResponse.json(ticket, { headers: { "Cache-Control": "no-store" } });
  });
}
