import { requestListPage } from "./pagedLists";

const REMOTE_SEARCH_LIMIT = 20;

export const remoteSearchKeys = {
  entity: (entity) => ["remoteSearch", entity],
  term: ({ entity, accountId, term, filters }) => [
    ...remoteSearchKeys.entity(entity), accountId, term, filters,
  ],
};

async function searchByIdOrName({ entity, url, term, filters, signal }) {
  const options = { entity, url, pageNumber: 1, pageSize: REMOTE_SEARCH_LIMIT, count: false, signal };
  const [byId, byName] = await Promise.all([
    requestListPage({ ...options, filters: { ...filters, id: term } }),
    requestListPage({ ...options, filters: { ...filters, name: term } }),
  ]);

  const exactId = byId.items.find(({ id }) => String(id).toUpperCase() === term.toUpperCase());
  const ordered = exactId ? [exactId, ...byName.items, ...byId.items] : [...byName.items, ...byId.items];
  const unique = new Map();
  for (const item of ordered) {
    if (!unique.has(item.id)) unique.set(item.id, item);
    if (unique.size === REMOTE_SEARCH_LIMIT) break;
  }
  return [...unique.values()];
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
