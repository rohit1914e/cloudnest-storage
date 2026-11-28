import "server-only";
import { conflict, AppError } from "@/lib/errors";
import { pgError } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;

/** "report.pdf" -> ["report", ".pdf"]; dotfiles and names without an extension keep it all in the stem. */
export function splitName(name: string): [string, string] {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return [name, ""];
  return [name.slice(0, dot), name.slice(dot)];
}

/** The nth alternative of a name: "report (2).pdf". Stays within 255 characters. */
export function numberedName(name: string, n: number): string {
  const [stem, ext] = splitName(name);
  const suffix = ` (${n})`;
  return `${stem.slice(0, 255 - suffix.length - ext.length)}${suffix}${ext}`;
}

/**
 * The given name if it's free in that place, else the first free "name (n)".
 * The partial unique index is the real guard; callers retry on a lost race.
 */
export async function availableName(
  tx: Tx,
  table: "File" | "Folder",
  ownerId: string,
  parentId: string | null,
  name: string,
): Promise<string> {
  const column = table === "File" ? "folderId" : "parentId";
  const taken = new Set(
    (
      await tx.$queryRawUnsafe<{ n: string }[]>(
        `SELECT lower(name) AS n FROM "${table}" WHERE "ownerId" = $1 AND "${column}" IS NOT DISTINCT FROM $2 AND "trashedAt" IS NULL`,
        ownerId,
        parentId,
      )
    ).map((r) => r.n),
  );
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; n < 10_000; n++) {
    const candidate = numberedName(name, n);
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  throw conflict("Too many items with this name here. Rename some first.");
}

/** Turns database constraint failures into messages people can act on. */
export function translateDbError(error: unknown, kind: "file" | "folder", name?: string): never {
  if (error instanceof AppError) throw error;
  const { code, message } = pgError(error);
  if (code === "23505" || code === "P2002") {
    throw conflict(`A ${kind} named "${name ?? "that"}" already exists here. Choose another name.`);
  }
  if (message.includes("folder_cycle")) throw conflict("A folder can't be moved inside itself or one of its subfolders.");
  if (message.includes("folder_too_deep")) throw conflict("Folders can be nested at most 50 levels deep.");
  if (message.includes("name_valid")) throw new AppError(400, "That name isn't allowed. Avoid slashes and leading or trailing spaces.");
  if (message.includes("same_owner")) throw new AppError(400, "Items can only be moved within the same owner's files.");
  throw error;
}

export function isUniqueViolation(error: unknown): boolean {
  const { code } = pgError(error);
  return code === "23505" || code === "P2002";
}
