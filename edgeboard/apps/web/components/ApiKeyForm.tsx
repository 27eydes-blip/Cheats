"use client";
import { useActionState } from "react";

export function ApiKeyForm({ action, hasKey }: { action: (prev: string | null) => Promise<string | null>; hasKey: boolean }) {
  const [key, run, pending] = useActionState(action, null);
  return (
    <form action={run} className="space-y-2">
      {key ? (
        <div className="text-sm">
          <p className="text-warn">Copy this now. We only store a hash and can&apos;t show it again.</p>
          <code className="num mt-1 block break-all rounded border border-line bg-bg p-2">{key}</code>
        </div>
      ) : (
        <p className="text-sm text-muted">{hasKey ? "A key exists. Generating a new one revokes the old one." : "No key yet."}</p>
      )}
      <button className="btn" disabled={pending} type="submit">{pending ? "…" : hasKey || key ? "Rotate key" : "Generate key"}</button>
    </form>
  );
}
