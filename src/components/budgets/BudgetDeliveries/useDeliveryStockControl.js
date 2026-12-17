import { canBatchProductId, fetchProductsByIds, PRODUCT_IDS_BATCH_SIZE } from "@/api/products";
import { getSelectedAccountId } from "@/services/session";
import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import { getStockControlDisabledProductIds } from "./utils";

const pendingLookups = [];
let flushScheduled = false;

const fetchDeliveryStockControl = async (lookups) => {
  const accountId = getSelectedAccountId();
  const active = lookups.filter((lookup) => {
    if (lookup.signal.aborted) {
      lookup.reject(lookup.signal.reason);
      return false;
    }
    if (lookup.accountId !== accountId) {
      lookup.reject(new Error("La cuenta cambió."));
      return false;
    }
    if (!canBatchProductId(lookup.id)) {
      lookup.reject(new Error("El ID del producto no se puede consultar en lote."));
      return false;
    }
    return true;
  });
  if (!active.length) return;

  const controller = new AbortController();
  const abortIfUnused = () => {
    if (active.every(({ signal }) => signal.aborted)) controller.abort();
  };
  active.forEach(({ signal }) => signal.addEventListener("abort", abortIfUnused));
  try {
    const products = await fetchProductsByIds(active.map(({ id }) => id), { signal: controller.signal });
    if (getSelectedAccountId() !== accountId) throw new Error("La cuenta cambió.");
    const stockById = new Map(products.map(({ id, stockControl }) => [id, { id, stockControl }]));
    for (const lookup of active) {
      if (lookup.signal.aborted) lookup.reject(lookup.signal.reason);
      else lookup.resolve(stockById.get(lookup.id) ?? null);
    }
  } catch (error) {
    active.forEach(({ reject }) => reject(error));
  } finally {
    active.forEach(({ signal }) => signal.removeEventListener("abort", abortIfUnused));
  }
};

const scheduleLookups = () => {
  if (flushScheduled) return;
  flushScheduled = true;
  queueMicrotask(async () => {
    try {
      while (pendingLookups.length) {
        await fetchDeliveryStockControl(pendingLookups.splice(0, PRODUCT_IDS_BATCH_SIZE));
      }
    } finally {
      flushScheduled = false;
    }
  });
};

const queueProductLookup = (accountId, id, signal) => new Promise((resolve, reject) => {
  pendingLookups.push({ accountId, id, signal, resolve, reject });
  scheduleLookups();
});

const combineStockControl = (results) => getStockControlDisabledProductIds(
  results.filter(({ isSuccess }) => isSuccess).map(({ data }) => data),
);

export const useDeliveryStockControl = (products) => {
  const accountId = getSelectedAccountId();
  const ids = accountId ? [...new Set(products.map(({ id }) => id).filter(Boolean))] : [];
  const disabledIds = useQueries({
    queries: ids.map((id) => ({
      queryKey: ["deliveryStockControl", accountId, id],
      queryFn: ({ signal }) => queueProductLookup(accountId, id, signal),
      staleTime: 60_000,
      refetchOnMount: true,
      retry: false,
    })),
    combine: combineStockControl,
  });

  return useMemo(() => new Set(disabledIds), [disabledIds]);
};
