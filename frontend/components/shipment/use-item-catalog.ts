"use client";

import { useEffect, useState } from "react";
import type { ItemCatalogEntryDto } from "@nationwide/shared-types";
import { apiClient } from "@/lib/api-client";

// Fetched once per page load and shared by every editor on it; it changes rarely.
let catalogRequest: Promise<ItemCatalogEntryDto[]> | null = null;

/**
 * The admin's list of recurring items (the Items List page), offered wherever an item is typed.
 * Empty if it fails to load: suggestions are a help, never a requirement.
 */
export function useItemCatalog(): ItemCatalogEntryDto[] {
  const [catalog, setCatalog] = useState<ItemCatalogEntryDto[]>([]);
  useEffect(() => {
    let cancelled = false;
    catalogRequest ??= apiClient.get<ItemCatalogEntryDto[]>("/item-catalog").catch(() => {
      catalogRequest = null; // try again on the next editor that mounts
      return [];
    });
    catalogRequest.then((list) => {
      if (!cancelled) setCatalog(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return catalog;
}

/** The catalogue entry a typed description names, ignoring case and outer spaces. */
export function findCatalogItem(
  catalog: ItemCatalogEntryDto[],
  description: string,
): ItemCatalogEntryDto | undefined {
  const typed = description.trim().toLowerCase();
  return typed ? catalog.find((c) => c.name.toLowerCase() === typed) : undefined;
}
