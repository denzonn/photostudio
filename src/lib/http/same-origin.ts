export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return false;

  try {
    const originUrl = new URL(origin);
    return (
      (originUrl.protocol === "http:" || originUrl.protocol === "https:") &&
      originUrl.origin === `${originUrl.protocol}//${host.toLowerCase()}`
    );
  } catch {
    return false;
  }
}

export function isLocalSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || !isSameOrigin(request)) return false;

  try {
    const hostname = new URL(origin).hostname;
    return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname);
  } catch {
    return false;
  }
}
