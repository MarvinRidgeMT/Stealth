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

test("the disclaimer is translated exactly as approved, and the English one is unchanged", () => {
  assert.equal(DICT.en.disclaimer, "MotorPrint measures movement. It does not diagnose or give medication advice. Share results with your clinician.");
  assert.equal(DICT.es.disclaimer, "MotorPrint mide el movimiento. No diagnostica ni da consejos sobre medicamentos. Comparta los resultados con su médico.");
  assert.match(DICT.hi.disclaimer, /निदान नहीं करता/);
  assert.match(DICT.hi.disclaimer, /दवा/);
});

test("every {variable} in English is also in es and hi", () => {
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
  for (const [k, en] of Object.entries(DICT.en)) {
    for (const lang of ["es", "hi"] as const) assert.equal(vars((DICT[lang] as Record<string, string>)[k]), vars(en), `${lang} ${k}`);
  }
});

test("a variable used twice is filled both times", () => {
  const s = translate("en", "exam.wrongHand", { seen: "left hand", selected: "right hand" });
  assert.ok(!s.includes("{selected}"), s);
});
