"use client";

import { useEffect } from "react";

/** Registers the offline-page service worker in production builds only (dev keeps HMR simple). */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // No service worker: the app still works online.
    });
  }, []);
  return null;
}
