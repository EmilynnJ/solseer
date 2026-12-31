// Better Auth can return an error while Neon's adapter can reject the request
// with a normalized AuthApiError instead.
export function requiresEmailVerification(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error &&
    (error.code === "EMAIL_NOT_VERIFIED" || error.code === "email_not_confirmed");
}

export function verificationSendError(error: unknown) {
  const retry = "We couldn’t send the verification email. Wait a minute, then select “Send verification email” to try again.";
  if (typeof error !== "object" || error === null) return retry;
  if ("status" in error && typeof error.status === "number" && error.status >= 500) return retry;
  if ("message" in error && typeof error.message === "string" && error.message && !/^HTTP \d{3}/i.test(error.message)) {
    return error.message;
  }
  return retry;
}

export function verificationLinkError(code: string | null): string | null {
  if (code === "TOKEN_EXPIRED") {
    return "This verification link has expired. Enter your email below to request a new link, then open the newest email promptly.";
  }
  if (code === "INVALID_TOKEN") {
    return "This verification link is invalid. Enter your email below to request a new link, then open the newest email.";
  }
  return null;
}
