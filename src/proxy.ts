import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";
import { NextRequest } from "next/server";

export default function proxy(request: NextRequest) {
  return createMiddleware(routing)(request);
}

export const config = {
  matcher: [
    "/", // the pattern below misses the homepage when a base path is set
    "/((?!api|_next/static|_next/image|favicon.ico|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|md|txt|xml)$).*)",
  ],
};
