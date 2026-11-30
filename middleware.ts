import { NextResponse, type NextRequest } from "next/server";
import { hasValidEdgeSession } from "@/lib/auth/edge-session";

export async function middleware(request: NextRequest) {
  if (request.nextUrl.pathname === "/login") return NextResponse.next();
  if (await hasValidEdgeSession(request)) return NextResponse.next();
  const login = new URL("/login", request.url);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
