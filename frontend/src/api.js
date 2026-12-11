let accessToken;
let sessionUserId;
let sessionGeneration = 0;
let refreshFlight;
const sessionEnded = new EventTarget();
function endSession() {
  accessToken = undefined;
  sessionUserId = undefined;
  sessionGeneration += 1;
  sessionEnded.dispatchEvent(new Event("ended"));
}
function withSessionLock(work) {
  return navigator.locks
    ? navigator.locks.request("ctms-session", work)
    : work();
}
export function onSessionEnded(callback) {
  sessionEnded.addEventListener("ended", callback);
  return () => sessionEnded.removeEventListener("ended", callback);
}
async function send(path, { method = "GET", body, token = accessToken } = {}) {
  const response = await fetch("/api" + path, {
    method,
    credentials: "same-origin",
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(token && { Authorization: "Bearer " + token }),
      ...(path.startsWith("/auth/") && { "X-CTMS-Request": "1" }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.details
      ?.map((issue) => [issue.path, issue.message].filter(Boolean).join(" — "))
      .join(" ");
    throw Object.assign(
      new Error(message || data.error || "The request could not be completed."),
      { status: response.status },
    );
  }
  return data;
}
export async function login(body) {
  if (refreshFlight) await refreshFlight.catch(() => {});
  return withSessionLock(async () => {
    const data = await send("/auth/login", {
      method: "POST",
      body,
      token: null,
    });
    accessToken = data.accessToken;
    sessionUserId = data.user._id;
    sessionGeneration += 1;
    return data.user;
  });
}
export function refresh() {
  if (!refreshFlight) {
    const rotate = async () => {
      const data = await send("/auth/refresh", { method: "POST", token: null });
      if (sessionUserId && sessionUserId !== data.user._id)
        throw Object.assign(new Error("Sign in to resume your session."), {
          status: 401,
        });
      accessToken = data.accessToken;
      sessionUserId = data.user._id;
      return data.user;
    };
    // Web Locks prevent two same-origin tabs from rotating the same cookie concurrently.
    refreshFlight = withSessionLock(rotate)
      .catch((error) => {
        if (error.status === 401) endSession();
        throw error;
      })
      .finally(() => {
        refreshFlight = undefined;
      });
  }
  return refreshFlight;
}
export async function logout() {
  if (refreshFlight) await refreshFlight.catch(() => {});
  await withSessionLock(async () => {
    await send("/auth/logout", { method: "POST" });
    endSession();
  });
}
export async function api(path, options) {
  const attemptedToken = accessToken;
  const generation = sessionGeneration;
  try {
    return await send(path, options);
  } catch (error) {
    if (error.status !== 401 || generation !== sessionGeneration) throw error;
    if (!accessToken || attemptedToken === accessToken) await refresh();
    if (generation !== sessionGeneration) throw error;
    return send(path, options);
  }
}
export function query(path, filters) {
  const params = new URLSearchParams(
    Object.entries(filters).filter(
      ([, value]) => value !== "" && value !== undefined && value !== null,
    ),
  );
  return params.size ? path + "?" + params : path;
}
