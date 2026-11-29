import { Brand } from "@/components/brand";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="weave grid min-h-dvh lg:grid-cols-[1fr_minmax(0,32rem)]">
      <aside className="hidden flex-col justify-between border-r border-border p-10 lg:flex">
        <Brand />
        <div className="max-w-md">
          <p className="font-heading text-3xl leading-tight font-semibold">Your files go straight to storage, not through us.</p>
          <p className="mt-3 text-muted-foreground">
            Uploads travel from your browser to object storage over signed, single-use links. CloudNest keeps the names,
            folders and permissions, and checks every file before it counts.
          </p>
        </div>
      </aside>
      <main className="flex flex-col justify-center px-4 py-12 sm:px-12">
        <div className="mb-10 lg:hidden">
          <Brand />
        </div>
        {children}
      </main>
    </div>
  );
}
