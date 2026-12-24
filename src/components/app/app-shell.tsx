"use client";

import { Menu, ShoppingBag, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { allergenLabel, DIET_LABEL, rupees } from "./format";
import { ProfilePanel } from "./profile-panel";
import { LiveOrderBar } from "./live-order-bar";
import { useSession } from "./session";
import { ThemeToggle } from "./theme";
import { plural } from "@/lib/plural";
import { TwiggyLogo } from "./twiggy-logo";

const NAV = [
  {
    href: "/",
    label: "Restaurants",
    match: (p: string) => p === "/" || p.startsWith("/restaurants"),
  },
  { href: "/genie", label: "Genie", match: (p: string) => p.startsWith("/genie") },
  { href: "/orders", label: "Orders", match: (p: string) => p.startsWith("/orders") },
];

function CartLink() {
  const { cart } = useSession();
  const n = cart?.item_count ?? 0;
  const active = usePathname() === "/cart";
  return (
    <Button asChild variant={active ? "secondary" : "ghost"} className="gap-2">
      <Link href="/cart" aria-label={`Cart, ${plural(n, "item")}`}>
        <ShoppingBag aria-hidden />
        <span className="hidden sm:inline">Cart</span>
        <span
          data-testid="cart-count"
          className={cn(
            "num inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold",
            n > 0 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          {n}
        </span>
      </Link>
    </Button>
  );
}

/** Profile limits, always visible: these are the rules the server enforces. */
function ProfileLine({ onEdit }: { onEdit: () => void }) {
  const { profile } = useSession();
  const allergens = profile.allergens.length
    ? profile.allergens.map(allergenLabel).join(", ")
    : "none";
  return (
    <div className="border-b bg-muted/60">
      <div
        data-testid="profile"
        className="container-fluid flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5 text-xs text-muted-foreground"
      >
        <span>
          Delivering in <span className="text-foreground">{profile.city}</span>
        </span>
        <span>
          Diet <span className="text-foreground">{DIET_LABEL[profile.diet] ?? profile.diet}</span>
        </span>
        <span>
          Avoiding <span className="text-foreground">{allergens}</span>
        </span>
        <span>
          Budget <span className="num text-foreground">{rupees(profile.budget)}</span> per order
        </span>
        <button
          type="button"
          onClick={onEdit}
          className="underline underline-offset-2 hover:text-foreground"
        >
          Edit
        </button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [profileOpen, setProfileOpen] = useState(false);
  // Genie's "Always applied" line opens the same profile sheet.
  useEffect(() => {
    const open = () => setProfileOpen(true);
    window.addEventListener("twiggy:edit-profile", open);
    return () => window.removeEventListener("twiggy:edit-profile", open);
  }, []);
  const [navOpen, setNavOpen] = useState(false);
  const { profile } = useSession();

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur-sm">
        <div className="container-fluid flex h-16 items-center gap-2">
          <Sheet open={navOpen} onOpenChange={setNavOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open menu">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64">
              <SheetHeader>
                <SheetTitle className="font-heading text-xl">Twiggy</SheetTitle>
              </SheetHeader>
              <nav aria-label="Main" className="flex flex-col px-2">
                {NAV.map((n) => (
                  <Link
                    key={n.href}
                    href={n.href}
                    onClick={() => setNavOpen(false)}
                    aria-current={n.match(pathname) ? "page" : undefined}
                    className={cn(
                      "rounded-md px-3 py-2.5 text-sm",
                      n.match(pathname) ? "bg-muted font-medium" : "text-muted-foreground",
                    )}
                  >
                    {n.label}
                  </Link>
                ))}
              </nav>
            </SheetContent>
          </Sheet>

          <Link href="/" className="mr-4 flex min-h-11 items-center">
            <TwiggyLogo className="h-6 sm:h-7" />
            <span className="sr-only">Twiggy</span>
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                aria-current={n.match(pathname) ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm transition-colors",
                  n.match(pathname)
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {n.label}
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-1">
            <CartLink />
            <ThemeToggle />
            <Sheet open={profileOpen} onOpenChange={setProfileOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Profile and settings">
                  <UserRound />
                </Button>
              </SheetTrigger>
              <SheetContent className="w-full overflow-y-auto sm:max-w-md">
                <SheetHeader>
                  <SheetTitle className="font-heading text-xl">Your profile</SheetTitle>
                  <p className="text-sm text-muted-foreground">{profile.email}</p>
                </SheetHeader>
                <div className="px-4 pb-6">
                  <ProfilePanel onSaved={() => setProfileOpen(false)} />
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>
      <ProfileLine onEdit={() => setProfileOpen(true)} />
      <LiveOrderBar />
      <main id="main" className="container-fluid flex-1 py-6 md:py-8">
        {children}
      </main>
      <footer className="border-t">
        <div className="container-fluid flex flex-wrap items-center justify-between gap-2 py-5 text-xs text-muted-foreground">
          <span>
            Twiggy · a hackathon demo. Prices include ₹20 delivery and 5% GST at checkout.
          </span>
          <span className="flex gap-4">
            <Link href="/evals" className="underline underline-offset-2 hover:text-foreground">
              How Genie scores
            </Link>
            <span>
              Photos are illustrative ·{" "}
              <Link href="/credits" className="underline underline-offset-2 hover:text-foreground">
                Photo credits
              </Link>
            </span>
          </span>
        </div>
      </footer>
    </div>
  );
}
