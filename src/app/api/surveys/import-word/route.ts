import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api/errors";
import { tenantContextFromRequest } from "@/lib/api/tenant-context";
import { requirePermission } from "@/lib/permissions/policy";
import { DocxSurveyImportService } from "@/lib/services/docx-survey-import-service";
import { idSchema } from "@/lib/validations/common";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const companyId = idSchema.parse(new URL(request.url).searchParams.get("companyId"));
    const context = await tenantContextFromRequest(request, companyId);
    requirePermission(context.role, "surveys:write");
    const rawLength = request.headers.get("content-length");
    const declaredLength = Number(rawLength);
    if (!rawLength || !Number.isFinite(declaredLength) || declaredLength <= 0) {
      return NextResponse.json({ error: "Não foi possível verificar o tamanho do arquivo enviado." }, { status: 411 });
    }
    if (declaredLength > 9 * 1024 * 1024) {
      return NextResponse.json({ error: "O arquivo Word deve ter no máximo 8 MB." }, { status: 413 });
    }
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Selecione um arquivo .docx para importar." }, { status: 400 });
    }
    if (file.size > 8 * 1024 * 1024) {
      return NextResponse.json({ error: "O arquivo Word deve ter no máximo 8 MB." }, { status: 413 });
    }

    const imported = await new DocxSurveyImportService().import(
      context,
      file.name,
      Buffer.from(await file.arrayBuffer())
    );
    return NextResponse.json(imported);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
