import { NextRequest, NextResponse } from "next/server";

import { adminReturnPath, loginHref } from "@/lib/admin-navigation";
import { adminOrigin } from "@/lib/config";
import { exchangeCode } from "@/lib/oauth";
import { consumeOAuthFlow, startSession } from "@/lib/session";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const error = request.nextUrl.searchParams.get("error");
  const flow = await consumeOAuthFlow(state);
  const failure = (reason: "oauth" | "forbidden") =>
    NextResponse.redirect(adminOrigin() + loginHref(flow?.returnTo, reason));
  if (!flow || !code || error !== null) return failure("oauth");
  try {
    await startSession(await exchangeCode(code, flow.verifier));
    return NextResponse.redirect(adminOrigin() + adminReturnPath(flow.returnTo));
  } catch (caught) {
    const reason =
      caught instanceof Error && caught.message.includes("administrator") ? "forbidden" : "oauth";
    return failure(reason);
  }
}
