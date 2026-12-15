import { Orb } from "@/components/ui/misc";
import { APP_NAME, APP_TAGLINE } from "@/lib/env";

/** Sign-in and first-time setup: the orb, the name, one glass card on the canvas. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 py-10">
      <main className="animate-rise-in relative w-full max-w-[400px]">
        <div className="mb-7 flex flex-col items-center text-center">
          <Orb size={56} />
          <p className="title mt-5 text-[40px] text-ink">{APP_NAME}</p>
          <p className="mt-1.5 text-[14px] text-ink-3">{APP_TAGLINE}, run by MJ AI.</p>
        </div>
        <div className="glass rounded-[26px] p-6 sm:p-7">{children}</div>
        <p className="mt-5 text-center text-[12px] leading-relaxed text-ink-3">
          Staff only. Patient details are masked and every change is logged.
        </p>
      </main>
    </div>
  );
}
