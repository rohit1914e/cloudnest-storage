"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { unlockLinkAction } from "../../(app)/actions";

export function UnlockForm({ token }: { token: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="mx-auto grid max-w-sm gap-4 rounded-2xl border border-border bg-card p-6"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await unlockLinkAction(token, password);
          if (r.ok) router.refresh();
          else setError(r.error);
        });
      }}
    >
      <div>
        <h2 className="text-lg font-semibold">This file is password protected</h2>
        <p className="mt-1 text-sm text-muted-foreground">Enter the password the sender gave you.</p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="link-password">Password</Label>
        <Input id="link-password" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!error} />
        {error && <p role="alert" className="text-sm text-rose">{error}</p>}
      </div>
      <Button type="submit" disabled={pending || !password}>
        {pending ? "Checking" : "Unlock"}
      </Button>
    </form>
  );
}
