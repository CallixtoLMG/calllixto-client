import { expect, test, type Locator } from "@playwright/test";
import { getE2EAccountApiUrl } from "./support/api";
import { loginAsE2EUser } from "./support/auth";

test("customer suggestions, detail hydration and saved defaults work across Sales and Settings", async ({ page }) => {
  test.setTimeout(150_000);
  page.setDefaultTimeout(10_000);
  const accountApi = new URL(getE2EAccountApiUrl(""));
  const customers = {
    default: { id: "D001", name: "Cliente predeterminado", state: "ACTIVE" },
    draft: { id: "D002", name: "Cliente del borrador", state: "ACTIVE" },
    alpha: { id: "A100", name: "Alfa", state: "ACTIVE" },
    beta: { id: "B200", name: "Beta", state: "ACTIVE" },
    gamma: { id: "G300", name: "Gamma", state: "ACTIVE" },
  };
  const oldDefault = { value: customers.default.id, text: customers.default.name };
  const draftId = "REMOTE-CUSTOMER-DRAFT";
  let budget = {
    id: draftId, state: "DRAFT", customer: { id: customers.draft.id, name: customers.draft.name },
    createdAt: "2026-11-30T12:00:00", expirationOffsetDays: 3,
    paymentMethods: ["Efectivo"], paymentsMade: [],
    products: [{ id: "AABB1", name: "Producto de prueba", price: 20, quantity: 1, rowId: "row", state: "ACTIVE" }],
  };
  let defaultValue = oldDefault;
  const suggestions: URLSearchParams[] = [];
  const details: string[] = [];
  const quickCreates: unknown[] = [];
  const savedBudgets: unknown[] = [];
  const savedSettings: unknown[] = [];
  const heldDetails = new Map<string, () => void>();
  const option = { al: customers.alpha, be: customers.beta, ga: customers.gamma };

  await page.route(`${accountApi.origin}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname.startsWith(accountApi.pathname) ? url.pathname.slice(accountApi.pathname.length) : "";
    const json = (value: object) => route.fulfill({
      json: { statusOk: true, ...value },
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type" },
    });

    if (method === "GET" && path === "settings") return json({ settings: [
      { entity: "GENERAL", paymentMethods: ["Efectivo"] },
      { entity: "BUDGET", defaultPageDateRange: { value: 3 }, defaultsCreate: { state: "PENDING", customer: defaultValue } },
    ] });
    if (method === "GET" && path === `budgets/${draftId}`) return json({ budget });
    if (method === "GET" && path === "customers") {
      suggestions.push(url.searchParams);
      const term = url.searchParams.get("search") as keyof typeof option;
      const item = option[term];
      return json({ customers: item ? [item] : [] });
    }
    if (method === "GET" && path.startsWith("customers/")) {
      const id = path.split("/")[1];
      details.push(id);
      const item = Object.values(customers).find((customer) => customer.id === id);
      if (!item) return json({ statusOk: false });
      if (id === customers.alpha.id || id === customers.gamma.id) {
        await new Promise<void>((resolve) => heldDetails.set(id, resolve));
      }
      return json({ customer: {
        ...item, addresses: [{ address: `Dirección ${item.name}` }], phoneNumbers: [],
      } }).catch(() => {});
    }
    if (method === "POST" && path === "customers") {
      const body = request.postDataJSON();
      quickCreates.push(body);
      return json({ customer: { id: "Q100", name: body.name, state: "ACTIVE" } });
    }
    if (method === "PUT" && path === `budgets/${draftId}`) {
      const body = request.postDataJSON();
      savedBudgets.push(body);
      budget = { ...budget, ...body };
      return json({ budget });
    }
    if (method === "PUT" && path.toLowerCase() === "settings/budgets") {
      const body = request.postDataJSON();
      savedSettings.push(body);
      defaultValue = body.defaultsCreate.customer;
      return json({ settings: body });
    }
    if (["GET", "HEAD", "OPTIONS"].includes(method) || (method === "POST" && url.pathname.endsWith("/validate"))) {
      return route.continue();
    }
    return route.abort();
  });

  await loginAsE2EUser(page);
  const customerSearch = page.getByTestId("budget-customer-search");
  const input = customerSearch.locator("input");
  const address = (value: string) => page.getByText(value, { exact: true });
  const choose = async (field: Locator, term: string, name: string) => {
    await field.locator("input").fill(term);
    await field.locator(".results.visible .result").filter({ hasText: name }).click();
  };

  await page.goto("/ventas/crear");
  await expect(input).toHaveValue(customers.default.name);
  await expect(address(`Dirección ${customers.default.name}`)).toBeVisible();
  expect(details).toEqual([customers.default.id]);
  await input.focus();
  await input.fill("a");
  await page.waitForTimeout(350);
  expect(suggestions).toHaveLength(0);

  await choose(customerSearch, "al", customers.alpha.name);
  await expect.poll(() => heldDetails.has(customers.alpha.id)).toBe(true);
  expect(suggestions.map((params) => Object.fromEntries(params))).toEqual([
    { state: "ACTIVE", search: "al", pageNumber: "1", pageSize: "20", count: "false" },
  ]);
  await choose(customerSearch, "be", customers.beta.name);
  await expect(address("Dirección Beta")).toBeVisible();
  heldDetails.get(customers.alpha.id)?.();
  await input.fill("al");
  await expect(customerSearch.locator(".results.visible .result")).toContainText("Alfa");
  expect(suggestions).toHaveLength(2);
  await input.blur();
  await expect(input).toHaveValue("Beta");
  await expect(address("Dirección Beta")).toBeVisible();

  await choose(customerSearch, "ga", customers.gamma.name);
  await expect.poll(() => heldDetails.has(customers.gamma.id)).toBe(true);
  await customerSearch.locator(".close.icon").click();
  heldDetails.get(customers.gamma.id)?.();
  await expect(input).toHaveValue("");

  await input.fill("Alta rápida de prueba");
  await page.getByRole("button", { name: "Agregar cliente" }).click();
  const modal = page.locator(".ui.modal.visible").filter({ hasText: "Crear cliente" });
  await expect(modal.getByPlaceholder("Martín Bueno")).toHaveValue("Alta rápida de prueba");
  const beforeQuickCreate = suggestions.length;
  await modal.getByPlaceholder("Av. Siempre Viva 742").fill("Dirección del alta");
  await modal.getByRole("button", { name: "Crear", exact: true }).click();
  await expect(input).toHaveValue("Alta rápida de prueba");
  await expect(address("Dirección del alta")).toBeVisible();
  expect(quickCreates).toHaveLength(1);
  expect(details).not.toContain("Q100");
  expect(suggestions).toHaveLength(beforeQuickCreate);

  const beforeDraft = suggestions.length;
  await page.goto(`/ventas/${draftId}/borrador`);
  await expect(input).toHaveValue(customers.draft.name);
  await expect(address("Dirección Cliente del borrador")).toBeVisible();
  expect(suggestions).toHaveLength(beforeDraft);
  await choose(customerSearch, "be", customers.beta.name);
  await expect(address("Dirección Beta")).toBeVisible();
  await page.getByTestId("budget-submit-draft-button").click();
  await expect.poll(() => savedBudgets).toEqual([expect.objectContaining({
    customer: { id: customers.beta.id, name: customers.beta.name },
  })]);

  const beforeSettings = suggestions.length;
  const beforeSettingsDetails = details.length;
  await page.goto("/configuracion?tab=ventas");
  await page.getByText("Al crear una venta", { exact: true }).click();
  const settingsInput = page.getByPlaceholder("A0001", { exact: true });
  const settingsSearch = settingsInput.locator("xpath=ancestor::div[contains(concat(' ', normalize-space(@class), ' '), ' search ')][1]");
  await expect(settingsInput).toHaveValue(oldDefault.text);
  expect(suggestions).toHaveLength(beforeSettings);
  expect(details).toHaveLength(beforeSettingsDetails);
  await choose(settingsSearch, "be", customers.beta.name);
  await expect(settingsInput).toHaveValue("Beta");
  await page.getByTestId("settings-update-button").click();
  await expect.poll(() => savedSettings).toEqual([expect.objectContaining({
    defaultsCreate: expect.objectContaining({
      customer: { id: "B200", value: "B200", key: "B200", text: "Beta", state: "ACTIVE" },
    }),
  })]);
  await settingsSearch.locator(".close.icon").click();
  await expect(settingsInput).toHaveValue("");
});
