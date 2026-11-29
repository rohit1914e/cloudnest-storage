import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { isAppError } from "@/lib/errors";
import { linkTextPreview } from "@/lib/drive/links";
import { linkCookieName } from "@/lib/link-cookie";

export async function GET(_req: NextRequest, ctx: RouteContext<"/s/[token]/text">) {
  const { token } = await ctx.params;
  const unlock = (await cookies()).get(linkCookieName(token))?.value;
  try {
    return NextResponse.json(await linkTextPreview(token, unlock), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (isAppError(e)) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
