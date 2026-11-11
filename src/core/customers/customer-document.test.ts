import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toCustomerPrefill, type CustomerDocumentReading } from "./customer-document";

const blank: CustomerDocumentReading = {
  isPersonalDocument: true,
  kind: "cnh",
  name: "",
  cpf: "",
  rg: "",
  birthDate: "",
  driverLicense: "",
  driverLicenseIssuedAt: "",
  driverLicenseValidUntil: "",
  zip: "",
  addressLine: "",
  addressNumber: "",
  complement: "",
  neighborhood: "",
  city: "",
  state: "",
};
const TODAY = "2026-11-11";

describe("toCustomerPrefill", () => {
  it("fills a readable CNH and keeps the license", () => {
    const p = toCustomerPrefill(
      {
        ...blank,
        name: "  CARLOS  DEMO ANDRADE ",
        cpf: "253.220.087-13",
        birthDate: "10/04/1995",
        driverLicense: "01234567890",
        driverLicenseIssuedAt: "2020-01-10",
        driverLicenseValidUntil: "2030-01-10",
      },
      TODAY,
    );
    assert.equal(p.fields.name, "CARLOS DEMO ANDRADE");
    assert.equal(p.fields.document, "25322008713");
    assert.equal(p.fields.birthDate, "1995-04-10");
    assert.deepEqual(p.license, { number: "01234567890", issuedAt: "2020-01-10", validUntil: "2030-01-10" });
    assert.deepEqual(p.review, []);
  });

  it("drops a CPF whose digits don't check out, and an impossible date", () => {
    const p = toCustomerPrefill({ ...blank, cpf: "253.220.087-14", birthDate: "1995-02-30" }, TODAY);
    assert.equal(p.fields.document, undefined);
    assert.equal(p.fields.birthDate, undefined);
    assert.equal(p.review.length, 3, "CPF, birth date, CNH data");
  });

  it("warns about an expired CNH", () => {
    const p = toCustomerPrefill(
      { ...blank, driverLicense: "1", driverLicenseIssuedAt: "2015-01-01", driverLicenseValidUntil: "2025-01-01" },
      TODAY,
    );
    assert.ok(p.license);
    assert.ok(p.review.some((r) => r.includes("venceu em 01/01/2025")));
  });

  it("reads the address of a proof of residence", () => {
    const p = toCustomerPrefill(
      { ...blank, kind: "comprovante", zip: "24130773", addressLine: "Rua Projetada", addressNumber: "177", city: "Niterói", state: "rj" },
      TODAY,
    );
    assert.equal(p.fields.zip, "24130-773");
    assert.equal(p.fields.state, "RJ");
    assert.equal(p.license, null);
    assert.deepEqual(p.review, []);
  });

  it("fills nothing from a non-personal document", () => {
    const p = toCustomerPrefill({ ...blank, isPersonalDocument: false, name: "X" }, TODAY);
    assert.deepEqual(p.fields, {});
    assert.equal(p.review.length, 1);
  });
});
