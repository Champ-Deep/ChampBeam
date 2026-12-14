import { getCookie } from "hono/cookie";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { Ctx, Settings } from "../env";
import { normalizeEmail } from "./invites";

export const ACCESS_JWT_HEADER = "cf-access-jwt-assertion";
export const ACCESS_COOKIE = "CF_Authorization";
export const VERIFY_REQUIRED_DETAIL = "Verify your email first: open the Verify email page.";

export interface AccessIdentity {
  email: string;
  issuedAt: number;
}

const keySets = new Map<string, JWTVerifyGetKey>();

function keySetFor(teamDomain: string): JWTVerifyGetKey {
  let keys = keySets.get(teamDomain);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
    keySets.set(teamDomain, keys);
  }
  return keys;
}

export async function verifyAccessJwt(settings: Settings, token: string | null | undefined): Promise<AccessIdentity | null> {
  if (!settings.intranetAccessMode || !token) return null;
  try {
    const { payload } = await jwtVerify(token, keySetFor(settings.intranetAccessTeamDomain), {
      issuer: `https://${settings.intranetAccessTeamDomain}`,
      audience: settings.intranetAccessAud,
      algorithms: ["RS256"],
    });
    const email = typeof payload.email === "string" ? normalizeEmail(payload.email) : "";
    if (!email.includes("@") || typeof payload.iat !== "number") return null;
    return { email, issuedAt: payload.iat };
  } catch {
    return null;
  }
}

export async function accessIdentity(c: Ctx): Promise<AccessIdentity | null> {
  const settings = c.var.settings;
  return (
    (await verifyAccessJwt(settings, c.req.header(ACCESS_JWT_HEADER))) ??
    (await verifyAccessJwt(settings, getCookie(c, ACCESS_COOKIE)))
  );
}
