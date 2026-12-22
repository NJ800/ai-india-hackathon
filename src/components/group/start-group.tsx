"use client";

import { Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "../api";

/** Starts a group order at this restaurant and opens it (the caller is the host). */
export function StartGroupButton({ restaurantId }: { restaurantId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <Button
        size="pill-sm"
        variant="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await api<{ share_token: string }>("/api/groups", {
            method: "POST",
            body: { restaurant_id: restaurantId },
          });
          setBusy(false);
          if (r.ok) router.push(`/group/${r.data.share_token}`);
          else setError(r.error.message);
        }}
      >
        <Users aria-hidden /> {busy ? "Starting…" : "Start a group order"}
      </Button>
      {error && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
