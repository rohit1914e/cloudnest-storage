"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { Field, FormMessage, SubmitButton } from "@/components/form";
import { loginAction, registerAction } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState(loginAction, undefined);
  return (
    <form action={action} className="mt-8 grid gap-5" noValidate>
      <input type="hidden" name="next" value={next} />
      <FormMessage state={state} />
      <Field label="Email" name="email" error={state?.errors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={state?.values?.email} className="h-10" />
      </Field>
      <Field label="Password" name="password" error={state?.errors?.password}>
        <Input id="password" name="password" type="password" autoComplete="current-password" required className="h-10" />
      </Field>
      <SubmitButton pendingLabel="Signing in" className="h-10">
        Sign in
      </SubmitButton>
    </form>
  );
}

export function RegisterForm({ next }: { next: string }) {
  const [state, action] = useActionState(registerAction, undefined);
  return (
    <form action={action} className="mt-8 grid gap-5" noValidate>
      <input type="hidden" name="next" value={next} />
      <FormMessage state={state} />
      <Field label="Your name" name="name" error={state?.errors?.name}>
        <Input id="name" name="name" autoComplete="name" required defaultValue={state?.values?.name} className="h-10" />
      </Field>
      <Field label="Email" name="email" error={state?.errors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={state?.values?.email} className="h-10" />
      </Field>
      <Field label="Password" name="password" error={state?.errors?.password} hint="At least 10 characters.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} className="h-10" />
      </Field>
      <SubmitButton pendingLabel="Creating account" className="h-10">
        Create account
      </SubmitButton>
    </form>
  );
}
