import { requestListPage } from "./pagedLists";

const REMOTE_SEARCH_LIMIT = 20;

export const remoteSearchKeys = {
  entity: (entity) => ["remoteSearch", entity],
  term: ({ entity, accountId, term, filters }) => [
    ...remoteSearchKeys.entity(entity), accountId, term, filters,
  ],
};

async function searchByIdOrName({ entity, url, term, filters, signal }) {
  const { items } = await requestListPage({
    entity, url, filters: { ...filters, search: term }, pageNumber: 1,
    pageSize: REMOTE_SEARCH_LIMIT, count: false, signal,
  });

  const unique = new Map();
  for (const item of items) {
    if (!unique.has(item.id)) unique.set(item.id, item);
  }

  const results = [...unique.values()];
  const exactIndex = results.findIndex(({ id }) => String(id).toUpperCase() === term.toUpperCase());
  if (exactIndex > 0) results.unshift(...results.splice(exactIndex, 1));
  return results.slice(0, REMOTE_SEARCH_LIMIT);
}

export const createIdOrNameSearch = ({ entity, url, filters }) => ({
  entity,
  filters,
  search: ({ term, signal }) => searchByIdOrName({ entity, url, filters, term, signal }),
});

export async function invalidateRemoteSearch(queryClient, entity) {
  const queryKey = remoteSearchKeys.entity(entity);
  await queryClient.cancelQueries({ queryKey });
  await queryClient.invalidateQueries({ queryKey });
}
