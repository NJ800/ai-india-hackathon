"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type CartView, type Profile } from "../api";

interface Session {
  profile: Profile;
  cart: CartView | null;
  cartError: boolean;
  /** Re-fetch the cart from the server (after Genie's tools change it). */
  refreshCart: () => void;
  /** Use the cart a mutation returned, without another round trip. */
  setCart: (c: CartView) => void;
}

const Ctx = createContext<Session | null>(null);

/** Profile (from the server layout) and the live cart, shared by the nav and every page. */
export function SessionProvider({ profile, children }: { profile: Profile; children: ReactNode }) {
  const [cart, setCartState] = useState<CartView | null>(null);
  const [cartError, setCartError] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    void api<CartView>("/api/cart").then((r) => {
      if (!live) return;
      if (r.ok) {
        setCartState(r.data);
        setCartError(false);
      } else setCartError(true);
    });
    return () => {
      live = false;
    };
  }, [version]);

  const refreshCart = useCallback(() => setVersion((v) => v + 1), []);
  const setCart = useCallback((c: CartView) => {
    setCartState(c);
    setCartError(false);
  }, []);

  return (
    <Ctx.Provider value={{ profile, cart, cartError, refreshCart, setCart }}>
      {children}
    </Ctx.Provider>
  );
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}
