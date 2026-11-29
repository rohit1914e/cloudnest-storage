import { LogOut } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { storageUsage } from "@/lib/drive/analytics";
import { Brand } from "@/components/brand";
import { Strata } from "@/components/app/strata";
import { MobileNav, NavLinks } from "@/components/app/nav";
import { Button } from "@/components/ui/button";
import { logoutAction } from "../(auth)/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const usage = await storageUsage(user.id);
  const account = (
    <div className="grid gap-4">
      <Strata usage={usage} size="compact" />
      <div className="flex items-center justify-between gap-2 border-t border-border pt-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </div>
        <form action={logoutAction}>
          <Button type="submit" variant="ghost" size="icon" aria-label="Sign out" title="Sign out">
            <LogOut />
          </Button>
        </form>
      </div>
    </div>
  );
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col justify-between border-r border-border bg-card/60 p-4 lg:flex">
        <div className="grid gap-6">
          <Brand href="/dashboard" className="px-2 pt-1" />
          <NavLinks />
        </div>
        {account}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-background/90 px-4 py-2 backdrop-blur lg:hidden">
          <Brand href="/dashboard" />
          <MobileNav>{account}</MobileNav>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}
