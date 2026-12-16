const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createRequire } = require("node:module");
const path = require("node:path");
const test = require("node:test");
const { chromium } = require("@playwright/test");
const ts = require("typescript");

const root = path.join(__dirname, "../..");
const files = [
  "api/brands.js", "api/suppliers.js", "api/pagedLists.js", "api/remoteSearch.js",
  "hooks/useRemoteSearch.js", "common/components/form/Search/SearchField.jsx",
  "common/components/form/Search/SearchControlled.jsx", "common/components/form/Search/RemoteSearchControlled.jsx",
  "components/products/ProductForm/index.jsx", "components/products/products.utils.js",
];
const compile = (file) => ts.transpileModule(fs.readFileSync(path.join(root, "src", file), "utf8"), {
  fileName: file, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function collectQueryModules(file, modules = {}) {
  if (modules[file]) return modules;
  const code = fs.readFileSync(file, "utf8");
  const imports = {};
  modules[file] = { code, imports };
  for (const [, name] of code.matchAll(/require\("([^"]+)"\)/g)) {
    if (name === "react" || name === "react/jsx-runtime") continue;
    const dependency = createRequire(file).resolve(name);
    imports[name] = dependency;
    collectQueryModules(dependency, modules);
  }
  return modules;
}

test("Product creation searches on demand, aborts stale work and submits the original composite ID", async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(6_000);
  await page.route("**/*", (route) => route.request().url() === "http://product-search.test/"
    ? route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' })
    : route.abort());
  await page.goto("http://product-search.test/");
  await page.clock.install({ time: new Date("2026-11-30T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-30T12:00:01Z"));
  await page.addStyleTag({ content: ".results:not(.visible) { display: none; } .close.icon { display: inline-block; width: 1em; height: 1em; }" });
  for (const script of [
    path.join(path.dirname(require.resolve("react")), "umd/react.development.js"),
    path.join(path.dirname(require.resolve("react-dom")), "umd/react-dom.development.js"),
    path.join(path.dirname(require.resolve("react-hook-form")), "index.umd.js"),
    require.resolve("lodash/lodash.min.js"),
    path.join(path.dirname(require.resolve("semantic-ui-react")), "../umd/semantic-ui-react.min.js"),
  ]) await page.addScriptTag({ content: fs.readFileSync(script, "utf8") });

  const queryEntry = require.resolve("@tanstack/react-query");
  await page.evaluate(({ sources, queryEntry, queryModules }) => {
    const R = window.React, F = window.ReactHookForm, S = window.semanticUIReact, h = R.createElement;
    const jsx = (type, props, key) => h(type, { ...props, key });
    const base = { react: R, "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: R.Fragment } };
    const loadedQuery = {};
    const execute = (code, record, resolve) => new Function("module", "exports", "require", "process", code)(
      record, record.exports, resolve, { env: { NODE_ENV: "test" } },
    );
    const loadQuery = (file) => {
      if (loadedQuery[file]) return loadedQuery[file].exports;
      const record = loadedQuery[file] = { exports: {} };
      const { code, imports } = queryModules[file];
      execute(code, record, (name) => base[name] ?? loadQuery(imports[name]));
      return record.exports;
    };
    const query = loadQuery(queryEntry);
    const client = new query.QueryClient({
      defaultOptions: { queries: { refetchOnWindowFocus: false, refetchOnMount: false, refetchOnReconnect: false } },
    });
    const requests = window.requests = [];
    window.resolveSearch = (term, matches, ok = true) => {
      requests.filter(({ params, settled }) => !settled && params.search === term)
        .forEach((request) => {
          request.settled = true;
          request.resolve({ data: { statusOk: ok, [request.url]: matches } });
        });
    };
    const constants = {
      ENTITIES: { BRANDS: "brands", SUPPLIERS: "suppliers", PRODUCT: "product" },
      FIELD_LABELS: { ID: "Código", NAME: "Nombre" },
      ERROR_MESSAGES: { REQUIRED_FIELD: "Requerido", REQUIRED_FIELD_ALT: "Requerido" },
      ICONS: { CLOSE: "close" }, COLORS: {}, CONTENT_SIZES: {}, RULES: { REQUIRED: { required: true } },
      SHORTKEYS: {}, IN_MS: {},
    };
    const state = { ACTIVE: { id: "ACTIVE" } };
    const TextControlled = ({ name, rules, iconLabel, onChange, dataTestId }) => h(F.Controller, {
      name, rules, render: ({ field }) => h(R.Fragment, null,
        h("output", { "data-testid": name + "-prefix" }, iconLabel),
        h("input", { ...field, "data-testid": dataTestId, onChange: (event) =>
          field.onChange(onChange ? onChange(event.target.value) : event.target.value) }),
      ),
    });
    const Empty = () => null;
    const dependencies = {
      ...base,
      lodash: window._,
      "@tanstack/react-query": query,
      "react-hook-form": F,
      "@/services/session": { getSelectedAccountId: () => window.accountId },
      "@/common/constants": constants,
      "@/common/utils": {
        normalizeText: (text) => String(text ?? "").toLowerCase(),
        removeNullish: (value) => Object.fromEntries(Object.entries(value).filter(([, item]) => item != null)),
      },
      "@/fetchUrls": { PATHS: constants.ENTITIES },
      "./axios": { getInstance: () => ({
        get: (url, { params, signal }) => new Promise((resolve) => requests.push({ url, params, signal, resolve })),
      }) },
      "./common": {},
      "@/components/brands/brands.constants": {
        BRAND_STATES: state, getBrandSearchTitle: ({ name }) => name, getBrandSearchDescription: () => "",
      },
      "@/components/suppliers/suppliers.constants": {
        SUPPLIER_STATES: state, getSupplierSearchTitle: ({ name }) => name, getSupplierSearchDescription: () => "",
      },
      "@/common/components/buttons": { SubmitAndRestore: () => h("button", { type: "submit" }, "Crear") },
      "@/common/components/custom": {
        FieldsContainer: ({ children }) => h("div", null, children),
        Form: S.Form, FormField: ({ control, children, $width, $minWidth, $maxWidth, ...props }) =>
          control ? h(S.Form.Field, { ...props, control }) : h("div", null, children),
        Icon: Empty, Message: Empty,
      },
      "@/common/components/form": {
        TextControlled, TextField: ({ value, disabled }) => h("input", { value, disabled, readOnly: true }),
        DropdownControlled: Empty, IconedButtonControlled: Empty, PercentField: Empty, PriceControlled: Empty,
        TextAreaControlled: Empty,
      },
      "@/common/components/form/Search/styles": {
        Search: S.Search, SearchResultContent: "div", SearchResultTitle: "strong", SearchResultDescription: "div",
      },
      "@/hooks": { useKeyboardShortcuts() {} },
      "@/hooks/useSettingArrayField": { default: () => ({ options: [] }) },
      "../products.constants": {
        EMPTY_PRODUCT: { id: "", name: "", price: 0, cost: 0 },
        MEASSURE_UNITS: { MT: { value: "m" } },
      },
      "./products.constants": { PRODUCT_STATES: { DELETED: { id: "DELETED" } } },
    };
    const load = (file) => {
      const record = { exports: {} };
      execute(sources[file], record, (name) => {
        if (!Object.hasOwn(dependencies, name)) throw new Error("Missing fixture dependency " + name);
        return dependencies[name];
      });
      return record.exports;
    };
    dependencies["../../custom"] = dependencies["@/common/components/custom"];
    dependencies["./styles"] = dependencies["@/common/components/form/Search/styles"];
    dependencies["./pagedLists"] = load("api/pagedLists.js");
    dependencies["./remoteSearch"] = dependencies["@/api/remoteSearch"] = load("api/remoteSearch.js");
    dependencies["@/api/brands"] = load("api/brands.js");
    dependencies["@/api/suppliers"] = load("api/suppliers.js");
    dependencies["@/hooks/useRemoteSearch"] = load("hooks/useRemoteSearch.js");
    dependencies["./SearchField"] = load("common/components/form/Search/SearchField.jsx");
    dependencies["./SearchControlled"] = load("common/components/form/Search/SearchControlled.jsx");
    Object.assign(dependencies["@/common/components/form"], load("common/components/form/Search/RemoteSearchControlled.jsx"));
    dependencies["../products.utils"] = load("components/products/products.utils.js");
    const ProductForm = load("components/products/ProductForm/index.jsx").default;
    const root = window.ReactDOM.createRoot(document.querySelector("#root"));
    window.renderAccount = (accountId) => {
      window.accountId = accountId;
      window.ReactDOM.flushSync(() => root.render(h(query.QueryClientProvider, { client },
        h(ProductForm, { key: accountId, onSubmit: (body) => { window.submitted = body; } }))));
    };
    window.renderAccount("account-a");
  }, {
    sources: Object.fromEntries(files.map((file) => [file, compile(file)])),
    queryEntry, queryModules: collectQueryModules(queryEntry),
  });

  const supplier = page.getByTestId("product-supplier-search");
  const brand = page.getByTestId("product-brand-search");
  const suggestions = (field) => field.locator(".results.visible");
  const numberOfRequests = () => page.evaluate(() => window.requests.length);
  const requestsFor = (term) => page.evaluate((term) => window.requests
    .filter(({ params }) => params.search === term)
    .map(({ url, params, signal }) => ({ url, params, aborted: signal.aborted })), term);
  const result = (id, name) => ({ id, name, state: "ACTIVE" });
  const respond = async (term, matches, ok) => {
    await page.evaluate(({ term, matches, ok }) => window.resolveSearch(term, matches, ok), { term, matches, ok });
    await page.clock.runFor(5);
  };
  const type = (field, value) => field.locator("input").fill(value);
  const choose = (field, name) => suggestions(field).getByText(name, { exact: true }).click();
  const prefix = () => page.getByTestId("id-prefix").textContent();

  await page.clock.runFor(400);
  assert.equal(await numberOfRequests(), 0);
  await supplier.locator("input").focus();
  assert.match(await suggestions(supplier).textContent(), /Escribí al menos 2 caracteres/);
  await type(supplier, "V");
  await page.clock.runFor(400);
  assert.equal(await numberOfRequests(), 0);

  await type(supplier, "XX");
  await page.clock.runFor(200);
  await type(supplier, "VA");
  await page.clock.runFor(299);
  assert.equal(await numberOfRequests(), 0);
  assert.match(await suggestions(supplier).textContent(), /Buscando/);
  await page.clock.runFor(1);
  assert.deepEqual(await requestsFor("VA"), [{
    url: "suppliers",
    params: { state: "ACTIVE", search: "VA", pageNumber: 1, pageSize: 20, sort: undefined, order: undefined, count: false },
    aborted: false,
  }]);
  await respond("VA", [result("VA", "Suministro VA")]);
  await choose(supplier, "Suministro VA");
  await page.clock.runFor(400);
  assert.equal(await numberOfRequests(), 1);
  assert.equal(await prefix(), "VA ");

  await type(supplier, "ma");
  await page.clock.runFor(300);
  assert.equal((await requestsFor("ma")).length, 1);
  await type(supplier, "madera");
  assert.match(await suggestions(supplier).textContent(), /Buscando/);
  assert.ok((await requestsFor("ma")).every(({ aborted }) => aborted));
  await page.clock.runFor(300);
  await respond("madera", [result("MD", "Madera nueva")]);
  await respond("ma", [result("OL", "Respuesta anterior")]);
  assert.match(await suggestions(supplier).textContent(), /Madera nueva/);
  assert.doesNotMatch(await suggestions(supplier).textContent(), /Respuesta anterior/);
  assert.equal(await prefix(), "VA ");

  await type(supplier, "xy");
  await page.clock.runFor(300);
  assert.equal((await requestsFor("xy")).length, 1);
  await type(supplier, "");
  assert.ok((await requestsFor("xy")).every(({ aborted }) => aborted));
  await respond("xy", [result("XY", "Cancelado")]);
  assert.match(await suggestions(supplier).textContent(), /Escribí al menos 2 caracteres/);
  assert.equal(await prefix(), "VA ");

  await type(supplier, "zz");
  await page.clock.runFor(300);
  await respond("zz", []);
  assert.match(await suggestions(supplier).textContent(), /No se encontraron resultados/);
  await type(supplier, "error");
  await page.clock.runFor(300);
  await respond("error", [], false);
  assert.match(await suggestions(supplier).textContent(), /No se pudo realizar la búsqueda/);
  assert.equal(await prefix(), "VA ");
  await supplier.locator(".close.icon").click();
  assert.equal(await prefix(), " ");
  await type(supplier, "VA");
  await page.clock.runFor(305);
  await choose(supplier, "Suministro VA");
  assert.equal((await requestsFor("VA")).length, 1);

  await supplier.locator("input").press("Backspace");
  assert.equal(await prefix(), " ");
  await type(supplier, "VA");
  await page.clock.runFor(305);
  await choose(supplier, "Suministro VA");
  assert.equal((await requestsFor("VA")).length, 1);

  await type(brand, "meta");
  await page.clock.runFor(300);
  await respond("meta", [result("MT", "Marca del Sur")]);
  await choose(brand, "Marca del Sur");
  assert.equal(await prefix(), "VA MT");
  await page.getByTestId("product-id-field").fill("ab12");
  await page.getByTestId("product-name-field").fill("Producto simulado");
  await page.getByRole("button", { name: "Crear" }).click();
  const data = await page.evaluate(() => window.submitted);
  assert.equal(data.id, "VAMTAB12");
  assert.equal(data.name, "Producto simulado");
  assert.ok(!Object.hasOwn(data, "supplier") && !Object.hasOwn(data, "brand"));

  await page.evaluate(() => window.renderAccount("account-b"));
  await type(supplier, "VA");
  await page.clock.runFor(300);
  assert.equal((await requestsFor("VA")).length, 2);
  assert.match(await suggestions(supplier).textContent(), /Buscando/);
});
