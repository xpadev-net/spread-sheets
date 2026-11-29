import { test, expect } from "vitest";
import { ValidationStore } from "./ValidationStore.ts";
import { validationMessagesJa } from "./messages.ts";

const A = { row: 0, col: 0 };
const range = { start: A, end: A };
function store(rule: any) {
  const s = new ValidationStore();
  s.setValidation(range, rule);
  return s;
}

test("maxLength counts code points by default", () => {
  const s = store({ type: "text", maxLength: 2 });
  expect(s.evaluate(A, "𠮷😀").ok).toBe(true);
  expect(s.evaluate(A, "𠮷😀a").ok).toBe(false);
});

test("lengthUnit variants", () => {
  expect(store({ type: "text", maxLength: 1, lengthUnit: "utf16" }).evaluate(A, "𠮷").ok).toBe(
    false,
  );
  expect(store({ type: "text", maxLength: 1, lengthUnit: "grapheme" }).evaluate(A, "👨‍👩‍👧").ok).toBe(
    true,
  );
  expect(store({ type: "text", maxLength: 1, lengthUnit: "codepoint" }).evaluate(A, "👨‍👩‍👧").ok).toBe(
    false,
  );
  expect(store({ type: "text", maxLength: 3, lengthUnit: "utf8" }).evaluate(A, "あ").ok).toBe(true);
  expect(store({ type: "text", maxLength: 5, lengthUnit: "utf8" }).evaluate(A, "ああ").ok).toBe(
    false,
  );
});

test("charset detection", () => {
  const cp = store({ type: "text", charset: "cp932" });
  expect(cp.evaluate(A, "山田 太郎ｱ髙﨑①").ok).toBe(true);
  const r = cp.evaluate(A, "😀 ab ﾊ ‐");
  expect(r.ok).toBe(false);
  expect(r.message).toContain("😀");
  const strict = store({ type: "text", charset: "shift_jis" });
  expect(strict.evaluate(A, "山田太郎ｱ").ok).toBe(true);
  expect(strict.evaluate(A, "髙").ok).toBe(false);
  expect(strict.evaluate(A, "①").ok).toBe(false);
});

test("messages can be localized", () => {
  const s = store({ type: "number", min: 1 });
  s.setMessages(validationMessagesJa);
  expect(s.evaluate(A, "x").message).toBe("数値を入力してください");
  expect(s.evaluate(A, 0).message).toBe("1 以上の値を入力してください");
  s.setMessages({ number: () => "custom" });
  expect(s.evaluate(A, "x").message).toBe("custom");
  expect(s.evaluate(A, 0).message).toBe("Value must be >= 1");
});
