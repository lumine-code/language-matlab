const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { Point } = require("lumine");

const HIGHLIGHTS_PATH = path.join(__dirname, "../..", "grammars", "matlab-highlights.scm");

// Asserts the scopes the grammar actually produces, using the fixture beside
// this file. `runGrammarTests` reads `<- scope` and `^ scope` assertions out of
// the fixture's own comments, so the fixture is the readable spec.
//
// A fixture whose assertions never run still reports green, so break one
// expected scope and confirm this fails before trusting it.

describe("MATLAB Tree-sitter grammar", () => {
  let editor;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-matlab");
  });

  afterEach(() => editor?.destroy());

  it("tokenizes the fixture", async () => {
    await runGrammarTests(path.join(__dirname, "../../spec/fixtures", "sample.m"), /%/);
  });

  it("keeps function parameters local inside a 6000-argument signature", async () => {
    const query = fs.readFileSync(HIGHLIGHTS_PATH, "utf8");
    assert.doesNotMatch(query, /\(function_arguments\s+\(identifier\)/);
    assert.ok(query.includes("(#is? test.childOfType function_arguments)"));

    const lines = ["function output = generated( ..."];
    for (let index = 0; index < 6000; index++) {
      lines.push(`  value_${index}${index === 5999 ? "" : ","} ...`);
    }
    lines.push(")", "output = 1;", "end");
    editor = await lumine.workspace.open("parameter-locality.m");
    editor.setText(lines.join("\r\n"));
    const languageMode = editor.getBuffer().languageMode;
    await languageMode.ready;
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    assert.equal(root.hasError, false);
    assert.ok(
      editor
        .scopeDescriptorForBufferPosition([1, 2])
        .getScopesArray()
        .includes("variable.parameter.matlab"),
    );

    const startRow = 2998;
    const endRow = startRow + 6;
    const highlights = await editor.getGrammar().getQuery("highlightsQuery");
    const captures = highlights.captures(root, {
      startPosition: new Point(startRow, 0),
      endPosition: new Point(endRow, 0),
    });
    assert.ok(captures.length <= 48);
    assert.equal(
      captures
        .filter(({ name }) => name === "variable.parameter.matlab")
        .every(({ node }) => node.startPosition.row >= startRow && node.startPosition.row < endRow),
      true,
    );
  });
});
