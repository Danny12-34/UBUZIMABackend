import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";
const server = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    PORT: 3198,
    DEMO: "true",
    TEST_DB: "1",
    DATABASE_URL: "",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const base = "http://127.0.0.1:3198";
const tokens = new Map();
async function call(role, path = "home", body, status = 200) {
  const r = await fetch(base + "/api/" + path, {
    headers: {
      Authorization: "Bearer " + (tokens.get(role) || role),
      "Content-Type": "application/json",
    },
    method: body ? "POST" : "GET",
    body: JSON.stringify(body),
  });
  const data = await r.json();
  assert.equal(r.status, status, JSON.stringify(data));
  return data;
}
let browser;
try {
  await once(server.stdout, "data");
  await call("admin", "home", undefined, 401);
  await call(
    "",
    "demo-login",
    { email: "admin@example.com", password: "wrong" },
    401,
  );
  for (const role of ["family", "admin", "coordinator", "clinician"]) {
    const { token } = await call("", "demo-login", {
      email: role + "@example.com",
      password: "CareDemo1!",
    });
    tokens.set(role, token);
    assert.equal((await call(role)).me.role, role);
  }
  const preferred = new Date(
    (Math.ceil(Date.now() / 3600000) + 72) * 3600000,
  ).toISOString();
  const payload = {
    service: "Home Nursing",
    patient: "Test",
    location: "Test street",
    needs: "Test visit",
    phone: "0780000000",
    preferred,
    consent: true,
  };
  await call("family", "visits", { ...payload, consent: false }, 400);
  await call("family", "visits", payload);
  assert.equal((await call("clinician")).visits.length, 0);
  const { visits, people } = await call("coordinator");
  const path = "visits/" + visits[0].id;
  const schedule = {
    action: "Schedule",
    plan: "Test plan",
    clinician: people[0].id,
    scheduled: preferred,
  };
  await call("family", path, schedule, 403);
  await call("coordinator", path, schedule);
  await call("family", "visits", payload);
  const second = "visits/" + (await call("family")).visits[0].id;
  await call("coordinator", second, schedule, 409);
  await call("family", second, { action: "Cancel" });
  await call("clinician", path, { action: "Start" });
  await call("family", path, { action: "Cancel" }, 409);
  await call("clinician", path, {
    action: "Complete",
    summary: "Test completed",
  });
  assert.equal((await call("family")).visits[1].history.length, 4);
  console.log("API tests passed");
  if (process.env.BROWSER_TEST) {
    browser = await chromium.launch({ channel: "msedge" });
    const p = await browser.newPage();
    p.setDefaultTimeout(15000);
    p.on("pageerror", console.error);
    await p.goto(base);
    await p.locator("h1").waitFor();
    for (const width of [1440, 390]) {
      await p.setViewportSize({ width, height: 850 });
      assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    }
    async function login(role) {
      await p.fill("[name=email]", role + "@example.com");
      await p.fill("[name=password]", "CareDemo1!");
      await p.locator("dialog form button").first().click();
    }
    for (const role of ["family", "admin", "coordinator", "clinician"]) {
      await p.locator("header").getByText("Sign in").click();
      await login(role);
      await p.waitForURL("**/#/dashboard/" + role);
      await p.locator(".portal h1").waitFor();
      assert.equal(
        await p.locator(".portal h1").innerText(),
        {
          admin: "Administrator",
          family: "Family",
          clinician: "Clinician",
          coordinator: "Coordinator",
        }[role] + " dashboard",
      );
      assert.equal(
        await p.getByText("Manage users and roles").count(),
        role === "admin" ? 1 : 0,
      );
      assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
      if (role === "admin") {
        for (const width of [390, 1366]) {
          await p.setViewportSize({width,height:900});
          await p.getByRole("button",{name:"Overview",exact:true}).click();
          if (process.env.ADMIN_PREVIEW) await p.screenshot({path:"../dashboard-"+width+".png",fullPage:true});
          await p.getByLabel("Next week").click();
          await p.getByText("Manage users and roles").click();
          await p.getByRole("searchbox").fill("clinician");
          assert.equal(await p.locator(".box select").count(),1);
          await p.getByRole("button",{name:"Visits",exact:true}).click();
          await p.locator(".entry").first().click();
          await p.locator("article").waitFor();
          assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
        }
        await p.setViewportSize({width:390,height:850});
      }
      await p.reload();
      await p.getByText("Sign out", { exact: true }).click();
      console.log(role, "dashboard passed");
    }
    await p.locator(".split button").click();
    await login("family");
    await p.locator("[name=patient]").waitFor();
    console.log("Desktop, mobile and booking screen passed");
  }
} finally {
  server.kill();
  await browser?.close();
}
