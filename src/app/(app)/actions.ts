"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { run } from "@/lib/actions";
import { appUrl } from "@/lib/config";
import { clientIp } from "@/lib/rate-limit";
import { linkCookieName } from "@/lib/link-cookie";
import { createFolder, renameFolder, moveFolder } from "@/lib/drive/folders";
import { renameFile, moveFile, trashItem, restoreItem, deleteForever, emptyTrash, restoreVersion, deleteVersion } from "@/lib/drive/files";
import { shareItem, updateShareRole, removeShare, listShares } from "@/lib/drive/shares";
import { createLink, revokeLink, unlockLink, listLinks, linkState, UNLOCK_HOURS } from "@/lib/drive/links";

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1, "Enter a name").max(255);
const item = z.object({ type: z.enum(["file", "folder"]), id });
const refresh = () => revalidatePath("/", "layout");

export async function createFolderAction(parentId: string | null, folderName: string) {
  return run(async () => {
    const user = await requireUser();
    const f = await createFolder(user.id, { parentId, name: name.parse(folderName) });
    refresh();
    return { message: `Folder "${f.name}" created.` };
  });
}

export async function renameAction(ref: unknown, newName: string) {
  return run(async () => {
    const user = await requireUser();
    const r = item.parse(ref);
    const n = name.parse(newName);
    if (r.type === "file") await renameFile(user.id, { id: r.id, name: n });
    else await renameFolder(user.id, { id: r.id, name: n });
    refresh();
    return { message: "Renamed." };
  });
}

export async function moveAction(ref: unknown, targetFolderId: string | null) {
  return run(async () => {
    const user = await requireUser();
    const r = item.parse(ref);
    if (r.type === "file") await moveFile(user.id, { id: r.id, targetFolderId });
    else await moveFolder(user.id, { id: r.id, targetFolderId });
    refresh();
    return { message: "Moved." };
  });
}

export async function trashAction(ref: unknown) {
  return run(async () => {
    const user = await requireUser();
    await trashItem(user.id, item.parse(ref));
    refresh();
    return { message: "Moved to trash. You can restore it for 30 days." };
  });
}

export async function restoreAction(ref: unknown) {
  return run(async () => {
    const user = await requireUser();
    const r = await restoreItem(user.id, item.parse(ref));
    refresh();
    return { message: `Restored "${r.name}".` };
  });
}

export async function deleteForeverAction(ref: unknown) {
  return run(async () => {
    const user = await requireUser();
    await deleteForever(user.id, item.parse(ref));
    refresh();
    return { message: "Deleted for good. The stored file is being removed." };
  });
}

export async function emptyTrashAction() {
  return run(async () => {
    const user = await requireUser();
    const n = await emptyTrash(user.id);
    refresh();
    return { message: n ? `Deleted ${n} item${n === 1 ? "" : "s"} for good.` : "Trash was already empty." };
  });
}

export async function shareAction(ref: unknown, email: string, role: string) {
  return run(async () => {
    const user = await requireUser();
    const r = item.parse(ref);
    await shareItem(user.id, {
      targetType: r.type,
      targetId: r.id,
      email: z.string().trim().toLowerCase().email("Enter a valid email address").parse(email),
      role: z.enum(["VIEWER", "EDITOR"]).parse(role),
    });
    refresh();
    return { message: `Shared with ${email}.` };
  });
}

export async function updateShareAction(shareId: string, role: string) {
  return run(async () => {
    const user = await requireUser();
    await updateShareRole(user.id, id.parse(shareId), z.enum(["VIEWER", "EDITOR"]).parse(role));
    refresh();
    return { message: "Access updated." };
  });
}

export async function removeShareAction(shareId: string) {
  return run(async () => {
    const user = await requireUser();
    await removeShare(user.id, id.parse(shareId));
    refresh();
    return { message: "Access removed." };
  });
}

const linkSchema = z.object({
  fileId: id,
  expiresInDays: z.coerce.number().int().min(0).max(365),
  password: z.string().max(128).optional().transform((v) => (v ? v : null)),
  maxDownloads: z.coerce.number().int().min(0).max(100_000),
});

export async function createLinkAction(input: unknown) {
  return run<{ url: string }>(async () => {
    const user = await requireUser();
    const parsed = linkSchema.parse(input);
    if (parsed.password && parsed.password.length < 6) throw new z.ZodError([{ code: "custom", path: ["password"], message: "Use at least 6 characters for a link password." }]);
    const { token } = await createLink(user.id, parsed);
    refresh();
    // The token exists only in this response; only its hash is stored.
    return { message: "Link created. Copy it now: it can't be shown again.", data: { url: `${appUrl()}/s/${token}` } };
  });
}

export async function revokeLinkAction(linkId: string) {
  return run(async () => {
    const user = await requireUser();
    await revokeLink(user.id, id.parse(linkId));
    refresh();
    return { message: "Link revoked. It stops working immediately." };
  });
}

export async function restoreVersionAction(fileId: string, versionId: string) {
  return run(async () => {
    const user = await requireUser();
    await restoreVersion(user.id, id.parse(fileId), id.parse(versionId));
    refresh();
    return { message: "That version is now the current one." };
  });
}

export async function deleteVersionAction(fileId: string, versionId: string) {
  return run(async () => {
    const user = await requireUser();
    await deleteVersion(user.id, id.parse(fileId), id.parse(versionId));
    refresh();
    return { message: "Version deleted." };
  });
}

/** Public-link visitors don't need an account, so this is the one action without requireUser. */
export async function unlockLinkAction(token: string, password: string) {
  return run(async () => {
    const unlock = await unlockLink(token, password, await clientIp());
    (await cookies()).set(linkCookieName(token), unlock, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: UNLOCK_HOURS * 3600,
    });
    return { message: "Unlocked." };
  });
}

/** Who an item is shared with (owner only). */
export async function listSharesAction(ref: unknown) {
  return run<{ shares: { id: string; role: "VIEWER" | "EDITOR"; name: string; email: string }[] }>(async () => {
    const user = await requireUser();
    const r = item.parse(ref);
    const shares = await listShares(user.id, { targetType: r.type, targetId: r.id });
    return { data: { shares: shares.map((s) => ({ id: s.id, role: s.role as "VIEWER" | "EDITOR", name: s.grantee.name, email: s.grantee.email })) } };
  });
}

/** A file's public links, without anything that could rebuild the URL. */
export async function listLinksAction(fileId: string) {
  return run<{ links: { id: string; state: string; createdAt: string; expiresAt: string | null; maxDownloads: number | null; downloads: number; password: boolean }[] }>(async () => {
    const user = await requireUser();
    const links = await listLinks(user.id, id.parse(fileId));
    return {
      data: {
        links: links.map((l) => ({
          id: l.id,
          state: linkState(l),
          createdAt: l.createdAt.toISOString(),
          expiresAt: l.expiresAt?.toISOString() ?? null,
          maxDownloads: l.maxDownloads,
          downloads: l.downloadCount,
          password: l.passwordHash !== null,
        })),
      },
    };
  });
}
