import { describe, expect, it } from "vitest";
import {
  contactIdFromWaEngine,
  extractSentMessageId,
  formatContactId,
  fromWaEngineNumber,
  isLidContact,
  isFinalSendStatus,
  isPermanentSendError,
  McpProtocolError,
  parseRpcResponse,
  parseToolResult,
  isOwnNumber,
  parseWaEngineMessages,
  sendResultFailed,
  toWaEngineNumber,
} from "@/lib/services/whatsapp/wa-engine-protocol";

describe("parseRpcResponse", () => {
  it("reads a plain JSON body", () => {
    const res = parseRpcResponse("application/json", '{"jsonrpc":"2.0","id":3,"result":{"ok":true}}', 3);
    expect(res.result).toEqual({ ok: true });
  });

  it("reads the matching event from an SSE stream", () => {
    const sse = [
      "event: message",
      'data: {"jsonrpc":"2.0","method":"notifications/progress"}',
      "",
      "event: message",
      'data: {"jsonrpc":"2.0","id":7,"result":{"content":[]}}',
      "",
    ].join("\n");
    expect(parseRpcResponse("text/event-stream; charset=utf-8", sse, 7).result).toEqual({ content: [] });
  });

  it("fails when no response matches the id", () => {
    expect(() => parseRpcResponse("application/json", '{"jsonrpc":"2.0","id":1,"result":{}}', 2)).toThrowError(McpProtocolError);
  });
});

describe("parseToolResult", () => {
  it("unwraps WA Engine's {result: '<json>'} text content", () => {
    const rows = [{ id: 255, direction: "incoming" }];
    const outcome = parseToolResult({
      content: [{ type: "text", text: JSON.stringify({ result: JSON.stringify(rows) }) }],
    });
    expect(outcome.isError).toBe(false);
    expect(outcome.data).toEqual(rows);
  });

  it("prefers structuredContent and reports isError", () => {
    const outcome = parseToolResult({ content: [{ type: "text", text: "boom" }], structuredContent: { result: "x" }, isError: true });
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toBe("boom");
    expect(outcome.data).toBe("x");
  });
});

describe("phone numbers", () => {
  it("converts between E.164 and WA Engine digits", () => {
    expect(toWaEngineNumber("+628151658880")).toBe("628151658880");
    expect(fromWaEngineNumber("628151658880")).toBe("+628151658880");
    expect(fromWaEngineNumber("")).toBeNull();
    expect(fromWaEngineNumber("123")).toBeNull();
  });

  it("treats 14–15 digit WhatsApp ids (LIDs) as hidden numbers", () => {
    expect(fromWaEngineNumber("60696595296451")).toBeNull();
    expect(contactIdFromWaEngine("166731318341739")).toBe("lid:166731318341739");
    expect(contactIdFromWaEngine("90142790426811")).toBe("lid:90142790426811");
    expect(contactIdFromWaEngine("62812345678901")).toBe("+62812345678901");
    expect(isLidContact("lid:90142790426811")).toBe(true);
    expect(isLidContact("+628151658880")).toBe(false);
    expect(toWaEngineNumber("lid:90142790426811")).toBe("90142790426811");
  });

  it("shows hidden numbers in a readable way", () => {
    expect(formatContactId("lid:90142790426811")).toContain("6811");
    expect(formatContactId("+628151658880")).toBe("+628151658880");
  });
});

describe("parseWaEngineMessages", () => {
  it("maps an incoming row to the SENDER (phone_number), not our own account (sender_phone)", () => {
    const [m] = parseWaEngineMessages([
      {
        id: 255,
        direction: "incoming",
        phone_number: "60696595296451",
        sender_phone: "628151658880",
        sender_name: "HERA BSS",
        body: "",
        status: "received",
        created_at: "2026-12-04T14:52:53+07:00",
      },
    ]);
    expect(m).toMatchObject({ externalId: "255", direction: "incoming", contactPhone: "lid:60696595296451", contactName: "HERA BSS", body: "" });
    expect(m.createdAt.toISOString()).toBe("2026-12-04T07:52:53.000Z");
  });

  it("keeps a real Indonesian sender number as E.164", () => {
    const [m] = parseWaEngineMessages([
      { id: 300, direction: "incoming", phone_number: "6281234567890", sender_phone: "628151658880", body: "Halo" },
    ]);
    expect(m.contactPhone).toBe("+6281234567890");
  });

  it("drops rows without a usable phone or direction", () => {
    expect(
      parseWaEngineMessages([
        { id: 1, direction: "incoming", phone_number: "abc" },
        { id: 2, direction: "weird", phone_number: "628151658880" },
      ]),
    ).toEqual([]);
  });

  it("rejects a non-list payload", () => {
    expect(() => parseWaEngineMessages({ error: "x" })).toThrowError(McpProtocolError);
  });
});

describe("delivery status (shapes seen from WA Engine on 2026-12-04)", () => {
  it("reads the id and 'queued' status from a send result", () => {
    const outcome = parseToolResult({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            result: JSON.stringify({ id: 260, status: "queued", phone_number: "628151658880", created_at: "2026-12-04T15:38:23.205352+07:00" }),
          }),
        },
      ],
    });
    expect(extractSentMessageId(outcome.data)).toBe("260");
    expect(sendResultFailed(outcome.data)).toBeNull();
  });

  it("maps a failed outgoing row with its error to the recipient", () => {
    const [m] = parseWaEngineMessages([
      {
        id: 259,
        direction: "outgoing",
        phone_number: "628151858880",
        sender_phone: null,
        body: "Tes",
        status: "failed",
        created_at: "2026-12-04T15:36:20.329836+07:00",
        error_message: "waweb send error 500: {'error': 'Error: No LID for user'}",
      },
    ]);
    expect(m).toMatchObject({ externalId: "259", direction: "outgoing", contactPhone: "+628151858880", status: "failed" });
    expect(isPermanentSendError(m.errorMessage!)).toBe(true);
  });

  it("knows which statuses are final and which errors are worth a retry", () => {
    expect(isFinalSendStatus("queued")).toBe(false);
    expect(isFinalSendStatus("sending")).toBe(false);
    expect(isFinalSendStatus("sent")).toBe(true);
    expect(isFinalSendStatus("failed")).toBe(true);
    expect(isPermanentSendError("waweb send error 503: timeout")).toBe(false);
  });
});

describe("send results", () => {
  it("finds a message id in common shapes", () => {
    expect(extractSentMessageId({ id: 301 })).toBe("301");
    expect(extractSentMessageId({ message: { message_id: "abc" } })).toBe("abc");
    expect(extractSentMessageId('Message queued, id: 77')).toBe("77");
    expect(extractSentMessageId("sent")).toBeNull();
  });

  it("detects a failure reported inside a successful tool call", () => {
    expect(sendResultFailed({ status: "failed", error_message: "number not on WhatsApp" })).toBe("number not on WhatsApp");
    expect(sendResultFailed({ id: 1, status: "sent" })).toBeNull();
  });
});

describe("outgoing messages sent outside the app", () => {
  it("reads our own number and spots sends to ourselves", () => {
    const [msg] = parseWaEngineMessages([
      { id: 570, direction: "outgoing", phone_number: "628151658880", sender_phone: "08151658880", body: "Tes koneksi", status: "sent", created_at: "2026-12-09T04:02:00Z" },
    ]);
    expect(msg.senderPhone).toBe("08151658880");
    expect(isOwnNumber(msg.contactPhone, msg.senderPhone)).toBe(true);
    expect(isOwnNumber("+6281222336336", "08151658880")).toBe(false);
    expect(isOwnNumber("+6281222336336", null)).toBe(false);
  });
});
