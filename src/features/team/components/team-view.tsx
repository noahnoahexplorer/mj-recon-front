"use client";

import { Check, Copy, KeyRound, RefreshCw, UserPlus } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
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
import { Tooltip } from "@/components/ui/menu";
import { Avatar, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ROLE_DESCRIPTION, ROLE_LABEL, ROLES, type Role } from "@/features/auth/permissions";
import { useApp } from "@/features/reference/context";
import { formatStamp } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { createStaffAction, resetPasswordAction, updateStaffAction } from "../actions";

export type StaffMember = {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  createdAt: string;
};

const roleOptions = ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }));

/** A readable temporary password: no look-alike characters, easy to say out loud. */
function generatePassword() {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8).join("")}`;
}

export function TeamView({ staff }: { staff: StaffMember[] }) {
  const { user } = useApp();
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState<StaffMember | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, start] = useTransition();

  function update(member: StaffMember, patch: Partial<Pick<StaffMember, "role" | "active">>) {
    setPendingId(member.id);
    start(async () => {
      const res = await updateStaffAction({
        id: member.id,
        name: member.name,
        role: patch.role ?? member.role,
        active: patch.active ?? member.active,
      });
      setPendingId(null);
      if (!res.ok) toast.error(res.error);
      else toast.success(`${member.name} updated`);
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-4 pt-4 sm:px-6 sm:pt-5">
        <div className="min-w-0">
          <h1 className="title text-[30px] text-ink">Team</h1>
          <p className="mt-1.5 text-[13.5px] text-ink-3">
            Who can sign in, and what they may do. Nobody can register themselves.
          </p>
        </div>
        <Button variant="primary" className="ml-auto" onClick={() => setAdding(true)}>
          <UserPlus />
          Add person
        </Button>
      </header>

      <div className="border-t border-line">
        <table className="w-full min-w-[720px] border-separate border-spacing-0 text-[12.5px]">
          <thead>
            <tr className="text-left text-[11px] text-ink-3">
              {["Person", "Role", "Can sign in", "Added", ""].map((h, i) => (
                <th key={i} scope="col" className="border-b border-line px-3 py-1.5 font-medium first:pl-4 sm:first:pl-6">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {staff.map((m) => {
              const self = m.id === user.id;
              return (
                <tr key={m.id} className={cn("[&>td]:border-b [&>td]:border-line/70 [&>td]:px-3 [&>td]:py-2.5", !m.active && "[&>td]:opacity-60")}>
                  <td className="first:pl-4 sm:first:pl-6">
                    <span className="flex items-center gap-2.5">
                      <Avatar name={m.name} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 font-medium text-ink">
                          {m.name}
                          {self ? <Badge tone="accent">You</Badge> : null}
                        </span>
                        <span className="block truncate text-[12px] text-ink-3">{m.email}</span>
                      </span>
                    </span>
                  </td>
                  <td className="w-[200px]">
                    <Tooltip label={ROLE_DESCRIPTION[m.role]} side="left">
                      <span className="block">
                        <Select
                          value={m.role}
                          onChange={(role) => update(m, { role: role as Role })}
                          options={roleOptions}
                          size="sm"
                          disabled={self || pendingId === m.id}
                        />
                      </span>
                    </Tooltip>
                  </td>
                  <td>
                    <Switch
                      checked={m.active}
                      onChange={(active) => update(m, { active })}
                      disabled={self || pendingId === m.id}
                      label={`${m.name} can sign in`}
                    />
                  </td>
                  <td className="tnum whitespace-nowrap text-ink-3">{formatStamp(m.createdAt)}</td>
                  <td className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => setResetting(m)}>
                      <KeyRound />
                      Reset password
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="grid gap-3 px-4 py-5 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        {ROLES.map((r) => (
          <div key={r} className="rounded-lg bg-subtle px-3 py-2.5">
            <p className="text-[12.5px] font-semibold text-ink">{ROLE_LABEL[r]}</p>
            <p className="mt-0.5 text-[12px] leading-snug text-ink-3">{ROLE_DESCRIPTION[r]}</p>
          </div>
        ))}
      </section>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>{adding ? <AddForm onClose={() => setAdding(false)} /> : null}</DialogContent>
      </Dialog>
      <Dialog open={!!resetting} onOpenChange={(open) => (open ? null : setResetting(null))}>
        <DialogContent>{resetting ? <ResetForm member={resetting} onClose={() => setResetting(null)} /> : null}</DialogContent>
      </Dialog>
    </div>
  );
}

function PasswordField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Field label="Temporary password" htmlFor="staff-password" hint="Pass it on in person. They can change it after signing in.">
      <div className="flex gap-2">
        <Input
          id="staff-password"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="font-mono text-[12.5px]"
          autoComplete="off"
          spellCheck={false}
        />
        <Tooltip label="Generate another">
          <Button variant="secondary" size="icon" onClick={() => onChange(generatePassword())} aria-label="Generate another password">
            <RefreshCw />
          </Button>
        </Tooltip>
        <Tooltip label={copied ? "Copied" : "Copy"}>
          <Button
            variant="secondary"
            size="icon"
            aria-label="Copy the password"
            onClick={async () => {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check /> : <Copy />}
          </Button>
        </Tooltip>
      </div>
    </Field>
  );
}

function AddForm({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("mj");
  const [pw, setPw] = useState(generatePassword);
  const [pending, start] = useTransition();

  function submit() {
    start(async () => {
      const res = await createStaffAction({ name, email, role, password: pw });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`${name} can now sign in`, { description: "Give them their email and the temporary password." });
      onClose();
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Add a person</DialogTitle>
        <DialogDescription>They sign in with this email and the temporary password below.</DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-3.5">
        <Field label="Name" htmlFor="staff-name">
          <Input id="staff-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus autoComplete="off" />
        </Field>
        <Field label="Email" htmlFor="staff-email">
          <Input id="staff-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Role" htmlFor="staff-role" hint={ROLE_DESCRIPTION[role]}>
          <Select id="staff-role" value={role} onChange={(v) => setRole(v as Role)} options={roleOptions} />
        </Field>
        <PasswordField value={pw} onChange={setPw} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button variant="primary" onClick={submit} disabled={pending || !name.trim() || !email.trim() || pw.length < 8}>
          {pending ? <Spinner /> : null}
          Add person
        </Button>
      </DialogFooter>
    </>
  );
}

function ResetForm({ member, onClose }: { member: StaffMember; onClose: () => void }) {
  const [pw, setPw] = useState(generatePassword);
  const [pending, start] = useTransition();

  function submit() {
    start(async () => {
      const res = await resetPasswordAction(member.id, pw);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Password reset for ${member.name}`);
      onClose();
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Reset password</DialogTitle>
        <DialogDescription>
          {member.name} ({member.email}) will sign in with the new password from now on.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <PasswordField value={pw} onChange={setPw} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button variant="primary" onClick={submit} disabled={pending || pw.length < 8}>
          {pending ? <Spinner /> : null}
          Set new password
        </Button>
      </DialogFooter>
    </>
  );
}
