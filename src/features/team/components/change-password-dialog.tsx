"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/misc";
import { changeOwnPasswordAction } from "../actions";

export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[400px]">{open ? <Form onClose={() => onOpenChange(false)} /> : null}</DialogContent>
    </Dialog>
  );
}

function Form({ onClose }: { onClose: () => void }) {
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [pending, start] = useTransition();
  const mismatch = again.length > 0 && pw !== again;

  function submit() {
    start(async () => {
      const res = await changeOwnPasswordAction(pw);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Password changed");
      onClose();
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending && pw.length >= 8 && pw === again) submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>Change your password</DialogTitle>
        <DialogDescription>Use at least 8 characters. You stay signed in on this device.</DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-3.5">
        <Field label="New password" htmlFor="own-pw">
          <Input id="own-pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" autoFocus minLength={8} />
        </Field>
        <Field label="Type it again" htmlFor="own-pw2" error={mismatch ? "The two passwords are different." : undefined}>
          <Input
            id="own-pw2"
            type="password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            autoComplete="new-password"
            aria-invalid={mismatch || undefined}
          />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending || pw.length < 8 || pw !== again}>
          {pending ? <Spinner /> : null}
          Change password
        </Button>
      </DialogFooter>
    </form>
  );
}
