import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AsaasCustomerNotification,
  DEFAULT_TEMPLATES,
  matchesTemplate,
  normalizeTemplate,
  templateFromAsaas,
  templatePeriodFor,
  templateUpdates,
} from "./notification-template";

const n = (id: string, event: string, scheduleOffset = 0): AsaasCustomerNotification => ({
  id,
  event,
  enabled: true,
  emailEnabledForProvider: false,
  smsEnabledForProvider: false,
  emailEnabledForCustomer: true,
  smsEnabledForCustomer: true,
  whatsappEnabledForCustomer: false,
  phoneCallEnabledForCustomer: false,
  scheduleOffset,
});

// What Asaas creates for a new customer (the order varies).
const asaas = [
  n("rec", "PAYMENT_RECEIVED"),
  n("od0", "PAYMENT_OVERDUE", 0),
  n("due10", "PAYMENT_DUEDATE_WARNING", 10),
  n("due0", "PAYMENT_DUEDATE_WARNING", 0),
  n("cre", "PAYMENT_CREATED"),
  n("upd", "PAYMENT_UPDATED"),
  n("lin", "SEND_LINHA_DIGITAVEL"),
  n("od7", "PAYMENT_OVERDUE", 7),
];

describe("templatePeriodFor", () => {
  it("weekly, monthly, daily; yearly follows monthly", () => {
    assert.equal(templatePeriodFor("WEEKLY"), "WEEKLY");
    assert.equal(templatePeriodFor("MONTHLY"), "MONTHLY");
    assert.equal(templatePeriodFor("YEARLY"), "MONTHLY");
    assert.equal(templatePeriodFor("DAILY"), "DAILY");
  });
});

describe("templateUpdates", () => {
  const byId = (period: keyof typeof DEFAULT_TEMPLATES) =>
    Object.fromEntries(templateUpdates(DEFAULT_TEMPLATES[period], asaas).map((u) => [u.id, u]));

  it("weekly: warns on the day, nothing days before, reminds every 1 day", () => {
    const u = byId("WEEKLY");
    assert.equal(u.due10.enabled, false);
    assert.equal(u.due10.scheduleOffset, 5);
    assert.equal(u.due0.enabled, true);
    assert.equal(u.due0.whatsappEnabledForCustomer, true);
    assert.equal(u.od7.scheduleOffset, 1);
    assert.equal(u.od7.enabled, true);
    assert.equal(u.cre.whatsappEnabledForCustomer, false);
    assert.equal(u.cre.emailEnabledForProvider, false);
    assert.equal(u.upd.enabled, false);
    assert.equal(u.lin.enabled, false);
  });
  it("monthly: 10 days before and reminds every 3 days", () => {
    const u = byId("MONTHLY");
    assert.equal(u.due10.enabled, true);
    assert.equal(u.due10.scheduleOffset, 10);
    assert.equal(u.od7.scheduleOffset, 3);
    assert.equal(u.cre.emailEnabledForProvider, true);
  });
  it("daily: everything off", () => {
    const u = byId("DAILY");
    for (const update of Object.values(u)) assert.equal(update.enabled, false);
  });
  it("the 'on the day' ones stay at offset 0", () => {
    const u = byId("MONTHLY");
    assert.equal(u.due0.scheduleOffset, 0);
    assert.equal(u.od0.scheduleOffset, 0);
  });
});

describe("templateFromAsaas", () => {
  it("reads the customer's current setting as slots", () => {
    const t = templateFromAsaas(asaas);
    assert.equal(t.DUE_BEFORE?.offset, 10);
    assert.equal(t.OVERDUE_REPEAT?.offset, 7);
    assert.equal(t.CREATED?.customerEmail, true);
    assert.equal(t.CREATED?.customerWhatsapp, false);
  });
});

describe("normalizeTemplate", () => {
  it("fills missing slots with the default and refuses an offset Asaas does not offer", () => {
    const t = normalizeTemplate("MONTHLY", { DUE_BEFORE: { offset: 4, customerEmail: false } });
    assert.equal(t.DUE_BEFORE.offset, 10);
    assert.equal(t.DUE_BEFORE.customerEmail, false);
    assert.deepEqual(t.RECEIVED, DEFAULT_TEMPLATES.MONTHLY.RECEIVED);
  });
  it("no WhatsApp on the boleto line, phone call only on overdue", () => {
    const t = normalizeTemplate("WEEKLY", {
      LINHA: { customerWhatsapp: true },
      CREATED: { customerPhoneCall: true },
    });
    assert.equal(t.LINHA.customerWhatsapp, false);
    assert.equal(t.CREATED.customerPhoneCall, false);
  });
});

describe("matchesTemplate", () => {
  it("the customer already on the template: nothing to apply", () => {
    const t = DEFAULT_TEMPLATES.MONTHLY;
    assert.equal(matchesTemplate({ ...t }, t), true);
  });
  it("a block with every channel off ignores the days", () => {
    const t = DEFAULT_TEMPLATES.WEEKLY;
    assert.equal(matchesTemplate({ ...t, DUE_BEFORE: { ...t.DUE_BEFORE, offset: 10 } }, t), true);
  });
  it("a different channel or days on an active block means apply", () => {
    const t = DEFAULT_TEMPLATES.MONTHLY;
    assert.equal(matchesTemplate({ ...t, CREATED: { ...t.CREATED, customerWhatsapp: true } }, t), false);
    assert.equal(matchesTemplate({ ...t, OVERDUE_REPEAT: { ...t.OVERDUE_REPEAT, offset: 7 } }, t), false);
  });
});
