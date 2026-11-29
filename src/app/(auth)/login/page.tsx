import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, safeNext } from "@/lib/auth";
import { LoginForm } from "../auth-forms";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const target = safeNext(next);
  if (await getCurrentUser()) redirect(target);
  return (
    <div className="w-full max-w-sm">
      <h1 className="text-3xl font-bold">Sign in</h1>
      <p className="mt-2 text-muted-foreground">Open your files and everything shared with you.</p>
      <LoginForm next={target} />
      <p className="mt-8 text-sm text-muted-foreground">
        New to CloudNest?{" "}
        <Link href={`/register?next=${encodeURIComponent(target)}`} className="text-egg underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
