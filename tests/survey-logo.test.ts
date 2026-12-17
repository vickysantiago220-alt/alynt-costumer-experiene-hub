import { describe, expect, it } from "vitest";
import { prepareSurveyLogo } from "@/lib/services/survey-logo";

describe("survey logo validation", () => {
  it("accepts a PNG only when the file signature matches its extension and media type", () => {
    const png = Buffer.alloc(24);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png, 0);
    png.write("IHDR", 12, "ascii");
    png.writeUInt32BE(10, 16);
    png.writeUInt32BE(10, 20);

    expect(prepareSurveyLogo("brand.png", "image/png", png)).toMatchObject({
      contentType: "image/png",
      extension: "png",
    });

    expect(() => prepareSurveyLogo("brand.jpg", "image/jpeg", png)).toThrow("Formato de logotipo inválido");
    expect(() => prepareSurveyLogo("brand.png", "image/jpeg", png)).toThrow("Formato de logotipo inválido");
  });

  it("accepts a dimension-checked JPEG using its image frame header", () => {
    const jpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x01, 0x00, 0x01,
      0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00, 0xff, 0xd9,
    ]);
    expect(prepareSurveyLogo("brand.jpeg", "image/jpeg", jpeg)).toMatchObject({
      contentType: "image/jpeg",
      extension: "jpeg",
    });
  });

  it("sanitizes an allowed SVG to a restricted image-only subset", () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path fill="#123456" d="M0 0 L10 10"/></svg>',
    );
    const prepared = prepareSurveyLogo("brand.svg", "image/svg+xml", svg);

    expect(prepared.contentType).toBe("image/svg+xml");
    expect(prepared.bytes.toString()).toContain("<path");
    expect(prepared.bytes.toString()).not.toContain("script");
  });

  it("rejects active SVG elements and external references", () => {
    const activeSvg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const externalSvg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.test/x"/></svg>',
    );

    expect(() => prepareSurveyLogo("active.svg", "image/svg+xml", activeSvg)).toThrow("SVG element is not allowed");
    expect(() => prepareSurveyLogo("external.svg", "image/svg+xml", externalSvg)).toThrow("SVG element is not allowed");
  });

  it("rejects oversized and malformed input", () => {
    expect(() => prepareSurveyLogo("oversized.png", "image/png", Buffer.alloc(2 * 1024 * 1024 + 1)))
      .toThrow("2 MB");
    expect(() => prepareSurveyLogo("invalid.svg", "image/svg+xml", Buffer.from("<svg><path></svg>")))
      .toThrow();
  });
});
