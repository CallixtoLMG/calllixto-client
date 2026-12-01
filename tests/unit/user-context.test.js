const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const babel = require("@babel/core");
const React = require("react");
const { renderToString } = require("react-dom/server");

const loadUserModule = () => {
  const sourcePath = path.join(__dirname, "..", "..", "src", "User.js");
  const source = fs.readFileSync(sourcePath, "utf8");
  const { code } = babel.transformSync(source, {
    filename: sourcePath,
    presets: [[require.resolve("@babel/preset-react"), { runtime: "automatic" }]],
    plugins: [require.resolve("@babel/plugin-transform-modules-commonjs")],
  });

  const loaded = { exports: {} };
  const customRequire = (request) => {
    if (request === "react") return React;
    if (request === "react/jsx-runtime") return require("react/jsx-runtime");
    if (request === "./api/userData") return { getUserData: async () => null };
    if (request === "./services/session") return { setUserData: () => {} };
    return require(request);
  };

  vm.runInNewContext(
    `(function (require, module, exports) { ${code} })`,
    { require: customRequire, module: loaded, exports: loaded.exports }
  )(customRequire, loaded, loaded.exports);

  return loaded.exports;
};

test("useUserContext throws when rendered outside UserProvider", () => {
  const { useUserContext } = loadUserModule();

  const ConsumerWithoutProvider = () => {
    useUserContext();
    return React.createElement("div");
  };

  assert.throws(
    () => renderToString(React.createElement(ConsumerWithoutProvider)),
    /useUserContext must be used within a UserProvider/
  );
});

test("UserProvider exposes the expected initial context shape", () => {
  const { UserProvider, useUserContext } = loadUserModule();

  const Consumer = () => {
    const context = useUserContext();

    assert.equal(Object.keys(context.userData).length, 0);
    assert.equal(context.role, "user");
    assert.equal(typeof context.setUserData, "function");

    return React.createElement("div");
  };

  renderToString(
    React.createElement(UserProvider, null, React.createElement(Consumer))
  );
});

test("Callixto session fits in a browser cookie without losing the selected account", () => {
  const sourcePath = path.join(__dirname, "..", "..", "src", "services", "session.js");
  const { code } = babel.transformSync(fs.readFileSync(sourcePath, "utf8"), {
    filename: sourcePath,
    plugins: [require.resolve("@babel/plugin-transform-modules-commonjs")],
  });
  const cookies = new Map();
  const document = {
    get cookie() { return [...cookies].map(([key, value]) => `${key}=${value}`).join("; "); },
    set cookie(text) {
      const entry = text.split(";")[0];
      if (Buffer.byteLength(entry) > 4096) return;
      const separator = entry.indexOf("=");
      cookies.set(entry.slice(0, separator), entry.slice(separator + 1));
    },
  };
  const loaded = { exports: {} };
  vm.runInNewContext(code, {
    exports: loaded.exports, document, window: { atob, btoa, location: { protocol: "http:" } }, TextEncoder, TextDecoder,
    require: (request) => request === "@/roles"
      ? { isCallixtoUser: (role) => role === "callixto" }
      : { USER_DATA_KEY: "userData", SELECTED_ACCOUNT_KEY: "selectedAccountId" },
  });
  const session = loaded.exports;
  const selected = { id: "large", details: "x".repeat(900) };
  const user = {
    role: "callixto",
    profile: "x".repeat(1700),
    selectedAccount: selected,
    accounts: { items: [{ id: "default" }, selected] },
  };
  assert.ok(Buffer.from(JSON.stringify(user)).toString("base64").length > 4096);
  session.setSelectedAccountId(selected.id);
  session.setUserData(user);

  assert.equal(session.getSelectedAccountId(), selected.id);
  assert.equal(session.getUserData().accounts.items[1].id, selected.id);
  assert.equal(session.getUserData().selectedAccount, undefined);
  assert.equal(user.selectedAccount, selected);
});
