import { requestProduct } from "@/api/products";
import { getSelectedAccountId } from "@/services/session";
import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import { getStockControlDisabledProductIds } from "./utils";

const MAX_CONCURRENT_LOOKUPS = 4;
const pendingLookups = [];
let activeLookups = 0;

const runNextLookup = () => {
  if (activeLookups >= MAX_CONCURRENT_LOOKUPS || !pendingLookups.length) return;
  const lookup = pendingLookups.shift();
  activeLookups += 1;
  void lookup().finally(() => {
    activeLookups -= 1;
    runNextLookup();
  });
};

const queueProductLookup = (accountId, id, signal) => new Promise((resolve, reject) => {
  pendingLookups.push(async () => {
    try {
      signal.throwIfAborted();
      if (getSelectedAccountId() !== accountId) throw new Error("La cuenta cambió.");
      const data = await requestProduct(id, signal);
      if (data?.statusOk === false || data?.error || data?.product?.id !== id) {
        throw new Error("No se pudo cargar el producto.");
      }
      resolve({ id, stockControl: data.product.stockControl });
    } catch (error) {
      reject(error);
    }
  });
  runNextLookup();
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
