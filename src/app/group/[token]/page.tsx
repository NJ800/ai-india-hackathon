import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { GroupApp } from "@/components/group/group-app";
import { JoinForm } from "@/components/group/join-form";
import { SESSION_COOKIE } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { userFromSessionCookie } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { GUEST_COOKIE, groupInvite } from "@/server/services/groups";

export const metadata: Metadata = { title: "Group order · Twiggy" };

/** The share link. Host (signed in) and joined guests see the group; others get the join form. */
export default async function GroupPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const invite = await groupInvite(db, decodeURIComponent(token), serviceCtx());
  const jar = await cookies();

  let body: React.ReactNode;
  if (!invite) {
    body = (
      <div className="rounded-xl border bg-card p-6">
        <h1 className="text-fluid-h2 font-medium">This link doesn&apos;t work</h1>
        <p className="mt-2 text-muted-foreground">
          Check that you copied the whole link, or ask the host to share it again.
        </p>
      </div>
    );
  } else {
    const user = await userFromSessionCookie(db, jar.get(SESSION_COOKIE)?.value);
    const isOwner = !!user && user.id === invite.owner_id;
    const joined = isOwner || !!jar.get(GUEST_COOKIE(invite.group_id))?.value;
    body = joined ? (
      <GroupApp groupId={invite.group_id} />
    ) : (
      <JoinForm
        token={decodeURIComponent(token)}
        restaurantName={invite.restaurant_name}
        closed={invite.expired || invite.status !== "open"}
        reason={
          invite.status === "placed"
            ? "This group has already been ordered."
            : invite.expired
              ? "This link has expired (links last 2 hours)."
              : invite.status === "locked"
                ? "The host has closed this group to new people."
                : null
        }
      />
    );
  }

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="container-fluid flex h-14 items-center">
          <Link href="/" className="font-heading text-xl font-medium">
            Twiggy
          </Link>
          <span className="ml-3 text-sm text-muted-foreground">Group order</span>
        </div>
      </header>
      <main className="container-fluid max-w-5xl py-6 md:py-8">{body}</main>
    </div>
  );
}
