const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const XLSX = require("xlsx");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { QueryClient, QueryClientProvider, QueryObserver } = require("@tanstack/react-query");

const root = path.join(__dirname, "../..");
const Box = ({ children }) => React.createElement("div", null, children);
const constants = {
  ENTITIES: {
    PRODUCTS: "products", PRODUCT: "product", SETTINGS: "settings",
    BRANDS: "brands", BRAND: "brand", SUPPLIERS: "suppliers", SUPPLIER: "supplier",
  },
  IN_MS: { ONE_DAY: 86400000, ONE_HOUR: 3600000 }, COLORS: {}, ICONS: {}, FIELD_LABELS: {},
  CONTENT_SIZES: {}, BUTTON_TEXTS: {}, DATE_FORMATS: {}, POPUP_POSITIONS: {}, SIZES: {},
  SORTING: { ASC: "ascending", DESC: "descending" }, PAGES: { PRODUCTS: {} }, TOOLTIPS: {},
  toUiSorting: (order) => order === "DESC" ? "descending" : "ascending",
};
const load = (file, dependencies) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  });
  const loaded = { exports: {} };
  vm.runInNewContext(outputText, { module: loaded, exports: loaded.exports, console, AbortController,
    require: (name) => Object.hasOwn(dependencies, name) ? dependencies[name] : require(name),
  }, { filename: file });
  return loaded.exports;
};
const plain = (value) => JSON.parse(JSON.stringify(value));
const productUtils = load("src/components/products/products.utils.js", { "./products.constants": { PRODUCT_STATES: {} } });
const productConstants = load("src/components/products/products.constants.js", {
  "@/common/constants": constants, "@/common/constants/routes": { BUDGETS_PAGE: {} },
  "@/common/components/custom": { Box, Flex: Box, FlexColumn: Box, Icon: Box, Label: Box, OverflowWrapper: Box },
  "@/common/components/form/Search/styles": { Text: Box }, "@/common/components/tooltips": {},
  "@/common/utils": {}, "@/common/utils/dates": {}, "semantic-ui-react": { Popup: Box },
  "@/common/utils/numbers": load("src/common/utils/numbers.js", {}),
  "../../common/components/form": { PriceLabel: Box }, "./products.utils": productUtils,
});

test("stock groups whole quantities while product identifiers and fractions keep their representation", () => {
  const { PRODUCT_COLUMNS } = productConstants;
  const stock = PRODUCT_COLUMNS.find(({ key }) => key === "stock");
  const id = PRODUCT_COLUMNS.find(({ key }) => key === "id");
  assert.equal(stock.value({ stock: 17838 }), "17.838");
  assert.equal(stock.value({ stock: 1200.125 }), "1200.125");
  const identifier = renderToStaticMarkup(id.value({ id: "VABB17838" }));
  assert.match(identifier, />17838</);
  assert.doesNotMatch(identifier, /17\.838/);
});

test("BudgetForm imports successfully and builds attributes from the shared product contract", () => {
  const file = "src/components/budgets/BudgetForm/index.jsx";
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
  const dependencies = Object.fromEntries(source.statements.filter(ts.isImportDeclaration)
    .map(({ moduleSpecifier }) => moduleSpecifier.text)
    .filter((name) => name.startsWith("@/") || name.startsWith("."))
    .map((name) => [name, {}]));
  dependencies["@/components/products/products.constants"] = productConstants;
  dependencies["semantic-ui-react"] = {};
  const BudgetForm = load(file, dependencies).default;
  assert.ok(Array.isArray(productConstants.LIST_ATTRIBUTES));
  assert.equal(typeof BudgetForm, "function");
});

test("ProductForm creation rejects commas in the complete ID and retains the blacklist", () => {
  let idRules;
  const ProductForm = load("src/components/products/ProductForm/index.jsx", {
    "@/api/brands": {},
    "@/api/suppliers": {},
    "@/common/components/buttons": { SubmitAndRestore: Box },
    "@/common/components/custom": { FieldsContainer: Box, Form: Box, FormField: Box, Icon: Box, Message: Box },
    "@/common/components/form": {
      DropdownControlled: Box, IconedButtonControlled: Box, PercentField: Box, PriceControlled: Box,
      RemoteSearchControlled: Box, TextAreaControlled: Box, TextField: Box,
      TextControlled: ({ name, rules }) => { if (name === "id") idRules = rules; return null; },
    },
    "@/common/components/form/Search/styles": {},
    "@/common/constants": { ...constants, ERROR_MESSAGES: { REQUIRED_FIELD_ALT: "Obligatorio" }, RULES: {}, SHORTKEYS: {} },
    "@/common/utils": {},
    "@/components/brands/brands.constants": {},
    "@/components/suppliers/suppliers.constants": {},
    "@/hooks": { useKeyboardShortcuts() {} },
    "@/hooks/useSettingArrayField": { default: () => ({ options: [] }) },
    "../products.constants": productConstants,
    "../products.utils": { ...productUtils, isProductDeleted: () => false },
    "react-hook-form": {
      FormProvider: Box,
      useForm: () => ({ handleSubmit() {}, watch: () => [], formState: {} }),
    },
  }).default;
  const associations = { supplier: { id: "AA" }, brand: { id: "BB" } };
  const render = (isUpdating) => renderToStaticMarkup(React.createElement(ProductForm, {
    isUpdating, blacklist: ["BLOCKED"],
  }));

  render(false);
  assert.equal(idRules.required, "Obligatorio");
  assert.match(idRules.validate("1,2", associations), /ID inválido.*comas/);
  assert.match(idRules.validate("12", { ...associations, brand: { id: "B," } }), /ID inválido.*comas/);
  assert.match(idRules.validate(" blocked ", associations), /lista de productos bloqueados/);
  assert.equal(idRules.validate("1-2", associations), true);

  render(true);
  assert.equal(idRules.validate("1,2", associations), true);
});

const createAdapter = (t, total = 1200, { searchResults = [], productDetail, idsResponse } = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  t.after(() => client.clear());
  const calls = [];
  let failPage;
  let mutationResult = { statusOk: true, deletedCount: 1 };
  const axios = { getInstance: () => ({
    get: async (url, options = {}) => {
      calls.push({ url, ...options });
      if (url === "settings") return { data: { statusOk: true, settings: [{ entity: "products" }] } };
      if (url.startsWith("products/")) return { data: { product: productDetail } };
      if (options.params.ids) return { data: idsResponse(options.params.ids.split(",")) };
      if (options.params.search) return { data: { statusOk: true, products: searchResults } };
      const { pageNumber, pageSize, supplierId = "ALL" } = options.params;
      if (pageNumber === failPage) throw new Error("Page failed");
      const length = Math.max(0, Math.min(pageSize, total - (pageNumber - 1) * pageSize));
      return { data: { statusOk: true, [url]: Array.from({ length }, (_, i) => ({ id: `${supplierId}-${pageNumber}-${i}` })),
        count: String(total), LastEvaluatedKey: { id: "ignored" } } };
    },
    delete: async () => ({ data: mutationResult }),
  }) };
  const paged = load("src/api/pagedLists.js", { "./axios": axios });
  const remote = load("src/api/remoteSearch.js", { "./pagedLists": paged });
  const catalogs = load("src/api/productCatalogs.js", {
    "@/common/constants": constants, "@/components/products/products.utils": productUtils,
    "@/fetchUrls": { PATHS: constants.ENTITIES }, "./pagedLists": paged, "./remoteSearch": remote,
  });
  const common = Object.fromEntries(["useCreateItem", "useEditItem", "useDeleteItem", "usePostUpdateItem", "useBatchDeleteItem"]
    .map((name) => [name, () => async () => mutationResult]));
  const actualCommon = load("src/api/common.js", {
    "@/common/constants": constants, "@/common/utils": {}, "@/common/utils/dates": {}, "@/db": {}, "./axios": axios,
  });
  common.useBatchDeleteItem = actualCommon.useBatchDeleteItem;
  const api = load("src/api/products.js", {
    "@/common/constants": constants, "@/components/products/products.constants": productConstants,
    "@/fetchUrls": { PATHS: constants.ENTITIES, SUPPLIER: "supplier" }, "./axios": axios,
    "./pagedLists": { ...paged, usePagedList: (state) => state }, "./productCatalogs": catalogs, "./common": common,
    "./remoteSearch": remote,
  });
  const hook = (fn) => {
    let result;
    const Probe = () => { result = fn(); return null; };
    renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(Probe)));
    return result;
  };
  return { client, calls, paged, catalogs, api, hook, common, axios,
    fail: (page) => { failPage = page; }, failMutation: () => { mutationResult = { statusOk: false }; } };
};

test("exact product IDs are deduplicated and batched with count", async (t) => {
  const ids = Array.from({ length: 102 }, (_, index) => `P${index}`);
  const missing = ids.at(-1);
  const { api, calls } = createAdapter(t, 0, {
    idsResponse: (ids) => {
      const products = ids.filter((id) => id !== missing).map((id) => ({ id }));
      return { statusOk: true, products, count: products.length };
    },
  });
  const signal = new AbortController().signal;

  assert.deepEqual(plain(await api.fetchProductsByIds([], { signal })), []);
  const products = await api.fetchProductsByIds([ids[0], ...ids], { signal });
  assert.deepEqual(Array.from(products, ({ id }) => id), ids.slice(0, -1));
  assert.deepEqual(plain(calls.map(({ params }) => params)), [
    { ids: ids.slice(0, 100).join(","), pageNumber: 1, pageSize: 100, count: true },
    { ids: ids.slice(100).join(","), pageNumber: 1, pageSize: 2, count: true },
  ]);
  assert.ok(calls.every((call) => call.url === "products" && call.signal === signal));
});

test("exact product IDs split batches by encoded URL size", async (t) => {
  const ids = Array.from({ length: 100 }, (_, index) => `P${index}${"ñ".repeat(12)}`);
  const { api, calls } = createAdapter(t, 0, {
    idsResponse: (ids) => ({ statusOk: true, products: ids.map((id) => ({ id })), count: ids.length }),
  });

  assert.equal((await api.fetchProductsByIds(ids)).length, ids.length);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ params }) => encodeURIComponent(params.ids).length <= 4_000));
  await assert.rejects(api.fetchProductsByIds(["P,1"]), /no se puede consultar en lote/);
  assert.equal(calls.length, 2);
});

test("exact product IDs reject incomplete, unexpected and failed responses", async (t) => {
  let response;
  const { api } = createAdapter(t, 0, { idsResponse: () => response });
  for (const [products, count] of [
    [[{ id: "P1" }], 2],
    [[{ id: "OTHER" }], 1],
    [[{ id: "P1" }, { id: "P1" }], 2],
  ]) {
    response = { statusOk: true, products, count };
    await assert.rejects(api.fetchProductsByIds(["P1", "P2"]), /incompleto o inválido/);
  }
  response = { statusOk: false, products: [], count: 0 };
  await assert.rejects(api.fetchProductsByIds(["P1"]), /No se pudo cargar el listado/);
});

test("budget cloning requests only original IDs and compares only after a complete response", async (t) => {
  const active = { id: "P1", state: "ACTIVE", price: 20 };
  const outOfStock = { id: "P2", state: "OOS" };
  const inactive = { id: "P3", state: "INACTIVE" };
  const deleted = { id: "P4", state: "DELETED" };
  const products = [active, outOfStock, inactive, deleted];
  let incomplete = false;
  const { api, calls } = createAdapter(t, 0, {
    idsResponse: () => ({ statusOk: true, products, count: products.length + Number(incomplete) }),
  });
  let cloneId, budget, cloneQuery, form;
  let cloneResult = {};
  const Tab = ({ panes }) => panes[0].render();
  Tab.Pane = Box;
  const Page = load("src/app/(private)/ventas/crear/page.jsx", {
    "@/User": { useUserContext: () => ({ userData: {} }) },
    "@/api/budgets": { useCreateBudget() {}, useGetBudget: () => ({ data: budget }) },
    "@/api/products": api,
    "@/api/settings": { useGetSetting: () => ({}) },
    "@/api/stock": { useConsumeStock() {} },
    "@/common/components/modals": { UnsavedChangesModal: () => null },
    "@/common/constants": { ENTITIES: {}, PAGES: {} },
    "@/common/utils": { mapToDropdownOptions: () => [] },
    "@/components/budgets/BudgetForm": { default: (props) => { form = props; return null; } },
    "@/components/budgets/CreateBudgetDeliveriesForm": {},
    "@/components/budgets/budgets.constants": {
      BUDGET_STATES: { CONFIRMED: { id: "CONFIRMED" } },
      createClonedBudget: ({ budget }) => budget,
    },
    "@/components/layout": { Loader: Box, useBreadcrumContext: () => ({}), useNavActionsContext: () => ({}) },
    "@/components/payments/CreateBudgetPayment": {},
    "@/hooks": { useBudgetTotals: () => ({}), useUnsavedChanges: () => ({}) },
    "@/services/session": { getSelectedAccountId: () => "account" },
    "@tanstack/react-query": {
      useMutation: () => ({}), useQuery: (options) => { cloneQuery = options; return cloneResult; },
    },
    "next/navigation": { useRouter: () => ({}), useSearchParams: () => ({ get: () => cloneId }) },
    "react-hook-form": { FormProvider: Box, useForm: () => ({}), useWatch() {} },
    "semantic-ui-react": { Tab },
  }).default;
  const render = () => renderToStaticMarkup(React.createElement(Page));

  render();
  assert.equal(cloneQuery.enabled, false);
  cloneId = "B1";
  render();
  assert.equal(cloneQuery.enabled, false);
  budget = { products: ["P1", "P1", "P2", "P3", "P4", "MISSING"].map((id) => ({ id })) };
  render();
  assert.equal(cloneQuery.enabled, true);
  assert.equal(form.cloneCatalogProducts, undefined);
  const data = await cloneQuery.queryFn({ signal: new AbortController().signal });
  assert.deepEqual(plain(calls.map(({ params }) => params)), [{
    ids: "P1,P2,P3,P4,MISSING", pageNumber: 1, pageSize: 5, count: true,
  }]);
  cloneResult = { data, isSuccess: true };
  render();
  assert.deepEqual(plain(form.cloneCatalogProducts), [active, outOfStock]);

  incomplete = true;
  await assert.rejects(cloneQuery.queryFn({}), /incompleto o inválido/);
  cloneResult = { data, error: new Error("Lote incompleto"), isSuccess: false };
  render();
  assert.equal(form.cloneCatalogProducts, undefined);
  assert.equal(form.budget, budget);
});

const productImportWorkbook = (rows) => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Código", "Nombre", "Costo", "Precio", "Control de stock", "Comentarios"],
    ...rows,
  ]));
  return XLSX.write(workbook, { bookType: "xlsx", type: "binary" });
};

const setupProductImport = (api, isCreating, { writeResponse = async () => ({ data: { statusOk: true } }) } = {}) => {
  const states = [];
  const refs = [];
  let stateIndex, refIndex, submitted;
  let values = {};
  const writes = [];
  const errors = [];
  const downloads = [];
  const write = async (rows) => {
    writes.push(plain(rows));
    return writeResponse();
  };
  const Import = load("src/components/products/BatchImportProducts/index.jsx", {
    "@/api/products": { ...api, useCreateBatch: () => write, useEditBatch: () => write },
    "@/api/settings": { useGetSetting: () => ({ refetch: async () => ({ data: { blacklist: ["BLOCKED"] } }) }) },
    "@/common/components/form": {},
    "@/common/constants": constants,
    "@/common/utils": {
      downloadExcel: (rows) => downloads.push(rows),
      normalizeText: (text = "") => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(),
    },
    "@/common/utils/dates": { now: () => "new-date" },
    "@/common/utils/pluralization": { formatCount: String, pluralize: (count, one, many) => count === 1 ? one : many },
    "@tanstack/react-query": {
      useMutation: ({ mutationFn, onSuccess, onError }) => ({
        isPending: false,
        mutate: (input) => {
          submitted = mutationFn(input).then(onSuccess, (error) => {
            onError(error);
            throw error;
          });
        },
      }),
    },
    react: {
      useCallback: (fn) => fn, useMemo: (fn) => fn(), useEffect() {},
      useRef: (initial) => {
        const index = refIndex++;
        return refs[index] ?? (refs[index] = { current: initial });
      },
      useState: (initial) => {
        const index = stateIndex++;
        if (!(index in states)) states[index] = initial;
        return [states[index], (next) => { states[index] = next; }];
      },
    },
    "react-hook-form": {
      useForm: () => ({
        handleSubmit: (fn) => () => fn(values),
        reset: (next) => { values = next; },
        setValue: (key, value) => { values[key] = value; },
        watch: (key, initial) => values[key] ?? initial,
      }),
    },
    "react-hot-toast": { toast: { error: (message) => errors.push(message), success() {} } },
    "semantic-ui-react": {},
    "../BatchImport": { BatchImport: Box },
    "../ConfirmDownloadModal": { ConfirmDownloadModal: Box },
    "../products.constants": productConstants,
  }).BatchImportProducts;
  const render = () => {
    stateIndex = 0;
    refIndex = 0;
    const [batch, report] = Import({ isCreating }).props.children;
    return { batch: batch.props, report: report.props };
  };
  return { render, writes, errors, downloads, submitted: () => submitted };
};

for (const isCreating of [true, false]) {
  test(`product Excel import validates exact IDs and preserves ${isCreating ? "create" : "update"} payloads`, async (t) => {
    const existing = { id: "AABB1", state: "DELETED", name: "Anterior", cost: 2, price: 10,
      stockControl: false, comments: "Antes", updatedAt: "old-date" };
    const { api, calls } = createAdapter(t, 0, {
      idsResponse: () => ({ statusOk: true, products: [existing], count: 1 }),
    });
    const importer = setupProductImport(api, isCreating);
    const file = productImportWorkbook([
      [" aabb1 ", "Nueva", 2, 12, "Sí", "Actual"],
      ["aabb2", "Producto", 3, 15, "No", "Alta"],
      ["dup", "Duplicado"],
      [" DUP ", "Duplicado"],
      ["blocked", "Bloqueado"],
      [" bad,id ", "Inválido"],
      ["", "Sin código"],
    ]);
    const { batch } = importer.render();
    assert.equal(batch.onBeforeOpenFile, undefined);
    const validation = batch.onBeforeRead();
    assert.equal(calls.length, 0);
    await batch.onFileRead(file, { beforeReadData: validation });

    assert.deepEqual(plain(calls.map(({ params }) => params)), [
      { ids: "AABB1,AABB2", pageNumber: 1, pageSize: 2, count: true },
    ]);
    const ready = importer.render();
    assert.deepEqual(Array.from(ready.batch.rows, ({ id }) => id), [isCreating ? "AABB2" : "AABB1"]);
    ready.report.onConfirm();
    assert.deepEqual(Array.from(importer.downloads[0].slice(1), (row) => row.at(-1)), [
      isCreating ? "Este producto ya existe" : "Este producto no existe",
      "Este producto se encuentra duplicado", "Este producto se encuentra duplicado",
      "Este producto se encuentra en la lista de productos bloqueados", "ID inválido. No puede contener comas.",
      "Este producto no tiene id",
    ]);
    ready.batch.onSubmit();
    await importer.submitted();
    assert.deepEqual(importer.writes, [[isCreating
      ? { id: "AABB2", name: "Producto", cost: 3, price: 15, stockControl: false, comments: "Alta" }
      : { id: "AABB1", name: "Nueva", price: 12, stockControl: true, comments: "Actual", updatedAt: "new-date",
        previousVersion: { name: "Anterior", price: 10, stockControl: false, comments: "Antes", updatedAt: "old-date" } },
    ]]);
  });
}

test("product Excel import blocks writes after incomplete lookup and retries the same file", async (t) => {
  let incomplete = false;
  const { api, calls } = createAdapter(t, 0, {
    idsResponse: () => ({ statusOk: true, products: [], count: Number(incomplete) }),
  });
  const importer = setupProductImport(api, true);
  const file = productImportWorkbook([["P1", "Nuevo"]]);
  const processFile = async () => {
    const { batch } = importer.render();
    await batch.onFileRead(file, { beforeReadData: batch.onBeforeRead() });
    return importer.render();
  };
  const first = await processFile();
  assert.equal(first.batch.rows.length, 1);

  incomplete = true;
  const failed = await processFile();
  assert.equal(failed.batch.rows.length, 0);
  assert.equal(failed.batch.disabled, false);
  failed.batch.onSubmit();
  assert.equal(importer.writes.length, 0);
  assert.match(importer.errors[0], /incompleto o inválido.*reintentar/);

  incomplete = false;
  const retried = await processFile();
  retried.batch.onSubmit();
  await importer.submitted();
  assert.equal(importer.writes.length, 1);
  assert.equal(calls.length, 3);
});

test("product Excel import verifies again after a failed write", async (t) => {
  let exists = false;
  const { api, calls } = createAdapter(t, 0, {
    idsResponse: () => ({ statusOk: true, products: exists ? [{ id: "P1" }] : [], count: Number(exists) }),
  });
  const importer = setupProductImport(api, true, { writeResponse: async () => {
    exists = true;
    throw new Error("Falló la escritura");
  } });
  const file = productImportWorkbook([["P1", "Nuevo"]]);
  const readFile = async () => {
    const { batch } = importer.render();
    await batch.onFileRead(file, { beforeReadData: batch.onBeforeRead() });
    return importer.render().batch;
  };

  const ready = await readFile();
  ready.onSubmit();
  await assert.rejects(importer.submitted(), /Falló la escritura/);
  importer.render().batch.onSubmit();
  assert.equal(importer.writes.length, 1);
  const retried = await readFile();
  assert.equal(retried.rows.length, 0);
  assert.equal(calls.length, 2);
});

test("Budget product search sends one bounded GET with excludeStates and keeps out-of-stock matches", async (t) => {
  const searchResults = [
    { id: "ABCD1", state: "ACTIVE" },
    { id: "ABCD2", state: "OOS", stock: 0 },
  ];
  const { api, calls } = createAdapter(t, 0, { searchResults });
  const signal = new AbortController().signal;

  const results = await api.budgetProductSearch.search({ term: "abcd2", signal });

  assert.deepEqual(plain(results), [searchResults[1], searchResults[0]]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "products");
  assert.equal(calls[0].signal, signal);
  assert.deepEqual(plain(calls[0].params), {
    search: "abcd2", excludeStates: "INACTIVE,DELETED", pageNumber: 1, pageSize: 20, count: false,
  });
});

test("Budget product selection loads only missing detail and keeps zero prices and stock", async (t) => {
  const productDetail = {
    id: "ABCD2", state: "OOS", name: "Producto", price: 0, stock: 0, stockControl: true,
    editablePrice: true, fractionConfig: { active: true, unit: "mt" },
  };
  const { api, calls } = createAdapter(t, 0, { productDetail });
  const signal = new AbortController().signal;

  assert.equal(await api.resolveBudgetProduct(productDetail, signal), productDetail);
  assert.equal(calls.length, 0);

  const partial = { id: "ABCD2", name: "Producto", tags: ["OFERTA"] };
  assert.deepEqual(plain(await api.resolveBudgetProduct(partial, signal)), { ...productDetail, tags: ["OFERTA"] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "products/ABCD2");
  assert.equal(calls[0].signal, signal);
  await assert.rejects(api.resolveBudgetProduct({ id: "ABCD1", name: "Otro" }, signal), /datos del producto/);
});

test("Budget product selection rejects a product made inactive after search", async (t) => {
  const productDetail = { id: "ABCD2", state: "INACTIVE", name: "Producto", price: 10 };
  const { api, calls } = createAdapter(t, 0, { productDetail });

  await assert.rejects(api.resolveBudgetProduct({ id: "ABCD2", state: "OOS" }), /ya no está disponible/);
  assert.equal(calls.length, 1);
});

for (const total of [500, 1200]) {
  test(`supplier catalog: ${total} items, finite numeric pages, ignores compatibility cursor`, async (t) => {
    const { client, calls, catalogs } = createAdapter(t, total);
    const result = await client.fetchQuery(catalogs.supplierProductsOptions("VA"));
    assert.equal(result.length, total);
    assert.deepEqual(calls.map(({ params }) => params.pageNumber), total === 500 ? [1] : [1, 2, 3]);
    assert.deepEqual(calls.map(({ params }) => params.count), total === 500 ? [true] : [true, false, false]);
    assert.ok(calls.every(({ params }) => params.pageSize === 500 && !Object.hasOwn(params, "LastEvaluatedKey")));
  });
}

test("supplier tools reuse one complete cache per supplier, never share suppliers", async (t) => {
  const { client, calls, catalogs } = createAdapter(t);
  const first = await client.fetchQuery(catalogs.supplierProductsOptions("VA"));
  const nextTool = await client.fetchQuery(catalogs.supplierProductsOptions("VA"));
  assert.equal(first, nextTool);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.map(({ params }) => params.count), [true, false, false]);
  assert.ok(calls.every(({ params }) => params.supplierId === "VA" && params.pageSize === 500));
  await client.fetchQuery(catalogs.supplierProductsOptions("XX"));
  assert.equal(calls.length, 6);
  assert.ok(calls.slice(3).every(({ params }) => params.supplierId === "XX"));
});

test("failed supplier page aborts before tool runs and leaves no partial cache", async (t) => {
  const { client, calls, catalogs, fail } = createAdapter(t);
  let executed = false;
  fail(2);
  await assert.rejects(client.fetchQuery(catalogs.supplierProductsOptions("VA")).then(() => { executed = true; }), /Page failed/);
  assert.equal(executed, false);
  assert.equal(calls.length, 2);
  assert.equal(client.getQueryData(catalogs.productCatalogKeys.supplier("VA")), undefined);
  fail(undefined);
  assert.equal((await client.fetchQuery(catalogs.supplierProductsOptions("VA"))).length, 1200);
});

test("products list adapter sends filters, paging and sorting; export uses all applied matches", async (t) => {
  assert.deepEqual(plain(productConstants.PRODUCT_SORT_FIELDS), { id: "id", name: "name", stock: "stock", price: "price" });
  for (const [scope, sort, order] of [[{ supplierId: "VA" }, "stock", "DESC"], [{ brandId: "AS" }, "price", "ASC"]]) {
    const { client, calls, paged, api } = createAdapter(t);
    const appliedFilters = { ...scope, id: "VA", name: "Papel", state: "ACTIVE" };
    const state = { appliedFilters, pageNumber: 1, pageSize: 20, sort: productConstants.PRODUCT_SORT_FIELDS[sort], order, hydrated: true };
    await client.fetchQuery(paged.serverListQueryOptions(client, api.usePagedProducts(state)));
    await client.fetchQuery(paged.serverListQueryOptions(client, api.usePagedProducts({ ...state, pageNumber: 2 })));
    assert.deepEqual(calls.map(({ params }) => plain(params)), [1, 2].map((pageNumber) => ({
      ...appliedFilters, pageNumber, pageSize: 20, sort, order, count: pageNumber === 1,
    })));
    assert.equal((await api.fetchProductsForExport({ ...state, draft: { name: "Ignored" } })).length, 1200);
    assert.deepEqual(calls.slice(2).map(({ params }) => plain(params)), [1, 2, 3].map((pageNumber) => ({
      ...appliedFilters, pageNumber, pageSize: 500, sort, order, count: pageNumber === 1,
    })));
  }
});

test("CRUD and supplier deletion invalidate the affected supplier catalog, suggestions and visible list", async (t) => {
  const { client, calls, paged, catalogs, api, hook, failMutation } = createAdapter(t, 1);
  const filters = { id: "", name: "", state: "" };
  const state = { appliedFilters: filters, pageNumber: 1, pageSize: 20, hydrated: true };
  const observer = new QueryObserver(client, paged.serverListQueryOptions(client, api.usePagedProducts(state)));
  t.after(observer.subscribe(() => {}));
  await observer.refetch();
  const va = catalogs.productCatalogKeys.supplier("VA");
  const xx = catalogs.productCatalogKeys.supplier("XX");
  const suggestions = ["remoteSearch", "products", "account", "ab"];
  for (const [name, value] of [
    ["useCreateProduct", { id: "VABB001" }], ["useEditProduct", { id: "VABB001" }],
    ["useDeleteProduct", "VABB001"], ["useSetProductState", { id: "VABB001" }],
    ["useRecoverProduct", { id: "VABB001" }], ["useBatchDeleteProducts", ["VABB001"]], ["useDeleteBySupplierId", "VA"],
  ]) {
    client.setQueryData(va, []);
    client.setQueryData(xx, []);
    client.setQueryData(suggestions, []);
    const before = calls.length;
    await hook(api[name])(value);
    assert.equal(client.getQueryState(va).isInvalidated, true, name);
    assert.equal(client.getQueryState(xx).isInvalidated, false, name);
    assert.equal(client.getQueryState(suggestions).isInvalidated, true, name);
    assert.equal(calls.length, before + 1, name);
    assert.equal(calls.at(-1).params.count, true, name);
  }
  client.setQueryData(va, []);
  client.setQueryData(suggestions, []);
  failMutation();
  await hook(api.useEditProduct)({ id: "VABB001" });
  assert.equal(client.getQueryState(va).isInvalidated, false);
  assert.equal(client.getQueryState(suggestions).isInvalidated, false);
});

test("Settings uses one direct GET without a count contract", async (t) => {
  const a = createAdapter(t);
  const api = load("src/api/settings.js", { "@/common/constants": constants,
    "@/fetchUrls": { PATHS: constants.ENTITIES }, "./axios": a.axios, "./common": a.common,
    "../components/settings/settings.constants": { LIST_SETTINGS_QUERY_KEY: "settings", GET_SETTING_QUERY_KEY: "setting" },
  });
  a.hook(api.useListSettings);
  const query = a.client.getQueryCache().find({ queryKey: ["settings"] });
  const data = await a.client.fetchQuery(query.options);
  assert.deepEqual(plain(data.settings), [{ entity: "products" }]);
  assert.equal(a.calls.length, 1);
  assert.equal(a.calls[0].url, "settings");
  assert.equal(a.calls[0].params, undefined);
});

test("Brand/Supplier suggestions request one OR page, deduplicate by ID, and invalidate on CRUD", async (t) => {
  for (const entity of ["brands", "suppliers"]) {
    const a = createAdapter(t);
    const name = entity === "brands" ? "Brand" : "Supplier";
    const exact = { id: "VA", state: "ACTIVE" };
    const nameMatches = Array.from({ length: 19 }, (_, id) => ({ id: `name-${id}`, state: "ACTIVE" }));
    const axios = { getInstance: () => ({
      get: async (url, options) => {
        a.calls.push({ url, ...options });
        return { data: { statusOk: true, [url]: [...nameMatches, exact, exact, { id: "VA1" }] } };
      },
    }) };
    const paged = load("src/api/pagedLists.js", { "./axios": axios });
    const remoteSearch = load("src/api/remoteSearch.js", { "./pagedLists": paged });
    const api = load(`src/api/${entity}.js`, {
      "@/common/constants": constants, "@/fetchUrls": { PATHS: constants.ENTITIES },
      [`@/components/${entity}/${entity}.constants`]: { [`${name.toUpperCase()}_STATES`]: { ACTIVE: { id: "ACTIVE" } } },
      "./axios": axios, "./common": a.common, "./pagedLists": paged, "./remoteSearch": remoteSearch,
    });
    const adapter = api[`active${name}Search`];
    const queryKey = remoteSearch.remoteSearchKeys.term({ ...adapter, accountId: "account-a", term: "va" });
    const fetch = () => a.client.fetchQuery({ queryKey, queryFn: ({ signal }) => adapter.search({ term: "va", signal }) });
    assert.deepEqual(plain(await fetch()), [exact, ...nameMatches]);
    assert.deepEqual(plain(a.calls.map(({ url, params }) => ({ url, params }))), [{
      url: entity, params: { state: "ACTIVE", search: "va", pageNumber: 1, pageSize: 20, count: false },
    }]);
    assert.ok(a.calls[0].signal instanceof AbortSignal);

    for (const action of [`useCreate${name}`, `useEdit${name}`, `useSet${name}State`, `useDelete${name}`]) {
      a.client.setQueryData(queryKey, [exact]);
      await a.hook(api[action])({ id: "VA", state: "INACTIVE" });
      assert.ok(a.client.getQueryState(queryKey).isInvalidated, action);
    }
  }
});

test("strict association policy blocks missing, null, strings and numbers", () => {
  for (const flag of [true, false, undefined, null, "false", "true", 0, 1]) {
    const state = productUtils.getProductAssociation(flag);
    assert.equal(state.canUseProductTools, flag === true);
    assert.equal(state.canDeleteEntity, flag === false);
  }
});

test("disabled stock/import trigger has no click handler or loading spinner", () => {
  let button;
  const { BatchImport } = load("src/components/products/BatchImport/index.jsx", {
    "@/common/constants": constants,
    "@/common/components/custom": { Button: (props) => { button = props; return null; } },
    "@/components/products/ModalBatchImport": { ModalBatchImport: () => null },
    "semantic-ui-react": { Icon: Box }, "./styles": { BatchImportIcon: Box },
  });
  renderToStaticMarkup(React.createElement(BatchImport, { disabled: true, importSettings: {} }));
  assert.equal(button.disabled, true);
  assert.equal(button.onClick, undefined);
  assert.equal(button.loading, false);
});

test("ProductsPage binds a remote page and keeps draft controls passive", (t) => {
  const a = createAdapter(t);
  let table, dropdown, form;
  const Page = load("src/components/products/ProductsPage/index.jsx", {
    "@/User": { useUserContext: () => ({ role: "viewer" }) }, "@/api/products": a.api,
    "@/common/components/buttons": { IconedButton: Box }, "@/common/components/custom": { Flex: Box },
    "@/common/components/custom/PrintBarCodes": { default: React.forwardRef(function RefStub() { return null; }) },
    "@/common/components/form": { TextControlled: Box, DropdownControlled: (props) => { dropdown = props; return null; } },
    "@/common/components/modals": { ModalAction: () => null, ModalMultiDelete: () => null },
    "@/common/components/table": { Filters: Box, Table: (props) => { table = props; return null; } },
    "@/common/constants": constants, "@/common/utils/pluralization": { formatCount() {}, pluralize() {} },
    "@/components/layout": { OnlyPrint: () => null, useListPageSideActions() {} },
    "@/roles": { RULES: { canRemoveProduct: {} } }, "../products.constants": productConstants,
    "react-hook-form": { FormProvider: Box }, "react-to-print": { useReactToPrint() {} },
    "semantic-ui-react": { Form: (props) => { form = props; return React.createElement(Box, props); } },
  }).default;
  const products = [{ id: "VABB001" }];
  const submit = () => {};
  const element = React.createElement(Page, { productsList: products, total: 1200, list: {
    appliedFilters: {}, methods: {}, onSubmit: submit, hydrated: false, pageNumber: 2, pageSize: 100,
  } });
  renderToStaticMarkup(React.createElement(QueryClientProvider, { client: a.client }, element));
  assert.equal(table.elements, products);
  assert.equal(table.onFilter, undefined);
  assert.equal(table.serverPagination.pageNumber, 2);
  assert.equal(table.serverPagination.pageSize, 100);
  assert.equal(table.serverPagination.sortFields, productConstants.PRODUCT_SORT_FIELDS);
  assert.equal(form.onSubmit, submit);
  assert.equal(dropdown.afterChange, undefined);
  assert.equal(dropdown.clearable, true);
  assert.ok(Object.values(productConstants.EMPTY_FILTERS).every((value) => value === ""));
});

test("stock changes invalidate supplier cache even after a partially successful batch", async (t) => {
  const a = createAdapter(t, 1);
  const va = a.catalogs.productCatalogKeys.supplier("VA");
  const xx = a.catalogs.productCatalogKeys.supplier("XX");
  let posts = 0;
  const stock = load("src/api/stock.js", {
    "@/common/constants": constants, "@/fetchUrls": { PATHS: { STOCK_FLOWS: "stockFlows" }, ADD: "add" },
    "@/components/products/products.constants": productConstants, "@/components/budgets/budgets.constants": {},
    "@/components/suppliers/suppliers.constants": {}, "./productCatalogs": a.catalogs, "./pagedLists": a.paged,
    "./common": { ...a.common, useInvalidateQueries: () => () => {} },
    "./axios": { getInstance: () => ({ post: async () => ({ data: { statusOk: ++posts === 1 } }) }) },
  });
  for (const [name, value] of [
    ["useCreateStockFlow", { product: { id: "VABB001" }, quantity: 1 }],
    ["useConsumeStock", { budgetId: "B", flows: [{ productId: "VABB001" }] }],
    ["useAddSupplierStock", { supplierId: "VA", flows: Array.from({ length: 251 }, () => ({ productId: "VABB001" })) }],
  ]) {
    a.client.setQueryData(va, []); a.client.setQueryData(xx, []);
    await a.hook(stock[name])(value);
    assert.equal(a.client.getQueryState(va).isInvalidated, true, name);
    assert.equal(a.client.getQueryState(xx).isInvalidated, false, name);
  }
  assert.equal(posts, 2);
  assert.equal(a.calls.length, 0);
});

test("Brand/Supplier initial render never starts a product catalog for association", (t) => {
  const a = createAdapter(t);
  const noop = () => {};
  const mutation = () => async () => ({ statusOk: true });
  const componentStubs = {
    "@/User": { useUserContext: () => ({ role: "admin" }) },
    "@/api/products": { useDeleteBySupplierId: mutation }, "@/api/productCatalogs": a.catalogs,
    "@/api/brands": { useDeleteBrand: mutation, useEditBrand: mutation, useSetBrandState: mutation },
    "@/api/suppliers": { useDeleteSupplier: mutation, useEditSupplier: mutation, useSetSupplierState: mutation },
    "@/common/constants": { ...constants, PLACEHOLDERS: {}, PAGES: { BRANDS: {}, SUPPLIERS: {} } },
    "@/common/components/custom": { FieldsContainer: Box, Flex: Box, FormField: Box, Message: Box, MessageHeader: Box },
    "@/common/components/buttons": { IconedButton: Box }, "@/common/components/form": { TextField: Box }, "@/common/components/modals": { ModalAction: () => null },
    "@/common/components/modals/ModalAction": { default: () => null },
    "@/common/components/modals/ModalUnsavedChanges": { default: () => null },
    "@/common/components/custom/PrintBarCodes": { default: React.forwardRef(function RefStub() { return null; }) },
    "@/common/utils": { isItemInactive: () => false },
    "@/common/utils/numbers": load("src/common/utils/numbers.js", {}),
    "@/components/layout": { OnlyPrint: () => null, useBreadcrumContext: () => ({ setLabels: noop }),
      useNavActionsContext: () => ({ resetActions: noop, setActions: noop }) },
    "@/components/products/products.constants": productConstants, "@/components/products/products.utils": productUtils,
    "@/components/products/BatchImportStock": { BatchImportStock: Box },
    "@/components/brands/BrandForm": { default: React.forwardRef(function RefStub() { return null; }) },
    "@/components/products/RelatedProducts": { default: () => assert.fail("Product tab mounted before selection") },
    "@/components/suppliers/SupplierForm": { default: React.forwardRef(function RefStub() { return null; }) },
    "@/components/suppliers/suppliers.constants": {},
    "@/hooks": { useAllowUpdate: () => ({}), useProtectedAction: () => ({}), useUnsavedChanges: () => ({}) },
    "@/roles": { RULES: { canUpdate: {}, canRemove: {} } },
    "next/navigation": { useRouter: () => ({ push: noop, refresh: noop }) }, "react-to-print": { useReactToPrint: () => noop },
  };
  for (const [route, prop] of [["marcas", "brand"], ["proveedores", "supplier"]]) {
    const Page = load(`src/app/(private)/${route}/[id]/page.client.jsx`, componentStubs).default;
    for (const hasProducts of [true, false, undefined]) {
      const element = React.createElement(Page, { [prop]: { id: "VA", name: "Name", hasProducts } });
      renderToStaticMarkup(React.createElement(QueryClientProvider, { client: a.client }, element));
    }
  }
  assert.equal(a.calls.length, 0);
  assert.equal(a.client.getQueryCache().getAll().length, 0);
});

test("Supplier products reject a page or export containing another supplier's products", async () => {
  const own = { id: "VAAS001", supplierId: "VA" };
  const foreign = { id: "BRAS001", supplierId: "BR" };
  let pageItems = [own, foreign];
  let exportItems = [own, foreign];
  let request, table, action, exportFile;
  let downloads = 0;
  const RelatedProducts = load("src/components/products/RelatedProducts.jsx", {
    "@/api/products": {
      usePagedProducts: (state) => { request = state; return { data: { items: pageItems }, total: pageItems.length }; },
      fetchProductsForExport: async () => exportItems,
    },
    "@/common/components/table": { Table: (props) => { table = props; return null; } },
    "@/common/constants": constants,
    "@/common/utils": { downloadExcel: () => { downloads++; }, getEntityExcelFileName: () => "file" },
    "@/components/layout": { useListPageSideActions: ({ sideActions }) => { [action] = sideActions; } },
    "@/components/products/products.constants": productConstants,
    "@/components/products/products.utils": productUtils,
    "@/hooks/useListExcelExport": { default: (options) => { exportFile = options.exportFile; return { isExporting: false }; } },
    "@/hooks/useServerListFilters": { default: ({ sortFields }) => {
      assert.equal(sortFields, productConstants.PRODUCT_SORT_FIELDS);
      return { hydrated: true, pageNumber: 1, pageSize: 20, sort: sortFields.price, order: "DESC", appliedFilters: {} };
    } },
    "semantic-ui-react": { Message: ({ content }) => React.createElement("div", null, content) },
  }).default;
  const render = () => renderToStaticMarkup(React.createElement(RelatedProducts, { entity: "supplier", id: "VA", name: "Proveedor" }));
  assert.match(render(), /productos de otro proveedor/);
  assert.deepEqual(plain(request.appliedFilters), { supplierId: "VA" });
  assert.equal(table, undefined);
  assert.equal(action.disabled, true);
  await assert.rejects(exportFile(request), /productos de otro proveedor/);
  assert.equal(downloads, 0);

  pageItems = [own];
  exportItems = [own];
  render();
  assert.equal(table.elements, pageItems);
  assert.equal(table.serverPagination.sortFields, productConstants.PRODUCT_SORT_FIELDS);
  assert.deepEqual(plain(table.serverPagination.sorting), { key: "price", direction: "descending" });
  assert.equal(action.disabled, false);
  await exportFile(request);
  assert.equal(downloads, 1);

  pageItems = [];
  render();
  assert.equal(table.elements, pageItems);
  assert.equal(action.disabled, true);
  assert.equal(action.tooltip, "No hay productos para descargar.");
});
