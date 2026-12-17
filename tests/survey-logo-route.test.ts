import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  surveyFindFirst: vi.fn(),
  surveyUpdateMany: vi.fn(),
  tenantContextFromRequest: vi.fn(),
  requirePermission: vi.fn(),
  prepareSurveyLogo: vi.fn(),
  uploadSurveyLogo: vi.fn(),
  deleteSurveyLogo: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    survey: {
      findFirst: mocks.surveyFindFirst,
      updateMany: mocks.surveyUpdateMany,
    },
  },
}));

vi.mock("@/lib/api/tenant-context", () => ({
  tenantContextFromRequest: mocks.tenantContextFromRequest,
}));

vi.mock("@/lib/permissions/policy", () => ({
  requirePermission: mocks.requirePermission,
}));

vi.mock("@/lib/services/survey-logo", () => ({
  MAX_SURVEY_LOGO_BYTES: 2 * 1024 * 1024,
  prepareSurveyLogo: mocks.prepareSurveyLogo,
  uploadSurveyLogo: mocks.uploadSurveyLogo,
  deleteSurveyLogo: mocks.deleteSurveyLogo,
}));

import { POST } from "@/app/api/surveys/[surveyId]/logo/route";

function makeRequest(formData = new FormData()) {
  return new Request("https://alynt.test/api/surveys/survey-a/logo?companyId=company-a", {
    method: "POST",
    headers: { origin: "https://alynt.test" },
    body: formData,
  });
}

describe("POST /api/surveys/:surveyId/logo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "test-token");
    mocks.tenantContextFromRequest.mockResolvedValue({
      companyId: "company-a",
      role: "ADMIN",
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });
    mocks.requirePermission.mockImplementation(() => undefined);
    mocks.surveyFindFirst.mockResolvedValue({
      id: "survey-a",
      brandingLogoUrl: null,
      revisions: [{ type: "CUSTOM" }],
    });
    mocks.surveyUpdateMany.mockResolvedValue({ count: 1 });
    mocks.prepareSurveyLogo.mockReturnValue({
      bytes: Buffer.from("safe-image"),
      contentType: "image/png",
      extension: "png",
    });
    mocks.uploadSurveyLogo.mockResolvedValue("https://store.public.blob.vercel-storage.com/logo.png");
    mocks.deleteSurveyLogo.mockResolvedValue(true);
  });

  it("authenticates, scopes the update to its tenant, and stores the logo URL", async () => {
    const formData = new FormData();
    formData.append("file", new File([Buffer.from("image")], "brand.png", { type: "image/png" }));

    const response = await POST(makeRequest(formData), { params: Promise.resolve({ surveyId: "survey-a" }) });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      brandingLogoUrl: "https://store.public.blob.vercel-storage.com/logo.png",
      cleanupWarning: false,
    });
    expect(mocks.requirePermission).toHaveBeenCalledWith("ADMIN", "surveys:write");
    expect(mocks.surveyFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "survey-a", companyId: "company-a" }),
    }));
    expect(mocks.surveyUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "survey-a", companyId: "company-a" }),
      data: { brandingLogoUrl: "https://store.public.blob.vercel-storage.com/logo.png" },
    }));
  });

  it("rejects NPS branding before reading or storing the uploaded file", async () => {
    mocks.surveyFindFirst.mockResolvedValue({
      id: "survey-a",
      brandingLogoUrl: null,
      revisions: [{ type: "NPS" }],
    });
    const formData = new FormData();
    formData.append("file", new File([Buffer.from("image")], "brand.png", { type: "image/png" }));

    const response = await POST(makeRequest(formData), { params: Promise.resolve({ surveyId: "survey-a" }) });

    expect(response.status).toBe(409);
    expect(mocks.prepareSurveyLogo).not.toHaveBeenCalled();
    expect(mocks.uploadSurveyLogo).not.toHaveBeenCalled();
    expect(mocks.surveyUpdateMany).not.toHaveBeenCalled();
  });

  it("rejects a request from another origin", async () => {
    const response = await POST(new Request("https://alynt.test/api/surveys/survey-a/logo?companyId=company-a", {
      method: "POST",
      headers: { origin: "https://attacker.test" },
      body: new FormData(),
    }), { params: Promise.resolve({ surveyId: "survey-a" }) });

    expect(response.status).toBe(403);
    expect(mocks.tenantContextFromRequest).not.toHaveBeenCalled();
    expect(mocks.surveyFindFirst).not.toHaveBeenCalled();
  });
});
