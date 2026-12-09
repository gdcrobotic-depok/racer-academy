import { describe, expect, it } from "vitest";
import { normalizeName, numbersForHiddenIds, phoneFromName, uniqueNameMatch } from "@/lib/services/whatsapp/contact-match";
import { contactIdFromWaEngine } from "@/lib/services/whatsapp/wa-engine-protocol";

describe("hidden WhatsApp ids", () => {
  it("never mistakes a LID for a foreign phone number", () => {
    expect(contactIdFromWaEngine("4935068422207")).toBe("lid:4935068422207");
    expect(contactIdFromWaEngine("6281584782888")).toBe("+6281584782888");
  });

  it("reads a number shown as the display name", () => {
    expect(phoneFromName("+62 857-1555-9386")).toBe("+6285715559386");
    expect(phoneFromName("Rizki")).toBeNull();
    expect(phoneFromName("453p")).toBeNull();
  });

  it("ignores titles and emoji in names", () => {
    expect(normalizeName("ayah/bunda Rio Anugrah 😊")).toBe("rio anugrah");
  });

  it("matches only a unique full name", () => {
    const people = [
      { name: "ayah/bunda Rio Anugrah", phone: "+6281" },
      { name: "Rio Anugrah", phone: "+6281" },
      { name: "Khoirun Nisa", phone: "+6282" },
      { name: "Khoirun Nisa", phone: "+6283" },
      { name: "Erna", phone: "+6284" },
    ];
    expect(uniqueNameMatch("Rio Anugrah", people)).toBe("+6281");
    expect(uniqueNameMatch("Khoirun Nisa", people)).toBeNull(); // two families
    expect(uniqueNameMatch("Erna", people)).toBeNull(); // one word
    expect(uniqueNameMatch(".", people)).toBeNull();
  });
});

describe("numbers reported by WA Engine", () => {
  it("pairs a hidden id with the one number reported for its messages", () => {
    const map = numbersForHiddenIds([
      { storedId: "lid:191834831724577", reported: "+6281584782888" },
      { storedId: "lid:191834831724577", reported: "lid:191834831724577" }, // older row, still hidden
      { storedId: "lid:184361672560731", reported: "+6281510112420" },
      { storedId: "lid:184361672560731", reported: "+6281200000000" }, // conflicting: skip
      { storedId: "+6281111021021", reported: "+6281111021021" }, // already a phone
      { storedId: null, reported: "+6281342910543" },
    ]);
    expect([...map]).toEqual([["lid:191834831724577", "+6281584782888"]]);
  });
});
