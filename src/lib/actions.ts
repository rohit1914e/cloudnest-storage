import "server-only";
import { z } from "zod";
import { isAppError } from "@/lib/errors";

export type ActionResult<T = undefined> = { ok: true; message?: string; data?: T } | { ok: false; error: string };

/** Runs a server action body and turns expected failures into a message for the UI. */
export async function run<T>(fn: () => Promise<{ message?: string; data?: T } | void>): Promise<ActionResult<T>> {
  try {
    const out = (await fn()) ?? {};
    return { ok: true, ...out };
  } catch (error) {
    if (isAppError(error)) return { ok: false, error: error.message };
    if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Check the form and try again." };
    // Next.js uses thrown errors for redirect()/notFound(); let those through.
    if (error && typeof error === "object" && "digest" in error) throw error;
    console.error(error);
    return { ok: false, error: "Something went wrong on our side. Try again." };
  }
}
