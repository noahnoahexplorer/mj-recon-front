"use client";

import { ArrowRight, CircleAlert } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/misc";
import { setupAction, signInAction, type AuthFormState } from "../actions";

const initial: AuthFormState = {};

function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] leading-snug text-danger-ink"
    >
      <CircleAlert className="mt-px size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export function SignInForm() {
  const [state, action, pending] = useActionState(signInAction, initial);
  const next = useSearchParams().get("next") ?? "";

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <Field label="Email" htmlFor="email">
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          autoFocus
          required
          defaultValue={state.values?.email}
          placeholder="you@clinic.com"
          className="h-10"
        />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="h-10"
        />
      </Field>
      <FormError message={state.error} />
      <Button type="submit" variant="primary" size="lg" disabled={pending} className="mt-1 w-full">
        {pending ? <Spinner /> : null}
        {pending ? "Signing in…" : "Sign in"}
        {pending ? null : <ArrowRight />}
      </Button>
    </form>
  );
}

export function SetupForm() {
  const [state, action, pending] = useActionState(setupAction, initial);

  return (
    <form action={action} className="flex flex-col gap-4">
      <Field
        label="Setup code"
        htmlFor="code"
        hint="SETUP_CODE in the server's .env.local file. It proves you control the server."
      >
        <Input
          id="code"
          name="code"
          autoComplete="off"
          autoFocus
          required
          className="h-10 font-mono uppercase tracking-widest"
          placeholder="XXXXXXXX"
        />
      </Field>
      <Field label="Your name" htmlFor="name">
        <Input id="name" name="name" autoComplete="name" required defaultValue={state.values?.name} className="h-10" />
      </Field>
      <Field label="Email" htmlFor="email">
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          defaultValue={state.values?.email}
          className="h-10"
        />
      </Field>
      <Field label="Password" htmlFor="password" hint="At least 8 characters.">
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          className="h-10"
        />
      </Field>
      <FormError message={state.error} />
      <Button type="submit" variant="primary" size="lg" disabled={pending} className="mt-1 w-full">
        {pending ? <Spinner /> : null}
        {pending ? "Creating the admin account…" : "Create admin account"}
      </Button>
    </form>
  );
}
