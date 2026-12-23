import { describe, expect, it } from "vitest";
import {
  AI_SOURCE_URLS,
  auditImage,
  createSampleFiles,
  detectAiGenerated,
  ENFORCEMENT_DATE,
  formatAuditReport,
  MAX_FILE_BYTES,
  type ParsedImage,
  parseImageMetadata,
  summarizeAudits,
} from "./logic";

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function ascii(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) out[index] = text.charCodeAt(index);
  return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const length = data.length;
  const header = new Uint8Array(8);
  header[0] = (length >>> 24) & 0xff;
  header[1] = (length >>> 16) & 0xff;
  header[2] = (length >>> 8) & 0xff;
  header[3] = length & 0xff;
  header.set(ascii(type), 4);
  return concat([header, data, new Uint8Array([0, 0, 0, 0])]);
}

function makePng(
  width: number,
  height: number,
  chunks: Array<[string, Uint8Array]> = [],
): Uint8Array {
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return concat([
    signature,
    pngChunk("IHDR", ihdr),
    ...chunks.map(([type, data]) => pngChunk(type, data)),
    pngChunk("IEND", new Uint8Array(0)),
  ]);
}

function itxtXmp(xml: string): [string, Uint8Array] {
  return [
    "iTXt",
    concat([
      ascii("XML:com.adobe.xmp\u0000"),
      new Uint8Array([0, 0, 0, 0]),
      new TextEncoder().encode(xml),
    ]),
  ];
}

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const length = payload.length + 2;
  return concat([new Uint8Array([0xff, marker, (length >> 8) & 0xff, length & 0xff]), payload]);
}

function makeJpegWithSof(width: number, height: number, extra: Uint8Array[] = []): Uint8Array {
  const sof = new Uint8Array(15);
  sof[0] = 8;
  sof[1] = (height >> 8) & 0xff;
  sof[2] = height & 0xff;
  sof[3] = (width >> 8) & 0xff;
  sof[4] = width & 0xff;
  sof[5] = 3;
  sof[6] = 1;
  sof[7] = 0x11;
  sof[9] = 2;
  sof[10] = 0x11;
  sof[12] = 3;
  sof[13] = 0x11;
  return concat([
    new Uint8Array([0xff, 0xd8]),
    ...extra,
    jpegSegment(0xc0, sof),
    new Uint8Array([0xff, 0xd9]),
  ]);
}

function baseParsed(overrides: Partial<ParsedImage> = {}): ParsedImage {
  return {
    format: "jpeg",
    formatLabel: "JPEG",
    width: 1600,
    height: 1600,
    byteSize: 250_000,
    facts: [],
    hasExif: false,
    hasXmp: false,
    hasIptc: false,
    hasC2pa: false,
    hasJumbf: false,
    hasIcc: false,
    hasThumbnail: false,
    hasOrientation: false,
    digitalSourceType: null,
    parseNotes: [],
    truncated: false,
    ...overrides,
  };
}

describe("shopping image metadata parser", () => {
  it("parses the sample JPEG with GPS, device serials, and AI provenance", () => {
    const sample = createSampleFiles()[0];
    expect(sample).toBeDefined();
    if (!sample) return;
    const parsed = parseImageMetadata(sample.bytes);

    expect(parsed.format).toBe("jpeg");
    expect(parsed.width).toBe(640);
    expect(parsed.height).toBe(480);
    expect(parsed.hasExif).toBe(true);
    expect(parsed.hasXmp).toBe(true);
    expect(parsed.hasOrientation).toBe(true);
    expect(parsed.digitalSourceType).toBe("trainedAlgorithmicMedia");
    expect(parsed.hasC2pa).toBe(false);

    const byTag = new Map(parsed.facts.map((fact) => [`${fact.group}:${fact.tag}`, fact]));
    expect(byTag.get("GPS:GPSLatitude")?.value).toContain("37.77500");
    expect(byTag.get("GPS:GPSLongitude")?.value).toContain("-122.41944");
    expect(byTag.get("EXIF:Make")?.value).toBe("PhoneCam");
    expect(byTag.get("EXIF:BodySerialNumber")?.value).toBe("SN-8842-ALPHA");
    expect(byTag.get("XMP:dc:creator")?.value).toBe("Studio Aimé");
    expect(byTag.get("XMP:Iptc4xmpExt:DigitalSourceType")?.category).toBe("ai");
    expect(detectAiGenerated(parsed)).toBe(true);
  });

  it("parses the sample PNG without AI provenance and keeps Unicode creator text", () => {
    const sample = createSampleFiles()[1];
    expect(sample).toBeDefined();
    if (!sample) return;
    const parsed = parseImageMetadata(sample.bytes);

    expect(parsed.format).toBe("png");
    expect(parsed.width).toBe(1500);
    expect(parsed.height).toBe(1500);
    expect(parsed.hasXmp).toBe(true);
    expect(parsed.digitalSourceType).toBeNull();
    expect(
      parsed.facts.some((fact) => fact.tag === "dc:creator" && fact.value === "Maya Chen"),
    ).toBe(true);
    expect(parsed.facts.some((fact) => fact.tag === "City" && fact.value === "Toronto")).toBe(true);
    expect(detectAiGenerated(parsed)).toBe(false);
  });

  it("reads AI provenance from an XMP element and detects contact details in it", () => {
    const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"><Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/compositeSynthetic</Iptc4xmpExt:DigitalSourceType><dc:creator><rdf:Seq><rdf:li>ops@example.com</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>`;
    const bytes = makePng(800, 800, [itxtXmp(xmp)]);
    const parsed = parseImageMetadata(bytes);

    expect(parsed.digitalSourceType).toBe("compositeSynthetic");
    expect(detectAiGenerated(parsed)).toBe(true);
    const contact = parsed.facts.find((fact) => fact.category === "contact");
    expect(contact?.severity).toBe("high");

    const audit = auditImage("ai.png", parsed, {
      aiGenerated: true,
      aiSourceType: "compositeSynthetic",
    });
    expect(audit.checks.find((check) => check.id === "ai-provenance")?.status).toBe("pass");
    expect(audit.blockingIssues).toContain("Contact details found in metadata");
  });

  it("detects a C2PA manifest in a JPEG APP11 segment", () => {
    const payload = concat([ascii("JP\u0000\u0000jumbc2pa.claimc2pa.actions"), new Uint8Array(64)]);
    const bytes = makeJpegWithSof(900, 900, [jpegSegment(0xeb, payload)]);
    const parsed = parseImageMetadata(bytes);

    expect(parsed.hasC2pa).toBe(true);
    expect(parsed.hasJumbf).toBe(true);
    expect(parsed.facts.some((fact) => fact.group === "C2PA" && fact.tag === "Manifest")).toBe(
      true,
    );
    expect(detectAiGenerated(parsed)).toBe(false);

    const audit = auditImage("c2pa.jpg", parsed);
    expect(audit.checks.find((check) => check.id === "ai-provenance")?.status).toBe("pass");
    expect(audit.hasAiProvenance).toBe(true);
  });

  it("handles empty, malformed, and truncated payloads without throwing", () => {
    const empty = parseImageMetadata(new Uint8Array(0));
    expect(empty.format).toBe("unknown");
    expect(empty.parseNotes.some((note) => note.includes("empty"))).toBe(true);

    const garbage = parseImageMetadata(new TextEncoder().encode("not an image \u0000\u0001\u0002"));
    expect(garbage.format).toBe("unknown");
    expect(garbage.byteSize).toBeGreaterThan(0);

    const truncatedJpeg = parseImageMetadata(
      new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x40, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]),
    );
    expect(truncatedJpeg.format).toBe("jpeg");

    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const hugeChunk = new Uint8Array([0x7f, 0xff, 0xff, 0xff, 0x49, 0x48, 0x44, 0x52]);
    const truncatedPng = parseImageMetadata(concat([pngHeader, hugeChunk]));
    expect(truncatedPng.truncated).toBe(true);
    expect(truncatedPng.format).toBe("png");
  });
});

describe("google shopping audit rules", () => {
  it("fails the 499 px size and passes exactly 500 px", () => {
    const below = auditImage("small.png", parseImageMetadata(makePng(499, 500)));
    expect(below.checks.find((check) => check.id === "dimension")?.status).toBe("fail");
    expect(below.checks.find((check) => check.id === "dimension")?.detail).toContain(
      ENFORCEMENT_DATE,
    );

    const exact = auditImage("exact.png", parseImageMetadata(makePng(500, 500)));
    expect(exact.checks.find((check) => check.id === "dimension")?.status).toBe("pass");
    expect(exact.checks.find((check) => check.id === "dimension")?.detail).toContain("1500");
  });

  it("enforces the 64 megapixel and 16 MB limits at the boundary", () => {
    const atLimit = auditImage(
      "big.jpg",
      baseParsed({ width: 8000, height: 8000, byteSize: MAX_FILE_BYTES }),
    );
    expect(atLimit.checks.find((check) => check.id === "megapixels")?.status).toBe("pass");
    expect(atLimit.checks.find((check) => check.id === "file-size")?.status).toBe("pass");

    const over = auditImage(
      "over.jpg",
      baseParsed({ width: 8001, height: 8000, byteSize: MAX_FILE_BYTES + 1 }),
    );
    expect(over.checks.find((check) => check.id === "megapixels")?.status).toBe("fail");
    expect(over.checks.find((check) => check.id === "file-size")?.status).toBe("fail");
  });

  it("marks unsupported formats as failing", () => {
    const audit = auditImage("notes.txt", parseImageMetadata(ascii("plain text file")));
    expect(audit.checks.find((check) => check.id === "format")?.status).toBe("fail");
    expect(audit.blockingIssues).toContain("Unsupported image format");
  });

  it("requires provenance metadata on AI-flagged images and builds the add-tag command", () => {
    const sample = createSampleFiles()[1];
    if (!sample) return;
    const parsed = parseImageMetadata(sample.bytes);
    const audit = auditImage("ai-shot.png", parsed, {
      aiGenerated: true,
      aiSourceType: "compositeSynthetic",
    });

    expect(audit.checks.find((check) => check.id === "ai-provenance")?.status).toBe("fail");
    expect(audit.blockingIssues).toContain("AI provenance metadata is missing");
    const commandText = audit.cleanup.commands.map((command) => command.command).join("\n");
    expect(commandText).toContain(AI_SOURCE_URLS.compositeSynthetic);
    expect(audit.cleanup.verificationCommand).toContain("DigitalSourceType");
  });
});

describe("selective exiftool cleanup commands", () => {
  it("keeps AI provenance on the sample JPEG and restores rotation", () => {
    const sample = createSampleFiles()[0];
    if (!sample) return;
    const parsed = parseImageMetadata(sample.bytes);
    const audit = auditImage(sample.name, parsed, { aiGenerated: true });
    const commandText = audit.cleanup.commands.map((command) => command.command).join("\n");

    expect(audit.cleanup.mode).toBe("selective");
    expect(commandText).toContain('"-gps:all="');
    expect(commandText).toContain('"-xmp:gps*="');
    expect(commandText).toContain('"-exif:all="');
    expect(commandText).toContain("-tagsfromfile @ -Orientation");
    expect(commandText).toContain('"hero-jacket-sf.jpg"');
    expect(commandText).not.toContain("-jumbf:all=");
    expect(commandText).not.toContain('"-xmp:all="');
    expect(commandText).not.toContain("-all=");
    expect(audit.cleanup.verificationCommand).toContain('"hero-jacket-sf.jpg"');
  });

  it("recommends a full strip for non-AI images and quotes special filenames", () => {
    const fileName = "Été jacket (1).png";
    const parsed = parseImageMetadata(makePng(1200, 1200));
    parsed.facts = [
      {
        group: "EXIF",
        tag: "Make",
        value: "PhoneCam",
        category: "device",
        severity: "medium",
        note: "Camera make.",
      },
    ];
    parsed.hasOrientation = true;
    parsed.hasIcc = true;
    const audit = auditImage(fileName, parsed, { aiGenerated: false });

    expect(audit.cleanup.mode).toBe("full-recommended");
    const full = audit.cleanup.commands[0]?.command ?? "";
    expect(full).toContain("-all=");
    expect(full).toContain("-tagsfromfile @ -Orientation -ICC_Profile");
    expect(full).toContain(`"${fileName}"`);
    expect(audit.cleanup.verificationCommand).toBeNull();
  });

  it("emits no cleanup commands for clean images and flags missing AI tags only", () => {
    const clean = auditImage("clean.png", parseImageMetadata(makePng(1500, 1500)), {
      aiGenerated: false,
    });
    expect(clean.cleanup.mode).toBe("none");
    expect(clean.cleanup.commands).toEqual([]);
    expect(clean.blockingIssues).toEqual([]);

    const cleanAi = auditImage("clean-ai.png", parseImageMetadata(makePng(1500, 1500)), {
      aiGenerated: true,
      aiSourceType: "algorithmicMedia",
    });
    expect(cleanAi.cleanup.commands).toHaveLength(1);
    expect(cleanAi.cleanup.commands[0]?.command).toContain(AI_SOURCE_URLS.algorithmicMedia);
  });

  it("writes a full report and summary counts", () => {
    const audits = createSampleFiles().map((sample, index) =>
      auditImage(sample.name, parseImageMetadata(sample.bytes), {
        aiGenerated: index === 0,
      }),
    );
    const summary = summarizeAudits(audits);
    expect(summary.files).toBe(2);
    expect(summary.gpsLeaks).toBe(1);
    expect(summary.dimensionFails).toBe(1);
    expect(summary.blocking).toBeGreaterThanOrEqual(1);

    const report = formatAuditReport(audits);
    expect(report).toContain("GOOGLE SHOPPING IMAGE METADATA AUDIT");
    expect(report).toContain("BATCH SUMMARY");
    expect(report).toContain("hero-jacket-sf.jpg");
    expect(report).toContain("keep AI provenance tags");
    expect(report).toContain("Never remove AI provenance");
    expect(formatAuditReport([])).toBe("");
  });
});
