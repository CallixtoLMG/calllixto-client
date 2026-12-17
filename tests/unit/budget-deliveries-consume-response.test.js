const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { QueryClient } = require("@tanstack/react-query");

const root = path.join(__dirname, "..", "..");
const read = (...segments) => fs.readFileSync(path.join(root, ...segments), "utf8");

const helperSource = read("src", "components", "budgets", "BudgetDeliveries", "utils.js")
  .replaceAll("export const ", "const ");

const context = { module: { exports: {} } };

vm.runInNewContext(
  `${helperSource}
module.exports = {
  TOO_MANY_ITEMS_DELIVERY_MESSAGE,
  getConsumeStockErrorMessage,
  getStockControlDisabledProductIds,
  getConsumeStockWarningMessage,
  hasStockControlDisabledProduct,
  hasConsumeStockResponseError,
  hasConsumeStockResponseWarning,
  hasOnlyStockControlDisabledFailures,
  isStockControlDisabledFailure,
  isTooManyItemsConsumeStockError,
};`,
  context
);

const {
  TOO_MANY_ITEMS_DELIVERY_MESSAGE,
  getConsumeStockErrorMessage,
  getStockControlDisabledProductIds,
  getConsumeStockWarningMessage,
  hasStockControlDisabledProduct,
  hasConsumeStockResponseError,
  hasConsumeStockResponseWarning,
  hasOnlyStockControlDisabledFailures,
  isStockControlDisabledFailure,
  isTooManyItemsConsumeStockError,
} = context.module.exports;

const toLocalArray = (value) => Array.from(value);

const deliveryStockControlSource = read("src", "components", "budgets", "BudgetDeliveries", "useDeliveryStockControl.js")
  .replace(/^import .+;\r?\n/gm, "")
  .replace("export const ", "const ");

const setupDeliveryStockControl = (fetchProductsByIds, batchSize = 100) => {
  let accountId = "account-a";
  let options;
  let queryResults = [];
  const useDeliveryStockControl = vm.runInNewContext(`${deliveryStockControlSource}\nuseDeliveryStockControl;`, {
    AbortController,
    queueMicrotask,
    PRODUCT_IDS_BATCH_SIZE: batchSize,
    canBatchProductId: (id) => !id.includes(","),
    fetchProductsByIds,
    getSelectedAccountId: () => accountId,
    getStockControlDisabledProductIds,
    useMemo: (fn) => fn(),
    useQueries: (value) => {
      options = value;
      return value.combine(queryResults);
    },
  });
  return {
    render: useDeliveryStockControl,
    getQueries: () => Array.from(options.queries),
    selectAccount: (value) => { accountId = value; },
    setQueryResults: (value) => { queryResults = value; },
  };
};

test("delivery lookups deduplicate rows and requests and cache for 60 seconds per account and product", async (t) => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, refetchOnMount: false } } });
  t.after(() => client.clear());
  const calls = [];
  const stockControl = setupDeliveryStockControl(async (ids) => {
    calls.push(Array.from(ids));
    return ids.map((id) => ({ id, stockControl: false }));
  });
  const rows = [{ id: "P1" }, { id: "P1" }, { id: "P2" }, {}];
  stockControl.render(rows);
  const [first, second] = stockControl.getQueries();
  assert.deepEqual(Array.from(first.queryKey), ["deliveryStockControl", "account-a", "P1"]);
  assert.deepEqual(Array.from(second.queryKey), ["deliveryStockControl", "account-a", "P2"]);
  assert.equal(stockControl.getQueries().length, 2);
  assert.equal(first.staleTime, 60_000);
  assert.equal(first.refetchOnMount, true);

  await Promise.all([client.fetchQuery(first), client.fetchQuery(first), client.fetchQuery(second)]);
  await client.fetchQuery(first);
  assert.deepEqual(calls, [["P1", "P2"]]);
  client.setQueryData(first.queryKey, { id: "P1" }, { updatedAt: Date.now() - 60_001 });
  await client.fetchQuery(first);
  assert.deepEqual(calls, [["P1", "P2"], ["P1"]]);

  stockControl.selectAccount("account-b");
  stockControl.render(rows);
  const [otherAccount] = stockControl.getQueries();
  assert.deepEqual(Array.from(otherAccount.queryKey), ["deliveryStockControl", "account-b", "P1"]);
  await client.fetchQuery(otherAccount);
  assert.deepEqual(calls, [["P1", "P2"], ["P1"], ["P1"]]);
});

test("delivery lookups run batches sequentially and skip cancelled work", async () => {
  const requests = [];
  const stockControl = setupDeliveryStockControl((ids) => new Promise((resolve) => {
    requests.push({ ids: Array.from(ids), finish: () => resolve(ids.map((id) => ({ id, stockControl: false }))) });
  }), 3);
  stockControl.render(Array.from({ length: 6 }, (_, index) => ({ id: `P${index}` })));
  const controllers = Array.from({ length: 6 }, () => new AbortController());
  const responses = stockControl.getQueries().map(({ queryFn }, index) =>
    queryFn({ signal: controllers[index].signal }));
  await Promise.resolve();
  assert.deepEqual(requests.map(({ ids }) => ids), [["P0", "P1", "P2"]]);

  controllers[4].abort();
  const cancelled = assert.rejects(responses[4], { name: "AbortError" });
  requests[0].finish();
  await cancelled;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requests.map(({ ids }) => ids), [["P0", "P1", "P2"], ["P3", "P5"]]);
  requests[1].finish();
  await Promise.allSettled(responses);
});

test("delivery indicators use only successful detail with explicit false", () => {
  const stockControl = setupDeliveryStockControl();
  stockControl.setQueryResults([
    { isSuccess: true, data: { id: "P1", stockControl: false } },
    { isSuccess: false, data: { id: "P2", stockControl: false } },
    { isSuccess: true, data: { id: "P3", stockControl: true } },
    { isSuccess: true, data: { id: "P4" } },
    { isSuccess: false },
  ]);
  assert.deepEqual([...stockControl.render([])], ["P1"]);
});

test("delivery lookups distinguish absent products from failed batches and unbatchable IDs", async () => {
  const stockControl = setupDeliveryStockControl(async (ids) => {
    if (ids.includes("P2")) throw new Error("Lote incompleto");
    return [];
  });
  stockControl.render([{ id: "P1" }, { id: "P2" }, { id: "P,3" }]);
  const [missing, failed, invalid] = stockControl.getQueries();
  const signal = new AbortController().signal;
  await Promise.all([
    missing.queryFn({ signal }).then((product) => assert.equal(product, null)),
    assert.rejects(invalid.queryFn({ signal }), /no se puede consultar en lote/),
  ]);
  await assert.rejects(failed.queryFn({ signal }), /Lote incompleto/);
});

test("consume stock response helper accepts only successful backend responses", () => {
  const response = { statusOk: true, message: "Stock Consumed" };

  assert.equal(hasConsumeStockResponseError(response), false);
  assert.equal(hasConsumeStockResponseWarning(response), false);
  assert.equal(getConsumeStockWarningMessage(response), undefined);
});

test("consume stock response helper detects logical error returned with HTTP 200", () => {
  const response = {
    error: {
      status: 500,
      message: "Fallo al consumir stock. error: TooManyItemsError...",
      name: "ConsumeStockFailedToError",
    },
    message: "Error al modificar stock.",
  };

  assert.equal(hasConsumeStockResponseError(response), true);
});

test("consume stock response helper maps TooManyItemsError to delivery batch message", () => {
  const response = {
    error: {
      status: 500,
      message:
        "Fallo al consumir stock. error: TooManyItemsError: Error de la base de datos. Demasiados elementos..",
      name: "ConsumeStockFailedToError",
    },
    message: "Error al modificar stock.",
  };

  assert.equal(isTooManyItemsConsumeStockError(response), true);
  assert.equal(getConsumeStockErrorMessage(response), TOO_MANY_ITEMS_DELIVERY_MESSAGE);
});

test("consume stock response helper keeps generic logical error message fallback", () => {
  const response = {
    error: {
      status: 500,
      message: "Otro error",
    },
    message: "Error al modificar stock.",
  };

  assert.equal(isTooManyItemsConsumeStockError(response), false);
  assert.equal(getConsumeStockErrorMessage(response), "Error al modificar stock.");
});

test("consume stock response helper maps one stock-control failure to a warning", () => {
  const response = {
    statusOk: true,
    message: "Stock Consumed",
    failed: [
      {
        productId: "P1",
        rowId: "R1",
        failedReason: "El control de stock está desactivado en este producto.",
      },
    ],
  };

  assert.equal(isStockControlDisabledFailure(response.failed[0]), true);
  assert.equal(hasOnlyStockControlDisabledFailures(response), true);
  assert.equal(hasConsumeStockResponseError(response), false);
  assert.equal(hasConsumeStockResponseWarning(response), true);
  assert.equal(
    getConsumeStockWarningMessage(response),
    "Entrega registrada. 1 producto no modificó stock porque tiene el control de stock desactivado."
  );
});

test("consume stock response helper maps multiple stock-control failures to a plural warning", () => {
  const response = {
    statusOk: true,
    message: "Stock Consumed",
    failed: [
      {
        productId: "P1",
        rowId: "R1",
        failedReason: "El control de stock está desactivado en este producto.",
      },
      {
        productId: "P2",
        rowId: "R2",
        failedReason: "El control de stock está desactivado en este producto.",
      },
    ],
  };

  assert.equal(hasConsumeStockResponseError(response), false);
  assert.equal(hasConsumeStockResponseWarning(response), true);
  assert.equal(
    getConsumeStockWarningMessage(response),
    "Entrega registrada. 2 productos no modificaron stock porque tienen el control de stock desactivado."
  );
});

test("product stock-control indicator derives disabled products from current product state", () => {
  const currentProducts = [
    { id: "P1", stockControl: true },
    { id: "P2", stockControl: false },
    { id: "P3" },
    { id: "P4", stockControl: false },
  ];

  assert.deepEqual(toLocalArray(getStockControlDisabledProductIds(currentProducts)), ["P2", "P4"]);
});

test("product stock-control indicator marks repeated rows by product id", () => {
  const disabledProductIds = new Set(["P1"]);

  assert.equal(hasStockControlDisabledProduct({ rowId: "R1", id: "P1" }, disabledProductIds), true);
  assert.equal(hasStockControlDisabledProduct({ rowId: "R2", id: "P1" }, disabledProductIds), true);
  assert.equal(hasStockControlDisabledProduct({ rowId: "R3", id: "P2" }, disabledProductIds), false);
  assert.equal(hasStockControlDisabledProduct({ rowId: "R4" }, disabledProductIds), false);
});

test("product stock-control indicator follows current state changes", () => {
  const disabledState = new Set(getStockControlDisabledProductIds([{ id: "P1", stockControl: false }]));
  const enabledState = new Set(getStockControlDisabledProductIds([{ id: "P1", stockControl: true }]));
  const loadingState = new Set(getStockControlDisabledProductIds([{ id: "P1" }]));

  assert.equal(hasStockControlDisabledProduct({ id: "P1" }, disabledState), true);
  assert.equal(hasStockControlDisabledProduct({ id: "P1" }, enabledState), false);
  assert.equal(hasStockControlDisabledProduct({ id: "P1" }, loadingState), false);
});

test("consume stock response helper keeps statusOk false and unknown failed reasons as errors", () => {
  assert.equal(hasConsumeStockResponseError({ statusOk: false, message: "Error" }), true);
  assert.equal(
    hasConsumeStockResponseError({
      statusOk: true,
      failed: [{ rowId: "1", failedReason: "Error desconocido" }],
    }),
    true
  );
});

test("BudgetDeliveries checks consume response before showing success toast", () => {
  const source = read("src", "components", "budgets", "BudgetDeliveries", "index.jsx");

  assert.match(source, /onSuccess:\s*\(response\)\s*=>/);
  assert.match(source, /if\s*\(hasConsumeStockResponseError\(response\)\)\s*\{[\s\S]*toast\.error\(getConsumeStockErrorMessage\(response\)\)/);
  assert.match(source, /const warningMessage = getConsumeStockWarningMessage\(response\);/);
  assert.doesNotMatch(source, /setStockControlWarningRowIds|stockControlWarningRowIds|getStockControlWarningRowIds/);
  assert.match(source, /useDeliveryStockControl\(products\)/);
  assert.match(source, /stockControlDisabledProductIds,/);
  assert.match(source, /if\s*\(warningMessage\)\s*\{[\s\S]*showWarningToast\(warningMessage\)/);
  assert.match(source, /if\s*\(warningMessage\)\s*\{[\s\S]*\}\s*else\s*\{[\s\S]*toast\.success/);
  assert.match(source, /onSuccess\?\.\(\);[\s\S]*resetModalState\(\);[\s\S]*setShowModal\(false\);/);
});

test("budget deliveries product column shows compact current-state warning tooltip", () => {
  const source = read("src", "components", "budgets", "budgets.constants.js");
  const iconTooltipSource = read("src", "common", "components", "tooltips", "IconTooltip.jsx");

  assert.match(source, /stockControlDisabledProductIds/);
  assert.match(source, /product\.id && stockControlDisabledProductIds\?\.has\?\.\(product\.id\)/);
  assert.match(source, /<IconTooltip/);
  assert.match(source, /content="Sin control de stock"/);
  assert.match(source, /ariaLabel="Sin control de stock"/);
  assert.match(source, /icon=\{ICONS\.EXCLAMATION_CIRCLE\}[\s\S]*color=\{COLORS\.YELLOW\}/);
  assert.match(source, /iconProps=\{\{ \$lowTooltip: true \}\}/);
  assert.match(iconTooltipSource, /aria-label=\{resolvedAriaLabel\}[\s\S]*role="button"[\s\S]*tabIndex=\{0\}/);
});
