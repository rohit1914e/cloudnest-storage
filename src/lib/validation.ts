import { z } from "zod";
import { limits } from "@/lib/config";

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address").max(254);

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: emailSchema,
  password: z.string().min(10, "Use at least 10 characters").max(128),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password").max(128),
});

const id = z.string().trim().min(1).max(40).regex(/^[a-z0-9]+$/i, "Invalid id");
export const idSchema = id;
export const optionalId = z
  .union([id, z.literal(""), z.null()])
  .optional()
  .transform((v) => v || null);

/** Same rules as the database CHECK constraint on names. */
export const itemNameSchema = z
  .string()
  .transform((s) => s.normalize("NFC").trim())
  .pipe(
    z
      .string()
      .min(1, "Enter a name")
      .max(255, "Use at most 255 characters")
      .refine((s) => !/[/\\\p{Cc}]/u.test(s), "Names can't contain / or \\")
      .refine((s) => s !== "." && s !== "..", "Choose a different name"),
  );

export const createFolderSchema = z.object({ parentId: optionalId, name: itemNameSchema });
export const renameSchema = z.object({ id, name: itemNameSchema });
export const moveSchema = z.object({ id, targetFolderId: optionalId });

export const initiateUploadSchema = z.object({
  folderId: optionalId,
  /** Set to upload a new version of an existing file. */
  fileId: optionalId,
  name: itemNameSchema,
  size: z
    .number()
    .int()
    .min(0)
    .max(limits.maxFileBytes, `Files can be at most ${limits.maxFileBytes / 1024 / 1024} MB`),
  type: z.string().max(200).optional().default(""),
});

export const shareSchema = z.object({
  targetType: z.enum(["file", "folder"]),
  targetId: id,
  email: emailSchema,
  role: z.enum(["VIEWER", "EDITOR"]),
});

export const linkSchema = z.object({
  fileId: id,
  expiresInDays: z.coerce.number().int().min(0).max(365).default(0),
  password: z
    .string()
    .max(128)
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || v.length >= 6, "Use at least 6 characters, or leave it empty"),
  maxDownloads: z.coerce.number().int().min(0).max(10_000).default(0),
});

export const searchSchema = z.object({
  q: z.string().trim().max(100).optional().default(""),
  type: z.enum(["IMAGE", "PDF", "TEXT", "AUDIO", "VIDEO", "DOCUMENT", "ARCHIVE", "OTHER", ""]).optional().default(""),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal(""))
    .transform((v) => v || null),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal(""))
    .transform((v) => v || null),
  owner: z.enum(["any", "me", "others"]).optional().default("any"),
  sort: z.enum(["updated", "name", "size"]).optional().default("updated"),
});
export type SearchInput = z.infer<typeof searchSchema>;

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the form and try again.";
}
