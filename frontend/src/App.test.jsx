import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./Auth";

const personId = "111111111111111111111111";
const person = {
  _id: personId,
  code: "P-001",
  study: "222222222222222222222222",
  site: "333333333333333333333333",
  status: "Eligible",
  consentDate: "2026-01-01",
};
const response = (data, status = 200) => ({
  status,
  ok: status < 400,
  json: async () => data,
});
const app = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CTMS workflows", () => {
  it("shows a credential error and submits the entered login fields", async () => {
    const fetcher = vi.fn(async (path) =>
      path === "/api/auth/login"
        ? response({ error: "Invalid email or password." }, 401)
        : response({}, 401),
    );
    vi.stubGlobal("fetch", fetcher);
    app("/login");
    fireEvent.change(await screen.findByLabelText("Email address"), {
      target: { value: "crc@ctms.example" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "dummy-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid email or password.",
    );
    const call = fetcher.mock.calls.find(
      ([path]) => path === "/api/auth/login",
    );
    expect(JSON.parse(call[1].body)).toEqual({
      email: "crc@ctms.example",
      password: "dummy-password",
    });
    expect(call[1].headers["X-CTMS-Request"]).toBe("1");
  });
  it("hides administrator navigation and enrollment from a CRA", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path) => {
        if (path === "/api/auth/refresh")
          return response({
            accessToken: "access",
            user: { role: "CRA", name: "Monitor" },
          });
        if (path.includes("/visits?"))
          return response({ items: [], total: 0, limit: 20 });
        return response({ participant: person, history: [], protocol: null });
      }),
    );
    app("/participants/" + personId);
    expect(
      await screen.findByRole("heading", { name: "P-001" }),
    ).toBeInTheDocument();
    const navigation = screen.getByRole("navigation", {
      name: "Main navigation",
    });
    expect(
      within(navigation).getByRole("link", { name: "Audit trail" }),
    ).toBeInTheDocument();
    expect(
      within(navigation).queryByRole("link", { name: "Users" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Enroll participant" }),
    ).toBeNull();
  });
  it("returns to sign-in when another tab has replaced the account", async () => {
    let rotations = 0;
    const fetcher = vi.fn(async (path) => {
      if (path === "/api/auth/refresh") {
        rotations += 1;
        return response({
          accessToken: "access-" + rotations,
          user: { _id: String(rotations), role: "CRC", name: "Coordinator" },
        });
      }
      return response({}, 401);
    });
    vi.stubGlobal("fetch", fetcher);
    app("/");
    expect(
      await screen.findByRole("button", { name: "Sign in" }),
    ).toBeVisible();
    expect(rotations).toBe(2);
    expect(
      fetcher.mock.calls.some(
        ([path, options]) =>
          !path.startsWith("/api/auth/") &&
          options.headers.Authorization === "Bearer access-2",
      ),
    ).toBe(false);
  });
  it("confirms enrollment, reloads the participant, and displays generated visits", async () => {
    let enrolled = false;
    const confirm = vi.fn().mockReturnValue(true);
    vi.stubGlobal("confirm", confirm);
    const fetcher = vi.fn(async (path, options) => {
      if (path === "/api/auth/refresh")
        return response({
          accessToken: "access",
          user: { role: "CRC", name: "Coordinator" },
        });
      if (path.endsWith("/actions")) {
        expect(JSON.parse(options.body)).toEqual({ action: "enroll" });
        enrolled = true;
        return response(person);
      }
      if (path.includes("/visits?"))
        return response({
          items: enrolled
            ? [
                {
                  _id: "1",
                  name: "Baseline",
                  status: "Scheduled",
                  scheduledDate: "2026-01-01",
                  windowStart: "2026-01-01",
                  windowEnd: "2026-01-03",
                  participant: person,
                },
              ]
            : [],
          total: enrolled ? 1 : 0,
          limit: 20,
        });
      return response({
        participant: { ...person, status: enrolled ? "Enrolled" : "Eligible" },
        history: [],
        protocol: null,
      });
    });
    vi.stubGlobal("fetch", fetcher);
    app("/participants/" + personId);
    fireEvent.click(
      await screen.findByRole("button", { name: "Enroll participant" }),
    );
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText("Enrolled", { selector: ".badge" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Baseline")).toBeInTheDocument();
  });
});
