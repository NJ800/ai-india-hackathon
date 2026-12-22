"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { api } from "../api";
import { ProfileFields, type ProfileDraft } from "../profile-fields";
import { useSession } from "./session";

/** Profile editor (PUT /api/me) and sign-out, inside the profile sheet. */
export function ProfilePanel({ onSaved }: { onSaved: () => void }) {
  const router = useRouter();
  const { profile, refreshCart } = useSession();
  const [draft, setDraft] = useState<ProfileDraft>(profile);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    const r = await api("/api/me", { method: "PUT", body: draft });
    setBusy(false);
    if (!r.ok) {
      setError(r.error.message);
      return;
    }
    toast.success("Profile saved");
    onSaved();
    refreshCart(); // the cart's warnings depend on the profile
    router.refresh();
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST", body: {} });
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <ProfileFields value={draft} onChange={setDraft} idPrefix="profile" />
      <p className="text-xs text-muted-foreground">
        These limits are enforced on the server for this site, Genie and every MCP client. Dishes
        that break them can&apos;t be added or ordered.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button onClick={save} disabled={busy} className="w-full">
        {busy ? "Saving…" : "Save profile"}
      </Button>
      <Separator />
      <Button variant="outline" onClick={logout} className="w-full gap-2">
        <LogOut aria-hidden /> Sign out
      </Button>
    </div>
  );
}
