"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import type { Auth, User as FirebaseUser } from "firebase/auth";
import { DEMO_TOKEN } from "@/lib/api-client";

export interface AuthUser {
  uid: string;
  email: string | null;
  name: string | null;
  photoURL: string | null;
  /** true bila user berasal dari "Masuk sebagai Demo" (data lokal). */
  isDemo: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  /** true bila semua NEXT_PUBLIC_FIREBASE_* terisi. */
  firebaseConfigured: boolean;
  isDemo: boolean;
  loginGoogle: () => Promise<void>;
  loginGitHub: () => Promise<void>;
  loginDemo: () => void;
  logout: () => Promise<void>;
  /** ID token Firebase, DEMO_TOKEN untuk user demo, null bila belum login. */
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const DEMO_USER_KEY = "fcdn_demo_user";

const FIREBASE_CONFIGURED = Boolean(
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN &&
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET &&
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID &&
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
);

const FIREBASE_CONFIG = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? "",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
};

function toAuthUser(fbUser: FirebaseUser): AuthUser {
  return {
    uid: fbUser.uid,
    email: fbUser.email,
    name: fbUser.displayName,
    photoURL: fbUser.photoURL,
    isDemo: false,
  };
}

function readStoredDemoUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(DEMO_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthUser;
    return parsed.uid === "demo-user" ? parsed : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const authRef = useRef<Auth | null>(null);
  const firebaseUserRef = useRef<FirebaseUser | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    const storedDemo = readStoredDemoUser();
    if (storedDemo) {
      setUser(storedDemo);
      setLoading(false);
      return;
    }
    if (!FIREBASE_CONFIGURED) {
      setLoading(false);
      return;
    }

    (async () => {
      try {
        const { initializeApp, getApps } = await import("firebase/app");
        const { getAuth, onAuthStateChanged } = await import("firebase/auth");
        const app =
          getApps().length > 0 ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
        const auth = getAuth(app);
        authRef.current = auth;
        unsubscribe = onAuthStateChanged(auth, (fbUser) => {
          if (cancelled) return;
          firebaseUserRef.current = fbUser;
          setUser(fbUser ? toAuthUser(fbUser) : null);
          setLoading(false);
        });
      } catch (err) {
        console.error("Firebase init gagal:", err);
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const loginGoogle = useCallback(async () => {
    if (!FIREBASE_CONFIGURED) {
      toast.error("MODE DEMO — Firebase belum dikonfigurasi", {
        description:
          "Isi NEXT_PUBLIC_FIREBASE_* di .env.local untuk login Google asli, atau masuk sebagai Demo.",
      });
      return;
    }
    if (!authRef.current) {
      toast.error("Firebase belum siap, coba sebentar lagi.");
      return;
    }
    try {
      const { GoogleAuthProvider, signInWithPopup } =
        await import("firebase/auth");
      await signInWithPopup(authRef.current, new GoogleAuthProvider());
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Login Google gagal.";
      if (message.includes("popup-closed-by-user")) {
        toast.info("Login dibatalkan.");
      } else {
        toast.error("Login Google gagal", { description: message });
      }
    }
  }, []);

  const loginGitHub = useCallback(async () => {
    if (!FIREBASE_CONFIGURED) {
      toast.error("MODE DEMO — Firebase belum dikonfigurasi", {
        description:
          "Isi NEXT_PUBLIC_FIREBASE_* di .env.local untuk login GitHub asli, atau masuk sebagai Demo.",
      });
      return;
    }
    if (!authRef.current) {
      toast.error("Firebase belum siap, coba sebentar lagi.");
      return;
    }
    try {
      const { GithubAuthProvider, signInWithPopup } =
        await import("firebase/auth");
      await signInWithPopup(authRef.current, new GithubAuthProvider());
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Login GitHub gagal.";
      if (message.includes("popup-closed-by-user")) {
        toast.info("Login dibatalkan.");
      } else {
        toast.error("Login GitHub gagal", { description: message });
      }
    }
  }, []);

  const loginDemo = useCallback(() => {
    const demo: AuthUser = {
      uid: "demo-user",
      email: "demo@fcdn.local",
      name: "Demo User",
      photoURL: null,
      isDemo: true,
    };
    try {
      localStorage.setItem(DEMO_USER_KEY, JSON.stringify(demo));
    } catch {
      /* abaikan */
    }
    setUser(demo);
    toast.success("Masuk sebagai Demo", {
      description:
        "Data demo tersimpan lokal di browser dan diberi label demo — bukan data asli.",
    });
  }, []);

  const logout = useCallback(async () => {
    try {
      localStorage.removeItem(DEMO_USER_KEY);
    } catch {
      /* abaikan */
    }
    if (authRef.current && firebaseUserRef.current) {
      try {
        const { signOut } = await import("firebase/auth");
        await signOut(authRef.current);
      } catch (err) {
        console.error("Sign out gagal:", err);
      }
    }
    firebaseUserRef.current = null;
    setUser(null);
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (user?.isDemo) return DEMO_TOKEN;
    if (firebaseUserRef.current) {
      try {
        return await firebaseUserRef.current.getIdToken();
      } catch {
        return null;
      }
    }
    return null;
  }, [user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      firebaseConfigured: FIREBASE_CONFIGURED,
      isDemo: user?.isDemo ?? false,
      loginGoogle,
      loginGitHub,
      loginDemo,
      logout,
      getIdToken,
    }),
    [user, loading, loginGoogle, loginGitHub, loginDemo, logout, getIdToken],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth harus dipakai di dalam <AuthProvider>.");
  }
  return ctx;
}
