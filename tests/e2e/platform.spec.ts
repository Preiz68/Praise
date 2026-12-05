import { test, expect } from "@playwright/test";

test.describe("MasteryGate Core E2E & Security Smoke", () => {
  test("renders public landing page cleanly on desktop and mobile", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("MasteryGate")).toBeVisible();
    await expect(page.getByRole("link", { name: /Sign in/i }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Student Sign Up/i })).toBeVisible();
  });

  test("redirects unauthenticated users from protected student and admin routes", async ({
    page,
  }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login/);
  });

  test("blocks unauthenticated API requests to protected endpoints", async ({ request }) => {
    const studentRes = await request.get("/api/student/dashboard");
    expect(studentRes.status()).toBe(401);

    const adminRes = await request.get("/api/admin/overview");
    expect(adminRes.status()).toBe(401);

    const startRes = await request.post("/api/assessments/start", {
      data: { topicId: "00000000-0000-0000-0000-000000000000" },
    });
    expect(startRes.status()).toBe(401);
  });
});
