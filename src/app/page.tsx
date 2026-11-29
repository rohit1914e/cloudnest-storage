import Link from "next/link";
import { FolderTree, Link2, ShieldCheck, Users } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";

const POINTS = [
  { icon: ShieldCheck, title: "Bytes go straight to object storage", body: "Uploads use presigned URLs, in parts for big files. The server verifies size and file type before a file appears, and your quota is reserved up front so parallel uploads can't overshoot it." },
  { icon: FolderTree, title: "Folders, versions and a real trash", body: "Nest folders, move and rename without name clashes, keep earlier versions of a file, and restore anything from the trash for 30 days." },
  { icon: Users, title: "Share with people, not just links", body: "Give someone view or edit access to a file or a whole folder. Only the owner can change who has access, and everything is checked on the server." },
  { icon: Link2, title: "Public links you control", body: "Expire them, add a password, limit downloads, or revoke them at any moment. The link itself is never stored, only its hash." },
];

export default async function Home() {
  const user = await getCurrentUser();
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Brand />
        <nav className="flex gap-2">
          {user ? (
            <Button asChild><Link href="/dashboard">Open CloudNest</Link></Button>
          ) : (
            <>
              <Button asChild variant="ghost"><Link href="/login">Sign in</Link></Button>
              <Button asChild><Link href="/register">Create an account</Link></Button>
            </>
          )}
        </nav>
      </header>
      <main>
        <section className="mx-auto max-w-6xl px-5 pt-16 pb-20">
          <h1 className="max-w-3xl text-5xl leading-[1.05] font-semibold sm:text-6xl">Your files, kept in layers you can see.</h1>
          <p className="mt-6 max-w-2xl text-lg text-muted-foreground">
            CloudNest stores files in S3-compatible object storage and shows exactly what is using your space: by type, by older version and in the trash.
          </p>
          <div className="mt-8">
            <Button asChild size="lg" className="h-11 px-5">
              <Link href={user ? "/dashboard" : "/register"}>{user ? "Open CloudNest" : "Start with 1 GB free"}</Link>
            </Button>
          </div>
        </section>
        <section className="border-t border-border bg-card/50">
          <ul className="mx-auto grid max-w-6xl gap-x-10 gap-y-10 px-5 py-16 sm:grid-cols-2">
            {POINTS.map((p) => (
              <li key={p.title}>
                <p.icon className="size-6 text-straw" aria-hidden="true" />
                <h2 className="mt-3 font-sans text-base font-semibold">{p.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{p.body}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-muted-foreground">
          <Brand />
          <p>An open-source portfolio project by Rohit A.</p>
        </div>
      </footer>
    </div>
  );
}
