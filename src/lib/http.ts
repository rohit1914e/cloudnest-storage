import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { appUrl } from "@/lib/config";
import { isAppError } from "@/lib/errors";

/** JSON error body shared by every API route. */
export function jsonError(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Cookies are SameSite=Lax, which already blocks cross-site POSTs carrying the
 * session; this also rejects any state-changing request whose Origin isn't ours.
 */
export function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") !== "cross-site";
  const allowed = new Set([new URL(appUrl()).origin, request.nextUrl.origin]);
  return allowed.has(origin);
}

type Handler = (user: CurrentUser) => Promise<Response>;

/** Runs an API handler for a signed-in user, turning drive errors into JSON responses. */
export async function withUser(request: NextRequest, handler: Handler): Promise<Response> {
  if (request.method !== "GET" && !sameOrigin(request)) return jsonError(403, "Cross-site request refused.");
  const user = await getCurrentUser();
  if (!user) return jsonError(401, "Sign in to continue.");
  try {
    return await handler(user);
  } catch (error) {
    if (isAppError(error)) return jsonError(error.status, error.message);
    if (error instanceof z.ZodError) return jsonError(400, error.issues[0]?.message ?? "Invalid request.");
    console.error(error);
    return jsonError(500, "Something went wrong on our side. Try again.");
  }
}

/** A 302 to a presigned storage URL that is never cached or leaked via Referer. */
export function redirectToStorage(url: string) {
  return new NextResponse(null, {
    status: 302,
    headers: { Location: url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
