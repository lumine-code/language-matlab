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
    expect(await editor.whenGrammarSettled()).toBe(true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    expect(root.hasError).toBe(hasError);
    return root;
  }

  it("terminates commands and function signatures at the actual end of input", async () => {
    expect((await parse("close all")).descendantsOfType("command")[0].text).toBe("close all");
    expect((await parse("function f")).descendantsOfType("function_definition")[0].text).toBe(
      "function f",
    );
  });

  it("recognizes dotted commands and ranges with more than two colons", async () => {
    const command = await parse("tools.refresh all\n");
    expect(command.descendantsOfType("command")[0].text).toBe("tools.refresh all");

    const assignment = await parse("values = 1:2:3:4;\n");
    const [range] = assignment.descendantsOfType("range");
    expect(range.namedChildren.map((node) => node.text)).toEqual(["1", "2", "3", "4"]);
  });

  it("recognizes a command continued before its first argument", async () => {
    const root = await parse("load ...\n  file.mat\n");
    const [command] = root.descendantsOfType("command");
    expect(command.descendantsOfType("command_name")[0].text).toBe("load");
    expect(command.descendantsOfType("command_argument")[0].text).toBe("file.mat");
  });

  it("distinguishes a tab-delimited command from an expression with tab padding", async () => {
    const root = await parse("edit\tfile.m\nnumber\t+\t1\n");
    expect(root.namedChildren.map((node) => node.type)).toEqual(["command", "binary_operator"]);
    const [command] = root.namedChildren;
    expect(command.descendantsOfType("command_argument")[0].text).toBe("file.m");
  });

  it("allows a transpose of end in an index expression", async () => {
    const root = await parse("value = x(end');\n");
    const [transpose] = root.descendantsOfType("postfix_operator");
    expect(transpose.childForFieldName("operand").type).toBe("end_keyword");
  });

  it("keeps a statement after a function's end inside the enclosing function", async () => {
    const root = await parse("function outer\n  function inner\n  end value = 1;\nend\n");
    const [outer] = root.namedChildren;
    const [block] = outer.descendantsOfType("block");
    expect(block.namedChildren.map((node) => node.type)).toEqual([
      "function_definition",
      "assignment",
    ]);
  });

  it("recognizes and highlights a dotted bodyless method name", async () => {
    const root = await parse("classdef Shape\n methods (Abstract)\n r = pkg.Conv(o)\n end\nend\n");
    const [signature] = root.descendantsOfType("function_signature");
    expect(signature.childForFieldName("name").text).toBe("pkg.Conv");
    expect(editor.scopeDescriptorForBufferPosition([2, 10]).getScopesArray()).toContain(
      "entity.name.function.matlab",
    );
  });

  it("marks an unclosed block comment at the end of input", async () => {
    expect((await parse("%{\n comment\n%}")).descendantsOfType("comment").length).toBe(1);
    const root = await parse("function f\n%{\n", { hasError: true });
    expect(root.children.some((node) => node.type === "%}" && node.isMissing)).toBe(true);
  });

  it("accepts empty property validators and enumeration constructor arguments", async () => {
    const properties = await parse("classdef A\n properties\n value double {} = 1\n end\nend\n");
    const validators = properties.descendantsOfType("validation_functions");
    expect(validators.length).toBe(1);
    expect(validators[0].namedChildren).toEqual([]);
    const enumeration = await parse("classdef E\n enumeration\n A()\n end\nend\n");
    expect(enumeration.descendantsOfType("enum").length).toBe(1);
  });

  it("keeps a spaced nonconjugate transpose inside its matrix row", async () => {
    const root = await parse("out = [a; k .'];\n");
    const transpose = root.descendantsOfType("postfix_operator")[0];
    expect(transpose.parent.type).toBe("row");
    expect(transpose.childForFieldName("operand").text).toBe("k");
  });

  it("groups comments identically with LF and CRLF line endings", async () => {
    const text = "function f\n% one\n% two\n\n% three\n    % four\nend\n";
    const comments = (root) =>
      root.descendantsOfType("comment").map((node) => node.text.replaceAll("\r\n", "\n"));
    const expected = comments(await parse(text));
    expect(expected.length).toBe(2);
    expect(comments(await parse(text.replaceAll("\n", "\r\n")))).toEqual(expected);
  });
});
