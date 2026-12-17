const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { QueryClient, QueryClientProvider, QueryObserver } = require("@tanstack/react-query");

const root = path.join(__dirname, "../..");
const Box = ({ children }) => React.createElement("div", null, children);
const constants = {
  ENTITIES: { BUDGETS: "budgets", CUSTOMERS: "customers" }, ALL: "all",
  IN_MS: {}, CONTENT_SIZES: {}, COLORS: {}, DATE_FORMATS: { ISO: "YYYY-MM-DDTHH:mm:ss" }, ERROR_MESSAGES: { REQUIRED_FIELD_SHORT: "Campo requerido" }, FIELD_LABELS: {}, ICONS: {}, POPUP_POSITIONS: {},
  SELECT_ALL_OPTION: { value: "all" }, SORTING: { ASC: "ascending", DESC: "descending" },
  toApiSorting: (direction) => direction === "descending" ? "DESC" : "ASC",
  toUiSorting: (order) => order === "DESC" ? "descending" : "ascending",
  DEFAULT_PAGE_SIZE: 20, PAGE_SIZE_OPTIONS: [{ value: 20 }, { value: 100 }], SHORTKEYS: {},
  PAGES: { BUDGETS: { DRAFT: (id) => `/draft/${id}`, SHOW: (id) => `/budget/${id}` } },
};
const load = (file, dependencies) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const loaded = { exports: {} };
  vm.runInNewContext(outputText, { module: loaded, exports: loaded.exports, console,
    require: (name) => {
      const dependency = Object.hasOwn(dependencies, name) ? dependencies[name] : require(name);
      return dependency?.default && !dependency.__esModule ? { __esModule: true, ...dependency } : dependency;
    },
  }, { filename: file });
  return loaded.exports;
};
const plain = (value) => JSON.parse(JSON.stringify(value));
const budgetConstants = load("src/components/budgets/budgets.constants.js", {
  "@/common/constants": constants,
  "@/common/components/custom": { Box, Flex: Box, OverflowWrapper: Box },
  "@/common/utils": {}, "@/common/utils/dates": {}, "@/common/utils/pluralization": {},
  "semantic-ui-react": { Label: Box, Popup: Box }, "../../common/components/form": {},
  "../../common/components/tooltips": {}, "../products/products.constants": {},
  "../products/products.utils": {}, "./budgets.utils": {},
});
const dates = load("src/common/utils/dates.js", { "@/common/constants": constants });
const salesDates = load("src/components/budgets/salesDateRange.js", {
  "@/common/constants": constants, "@/common/utils/dates": dates,
  "@/common/utils/pluralization": { formatLastCount: (value, unit) => `${value} ${unit}` },
});
const filters = load("src/hooks/useServerListFilters.js", { "@/common/constants": constants });
const settled = (observer) => new Promise((resolve, reject) => {
  let unsubscribe = () => {};
  const check = (result) => {
    if (result.isFetching || result.isPending) return;
    unsubscribe();
    if (result.isError) reject(result.error); else resolve(result.data);
  };
  unsubscribe = observer.subscribe(check);
  check(observer.getCurrentResult());
});
const setup = (t, { foreignCustomerId, missingProductsPage } = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
  t.after(() => client.clear());
  const calls = [];
  let failPage;
  const axios = { getInstance: () => ({ get: async (url, options) => {
    calls.push({ url, ...options });
    if (failPage === options.params.pageNumber) throw new Error("Page failed");
    if (url === "customers" && options.params.search) {
      const exact = { id: "A0001" };
      const items = [...Array.from({ length: 19 }, (_, i) => ({ id: `NAME-${i}` })), exact, exact, { id: "A00011" }];
      return { data: { statusOk: true, customers: items, LastEvaluatedKey: {} } };
    }
    const length = options.params.pageSize === 500 ? (options.params.pageNumber === 3 ? 200 : 500) : 20;
    const offset = (options.params.pageNumber - 1) * options.params.pageSize;
    const items = Array.from({ length }, (_, id) => ({
      id: offset + id,
      ...(options.params.customerId && { customer: { id: foreignCustomerId ?? options.params.customerId } }),
      ...(options.params.includeProducts && options.params.pageNumber !== missingProductsPage && { products: [] }),
    }));
    return { data: { statusOk: true, [url]: items, count: "1200", LastEvaluatedKey: {} } };
  } }) };
  const paged = load("src/api/pagedLists.js", { "./axios": axios });
  const common = Object.fromEntries(["useCreateItem", "useEditItem", "usePatchItem", "useDeleteItem", "usePostUpdateItem"]
    .map((name) => [name, () => async (options) => {
      if (["customers", "budgets"].includes(options.entity)) assert.equal(options.skipStorageUpdate, true, "Retired entities must not write Dexie");
      return { statusOk: true };
    }]));
  const api = load("src/api/budgets.js", {
    "@/common/constants": constants, "@/components/budgets/budgets.constants": budgetConstants,
    "@/components/budgets/salesDateRange": salesDates,
    "@/fetchUrls": { PATHS: constants.ENTITIES }, "./axios": axios, "./common": common,
    "./pagedLists": { ...paged, usePagedList: (state) => state },
  });
  const remoteSearch = load("src/api/remoteSearch.js", { "./pagedLists": paged });
  const customers = load("src/api/customers.js", {
    "@/common/constants": constants, "@/components/customers/customers.constants": { CUSTOMER_STATES: { ACTIVE: { id: "ACTIVE" } } },
    "@/fetchUrls": { PATHS: constants.ENTITIES }, "./axios": axios, "./common": common, "./pagedLists": paged,
    "@/services/session": { getSelectedAccountId: () => "account-a" }, "./remoteSearch": remoteSearch,
  });
  const range = { startDate: "2025-11-02T12:00:00", endDate: "2026-11-02T12:00:00" };
  const state = { appliedFilters: { ...budgetConstants.SALES_FILTERS, ...range }, hydrated: true, pageNumber: 1, pageSize: 20, sort: "id", order: "ASC" };
  const request = (value = state) => api.getBudgetListState(value, { settingsReady: true });
  const options = (value = state) => paged.serverListQueryOptions(client, api.usePagedBudgets(request(value)));
  const hook = (fn) => {
    let result;
    const Probe = () => { result = fn(); return null; };
    renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(Probe)));
    return result;
  };
  return { client, calls, paged, api, customers, remoteSearch, state, range, request, options, hook,
    fail: (page) => { failPage = page; } };
};

test("Sales paging keeps applied range and sends count=false after the first total", async (t) => {
  const a = setup(t);
  const observer = new QueryObserver(a.client, a.options());
  t.after(observer.subscribe(() => {}));
  await settled(observer);
  assert.deepEqual(plain(a.calls[0].params), { ...a.range, pageNumber: 1, pageSize: 20, sort: "id", order: "ASC", count: true });
  observer.setOptions(a.options({ ...a.state, pageNumber: 2 }));
  await settled(observer);
  assert.equal(a.calls.length, 2);
  assert.equal(a.calls[1].params.pageNumber, 2);
  assert.equal(a.calls[1].params.count, false);
  assert.equal(a.calls[1].params.startDate, a.range.startDate);
  assert.equal(a.calls[1].params.endDate, a.range.endDate);
});

test("Customer budgets keep exact route ID, optional dates and a count per scoped dataset", async (t) => {
  const a = setup(t);
  const getOptions = (customerId, overrides) => a.paged.serverListQueryOptions(a.client, a.api.usePagedBudgets(
    a.api.getCustomerBudgetListState({
      ...a.state,
      appliedFilters: { ...budgetConstants.SALES_FILTERS, customer: "Nombre anterior", state: "DRAFT" },
      ...overrides,
    }, customerId),
  ));
  assert.equal(getOptions("").enabled, false);
  assert.equal(getOptions("A1", { appliedFilters: { startDate: a.range.startDate } }).enabled, false);
  const observer = new QueryObserver(a.client, getOptions("A1"));
  t.after(observer.subscribe(() => {}));
  await settled(observer);
  assert.deepEqual(plain(a.calls[0].params), {
    customerId: "A1", state: "DRAFT", pageNumber: 1, pageSize: 20, sort: "id", order: "ASC", count: true,
  });
  observer.setOptions(getOptions("A1", { sort: budgetConstants.BUDGET_SORT_FIELDS.total, order: "DESC" }));
  await settled(observer);
  observer.setOptions(getOptions("A1", { pageNumber: 2, sort: budgetConstants.BUDGET_SORT_FIELDS.total, order: "DESC" }));
  await settled(observer);
  assert.deepEqual(a.calls.slice(1).map(({ params }) => plain(params)), [1, 2].map((pageNumber) => ({
    customerId: "A1", state: "DRAFT", pageNumber, pageSize: 20, sort: "total", order: "DESC", count: false,
  })));
  observer.setOptions(getOptions("A2", { appliedFilters: a.range, sort: "total", order: "DESC" }));
  await settled(observer);
  assert.deepEqual(plain(a.calls[3].params), {
    customerId: "A2", ...a.range, pageNumber: 1, pageSize: 20, sort: "createdAt", order: "DESC", count: true,
  });
});

test("Customer budget export uses all applied pages and rejects a result outside the customer scope", async (t) => {
  const a = setup(t);
  const request = a.api.getCustomerBudgetListState({
    ...a.state, pageNumber: 4, sort: budgetConstants.BUDGET_SORT_FIELDS.paidAmount, order: "DESC",
    appliedFilters: { state: "CONFIRMED", paymentStatus: "PAID" },
  }, "A1");
  const budgetsList = await a.api.fetchCustomerBudgetsForExport(request);
  assert.equal(budgetsList.length, 1200);
  assert.ok(budgetsList.every((budget) => budget.customer.id === "A1"));
  assert.deepEqual(a.calls.map(({ params }) => plain(params)), [1, 2, 3].map((pageNumber) => ({
    customerId: "A1", state: "CONFIRMED", paymentStatus: "PAID",
    sort: "paidAmount", order: "DESC", pageNumber, pageSize: 500, count: pageNumber === 1, includeProducts: true,
  })));

  const mixed = setup(t, { foreignCustomerId: "A2" });
  await assert.rejects(mixed.api.fetchCustomerBudgetsForExport(request), /otro cliente/);
  await assert.rejects(mixed.api.fetchCustomerBudgetsForExport({ appliedFilters: {} }), /ID del cliente/);
});

test("Sales export requests snapshots for every filtered page and rejects a missing snapshot", async (t) => {
  const a = setup(t);
  const request = a.request({ ...a.state, sort: "createdAt", appliedFilters: {
    ...a.state.appliedFilters, customer: "Ana", state: "CONFIRMED", createdBy: "Vendedor",
  } });
  const budgetsList = await a.api.fetchBudgetsForExport(request);
  assert.equal(budgetsList.length, 1200);
  assert.deepEqual(a.calls.map(({ params }) => plain(params)), [1, 2, 3].map((pageNumber) => ({
    ...a.range, customerName: "Ana", createdBy: "Vendedor", state: "CONFIRMED",
    sort: "createdAt", order: "ASC", pageNumber, pageSize: 500, count: pageNumber === 1, includeProducts: true,
  })));

  const missing = setup(t, { missingProductsPage: 2 });
  await assert.rejects(missing.api.fetchBudgetsForExport(request), /no devolvió los productos/);
});

test("Budget workbooks keep the historical summary and each snapshot in its own product column", () => {
  const utils = load("src/common/utils/index.js", {
    "../constants": constants, "./dates": dates, "./pluralization": {}, "./toasts": {},
  });
  const products = load("src/components/products/products.utils.js", {
    "./products.constants": { PRODUCT_STATES: {} },
  });
  const { getBudgetsExcelRows } = load("src/components/budgets/budgets.utils.js", {
    "@/common/components/custom": {}, "@/common/constants": constants, "@/common/utils": utils,
    "@/common/utils/dates": { getFormatedDate: () => "02-11-2026 12:00" },
    "@/components/products/products.utils": products, "../../common/components/form": {},
    "./budgets.constants": budgetConstants,
  });
  const budget = { state: "CONFIRMED", customer: { name: "Ana" }, total: 1450, globalDiscount: 5, additionalCharge: 0, createdBy: "Vendedor" };
  const regular = { id: "P1", name: "Tornillo histórico", quantity: 2, price: 80, discount: 0 };
  const fraction = { id: "P2", name: "Cable histórico", quantity: 2, price: 100, discount: 10,
    fractionConfig: { active: true, value: "3", unit: "m", price: 300 } };
  const rows = plain(getBudgetsExcelRows([
    { ...budget, id: "B1", products: [regular] },
    { ...budget, id: "B2", products: [fraction, regular] },
    { ...budget, id: "B3", products: [] },
  ]));
  assert.deepEqual(rows[0], ["ID", "Estado", "Cliente", "Fecha", "Total", "Descuento", "Cargo adicional", "Vendedor", "Producto 1", "Producto 2"]);
  assert.deepEqual(rows[1].slice(0, 8), ["B1", "Confirmado", "Ana", "02-11-2026 12:00", 1450, "5 % ", "0 % ", "Vendedor"]);
  assert.deepEqual(rows[1].slice(8), ["Id: P1, Cantidad: 2, Nombre: Tornillo histórico, Precio: 80, Descuento: % 0, Total: 160;"]);
  assert.equal(rows[2][8], "Id: P2, Cantidad: 2, Nombre: Cable histórico x 3 m, Precio: 100, Descuento: % 10, Total: 540;");
  assert.equal(rows[2][9], rows[1][8]);
  assert.deepEqual(rows[3].slice(8), []);
});

test("Detail Excel filenames sanitize entity names and fall back to a single ID", () => {
  const writes = [];
  const { downloadExcel, getEntityExcelFileName } = load("src/common/utils/index.js", {
    "../constants": constants, "./dates": dates, "./pluralization": {}, "./toasts": {},
    xlsx: { utils: { aoa_to_sheet() {}, book_new() {}, book_append_sheet() {} }, writeFile: (_, name) => writes.push(name) },
  });
  for (const [entity, name, id, expected] of [
    ["customer", "  Juan  Pérez /:*?  ", "A1917", "Presupuestos - Juan Pérez - A1917.xlsx"],
    ["brand", "Samsung", "AA", "Productos - Marca Samsung - AA.xlsx"],
    ["brand", " - Samsung - - Argentina - ", "AA", "Productos - Marca Samsung - Argentina - AA.xlsx"],
    ["supplier", "Aceros || Solano", "AB", "Productos - Proveedor Aceros Solano - AB.xlsx"],
    ["customer", "  <>:?  ", "A1917", "Presupuestos - A1917.xlsx"],
    ["brand", undefined, "AA", "Productos - Marca AA.xlsx"],
  ]) {
    downloadExcel([], getEntityExcelFileName(entity, name, id));
    assert.equal(writes.at(-1), expected);
  }
});

test("Sales draft stays out of requests; Buscar maps all applied filters and recounts, including repeated Search", async (t) => {
  const a = setup(t);
  const observer = new QueryObserver(a.client, a.options());
  t.after(observer.subscribe(() => {}));
  await settled(observer);
  const draft = { ...a.range, id: "B1", customer: "Ana", createdBy: "Vendedor Uno", state: "CONFIRMED", paymentStatus: "PAID" };
  assert.equal(a.calls.length, 1);
  const next = filters.applyServerListFilters({ ...a.state, pageNumber: 4 }, draft, budgetConstants.SALES_FILTERS);
  await a.paged.refreshServerList(a.client, "budgets", a.request(next));
  observer.setOptions(a.options(next));
  await settled(observer);
  assert.equal(a.calls.length, 2);
  assert.deepEqual(plain(a.calls[1].params), {
    id: "B1", customerName: "Ana", createdBy: "Vendedor Uno", state: "CONFIRMED", paymentStatus: "PAID",
    ...a.range, pageNumber: 1, pageSize: 20, sort: "id", order: "ASC", count: true,
  });
  await a.paged.refreshServerList(a.client, "budgets", a.request(next));
  assert.equal(a.calls.length, 3, "refresh must use the same sort query key");
  assert.equal(a.calls[2].params.count, true);
});

test("Sales payment mapping sends PAID/PENDING only for CONFIRMED", () => {
  for (const paymentStatus of ["PAID", "PENDING"]) {
    const state = { appliedFilters: { state: "CONFIRMED", paymentStatus }, hydrated: true, order: "DESC" };
    const api = load("src/api/budgets.js", { "@/common/constants": constants, "@/components/budgets/budgets.constants": {},
      "@/fetchUrls": {}, "./axios": {}, "./common": {}, "./pagedLists": {}, "@/components/budgets/salesDateRange": salesDates });
    const range = { settingsReady: true };
    assert.equal(api.getBudgetListState(state, range).appliedFilters.paymentStatus, paymentStatus);
    assert.equal(api.getBudgetListState(state, range).order, "DESC");
    assert.equal(api.getBudgetListState({ ...state, appliedFilters: { state: "PENDING", paymentStatus } }, range).appliedFilters.paymentStatus, undefined);
  }
});

test("Sales never queries an invalid range; applying dates and Reset recount while paging and sorting retain them", async (t) => {
  const a = setup(t);
  const observer = new QueryObserver(a.client, a.options({ ...a.state, appliedFilters: { ...a.state.appliedFilters, endDate: "" } }));
  t.after(observer.subscribe(() => {}));
  for (const invalid of [
    { startDate: "", endDate: a.range.endDate },
    { startDate: a.range.endDate, endDate: a.range.startDate },
    { startDate: "invalid", endDate: a.range.endDate },
  ]) {
    observer.setOptions(a.options({ ...a.state, appliedFilters: { ...a.state.appliedFilters, ...invalid } }));
    assert.equal(observer.options.enabled, false);
  }
  assert.equal(a.calls.length, 0);
  const manual = { startDate: "2024-01-02T03:00:00", endDate: "2024-02-04T02:59:59" };
  let state = filters.applyServerListFilters({ ...a.state, pageNumber: 4 }, { ...a.state.appliedFilters, ...manual }, budgetConstants.SALES_FILTERS);
  const apply = async () => {
    const refreshing = a.paged.refreshServerList(a.client, "budgets", a.request(state));
    observer.setOptions(a.options(state));
    await refreshing;
    await settled(observer);
  };
  await apply();
  assert.equal(a.calls.length, 1);
  assert.equal(a.calls[0].params.count, true);
  assert.equal(a.calls[0].params.pageNumber, 1);
  for (const update of [{ pageNumber: 2 }, { sort: "createdAt", order: "DESC", pageNumber: 1 }]) {
    state = { ...state, ...update };
    observer.setOptions(a.options(state));
    await settled(observer);
    assert.equal(a.calls.at(-1).params.startDate, manual.startDate);
    assert.equal(a.calls.at(-1).params.endDate, manual.endDate);
    assert.equal(a.calls.at(-1).params.count, false);
  }
  state = filters.applyServerListFilters(state, { ...budgetConstants.SALES_FILTERS, ...a.range }, budgetConstants.SALES_FILTERS);
  await apply();
  assert.equal(a.calls.length, 4);
  assert.equal(a.calls.at(-1).params.count, true);
  assert.equal(a.calls.at(-1).params.pageNumber, 1);
  assert.equal(a.calls.at(-1).params.startDate, a.range.startDate);
  assert.equal(a.calls.at(-1).params.endDate, a.range.endDate);
});

test("Sales restores supported sort fields with ASC/DESC and rejects an unsupported stored sort", async (t) => {
  const a = setup(t);
  const configuration = { defaultFilters: budgetConstants.SALES_FILTERS, sortFields: budgetConstants.BUDGET_SORT_FIELDS };
  const expectedFields = { id: "id", customer: "customerName", date: "createdAt", total: "total", paidAmount: "paidAmount", createdBy: "createdBy" };
  assert.deepEqual(plain(configuration.sortFields), expectedFields);
  assert.equal(filters.getServerListState(configuration, { sorting: { key: "pendingAmount" } }).sort, "id");
  for (const [key, sort] of Object.entries(expectedFields)) {
    for (const [direction, order] of [["ascending", "ASC"], ["descending", "DESC"]]) {
      const state = filters.getServerListState(configuration, { sorting: { key, direction } });
      await a.client.fetchQuery(a.options({ ...state, appliedFilters: { ...state.appliedFilters, ...a.range }, hydrated: true }));
      const { sort: requestedSort, order: requestedOrder, startDate, endDate } = a.calls.at(-1).params;
      assert.deepEqual({ sort: requestedSort, order: requestedOrder, startDate, endDate }, { sort, order, ...a.range });
    }
  }
  assert.equal(a.calls.length, 12);
});

test("Sales waits through placeholder and pending Settings, then requests the configured 12-month range once", async (t) => {
  const a = setup(t);
  let settings = { data: {}, isSuccess: true, isPlaceholderData: true, isFetching: true };
  let captured;
  const ranges = [];
  const Route = load("src/app/(private)/ventas/page.jsx", {
    "@/api/budgets": { ...a.api, usePagedBudgets: (state) => { captured = state; return { total: null }; } },
    "@/api/pagedLists": a.paged, "@/api/settings": { useGetSetting: () => settings },
    "@/common/constants": constants,
    "@/common/utils": {}, "@/components/budgets/budgets.utils": {},
    "@/common/utils/dates": dates,
    "@/hooks/useListExcelExport": { default: () => ({}) },
    "@/components/budgets/salesDateRange": { ...salesDates, getAutomaticBudgetRange: (months) => { ranges.push(months); return salesDates.getAutomaticBudgetRange(months, new Date("2026-11-02T12:00:00Z")); } },
    "@/common/utils/pluralization": {}, "@/components/budgets/budgets.constants": budgetConstants,
    "@/components/budgets/ServerBudgetsPage": { default: () => null },
    "@/components/layout": { useBreadcrumContext: () => ({ setLabels() {} }) }, "@/hooks": { useKeyboardShortcuts() {} },
    "@/hooks/useServerListFilters": { default: (config) => ({ ...a.state, hydrated: config.ready,
      appliedFilters: { ...budgetConstants.SALES_FILTERS, ...(config.ready ? config.getDefaultFilters() : {}) } }) },
    "next/navigation": { useRouter: () => ({ push() {} }) },
  }).default;
  const render = () => renderToStaticMarkup(React.createElement(QueryClientProvider, { client: a.client }, React.createElement(Route)));
  render();
  const options = () => a.paged.serverListQueryOptions(a.client, a.api.usePagedBudgets(captured));
  const observer = new QueryObserver(a.client, options());
  t.after(observer.subscribe(() => {}));
  assert.equal(a.calls.length, 0);
  assert.deepEqual(ranges, [], "placeholder must not construct fallback 3-month range");
  settings = { data: { defaultPageDateRange: { value: 12 } }, isSuccess: true, isFetching: true };
  render(); observer.setOptions(options());
  assert.equal(a.calls.length, 0);
  settings = { ...settings, isFetching: false };
  render(); observer.setOptions(options());
  await settled(observer);
  assert.equal(a.calls.length, 1);
  assert.equal(a.calls[0].params.startDate, "2025-11-02T12:00:00");
  assert.equal(a.calls[0].params.endDate, "2026-11-02T12:00:00");
  assert.equal(a.calls[0].params.pageNumber, 1);
  assert.equal(a.calls[0].params.count, true);
  assert.ok(ranges.every((months) => months === 12));
});

test("Saving Settings invalidates the cached singular budget key and re-entry reads current months without F5", async (t) => {
  const a = setup(t);
  let months = 12, calls = 0, mutation;
  const settingsApi = load("src/api/settings.js", {
    "@/common/constants": { ...constants, IN_MS: { ONE_HOUR: 3600000 } },
    "@/fetchUrls": { PATHS: { SETTINGS: "settings" } }, "./common": {},
    "../components/settings/settings.constants": { GET_SETTING_QUERY_KEY: "getSetting" },
    "./axios": { getInstance: () => ({ get: async () => {
      calls += 1;
      return { data: { settings: [{ entity: "BUDGET", defaultPageDateRange: { value: months } }] } };
    } }) },
  });
  a.hook(() => settingsApi.useGetSetting("budget"));
  const query = a.client.getQueryCache().find({ queryKey: ["getSetting", "budget"] });
  await a.client.fetchQuery(query.options);
  assert.equal(a.client.getQueryData(query.queryKey).defaultPageDateRange.value, 12);
  const Config = load("src/app/(private)/configuracion/page.jsx", {
    "@/api/settings": { useListSettings: () => ({ isLoading: true }), useEditSetting: () => () => {} },
    "@/common/components/buttons": { SubmitAndRestore: () => null },
    "@/common/components/custom": { Form: Box }, "@/common/components/modals": { UnsavedChangesModal: () => null },
    "@/common/constants": { ...constants, BUTTON_TEXTS: {}, SETTINGS_TAB_MAP: {} },
    "@/components/layout": { Loader: Box, useBreadcrumContext: () => ({}), useNavActionsContext: () => ({}) },
    "@/components/settings": { default: () => null },
    "@/components/settings/settings.constants": { GET_SETTING_QUERY_KEY: "getSetting", sortSettingsByEntityOrder: (value) => value },
    "@/hooks": { useKeyboardShortcuts() {}, useUnsavedChanges: () => ({}) },
    "@tanstack/react-query": { ...require("@tanstack/react-query"), useMutation: (config) => { mutation = config; return {}; } },
    "next/navigation": { useRouter: () => ({}), useSearchParams: () => ({ get: () => null }) },
    "react-hot-toast": { toast: { success() {} } },
  }).default;
  renderToStaticMarkup(React.createElement(QueryClientProvider, { client: a.client }, React.createElement(Config)));
  months = 3;
  mutation.onSuccess();
  const current = await a.client.fetchQuery(query.options);
  assert.equal(current.defaultPageDateRange.value, 3);
  assert.equal(calls, 2, "save must invalidate the one-hour cached budget query");
});

test("Sales and Customer budgets expose their own sort fields and keep remote rows intact", (t) => {
  const a = setup(t);
  let table, form;
  const controls = [];
  const Page = load("src/components/budgets/ServerBudgetsPage.jsx", {
    "@/common/components/form": { DropdownControlled: (props) => { controls.push(props); return null; }, TextControlled: Box },
    "@/common/components/table": { Filters: Box, Table: (props) => { table = props; return null; } },
    "@/common/components/custom": { Button: Box, Icon: Box },
    "@/common/components/table/styles": { FiltersContainer: Box, HeaderSegment: Box },
    "@/common/constants": constants, "@/components/layout": { useListPageSideActions() {} }, "./budgets.constants": budgetConstants,
    "./SalesDateFilters": { default: () => null },
    "react-hook-form": { FormProvider: Box, useWatch: () => "CONFIRMED" },
    "semantic-ui-react": { Form: (props) => { form = props; return React.createElement(Box, props); }, Popup: ({ trigger }) => trigger },
  }).default;
  const rows = [{ id: "B1", state: "HARD_DELETED" }];
  const submit = () => {};
  renderToStaticMarkup(React.createElement(Page, { budgetsList: rows, list: {
    ...a.state, sort: "customerName", order: "DESC", appliedFilters: { state: "CONFIRMED" }, methods: {}, onSubmit: submit,
  } }));
  assert.equal(table.elements, rows, "do not remove rows from a backend page");
  assert.deepEqual(Array.from(table.headers.filter((header) => header.sortable), (header) => header.key), ["id", "customer", "date", "total", "paidAmount", "createdBy"]);
  assert.equal(table.headers.find((header) => header.key === "pendingAmount").sortable, false);
  assert.deepEqual(plain(table.serverPagination.sorting), { key: "customer", direction: "descending" });
  assert.equal(table.onFilter, undefined);
  assert.equal(table.onDownloadExcel, undefined);
  assert.equal(form.onSubmit, submit);
  assert.ok(controls.every((control) => control.afterChange === undefined));

  let request;
  const CustomerBudgets = load("src/components/customers/CustomerBudgets.jsx", {
    "@/api/budgets": {
      ...a.api,
      usePagedBudgets: (state) => { request = state; return { total: 40 }; },
    },
    "@/api/pagedLists": { useRefreshServerList: () => () => {} },
    "@/common/components/custom": { Flex: Box },
    "@/common/constants": constants, "@/common/utils": {},
    "@/components/budgets/budgets.constants": budgetConstants,
    "@/components/budgets/budgets.utils": {},
    "@/components/budgets/salesDateRange": salesDates,
    "@/components/budgets/ServerBudgetsPage": { default: Page },
    "@/hooks/useListExcelExport": { default: () => ({}) },
    "@/hooks/useServerListFilters": { default: (config) => ({
      ...filters.getServerListState(config, {
        state: "CONFIRMED", page: 2, sorting: { key: "customer", direction: "descending" },
      }),
      methods: {}, hydrated: true,
    }) },
  }).default;
  renderToStaticMarkup(React.createElement(CustomerBudgets, { customerId: "A1" }));
  assert.deepEqual(plain(request.appliedFilters), { customerId: "A1", state: "CONFIRMED" });
  assert.equal(request.sort, "id");
  assert.equal(request.pageNumber, 2);
  assert.deepEqual(plain(table.serverPagination.sorting), { key: "id", direction: "descending" });
  assert.equal(table.headers.find((header) => header.key === "customer").sortable, false);
  assert.deepEqual(Array.from(table.headers.filter((header) => header.sortable), (header) => header.key), ["id", "date", "total", "paidAmount", "createdBy"]);
});

test("Customer suggestions request one active OR page, prioritize exact ID and stay bounded", async (t) => {
  const a = setup(t);
  const signal = new AbortController().signal;
  const items = await a.customers.activeCustomerSearch.search({ term: "a0001", signal });
  assert.equal(items.length, 20);
  assert.equal(items[0].id, "A0001");
  assert.equal(new Set(items.map(({ id }) => id)).size, 20);
  assert.deepEqual(plain(a.calls.map(({ params }) => params)), [{
    state: "ACTIVE", search: "a0001", pageNumber: 1, pageSize: 20, count: false,
  }]);
  assert.ok(a.calls.every(call => call.url === "customers" && call.signal === signal));
});

test("Customer suggestion errors propagate without issuing more requests", async (t) => {
  const a = setup(t);
  a.fail(1);
  await assert.rejects(a.customers.activeCustomerSearch.search({ term: "a0001" }), /Page failed/);
  assert.equal(a.calls.length, 1);
});

test("Customer mutations invalidate suggestions without local writes; Budget mutations recount active Sales", async (t) => {
  const a = setup(t);
  const queryKey = a.remoteSearch.remoteSearchKeys.term({
    ...a.customers.activeCustomerSearch, accountId: "account-a", term: "a0",
  });
  for (const hook of ["useCreateCustomer", "useEditCustomer", "useDeleteCustomer", "useSetCustomerState"]) {
    a.client.setQueryData(queryKey, []);
    await a.hook(a.customers[hook])(hook === "useDeleteCustomer" ? "C1" : { id: "C1" });
    assert.equal(a.client.getQueryState(queryKey).isInvalidated, true);
  }
  const observer = new QueryObserver(a.client, a.options());
  t.after(observer.subscribe(() => {}));
  await settled(observer);
  for (const hook of ["useCreateBudget", "useEditBudget", "useConfirmBudget", "useConfirmBudgetDiscount", "useCancelBudget"]) {
    const before = a.calls.length;
    await a.hook(a.api[hook])({ id: "B1" }, "B1");
    assert.equal(a.calls.length, before + 1, hook);
    assert.equal(a.calls.at(-1).params.count, true, hook);
  }
});
