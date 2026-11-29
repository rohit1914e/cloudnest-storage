"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, Download, FolderInput, Link2, MoreHorizontal, Pencil, Share2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  createFolderAction,
  createLinkAction,
  listLinksAction,
  listSharesAction,
  moveAction,
  removeShareAction,
  renameAction,
  revokeLinkAction,
  shareAction,
  trashAction,
  updateShareAction,
} from "@/app/(app)/actions";
import type { ActionResult } from "@/lib/actions";

export type Item = { type: "file" | "folder"; id: string; name: string };
export type MoveOption = { id: string | null; path: string; depth: number };
type Dialogs = "rename" | "move" | "share" | "link" | null;
const select = "h-9 w-full rounded-lg border border-input bg-input/30 px-2 text-sm";

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const act = useCallback(
    <T,>(fn: () => Promise<ActionResult<T>>, after?: (r: Extract<ActionResult<T>, { ok: true }>) => void) =>
      start(async () => {
        const res = await fn();
        if (res.ok) {
          if (res.message) toast.success(res.message);
          after?.(res);
          router.refresh();
        } else toast.error(res.error);
      }),
    [router],
  );
  return { pending, act };
}

export function NewFolderButton({ parentId }: { parentId: string | null }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const { pending, act } = useAct();
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        New folder
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New folder</DialogTitle>
            <DialogDescription>Folders can be nested, moved and shared.</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              act(() => createFolderAction(parentId, name), () => (setOpen(false), setName("")));
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="folder-name">Name</Label>
              <Input id="folder-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={255} autoFocus />
            </div>
            <Button type="submit" disabled={pending || !name.trim()} className="justify-self-end">
              Create folder
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ItemMenu({ item, role, moveTargets }: { item: Item; role: "OWNER" | "EDITOR" | "VIEWER"; moveTargets: MoveOption[] }) {
  const [dialog, setDialog] = useState<Dialogs>(null);
  const { act } = useAct();
  const owner = role === "OWNER";
  const canEdit = role !== "VIEWER";
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${item.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {item.type === "file" && (
            <DropdownMenuItem asChild>
              <a href={`/api/files/${item.id}/content`}>
                <Download aria-hidden="true" /> Download
              </a>
            </DropdownMenuItem>
          )}
          {canEdit && (
            <DropdownMenuItem onSelect={() => setDialog("rename")}>
              <Pencil aria-hidden="true" /> Rename
            </DropdownMenuItem>
          )}
          {owner && (
            <DropdownMenuItem onSelect={() => setDialog("move")}>
              <FolderInput aria-hidden="true" /> Move to…
            </DropdownMenuItem>
          )}
          {owner && (
            <DropdownMenuItem onSelect={() => setDialog("share")}>
              <Share2 aria-hidden="true" /> Share with people
            </DropdownMenuItem>
          )}
          {owner && item.type === "file" && (
            <DropdownMenuItem onSelect={() => setDialog("link")}>
              <Link2 aria-hidden="true" /> Public link
            </DropdownMenuItem>
          )}
          {owner && <DropdownMenuSeparator />}
          {owner && (
            <DropdownMenuItem variant="destructive" onSelect={() => act(() => trashAction({ type: item.type, id: item.id }))}>
              <Trash2 aria-hidden="true" /> Move to trash
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <RenameDialog item={item} open={dialog === "rename"} onClose={() => setDialog(null)} />
      <MoveDialog item={item} targets={moveTargets} open={dialog === "move"} onClose={() => setDialog(null)} />
      <ShareDialog item={item} open={dialog === "share"} onClose={() => setDialog(null)} />
      {item.type === "file" && <LinkDialog item={item} open={dialog === "link"} onClose={() => setDialog(null)} />}
    </>
  );
}

function RenameDialog({ item, open, onClose }: { item: Item; open: boolean; onClose: () => void }) {
  const [name, setName] = useState(item.name);
  const { pending, act } = useAct();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename</DialogTitle>
          <DialogDescription>Names must be unique within a folder.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => renameAction({ type: item.type, id: item.id }, name), onClose);
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor={`rename-${item.id}`}>New name</Label>
            <Input id={`rename-${item.id}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={255} />
          </div>
          <Button type="submit" disabled={pending || !name.trim() || name === item.name} className="justify-self-end">
            Rename
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MoveDialog({ item, targets, open, onClose }: { item: Item; targets: MoveOption[]; open: boolean; onClose: () => void }) {
  const [target, setTarget] = useState("root");
  const { pending, act } = useAct();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move &ldquo;{item.name}&rdquo;</DialogTitle>
          <DialogDescription>Pick the destination folder.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor={`move-${item.id}`}>Destination</Label>
          <select id={`move-${item.id}`} value={target} onChange={(e) => setTarget(e.target.value)} className={select}>
            {targets.map((t) => (
              <option key={t.id ?? "root"} value={t.id ?? "root"} className="bg-popover">
                {"  ".repeat(t.depth)}
                {t.path}
              </option>
            ))}
          </select>
        </div>
        <Button className="justify-self-end" disabled={pending} onClick={() => act(() => moveAction({ type: item.type, id: item.id }, target === "root" ? null : target), onClose)}>
          Move here
        </Button>
      </DialogContent>
    </Dialog>
  );
}

type ShareRow = { id: string; role: "VIEWER" | "EDITOR"; name: string; email: string };

function ShareDialog({ item, open, onClose }: { item: Item; open: boolean; onClose: () => void }) {
  const [shares, setShares] = useState<ShareRow[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("VIEWER");
  const [rev, setRev] = useState(0);
  const { pending, act } = useAct();
  const load = useCallback(() => setRev((r) => r + 1), []);
  useEffect(() => {
    if (!open) return;
    let live = true;
    listSharesAction({ type: item.type, id: item.id }).then((res) => {
      if (live && res.ok && res.data) setShares(res.data.shares);
    });
    return () => {
      live = false;
    };
  }, [open, item.type, item.id, rev]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share &ldquo;{item.name}&rdquo;</DialogTitle>
          <DialogDescription>
            {item.type === "folder" ? "Everything inside the folder is shared too. " : ""}Viewers can look and download; editors can also upload, rename and replace.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => shareAction({ type: item.type, id: item.id }, email, role), () => (setEmail(""), load()));
          }}
        >
          <div className="grid min-w-48 flex-1 gap-1.5">
            <Label htmlFor={`share-email-${item.id}`}>Their email</Label>
            <Input id={`share-email-${item.id}`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`share-role-${item.id}`}>Can</Label>
            <select id={`share-role-${item.id}`} value={role} onChange={(e) => setRole(e.target.value)} className={select}>
              <option value="VIEWER" className="bg-popover">View</option>
              <option value="EDITOR" className="bg-popover">Edit</option>
            </select>
          </div>
          <Button type="submit" disabled={pending || !email}>
            Share
          </Button>
        </form>
        <div>
          <p className="mb-2 text-sm font-medium">People with access</p>
          {shares === null ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : shares.length === 0 ? (
            <p className="text-sm text-muted-foreground">Only you, for now.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {shares.map((s) => (
                <li key={s.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{s.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{s.email}</span>
                  </span>
                  <select
                    aria-label={`Access for ${s.email}`}
                    value={s.role}
                    className={`${select} w-24`}
                    onChange={(e) => act(() => updateShareAction(s.id, e.target.value), load)}
                  >
                    <option value="VIEWER" className="bg-popover">View</option>
                    <option value="EDITOR" className="bg-popover">Edit</option>
                  </select>
                  <Button variant="ghost" size="sm" onClick={() => act(() => removeShareAction(s.id), load)}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

type LinkRow = { id: string; state: string; createdAt: string; expiresAt: string | null; maxDownloads: number | null; downloads: number; password: boolean };

function LinkDialog({ item, open, onClose }: { item: Item; open: boolean; onClose: () => void }) {
  const [links, setLinks] = useState<LinkRow[] | null>(null);
  const [days, setDays] = useState("7");
  const [password, setPassword] = useState("");
  const [max, setMax] = useState("0");
  const [created, setCreated] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  const { pending, act } = useAct();
  const load = useCallback(() => setRev((r) => r + 1), []);
  useEffect(() => {
    if (!open) return;
    let live = true;
    listLinksAction(item.id).then((res) => {
      if (live && res.ok && res.data) setLinks(res.data.links);
    });
    return () => {
      live = false;
    };
  }, [open, item.id, rev]);
  return (
    <Dialog open={open} onOpenChange={(o) => (!o && (setCreated(null), onClose()), undefined)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Public link for &ldquo;{item.name}&rdquo;</DialogTitle>
          <DialogDescription>Anyone with the link can open this one file. You can revoke a link at any time.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            act(
              () => createLinkAction({ fileId: item.id, expiresInDays: days, password, maxDownloads: max }),
              (r) => {
                setCreated((r.data as { url: string } | undefined)?.url ?? null);
                setPassword("");
                load();
              },
            );
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="link-days">Expires after</Label>
              <select id="link-days" value={days} onChange={(e) => setDays(e.target.value)} className={select}>
                {[["1", "1 day"], ["7", "7 days"], ["30", "30 days"], ["0", "Never"]].map(([v, l]) => (
                  <option key={v} value={v} className="bg-popover">{l}</option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="link-max">Download limit</Label>
              <Input id="link-max" type="number" min={0} value={max} onChange={(e) => setMax(e.target.value)} />
              <p className="text-xs text-muted-foreground">0 means no limit.</p>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="link-pw">Password (optional)</Label>
            <Input id="link-pw" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <Button type="submit" disabled={pending} className="justify-self-start">
            Create link
          </Button>
        </form>
        {created && (
          <div className="rounded-lg border border-straw/40 bg-straw/10 p-3">
            <p className="text-sm">Copy this link now. It can&apos;t be shown again.</p>
            <div className="mt-2 flex gap-2">
              <Input readOnly value={created} aria-label="New public link" className="font-mono text-xs" onFocus={(e) => e.target.select()} />
              <Button type="button" variant="outline" onClick={() => navigator.clipboard.writeText(created).then(() => toast.success("Link copied"), () => toast.error("Copy failed; select the link instead"))}>
                <Copy aria-hidden="true" /> Copy
              </Button>
            </div>
          </div>
        )}
        <div>
          <p className="mb-2 text-sm font-medium">Existing links</p>
          {links === null ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : links.length === 0 ? (
            <p className="text-sm text-muted-foreground">No links yet.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">
              {links.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                  <span className={l.state === "active" ? "text-moss" : "text-muted-foreground"}>{l.state[0].toUpperCase() + l.state.slice(1)}</span>
                  <span className="flex-1 text-xs text-muted-foreground">
                    {l.password ? "Password, " : ""}
                    {l.downloads}
                    {l.maxDownloads ? ` of ${l.maxDownloads}` : ""} download{l.downloads === 1 ? "" : "s"}
                    {l.expiresAt ? `, expires ${new Date(l.expiresAt).toLocaleDateString()}` : ""}
                  </span>
                  {l.state === "active" && (
                    <Button variant="ghost" size="sm" onClick={() => act(() => revokeLinkAction(l.id), load)}>
                      Revoke
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function OpenLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href}>{children}</Link>;
}
