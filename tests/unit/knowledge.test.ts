import { describe, expect, it } from "vitest";
import { buildDatabaseEntries, rupiah } from "@/lib/services/knowledge/database-entries";
import { chunkText, contentHash, extractPageLinks, htmlToSections, queryWords, toTsQuery } from "@/lib/services/knowledge/text";

const PAGE = `<!doctype html><html><head><title>Program | Racer Robotic Depok</title>
<meta name="description" content="Kelas robotik &amp; coding untuk TK&ndash;SMA.">
<script>gtag('config', 'x');</script><style>.a{}</style></head>
<body>
<header><nav><a href="index.html">Beranda</a><a href="program.html">Program</a></nav></header>
<main>
  <h1>Program Kelas</h1>
  <h2>Robotik Junior</h2>
  <p>Untuk usia 5&ndash;7 tahun. Belajar merakit robot sederhana.</p>
  <ul><li>Private</li><li>Regular</li></ul>
  <h2>Kontak</h2>
  <p>WhatsApp <a href="https://wa.me/628151658880">0815</a>. <a href="kontak.html#map">Lokasi</a> <a href="/assets/x.pdf">pdf</a> <a href="https://instagram.com/x">ig</a></p>
</main>
<footer>© 2026</footer>
</body></html>`;

describe("knowledge text helpers", () => {
  it("splits a page into sections and drops chrome and scripts", () => {
    const page = htmlToSections(PAGE);
    expect(page.title).toBe("Program | Racer Robotic Depok");
    expect(page.description).toBe("Kelas robotik & coding untuk TK–SMA.");
    // "Program Kelas" has no text of its own, so it is carried into the next heading.
    expect(page.sections[0].heading).toBe("Program Kelas · Robotik Junior");
    expect(page.sections[0].text).toContain("Untuk usia 5–7 tahun.");
    expect(page.sections[0].text).toContain("- Private");
    expect(page.sections[1].heading).toBe("Kontak");
    const all = JSON.stringify(page);
    expect(all).not.toContain("gtag");
    expect(all).not.toContain("Beranda");
    expect(all).not.toContain("© 2026");
  });

  it("finds same-site page links only", () => {
    expect(extractPageLinks(PAGE, "https://racerrobotic.id/program.html").sort()).toEqual([
      "https://racerrobotic.id/index.html",
      "https://racerrobotic.id/kontak.html",
      "https://racerrobotic.id/program.html",
    ]);
  });

  it("chunks long text at paragraph boundaries", () => {
    const text = Array.from({ length: 30 }, (_, i) => `Paragraf ${i} ${"kata ".repeat(20)}`).join("\n\n");
    const chunks = chunkText(text, 500);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 500)).toBe(true);
    expect(chunks.join("\n")).toContain("Paragraf 29");
    expect(chunkText("pendek")).toEqual(["pendek"]);
  });

  it("builds a safe prefix OR tsquery without filler words", () => {
    const words = queryWords("Halo kak, berapa BIAYA kelas Python? (umur 9) & 'drop table'");
    expect(words).toEqual(["biaya", "kelas", "python", "umur", "drop", "table"]);
    expect(toTsQuery(words)).toBe("biaya:* | kelas:* | python:* | umur:* | drop:* | table:*");
    expect(toTsQuery(queryWords("halo kak, terima kasih"))).toBeNull();
    // Nothing that could change the tsquery syntax survives.
    expect(toTsQuery(queryWords("abc:* | !bcd & (cde) <-> 'efg'"))).toBe("abc:* | bcd:* | cde:* | efg:*");
  });

  it("hashes title and content together", () => {
    expect(contentHash("a", "bc")).not.toBe(contentHash("ab", "c"));
    expect(contentHash("x", "y")).toHaveLength(64);
  });
});

describe("knowledge from Racer Academy data", () => {
  const entries = buildDatabaseEntries({
    freeTrialUrl: "https://app.racerrobotic.id/free-trial",
    branches: [{ id: "b1", code: "DPK", name: "Racer Depok", address: "Grand Depok City", city: "Depok", phone: "+628151658880", email: null }],
    courses: [
      {
        code: "ROB-1",
        name: "Robotik Junior",
        description: "Merakit robot.",
        track: "ROBOTICS",
        level: 1,
        minAge: 5,
        maxAge: 7,
        sessionDurationMinutes: 90,
        totalSessions: 12,
        isTrialAvailable: true,
        kitName: "LEGO Spike",
        modules: ["Mengenal motor", "Sensor"],
        plans: [
          { name: "Bulanan", cycle: "MONTHLY", price: "650000.00", sessionsIncluded: 4, termMonths: null, registrationFee: "150000.00", branchCode: null },
          { name: "Bulanan Depok", cycle: "MONTHLY", price: "600000.00", sessionsIncluded: 4, termMonths: null, registrationFee: "0", branchCode: "DPK" },
        ],
      },
    ],
  });
  const byRef = Object.fromEntries(entries.map((e) => [e.sourceRef, e]));

  it("makes one entry per branch, course, the age guide and the trial", () => {
    expect(Object.keys(byRef).sort()).toEqual(["branch:DPK", "branches:list", "course:ROB-1", "programs:by-age", "trial:how"]);
    expect(byRef["branch:DPK"].branchId).toBe("b1");
    expect(byRef["course:ROB-1"].branchId).toBeNull();
  });

  it("states ages, modules and prices in Indonesian", () => {
    const c = byRef["course:ROB-1"].content;
    expect(c).toContain("Usia: 5–7 tahun");
    expect(c).toContain("1. Mengenal motor");
    expect(c).toContain(`Bulanan: ${rupiah(650000)} per bulan, 4 pertemuan, biaya pendaftaran ${rupiah(150000)}, semua cabang`);
    expect(c).toContain("khusus cabang DPK");
    expect(byRef["trial:how"].content).toContain("https://app.racerrobotic.id/free-trial");
  });
});
