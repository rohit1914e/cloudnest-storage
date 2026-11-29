"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { BarChart3, FolderClosed, Home, Menu, Search, Trash2, Users } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: Home },
  { href: "/files", label: "My files", icon: FolderClosed },
  { href: "/shared", label: "Shared with me", icon: Users },
  { href: "/search", label: "Search", icon: Search },
  { href: "/analytics", label: "Storage", icon: BarChart3 },
  { href: "/trash", label: "Trash", icon: Trash2 },
] as const;

function isActive(pathname: string, href: string) {
  if (href === "/files") return pathname === "/files" || pathname.startsWith("/files/") || pathname.startsWith("/file/");
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="grid gap-0.5">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-[0.95rem] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
              active && "bg-accent text-foreground",
            )}
          >
            <Icon className={cn("size-[18px]", active && "text-egg")} aria-hidden="true" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function MobileNav({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Open menu">
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-72 bg-card p-4">
        <SheetHeader className="p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
        </SheetHeader>
        <NavLinks onNavigate={() => setOpen(false)} />
        <div className="mt-6">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
