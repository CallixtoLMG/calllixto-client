const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const file = path.join(__dirname, "../../src/components/customers/customerSelection.js");
const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const exportsForTest = {};
vm.runInNewContext(outputText, { exports: exportsForTest }, { filename: file });
const {
  getCustomerSelectionId, getCustomerSelectionLabel, hasBudgetCustomerFields,
  resolveBudgetCustomer, toDefaultCustomerOption,
} = exportsForTest;
const plain = (value) => JSON.parse(JSON.stringify(value));

test("Settings keeps its option shape and displays labels from old values or an ID lookup", () => {
  const detail = { id: "A0001", name: "Cliente", state: "ACTIVE" };
  const option = toDefaultCustomerOption(detail);
  assert.deepEqual(plain(option), { id: "A0001", state: "ACTIVE", key: "A0001", value: "A0001", text: "Cliente" });
  assert.equal(getCustomerSelectionLabel({ value: "A0001", text: "Guardado" }, detail), "Guardado");
  assert.equal(getCustomerSelectionLabel("A0001", detail), "Cliente");
  assert.equal(getCustomerSelectionLabel("A0002", detail), "A0002");
  assert.equal(getCustomerSelectionLabel({ id: "A0001", name: "Guardado" }), "Guardado");
  assert.equal(getCustomerSelectionId(null), undefined);
});

test("Budget hydration preserves snapshot contacts, uses the matching state and handles absent contact fields", () => {
  const addresses = [{ address: "Guardada" }];
  const snapshot = { id: "A0001", name: "Cliente de borrador", state: "ACTIVE", addresses };
  assert.equal(hasBudgetCustomerFields(snapshot), false);
  const hydrated = resolveBudgetCustomer(snapshot, { id: "A0001", state: "INACTIVE", addresses: [] });
  assert.equal(hydrated.addresses, addresses);
  assert.deepEqual(plain(hydrated.phoneNumbers), []);
  assert.equal(hydrated.state, "INACTIVE");
  assert.equal(hydrated.name, snapshot.name);
  assert.equal(hasBudgetCustomerFields(hydrated), true);
  assert.equal(hasBudgetCustomerFields({ ...snapshot, phoneNumbers: [] }), true);
});

test("A late customer detail cannot replace a new selection or reselect after clear", () => {
  const late = { id: "A0001", name: "Anterior", state: "INACTIVE", addresses: [{ address: "Anterior" }] };
  const next = resolveBudgetCustomer({ value: "A0002", text: "Actual", state: "ACTIVE" }, late);
  assert.equal(next.id, "A0002");
  assert.equal(next.name, "Actual");
  assert.equal(next.state, "ACTIVE");
  assert.equal(next.addresses, undefined);
  assert.equal(resolveBudgetCustomer(null, late), null);
});
