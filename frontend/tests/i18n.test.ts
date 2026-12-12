import { test } from "node:test";
import assert from "node:assert/strict";
import { DICT, translate } from "../src/lib/i18n-strings.ts";

test("every language has every English key, non-empty", () => {
  const keys = Object.keys(DICT.en);
  for (const lang of ["es", "hi"] as const) {
    for (const k of keys) assert.ok((DICT[lang] as Record<string, string>)[k]?.trim(), `${lang} missing ${k}`);
  }
});

test("variables are filled", () => {
  assert.equal(translate("en", "exam.step", { n: 2, total: 11 }), "Step 2 of 11");
  assert.equal(translate("es", "exam.step", { n: 2, total: 11 }), "Paso 2 de 11");
});
