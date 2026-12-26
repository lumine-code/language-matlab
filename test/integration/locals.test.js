const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

describe("MATLAB local queries", () => {
  let grammar;
  let editor;

  beforeEach(async () => {
    const pack = await lumine.packages.activatePackage(path.resolve(__dirname, "../.."));
    grammar = pack.grammars.find(({ scopeName }) => scopeName === "source.matlab");
  });

  afterEach(() => editor?.destroy());

  async function captures(source) {
    editor = await lumine.workspace.open();
    editor.setGrammar(grammar);
    editor.setText(source);
    await editor.whenGrammarSettled();
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    assert.equal(root.hasError, false);
    const groups = await editor.getGrammarQueryCaptureGroups("localsQuery");
    return groups.find((group) => group.grammar === grammar).captures;
  }

  it("defines every input parameter once and preserves function scopes and other definitions", async () => {
    const result = await captures(
      "function output = generated(first, second, third)\noutput = first;\nend\nfunction noArguments\nend",
    );
    assert.deepEqual(
      result.filter(({ name }) => name === "definition.parameter").map(({ node }) => node.text),
      ["first", "second", "third"],
    );
    assert.deepEqual(
      result.filter(({ name }) => name === "definition.function").map(({ node }) => node.text),
      ["generated", "noArguments"],
    );
    assert.equal(result.filter(({ name }) => name === "scope").length, 2);
    assert.deepEqual(
      result.filter(({ name }) => name === "definition.var").map(({ node }) => node.text),
      ["output"],
    );
  });

  it("keeps parameter captures local inside a 3000-argument function", async () => {
    const size = 3000;
    const lines = ["function output = generated( ..."];
    for (let i = 0; i < size; i++) lines.push(`  value_${i}${i === size - 1 ? "" : ","} ...`);
    lines.push(")", "output = value_0;", "end");
    const source = lines.join("\n");
    const query = await grammar.getQuery("localsQuery");
    const parser = grammar.createParser(await grammar.getLanguage());
    const tree = await parser.parse(source);
    try {
      assert.equal(tree.rootNode.hasError, false);
      const local = query.captures(tree.rootNode, {
        startPosition: { row: 1500, column: 0 },
        endPosition: { row: 1506, column: 0 },
      });
      const parameters = local.filter(({ name }) => name === "definition.parameter");
      assert.equal(parameters.length, 6);
      assert.equal(
        parameters.every(
          ({ node }) => node.startPosition.row >= 1500 && node.startPosition.row < 1506,
        ),
        true,
      );
      assert.ok(local.length <= 16);
      assert.equal(query.didExceedMatchLimit(), false);
    } finally {
      parser.close();
    }
    const result = await captures(source);
    const parameters = result.filter(({ name }) => name === "definition.parameter");
    assert.equal(parameters.length, size);
    assert.equal(parameters[0].node.text, "value_0");
    assert.equal(parameters.at(-1).node.text, "value_2999");
  });
});
