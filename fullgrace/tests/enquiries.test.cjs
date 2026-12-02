const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function setup(result) {
  const calls = [];
  const events = new EventTarget();
  let state;
  let cleanup;
  const query = {};
  for (const method of ["update", "in", "eq", "select", "order", "single"]) {
    query[method] = (...args) => { calls.push([method, ...args]); return query; };
  }
  query.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync("lib/admin-data.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, {
    exports, Event, window: events,
    require(name) {
      if (name === "./report-headings") return { defaultReportHeadings: {} };
      if (name === "react") return {
        useState(initial) { state = initial; return [state, (value) => { state = value; }]; },
        useEffect(effect) { cleanup = effect(); },
      };
      if (name === "@/lib/supabase/client") return { createClient: () => ({ from: () => query }) };
      if (name === "@/lib/mock") return {};
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { api: exports, calls, events, state: () => state, cleanup: () => cleanup?.() };
}

test("mark read persists selected unread records and notifies subscribers", async () => {
  const { api, calls, events } = setup({ data: [{ id: "new-id" }], error: null });
  let notified = 0;
  events.addEventListener("fullgrace-enquiries-changed", () => notified++);
  await api.markEnquiriesRead(["new-id", "archived-id"]);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ["update", { status: "read" }], ["in", "id", ["new-id", "archived-id"]],
    ["eq", "status", "new"], ["select", "id"],
  ]);
  assert.equal(notified, 1);
});

test("failed and zero-row saves reject without announcing success", async () => {
  for (const result of [{ data: null, error: new Error("Denied") }, { data: [], error: null }]) {
    const { api, events } = setup(result);
    let notified = false;
    events.addEventListener("fullgrace-enquiries-changed", () => { notified = true; });
    await assert.rejects(api.markEnquiriesRead(["id"]));
    assert.equal(notified, false);
  }
});

test("empty selection does not write", async () => {
  const { api, calls } = setup({ data: [], error: null });
  await api.markEnquiriesRead([]);
  assert.equal(calls.length, 0);
});

test("empty inbox stays empty and mounted subscribers refresh after changes", async () => {
  const fixture = setup({ data: [], error: null });
  assert.equal(fixture.api.useEnquiries().length, 0);
  await new Promise(setImmediate);
  assert.equal(fixture.state().length, 0);
  fixture.events.dispatchEvent(new Event("fullgrace-enquiries-changed"));
  await new Promise(setImmediate);
  assert.equal(fixture.calls.filter(([method]) => method === "order").length, 2);
  fixture.cleanup();
  fixture.events.dispatchEvent(new Event("fullgrace-enquiries-changed"));
  assert.equal(fixture.calls.filter(([method]) => method === "order").length, 2);
});
