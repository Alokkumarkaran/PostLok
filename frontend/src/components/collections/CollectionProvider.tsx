"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useAuth } from "@frontend/components/auth/AuthProvider";
import { useToast } from "@frontend/components/layout/ToastProvider";
import {
  apiFetch,
  getActiveCollectionId,
  setActiveCollectionId,
  subscribeCollectionNotFound,
} from "@frontend/lib/apiClient";
import {
  clearCachedTransportKey,
  encryptCredentialsForTransport,
} from "@frontend/lib/credentialEnvelope";
import type {
  ContentLanguage,
  PublishTargetPlatform,
  SocialPlatform,
} from "@shared/constants";
import type {
  AccountCollectionDTO,
  CollectionVerifyResultDTO,
} from "@shared/types";

export interface CollectionUpsertPayload {
  name: string;
  handle?: string;
  description?: string;
  color?: string;
  defaultLanguage?: ContentLanguage;
  defaultPlatform?: SocialPlatform;
  publishPlatforms?: PublishTargetPlatform[];
  useEnvFallback?: boolean;
  facebook?: {
    pageId?: string;
    pageAccessToken?: string;
    clearToken?: boolean;
  };
  instagram?: {
    accountId?: string;
    accessToken?: string;
    clearToken?: boolean;
  };
  youtube?: {
    clientId?: string;
    clientSecret?: string;
    refreshToken?: string;
    clearClientSecret?: boolean;
    clearRefreshToken?: boolean;
    privacyStatus?: "public" | "unlisted" | "private";
    categoryId?: string;
  };
}

interface CollectionContextValue {
  collections: AccountCollectionDTO[];
  activeCollection: AccountCollectionDTO | null;
  loading: boolean;
  dbConfigured: boolean;
  palette: string[];
  modalOpen: boolean;
  editingCollection: AccountCollectionDTO | null;
  switchCollection: (id: string, opts?: { silent?: boolean }) => void;
  refreshCollections: () => Promise<AccountCollectionDTO[]>;
  createCollection: (payload: CollectionUpsertPayload) => Promise<AccountCollectionDTO>;
  updateCollection: (
    id: string,
    payload: CollectionUpsertPayload
  ) => Promise<AccountCollectionDTO>;
  deleteCollection: (id: string) => Promise<void>;
  verifyCollection: (id: string) => Promise<CollectionVerifyResultDTO>;
  openCreateModal: () => void;
  openEditModal: (col: AccountCollectionDTO) => void;
  closeModal: () => void;
}

const DEFAULT_PALETTE = [
  "#6366f1",
  "#ec4899",
  "#10b981",
  "#f59e0b",
  "#0ea5e9",
  "#8b5cf6",
  "#ef4444",
  "#14b8a6",
];

const CollectionContext = createContext<CollectionContextValue | null>(null);

export function CollectionProvider({ children }: { children: React.ReactNode }) {
  const { status: authStatus } = useAuth();
  const { toast } = useToast();

  const [collections, setCollections] = useState<AccountCollectionDTO[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [dbConfigured, setDbConfigured] = useState<boolean>(true);
  const [palette, setPalette] = useState<string[]>(DEFAULT_PALETTE);
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingCollection, setEditingCollection] =
    useState<AccountCollectionDTO | null>(null);

  const selectValidCollection = useCallback((list: AccountCollectionDTO[]) => {
    if (list.length === 0) {
      setActiveId("");
      setActiveCollectionId(null);
      return;
    }
    const stored = getActiveCollectionId();
    const matched = list.find((c) => c._id === stored);
    const chosen =
      matched || list.find((c) => c.isDefault) || list[0];
    setActiveCollectionId(chosen._id);
    setActiveId(chosen._id);
  }, []);

  const refreshCollections = useCallback(async (): Promise<AccountCollectionDTO[]> => {
    if (authStatus !== "authenticated") {
      setCollections([]);
      setLoading(false);
      return [];
    }
    try {
      const res = await apiFetch("/api/collections", { cache: "no-store" });
      if (!res.ok) {
        return [];
      }
      const data = (await res.json()) as {
        collections?: AccountCollectionDTO[];
        palette?: string[];
        dbConfigured?: boolean;
      };
      const list = Array.isArray(data.collections) ? data.collections : [];
      setCollections(list);
      if (Array.isArray(data.palette) && data.palette.length > 0) {
        setPalette(data.palette);
      }
      if (typeof data.dbConfigured === "boolean") {
        setDbConfigured(data.dbConfigured);
      }
      selectValidCollection(list);
      return list;
    } catch {
      return [];
    } finally {
      setLoading(false);
    }
  }, [authStatus, selectValidCollection]);

  useEffect(() => {
    if (authStatus === "authenticated") {
      setLoading(true);
      void refreshCollections();
    } else if (authStatus === "unauthenticated") {
      setCollections([]);
      setActiveId("");
      setLoading(false);
    }
  }, [authStatus, refreshCollections]);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    const timer = setInterval(() => {
      void refreshCollections();
    }, 60_000);
    return () => clearInterval(timer);
  }, [authStatus, refreshCollections]);

  useEffect(() => {
    return subscribeCollectionNotFound(() => {
      void refreshCollections();
    });
  }, [refreshCollections]);

  const switchCollection = useCallback(
    (id: string, opts?: { silent?: boolean }) => {
      const target = collections.find((c) => c._id === id);
      if (!target || target._id === activeId) return;
      setActiveCollectionId(target._id);
      setActiveId(target._id);
      if (!opts?.silent) {
        toast({
          title: `Switched to ${target.name}`,
          description: "Dashboard, posts, watchlist & automation are now scoped to this collection.",
          kind: "info",
        });
      }
    },
    [collections, activeId, toast]
  );

  const sendEncryptedCollectionMutation = useCallback(
    async (
      url: string,
      method: "POST" | "PATCH",
      payload: CollectionUpsertPayload
    ): Promise<AccountCollectionDTO> => {
      const { facebook, instagram, youtube, ...profileFields } = payload;
      const credBundle = { facebook, instagram, youtube };

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const envelope = await encryptCredentialsForTransport(
          credBundle,
          attempt > 0
        );
        const res = await apiFetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...profileFields,
            encryptedCredentialsEnvelope: envelope,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          collection?: AccountCollectionDTO;
          error?: string;
          code?: string;
        };
        if (res.status === 409 && data.code === "TRANSPORT_KEY_EXPIRED" && attempt === 0) {
          clearCachedTransportKey();
          continue;
        }
        if (!res.ok || !data.collection) {
          throw new Error(
            data.error ||
              (method === "POST"
                ? "Could not create account collection."
                : "Could not update account collection.")
          );
        }
        return data.collection;
      }

      throw new Error("Could not encrypt credentials after transport key refresh.");
    },
    []
  );

  const createCollection = useCallback(
    async (payload: CollectionUpsertPayload): Promise<AccountCollectionDTO> => {
      const created = await sendEncryptedCollectionMutation(
        "/api/collections",
        "POST",
        payload
      );
      setCollections((prev) => [...prev, created]);
      setActiveCollectionId(created._id);
      setActiveId(created._id);
      return created;
    },
    [sendEncryptedCollectionMutation]
  );

  const updateCollection = useCallback(
    async (
      id: string,
      payload: CollectionUpsertPayload
    ): Promise<AccountCollectionDTO> => {
      const updated = await sendEncryptedCollectionMutation(
        `/api/collections/${id}`,
        "PATCH",
        payload
      );
      setCollections((prev) => prev.map((c) => (c._id === id ? updated : c)));
      return updated;
    },
    [sendEncryptedCollectionMutation]
  );

  const deleteCollection = useCallback(
    async (id: string): Promise<void> => {
      const res = await apiFetch(`/api/collections/${id}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as {
        collections?: AccountCollectionDTO[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Could not delete account collection.");
      }
      const remaining = Array.isArray(data.collections)
        ? data.collections
        : collections.filter((c) => c._id !== id);
      setCollections(remaining);
      if (activeId === id || !remaining.some((c) => c._id === activeId)) {
        const next = remaining.find((c) => c.isDefault) || remaining[0];
        if (next) {
          setActiveCollectionId(next._id);
          setActiveId(next._id);
        }
      }
    },
    [activeId, collections]
  );

  const verifyCollection = useCallback(
    async (id: string): Promise<CollectionVerifyResultDTO> => {
      const res = await apiFetch(`/api/collections/${id}/verify`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        verification?: CollectionVerifyResultDTO;
        error?: string;
      };
      if (!res.ok || !data.verification) {
        throw new Error(data.error || "Verification failed.");
      }
      return data.verification;
    },
    []
  );

  const openCreateModal = useCallback(() => {
    setEditingCollection(null);
    setModalOpen(true);
  }, []);

  const openEditModal = useCallback((col: AccountCollectionDTO) => {
    setEditingCollection(col);
    setModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setEditingCollection(null);
  }, []);

  const activeCollection = useMemo(() => {
    if (collections.length === 0) return null;
    return (
      collections.find((c) => c._id === activeId) ||
      collections.find((c) => c.isDefault) ||
      collections[0]
    );
  }, [collections, activeId]);

  const value = useMemo<CollectionContextValue>(
    () => ({
      collections,
      activeCollection,
      loading,
      dbConfigured,
      palette,
      modalOpen,
      editingCollection,
      switchCollection,
      refreshCollections,
      createCollection,
      updateCollection,
      deleteCollection,
      verifyCollection,
      openCreateModal,
      openEditModal,
      closeModal,
    }),
    [
      collections,
      activeCollection,
      loading,
      dbConfigured,
      palette,
      modalOpen,
      editingCollection,
      switchCollection,
      refreshCollections,
      createCollection,
      updateCollection,
      deleteCollection,
      verifyCollection,
      openCreateModal,
      openEditModal,
      closeModal,
    ]
  );

  return (
    <CollectionContext.Provider value={value}>
      {children}
    </CollectionContext.Provider>
  );
}

export function useCollections() {
  const ctx = useContext(CollectionContext);
  if (!ctx) {
    throw new Error("useCollections must be used inside CollectionProvider");
  }
  return ctx;
}
