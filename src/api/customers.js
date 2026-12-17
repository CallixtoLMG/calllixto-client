import { ENTITIES, INACTIVE, IN_MS, SET_STATE } from "@/common/constants";
import { CUSTOMER_STATES, GET_CUSTOMER_QUERY_KEY } from "@/components/customers/customers.constants";
import { PATHS } from "@/fetchUrls";
import { getSelectedAccountId } from "@/services/session";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getInstance } from "./axios";
import { useCreateItem, useDeleteItem, useEditItem, usePostUpdateItem } from "./common";
import { fetchAllListPages, invalidateServerLists, usePagedList } from "./pagedLists";
import { createIdOrNameSearch, invalidateRemoteSearch } from "./remoteSearch";

export const usePagedCustomers = (state) => usePagedList({ ...state, entity: ENTITIES.CUSTOMERS, url: PATHS.CUSTOMERS });

export const fetchCustomersForExport = ({ appliedFilters, sort, order }) => fetchAllListPages({
  entity: ENTITIES.CUSTOMERS, url: PATHS.CUSTOMERS, filters: appliedFilters, sort, order,
});

export const activeCustomerSearch = createIdOrNameSearch({
  entity: ENTITIES.CUSTOMERS, url: PATHS.CUSTOMERS, filters: { state: CUSTOMER_STATES.ACTIVE.id },
});

const invalidateCustomerLists = (queryClient) => Promise.all([
  invalidateServerLists(queryClient, ENTITIES.CUSTOMERS),
  invalidateRemoteSearch(queryClient, ENTITIES.CUSTOMERS),
]);

export function useGetCustomer(id) {
  const accountId = getSelectedAccountId();
  return useQuery({
    queryKey: [GET_CUSTOMER_QUERY_KEY, id, accountId],
    queryFn: async ({ signal }) => {
      const { data } = await getInstance().get(`${PATHS.CUSTOMERS}/${encodeURIComponent(id)}`, { signal });
      if (!data?.statusOk || data.customer?.id !== id) throw new Error("No se pudo cargar el cliente.");
      return data.customer;
    },
    retry: false,
    staleTime: IN_MS.ONE_HOUR,
    enabled: !!id && !!accountId,
  });
};

export const useCreateCustomer = () => {
  const createItem = useCreateItem();
  const queryClient = useQueryClient();

  const createCustomer = async (customer) => {
    const data = await createItem({
      entity: ENTITIES.CUSTOMERS,
      skipStorageUpdate: true,
      url: PATHS.CUSTOMERS,
      value: customer,
      responseEntity: ENTITIES.CUSTOMER,
      invalidateQueries: [],
    });
    if (data?.statusOk) await invalidateCustomerLists(queryClient);
    return data;
  };

  return createCustomer;
};

export const useDeleteCustomer = () => {
  const deleteItem = useDeleteItem();
  const queryClient = useQueryClient();

  const deleteCustomer = async (id) => {
    const data = await deleteItem({
      entity: ENTITIES.CUSTOMERS,
      skipStorageUpdate: true,
      id,
      url: `${PATHS.CUSTOMERS}/${id}`,
      invalidateQueries: [[GET_CUSTOMER_QUERY_KEY, id]]
    });
    if (data?.statusOk) await invalidateCustomerLists(queryClient);
    return data;
  };

  return deleteCustomer;
};

export const useEditCustomer = () => {
  const editItem = useEditItem();
  const queryClient = useQueryClient();

  const editCustomer = async (customer) => {
    const data = await editItem({
      entity: ENTITIES.CUSTOMERS,
      skipStorageUpdate: true,
      url: `${PATHS.CUSTOMERS}/${customer.id}`,
      value: customer,
      responseEntity: ENTITIES.CUSTOMER,
      invalidateQueries: [[GET_CUSTOMER_QUERY_KEY, customer.id]],
    });
    if (data?.statusOk) await invalidateCustomerLists(queryClient);
    return data;
  };

  return editCustomer;
};

export const useSetCustomerState = () => {
  const updateItem = usePostUpdateItem();
  const queryClient = useQueryClient();

  const setCustomerState = async ({ id, state, inactiveReason }) => {
    const data = await updateItem({
      entity: ENTITIES.CUSTOMERS,
      skipStorageUpdate: true,
      url: `${PATHS.CUSTOMERS}/${id}/${SET_STATE}`,
      value: {
        id,
        state,
        ...(state === INACTIVE && { inactiveReason }),
      },
      responseEntity: ENTITIES.CUSTOMER,
      invalidateQueries: [
        [GET_CUSTOMER_QUERY_KEY, id],
      ],
    });
    if (data?.statusOk) await invalidateCustomerLists(queryClient);
    return data;
  };

  return setCustomerState;
};
