import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  mapMidtransStatus,
  mapXenditInvoiceStatus,
  midtransSignature,
  mockSignature,
  parseMidtransTime,
} from "@/lib/services/payments/status-map";

describe("Midtrans", () => {
  it("treats capture as final only when fraud check accepts", () => {
    expect(mapMidtransStatus("capture", "accept")).toBe("SUCCEEDED");
    expect(mapMidtransStatus("capture", "challenge")).toBe("PENDING");
    expect(mapMidtransStatus("capture", "deny")).toBe("FAILED");
  });

  it("maps the remaining transaction statuses", () => {
    expect(mapMidtransStatus("settlement")).toBe("SUCCEEDED");
    expect(mapMidtransStatus("pending")).toBe("PENDING");
    expect(mapMidtransStatus("expire")).toBe("EXPIRED");
    expect(mapMidtransStatus("cancel")).toBe("CANCELLED");
    expect(mapMidtransStatus("deny")).toBe("FAILED");
    expect(mapMidtransStatus("refund")).toBe("REFUNDED");
    expect(mapMidtransStatus("something-new")).toBe("PENDING");
  });

  it("computes the documented signature: sha512(order_id + status_code + gross_amount + server_key)", () => {
    const expected = createHash("sha512").update("INV-1" + "200" + "550000.00" + "SB-Mid-server-key").digest("hex");
    expect(midtransSignature("INV-1", "200", "550000.00", "SB-Mid-server-key")).toBe(expected);
    expect(midtransSignature("INV-1", "200", "550001.00", "SB-Mid-server-key")).not.toBe(expected);
  });

  it("parses WIB timestamps", () => {
    expect(parseMidtransTime("2026-11-07 09:30:00")?.toISOString()).toBe("2026-11-07T02:30:00.000Z");
    expect(parseMidtransTime("garbage")).toBeNull();
    expect(parseMidtransTime(undefined)).toBeNull();
  });
});

describe("Xendit", () => {
  it("maps invoice statuses", () => {
    expect(mapXenditInvoiceStatus("PAID")).toBe("SUCCEEDED");
    expect(mapXenditInvoiceStatus("SETTLED")).toBe("SUCCEEDED");
    expect(mapXenditInvoiceStatus("EXPIRED")).toBe("EXPIRED");
    expect(mapXenditInvoiceStatus("PENDING")).toBe("PENDING");
  });
});

describe("mock gateway", () => {
  it("binds the signature to order, status and amount", () => {
    const sig = mockSignature("secret", "ORD-1", "SUCCEEDED", 500_000);
    expect(mockSignature("secret", "ORD-1", "SUCCEEDED", 500_000)).toBe(sig);
    expect(mockSignature("secret", "ORD-1", "SUCCEEDED", 1)).not.toBe(sig);
    expect(mockSignature("other", "ORD-1", "SUCCEEDED", 500_000)).not.toBe(sig);
  });
});
