const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("MATLAB upstream parser regressions", () => {
  let editor;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-matlab");
    editor = await lumine.workspace.open();
    editor.setGrammar(lumine.grammars.grammarForScopeName("source.matlab"));
  });

  afterEach(() => editor?.destroy());

  async function parse(text, { hasError = false } = {}) {
    editor.setText(text);
    assert.equal(await editor.whenGrammarSettled(), true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    assert.equal(root.hasError, hasError);
    return root;
  }

  it("terminates commands and function signatures at the actual end of input", async () => {
    assert.equal((await parse("close all")).descendantsOfType("command")[0].text, "close all");
    assert.equal(
      (await parse("function f")).descendantsOfType("function_definition")[0].text,
      "function f",
    );
  });

  it("recognizes dotted commands and ranges with more than two colons", async () => {
    const command = await parse("tools.refresh all\n");
    assert.equal(command.descendantsOfType("command")[0].text, "tools.refresh all");

    const assignment = await parse("values = 1:2:3:4;\n");
    const [range] = assignment.descendantsOfType("range");
    assert.deepEqual(
      range.namedChildren.map((node) => node.text),
      ["1", "2", "3", "4"],
    );
  });

  it("recognizes a command continued before its first argument", async () => {
    const root = await parse("load ...\n  file.mat\n");
    const [command] = root.descendantsOfType("command");
    assert.equal(command.descendantsOfType("command_name")[0].text, "load");
    assert.equal(command.descendantsOfType("command_argument")[0].text, "file.mat");
  });

  it("distinguishes a tab-delimited command from an expression with tab padding", async () => {
    const root = await parse("edit\tfile.m\nnumber\t+\t1\n");
    assert.deepEqual(
      root.namedChildren.map((node) => node.type),
      ["command", "binary_operator"],
    );
    const [command] = root.namedChildren;
    assert.equal(command.descendantsOfType("command_argument")[0].text, "file.m");
  });

  it("allows a transpose of end in an index expression", async () => {
    const root = await parse("value = x(end');\n");
    const [transpose] = root.descendantsOfType("postfix_operator");
    assert.equal(transpose.childForFieldName("operand").type, "end_keyword");
  });

  it("keeps a statement after a function's end inside the enclosing function", async () => {
    const root = await parse("function outer\n  function inner\n  end value = 1;\nend\n");
    const [outer] = root.namedChildren;
    const [block] = outer.descendantsOfType("block");
    assert.deepEqual(
      block.namedChildren.map((node) => node.type),
      ["function_definition", "assignment"],
    );
  });

  it("recognizes and highlights a dotted bodyless method name", async () => {
    const root = await parse("classdef Shape\n methods (Abstract)\n r = pkg.Conv(o)\n end\nend\n");
    const [signature] = root.descendantsOfType("function_signature");
    assert.equal(signature.childForFieldName("name").text, "pkg.Conv");
    assert.ok(
      editor
        .scopeDescriptorForBufferPosition([2, 10])
        .getScopesArray()
        .includes("entity.name.function.matlab"),
    );
  });

  it("marks an unclosed block comment at the end of input", async () => {
    assert.equal((await parse("%{\n comment\n%}")).descendantsOfType("comment").length, 1);
    const root = await parse("function f\n%{\n", { hasError: true });
    assert.equal(
      root.children.some((node) => node.type === "%}" && node.isMissing),
      true,
    );
  });

  it("accepts empty property validators and enumeration constructor arguments", async () => {
    const properties = await parse("classdef A\n properties\n value double {} = 1\n end\nend\n");
    const validators = properties.descendantsOfType("validation_functions");
    assert.equal(validators.length, 1);
    assert.deepEqual(validators[0].namedChildren, []);
    const enumeration = await parse("classdef E\n enumeration\n A()\n end\nend\n");
    assert.equal(enumeration.descendantsOfType("enum").length, 1);
  });

  it("keeps a spaced nonconjugate transpose inside its matrix row", async () => {
    const root = await parse("out = [a; k .'];\n");
    const transpose = root.descendantsOfType("postfix_operator")[0];
    assert.equal(transpose.parent.type, "row");
    assert.equal(transpose.childForFieldName("operand").text, "k");
  });

  it("groups comments identically with LF and CRLF line endings", async () => {
    const text = "function f\n% one\n% two\n\n% three\n    % four\nend\n";
    const comments = (root) =>
      root.descendantsOfType("comment").map((node) => node.text.replaceAll("\r\n", "\n"));
    const expected = comments(await parse(text));
    assert.equal(expected.length, 2);
    assert.deepEqual(comments(await parse(text.replaceAll("\n", "\r\n"))), expected);
  });
});
