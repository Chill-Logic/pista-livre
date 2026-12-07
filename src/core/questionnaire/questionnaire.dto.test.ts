import { test } from "node:test";
import assert from "node:assert/strict";
import { qualificationSchema } from "./questionnaire.dto";

const base = { incomeType: "PRIMARY", wantsOwnVehicle: true } as const;

function workAppsError(input: Record<string, unknown>): string | undefined {
  const result = qualificationSchema.safeParse({ ...base, ...input });
  if (result.success) return undefined;
  return result.error.issues.find((i) => i.path[0] === "workApps")?.message;
}

test("app marcado com tempo de app passa", () => {
  assert.equal(workAppsError({ workApps: ["Uber"], appsExperience: "Y1_3" }), undefined);
});

test("ainda não trabalha, sem app marcado, passa", () => {
  assert.equal(workAppsError({ workApps: [], appsExperience: "NONE" }), undefined);
});

test("negação escrita em 'Outro aplicativo' é barrada (caso real)", () => {
  const msg = workAppsError({
    workApps: ["Uber", "Nao trabalho em aplicativo"],
    appsExperience: "LT_6M",
  });
  assert.match(msg ?? "", /escreva só o nome do aplicativo/);
});

test("'nenhum' e 'não' com acento também são barrados", () => {
  assert.ok(workAppsError({ workApps: ["nenhum"], appsExperience: "LT_6M" }));
  assert.ok(workAppsError({ workApps: ["não uso"], appsExperience: "LT_6M" }));
});

test("app marcado + 'ainda não trabalho' é contraditório", () => {
  assert.match(
    workAppsError({ workApps: ["iFood"], appsExperience: "NONE" }) ?? "",
    /desmarque os aplicativos/,
  );
});

test("tempo de app sem nenhum app marcado é contraditório", () => {
  assert.match(
    workAppsError({ workApps: [], appsExperience: "Y1_3" }) ?? "",
    /Marque em quais aplicativos/,
  );
});

test("'Outro' com lixo de 1 caractere é barrado", () => {
  assert.ok(workAppsError({ workApps: ["."], appsExperience: "Y1_3" }));
});

test("app de fora da lista (ex.: InDrive) passa", () => {
  assert.equal(workAppsError({ workApps: ["InDrive"], appsExperience: "M6_12M" }), undefined);
});
