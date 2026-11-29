import { describe, expect, it } from "vitest";
import { normalizers } from "./normalize.ts";

describe("normalizers", () => {
  it("trimNfkc", () => {
    expect(normalizers.trimNfkc("　ＡＢＣ１２３ ")).toBe("ABC123");
  });
  it("collapseWhitespace and removeWhitespace", () => {
    expect(normalizers.collapseWhitespace("a \n　b")).toBe("a b");
    expect(normalizers.removeWhitespace(" 03 1234 ")).toBe("031234");
  });
  it("unifyHyphens", () => {
    expect(normalizers.unifyHyphens("123ー4567−89")).toBe("123-4567-89");
  });
  it("compose", () => {
    expect(normalizers.compose(normalizers.nfkc, normalizers.unifyHyphens)("１２３－４５")).toBe(
      "123-45",
    );
  });
});
