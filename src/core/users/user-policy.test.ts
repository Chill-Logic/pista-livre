import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { STAFF_CAPABILITIES, assertKeepsAnAdmin, staffCapabilities } from "./user-policy";

describe("o que cada perfil pode (servidor manda para a tela)", () => {
  it("administrador pode tudo; agente, nada disso", () => {
    const admin = staffCapabilities({ role: "ADMIN" });
    const agent = staffCapabilities({ role: "AGENT" });
    for (const c of STAFF_CAPABILITIES) {
      assert.equal(admin[c], true, c);
      assert.equal(agent[c], false, c);
    }
  });

  it("último administrador protegido; com outro, liberado", () => {
    assert.throws(() => assertKeepsAnAdmin({ role: "ADMIN" }, "AGENT", 1));
    assert.throws(() => assertKeepsAnAdmin({ role: "ADMIN" }, null, 1));
    assertKeepsAnAdmin({ role: "ADMIN" }, "AGENT", 2);
    assertKeepsAnAdmin({ role: "AGENT" }, null, 1);
  });
});
