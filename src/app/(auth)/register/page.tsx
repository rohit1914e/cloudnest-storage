import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, safeNext } from "@/lib/auth";
import { limits } from "@/lib/config";
import { formatBytes } from "@/lib/format";
import { RegisterForm } from "../auth-forms";

export const metadata: Metadata = { title: "Create an account" };

export default async function RegisterPage({ searchParams }: PageProps<"/register">) {
  const { next } = await searchParams;
  const target = safeNext(next);
  if (await getCurrentUser()) redirect(target);
  return (
    <div className="w-full max-w-sm">
      <h1 className="text-3xl font-bold">Create an account</h1>
      <p className="mt-2 text-muted-foreground">You get {formatBytes(limits.defaultQuotaBytes())} of storage to start.</p>
      <RegisterForm next={target} />
      <p className="mt-8 text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href={`/login?next=${encodeURIComponent(target)}`} className="text-egg underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
