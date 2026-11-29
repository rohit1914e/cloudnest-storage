import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { isAppError } from "@/lib/errors";
import { redirectToStorage } from "@/lib/http";
import { redeemDownload } from "@/lib/drive/links";
import { linkCookieName } from "@/lib/link-cookie";

export async function GET(_req: NextRequest, ctx: RouteContext<"/s/[token]/download">) {
  const { token } = await ctx.params;
  const unlock = (await cookies()).get(linkCookieName(token))?.value;
  try {
    return redirectToStorage(await redeemDownload(token, unlock));
  } catch (e) {
    if (isAppError(e)) return new NextResponse(e.message, { status: e.status, headers: { "Cache-Control": "no-store" } });
    throw e;
  }
}
