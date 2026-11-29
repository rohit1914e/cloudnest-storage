"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { deleteVersionAction, restoreVersionAction } from "../../actions";

export type VersionRow = { id: string; number: number; size: string; uploadedBy: string; when: string; current: boolean };

export function Versions({ fileId, versions, canEdit }: { fileId: string; versions: VersionRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const act = (fn: () => ReturnType<typeof restoreVersionAction>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        if (r.message) toast.success(r.message);
        router.refresh();
      } else toast.error(r.error);
    });
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card text-sm">
      {versions.map((v) => (
        <li key={v.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
          <span className="font-medium">Version {v.number}</span>
          {v.current && <span className="rounded border border-moss/40 px-1.5 text-xs text-moss">Current</span>}
          <span className="flex-1 text-muted-foreground">
            {v.size}, {v.uploadedBy}, {v.when}
          </span>
          <a className="text-straw hover:underline" href={`/api/files/${fileId}/content?version=${v.id}`}>
            Download
          </a>
          {canEdit && !v.current && (
            <>
              <Button variant="outline" size="sm" disabled={pending} onClick={() => act(() => restoreVersionAction(fileId, v.id))}>
                Make current
              </Button>
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => act(() => deleteVersionAction(fileId, v.id))}>
                Delete
              </Button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
