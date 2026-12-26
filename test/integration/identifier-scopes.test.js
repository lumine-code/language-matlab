const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("MATLAB native identifier scopes", () => {
  let editor;

  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"])
      t.mock.method(lumine.shell, method, async () => {});
    t.mock.method(lumine.application, "openWindow", async () => {});
    const pack = await lumine.packages.activatePackage("language-matlab");
    const grammar = pack.grammars.find((entry) => entry.scopeName === "source.matlab");
    editor = await lumine.workspace.open();
    editor.setGrammar(grammar);
  });

  afterEach(() => editor?.destroy());

  async function scopesFor(source, position) {
    editor.setText(source);
    assert.equal(await editor.whenGrammarSettled(), true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    assert.equal(root.hasError, false);
    return editor.scopeDescriptorForBufferPosition(position).getScopesArray();
  }

  it("keeps assigned variable names out of the type scope", async () => {
    const scopes = await scopesFor("value = 1;\n", [0, 1]);
    assert.ok(scopes.includes("variable.other.matlab"));
    assert.ok(!scopes.includes("support.type.matlab"));
  });

  it("keeps function arguments in the parameter scope", async () => {
    const scopes = await scopesFor(
      "function output = calculate(input)\noutput = input;\nend\n",
      [0, 30],
    );
    assert.ok(scopes.includes("variable.parameter.matlab"));
    assert.ok(!scopes.includes("support.type.matlab"));
  });

  it("retains the class declaration type scope", async () => {
    const scopes = await scopesFor("classdef Widget\nend\n", [0, 10]);
    assert.ok(scopes.includes("support.type.matlab"));
  });
});
