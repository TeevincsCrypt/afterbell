"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAccount, useDisconnect, useSignMessage } from "wagmi";
import { createSiweMessage } from "viem/siwe";
import { api, useApi } from "./api";
import type { WorkspaceMode } from "../types";

export interface SessionInfo {
  mode: WorkspaceMode;
  wallet: { address: `0x${string}`; chainId: number } | null;
  demo: boolean;
  integrations: {
    store: { kind: string; durable: boolean };
    llm: { provider: string; model: string } | null;
    baseStocksApi: boolean;
    pyth: string;
    news: boolean;
  };
}

interface SessionCtx {
  session: SessionInfo | undefined;
  loading: boolean;
  mode: WorkspaceMode;
  /** True when the current workspace has a verified principal (signed-in wallet, or a demo workspace). */
  ready: boolean;
  walletMismatch: boolean;
  signIn: () => Promise<void>;
  signingIn: boolean;
  signInError: string | null;
  signOut: () => Promise<void>;
  switchMode: (m: WorkspaceMode) => Promise<void>;
  switching: boolean;
}

const Ctx = createContext<SessionCtx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { data: session, isLoading, refetch } = useApi<SessionInfo>(["session"], "/api/session", { staleTime: 30_000 });
  const { address, chainId, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const { disconnect } = useDisconnect();
  const [signingIn, setSigningIn] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const prevConnected = useRef(isConnected);

  const mode = session?.mode ?? "live";
  const walletMismatch = Boolean(session?.wallet && isConnected && address && session.wallet.address !== address.toLowerCase());
  const ready = mode === "demo" ? Boolean(session?.demo) : Boolean(session?.wallet) && !walletMismatch;

  const refreshAll = useCallback(async () => {
    await refetch();
    await qc.invalidateQueries();
  }, [qc, refetch]);

  const signIn = useCallback(async () => {
    if (!address || !chainId) return;
    setSigningIn(true);
    setSignInError(null);
    try {
      const { nonce } = await api<{ nonce: string }>("/api/auth/nonce", { method: "POST" });
      const message = createSiweMessage({
        domain: window.location.host,
        address,
        statement: "Sign in to AfterBell. This signature proves wallet ownership. It does not move funds or grant spending permissions.",
        uri: window.location.origin,
        version: "1",
        chainId,
        nonce,
        issuedAt: new Date(),
        expirationTime: new Date(Date.now() + 10 * 60_000),
      });
      const signature = await signMessageAsync({ message });
      await api("/api/auth/verify", { body: { message, signature } });
      await refreshAll();
    } catch (e) {
      const msg = (e as Error).message ?? "Sign-in failed";
      setSignInError(/rejected|denied/i.test(msg) ? "Signature request was rejected in your wallet." : msg);
    } finally {
      setSigningIn(false);
    }
  }, [address, chainId, signMessageAsync, refreshAll]);

  const signOut = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST" });
    disconnect();
    await refreshAll();
  }, [disconnect, refreshAll]);

  const switchMode = useCallback(
    async (m: WorkspaceMode) => {
      setSwitching(true);
      try {
        await api("/api/mode", { body: { mode: m } });
        await refreshAll();
      } finally {
        setSwitching(false);
      }
    },
    [refreshAll],
  );

  // Wallet disconnected in the wallet UI -> drop the verified session so nothing acts for a stale wallet.
  useEffect(() => {
    if (prevConnected.current && !isConnected && session?.wallet) {
      api("/api/auth/logout", { method: "POST" }).then(refreshAll).catch(() => undefined);
    }
    prevConnected.current = isConnected;
  }, [isConnected, session?.wallet, refreshAll]);

  const value = useMemo(
    () => ({ session, loading: isLoading, mode, ready, walletMismatch, signIn, signingIn, signInError, signOut, switchMode, switching }),
    [session, isLoading, mode, ready, walletMismatch, signIn, signingIn, signInError, signOut, switchMode, switching],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSession outside SessionProvider");
  return c;
}
