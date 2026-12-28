import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { allowsReimbursement, type MaintenanceRule, type Rental } from "./rental.entity";
import { RentalService } from "./rental.service";

describe("pode pedir reembolso", () => {
  it("empresa arca: sempre; cliente cuida do óleo: só com o check ligado", () => {
    assert.equal(allowsReimbursement({ maintenanceRule: "COMPANY", reimbursementAllowed: false }), true);
    assert.equal(allowsReimbursement({ maintenanceRule: "CUSTOMER_OIL", reimbursementAllowed: false }), false);
    assert.equal(allowsReimbursement({ maintenanceRule: "CUSTOMER_OIL", reimbursementAllowed: true }), true);
  });

  it("trocar a regra: nasce desligado, omitido mantém, e a volta para a empresa zera", async () => {
    const state: { maintenanceRule: MaintenanceRule; reimbursementAllowed: boolean } = {
      maintenanceRule: "COMPANY",
      reimbursementAllowed: false,
    };
    const service = Object.create(RentalService.prototype) as RentalService;
    Object.assign(service, {
      getById: async () => ({ ...state }) as Rental,
      repo: {
        setMaintenanceRule: async (_id: string, maintenanceRule: MaintenanceRule, reimbursementAllowed: boolean) => {
          Object.assign(state, { maintenanceRule, reimbursementAllowed });
          return { ...state } as Rental;
        },
      },
    });

    await service.setMaintenanceRule("r", "CUSTOMER_OIL");
    assert.equal(state.reimbursementAllowed, false);
    await service.setMaintenanceRule("r", "CUSTOMER_OIL", true);
    assert.equal(state.reimbursementAllowed, true);
    await service.setMaintenanceRule("r", "CUSTOMER_OIL");
    assert.equal(state.reimbursementAllowed, true);
    await service.setMaintenanceRule("r", "COMPANY", true);
    assert.equal(state.reimbursementAllowed, false);
  });
});
