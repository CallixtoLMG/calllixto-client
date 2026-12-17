import { ENTITIES } from "@/common/constants";
import { getSupplierId } from "@/components/products/products.utils";
import { PATHS } from "@/fetchUrls";
import { fetchAllListPages, invalidateServerLists } from "./pagedLists";
import { invalidateRemoteSearch } from "./remoteSearch";

export const productCatalogKeys = {
  suppliers: ["supplierProducts"],
  supplier: (supplierId) => ["supplierProducts", supplierId],
};

export const supplierProductsOptions = (supplierId) => ({
  queryKey: productCatalogKeys.supplier(supplierId),
  queryFn: ({ signal }) => fetchAllListPages({
    entity: ENTITIES.PRODUCTS, url: PATHS.PRODUCTS, filters: { supplierId }, signal,
  }),
  staleTime: 5 * 60 * 1000,
  retry: false,
});

export const invalidateProductData = async (queryClient, { ids, supplierIds } = {}) => {
  const suppliers = supplierIds ?? (ids?.length ? [...new Set(ids.map(getSupplierId).filter(Boolean))] : null);
  const keys = suppliers ? suppliers.map(productCatalogKeys.supplier) : [productCatalogKeys.suppliers];
  await Promise.all(keys.map(async (queryKey) => {
    await queryClient.cancelQueries({ queryKey });
    await queryClient.invalidateQueries({ queryKey, refetchType: "none" });
  }));
  await Promise.all([
    invalidateServerLists(queryClient, ENTITIES.PRODUCTS),
    invalidateRemoteSearch(queryClient, ENTITIES.PRODUCTS),
  ]);
};
