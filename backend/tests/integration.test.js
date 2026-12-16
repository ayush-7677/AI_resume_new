import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

// Configure the environment before importing the app: env.js validates
// process.env at import time. dotenv never overrides variables that are already
// set, so these values win even if backend/.env has real credentials.
process.env.NODE_ENV = "test";
process.env.MONGODB_URI =
  process.env.TEST_MONGODB_URI || "mongodb://127.0.0.1:27017/ai_resume_roaster_test";
process.env.JWT_SECRET = "test_secret_at_least_32_characters_long_123456";
process.env.JWT_EXPIRES_IN = "1h";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.GEMINI_API_KEY = "demo";

const { default: app } = await import("../src/app.js");
const { connectDB, disconnectDB } = await import("../src/config/db.js");
const { default: mongoose } = await import("mongoose");
const { default: jwt } = await import("jsonwebtoken");
const { User } = await import("../src/models/User.js");
const { Resume } = await import("../src/models/Resume.js");
const { ResumeVersion } = await import("../src/models/ResumeVersion.js");
const { Analysis } = await import("../src/models/Analysis.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PDF = readFileSync(path.join(__dirname, "fixtures", "valid-resume.pdf"));
const MAX_PDF_BYTES = 5 * 1024 * 1024;

let server;
let baseUrl;

const primary = {
  name: "Integration Tester",
  email: "integration.tester@example.com",
  password: "StrongPass123",
};

let primaryToken = "";
let primaryUserId = "";
let secondaryToken = "";
let resumeId = "";
let v1 = null;
let v2 = null;
let v3 = null;
let analysis = null;

function tokenFrom(res) {
  const cookies = res.headers.getSetCookie?.() || [];
  const raw = cookies.find((cookie) => cookie.startsWith("token="));
  if (!raw) return "";
  return raw.split(";")[0].slice("token=".length);
}

function tokenCookieHeader(res) {
  const cookies = res.headers.getSetCookie?.() || [];
  return cookies.find((cookie) => cookie.startsWith("token=")) || "";
}

async function api(pathname, { method = "GET", token, body, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  let payload = body;

  if (token) requestHeaders.Cookie = `token=${token}`;
  if (body !== undefined && !(body instanceof FormData)) {
    requestHeaders["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: requestHeaders,
    body: payload,
  });
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Keep the raw text for diagnostics when a response is not JSON.
  }

  return { status: res.status, data, headers: res.headers };
}

function pdfForm({ buffer = FIXTURE_PDF, filename = "jane-doe.pdf", title } = {}) {
  const form = new FormData();
  if (buffer !== null) {
    form.append(
      "file",
      new Blob([buffer], { type: "application/pdf" }),
      filename,
    );
  }
  if (title !== undefined) form.append("title", title);
  return form;
}

before(async () => {
  await connectDB();
  await mongoose.connection.dropDatabase();

  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
  }
  await disconnectDB();
});

test("register sets an httpOnly JWT cookie and /me returns the account", async () => {
  const res = await api("/api/auth/register", {
    method: "POST",
    body: primary,
  });

  assert.equal(res.status, 201);
  assert.equal(res.data.user.email, primary.email);
  assert.equal(res.data.user.name, primary.name);
  assert.ok(res.data.user.id);
  assert.equal(res.data.user.passwordHash, undefined);
  assert.equal(res.data.user.password, undefined);

  const token = tokenFrom(res);
  assert.ok(token, "register response should set a token cookie");
  assert.ok(res.data.user.id);

  const cookie = tokenCookieHeader(res);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.match(cookie, /Path=\//i);
  assert.match(cookie, /Max-Age=\d+/i);

  primaryToken = token;
  primaryUserId = res.data.user.id;

  const me = await api("/api/auth/me", { token: primaryToken });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.id, primaryUserId);
  assert.equal(me.data.user.email, primary.email);
  assert.equal(me.data.user.passwordHash, undefined);

  const stored = await User.findById(primaryUserId).select("+passwordHash");
  assert.ok(stored.passwordHash);
  assert.notEqual(stored.passwordHash, primary.password);
});

test("Zod validation returns structured 400 errors for invalid auth payloads", async () => {
  const duplicate = await api("/api/auth/register", {
    method: "POST",
    body: primary,
  });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.data.message, /already exists/i);

  const invalid = await api("/api/auth/register", {
    method: "POST",
    body: { name: "A", email: "not-an-email", password: "short" },
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.message, "Please check the highlighted fields and try again.");
  assert.ok(Array.isArray(invalid.data.errors));
  const fields = invalid.data.errors.map((item) => item.field);
  assert.ok(fields.includes("name"));
  assert.ok(fields.includes("email"));
  assert.ok(fields.includes("password"));
  for (const item of invalid.data.errors) {
    assert.equal(typeof item.message, "string");
    assert.ok(item.message.length > 0);
  }

  const invalidLogin = await api("/api/auth/login", {
    method: "POST",
    body: { email: "also-not-an-email", password: "" },
  });
  assert.equal(invalidLogin.status, 400);
  const loginFields = invalidLogin.data.errors.map((item) => item.field);
  assert.ok(loginFields.includes("email"));
  assert.ok(loginFields.includes("password"));
});

test("login rejects bad credentials and accepts valid ones", async () => {
  const wrong = await api("/api/auth/login", {
    method: "POST",
    body: { email: primary.email, password: "WrongPassword123" },
  });
  assert.equal(wrong.status, 401);
  assert.match(wrong.data.message, /Invalid email or password/i);
  assert.equal(tokenFrom(wrong), "");

  const ok = await api("/api/auth/login", {
    method: "POST",
    body: { email: primary.email, password: primary.password },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.id, primaryUserId);
  assert.equal(ok.data.user.passwordHash, undefined);
  assert.ok(tokenFrom(ok));
});

test("malformed JSON and missing/malformed/expired JWT cookies return JSON errors", async () => {
  const malformed = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{ this is not valid json",
  });
  const malformedBody = await malformed.json();
  assert.equal(malformed.status, 400);
  assert.equal(malformedBody.message, "The request body contains invalid JSON.");

  const missing = await api("/api/auth/me");
  assert.equal(missing.status, 401);
  assert.match(missing.data.message, /Not authenticated/i);

  const garbage = await api("/api/auth/me", { token: "not.a.jwt" });
  assert.equal(garbage.status, 401);
  assert.match(garbage.data.message, /expired/i);

  const expiredToken = jwt.sign(
    { sub: primaryUserId },
    process.env.JWT_SECRET,
    { expiresIn: -10 },
  );
  const expired = await api("/api/auth/me", { token: expiredToken });
  assert.equal(expired.status, 401);
  assert.match(expired.data.message, /expired/i);

  const unknownUserToken = jwt.sign(
    { sub: new mongoose.Types.ObjectId().toString() },
    process.env.JWT_SECRET,
    { expiresIn: "1h" },
  );
  const ghost = await api("/api/auth/me", { token: unknownUserToken });
  assert.equal(ghost.status, 401);
  assert.match(ghost.data.message, /no longer exists/i);
});

test("logout clears the auth cookie", async () => {
  const res = await api("/api/auth/logout", { method: "POST", token: primaryToken });
  assert.equal(res.status, 200);
  assert.match(res.data.message, /Logged out/i);
  const cookie = tokenCookieHeader(res);
  assert.ok(cookie.startsWith("token=;"));
});

test(
  "upload validates input, hardens PDF errors, and creates version 1",
  { timeout: 30_000 },
  async () => {
    const unauth = await api("/api/resumes/upload", {
      method: "POST",
      body: pdfForm(),
    });
    assert.equal(unauth.status, 401);

    const missingFile = await api("/api/resumes/upload", {
      method: "POST",
      token: primaryToken,
      body: new FormData(),
    });
    assert.equal(missingFile.status, 400);
    assert.equal(missingFile.data.message, "Please attach a PDF resume to upload.");

    const fakePdf = await api("/api/resumes/upload", {
      method: "POST",
      token: primaryToken,
      body: pdfForm({
        buffer: Buffer.from("this is definitely not a pdf file"),
        filename: "fake.pdf",
      }),
    });
    assert.equal(fakePdf.status, 400);
    assert.match(fakePdf.data.message, /does not look like a valid PDF/i);

    const corruptPdf = await api("/api/resumes/upload", {
      method: "POST",
      token: primaryToken,
      body: pdfForm({
        buffer: Buffer.from("%PDF-1.4\nthis content is not a readable pdf document"),
        filename: "corrupt.pdf",
      }),
    });
    assert.equal(corruptPdf.status, 422);
    assert.match(corruptPdf.data.message, /could not read this PDF/i);

    const oversized = await api("/api/resumes/upload", {
      method: "POST",
      token: primaryToken,
      body: pdfForm({
        buffer: Buffer.alloc(MAX_PDF_BYTES + 1024, 0x25),
        filename: "too-big.pdf",
      }),
    });
    assert.equal(oversized.status, 413);
    assert.equal(oversized.data.message, "That PDF is too large. The maximum file size is 5 MB.");

    const badTitle = await api("/api/resumes/upload", {
      method: "POST",
      token: primaryToken,
      body: pdfForm({ title: "x".repeat(161) }),
    });
    assert.equal(badTitle.status, 400);
    assert.ok(Array.isArray(badTitle.data.errors));
    assert.ok(badTitle.data.errors.some((item) => item.field === "title"));

    assert.equal(await Resume.countDocuments(), 0);
    assert.equal(await ResumeVersion.countDocuments(), 0);

    // Whitespace-only title should fall back to the parsed candidate name.
    const uploaded = await api("/api/resumes/upload", {
      method: "POST",
      token: primaryToken,
      body: pdfForm({ title: "   ", filename: "jane-doe.pdf" }),
    });

    assert.equal(uploaded.status, 201);
    assert.equal(uploaded.data.resume.title, "Jane Doe");
    assert.equal(uploaded.data.version.versionNumber, 1);
    assert.equal(uploaded.data.version.source, "upload");
    assert.equal(uploaded.data.version.parentVersionId, null);
    assert.ok(uploaded.data.version.rawText.length > 100);
    assert.equal(uploaded.data.version.structuredData.basics.name, "Jane Doe");

    resumeId = uploaded.data.resume.id;
    v1 = uploaded.data.version;

    const list = await api("/api/resumes", { token: primaryToken });
    assert.equal(list.status, 200);
    assert.equal(list.data.resumes.length, 1);
    assert.equal(list.data.resumes[0].id, resumeId);
    assert.equal(list.data.resumes[0].versionCount, 1);

    const fetched = await api(`/api/resumes/${resumeId}`, { token: primaryToken });
    assert.equal(fetched.status, 200);
    assert.equal(fetched.data.resume.id, resumeId);
    assert.equal(fetched.data.versions.length, 1);
    assert.equal(fetched.data.activeVersion.id, v1.id);
    assert.equal(fetched.data.analysesCount, 0);
    assert.equal(fetched.data.latestAnalysis, null);
  },
);

test("invalid resume ids and unknown routes return standardized JSON errors", async () => {
  const badId = await api("/api/resumes/not-an-object-id", { token: primaryToken });
  assert.equal(badId.status, 400);
  assert.match(badId.data.message, /Invalid resume id/i);

  const notFound = await api("/api/this-route-does-not-exist", { token: primaryToken });
  assert.equal(notFound.status, 404);
  assert.match(notFound.data.message, /Route not found/i);

  const missingResume = await api(`/api/resumes/${new mongoose.Types.ObjectId()}`, {
    token: primaryToken,
  });
  assert.equal(missingResume.status, 404);
  assert.match(missingResume.data.message, /Resume not found/i);
});

test("analysis plus applyAll creates an immutable V2 and diff reports the change", async () => {
  const analyzed = await api("/api/analyses", {
    method: "POST",
    token: primaryToken,
    body: {
      resumeId,
      versionId: v1.id,
      targetRole: "Senior Full-Stack Engineer",
    },
  });

  assert.equal(analyzed.status, 201);
  analysis = analyzed.data.analysis;
  assert.ok(analysis.id);
  assert.equal(analysis.versionId, v1.id);
  assert.equal(analysis.targetRole, "Senior Full-Stack Engineer");

  const { dimensions } = analysis;
  assert.equal(
    analysis.overallScore,
    dimensions.keywords + dimensions.formatting + dimensions.impact + dimensions.clarity,
  );
  assert.equal(analysis.issues.length, 5);
  assert.equal(analysis.strengths.length, 5);
  assert.ok(analysis.keywords.present.length > 0);
  assert.ok(analysis.bulletRewrites.length > 0);

  for (const rewrite of analysis.bulletRewrites) {
    const entry =
      rewrite.section === "experience"
        ? v1.structuredData.experience[rewrite.entryIndex]
        : v1.structuredData.projects[rewrite.entryIndex];
    assert.equal(entry.bullets[rewrite.bulletIndex], rewrite.original);
    assert.ok(rewrite.rewritten.trim().length > 0);
  }

  const created = await api(`/api/resumes/${resumeId}/versions`, {
    method: "POST",
    token: primaryToken,
    body: {
      baseVersionId: v1.id,
      analysisId: analysis.id,
      applyAll: true,
    },
  });

  assert.equal(created.status, 201);
  v2 = created.data.version;
  assert.equal(v2.versionNumber, 2);
  assert.equal(v2.source, "ai_rewrite");
  assert.equal(v2.parentVersionId, v1.id);
  assert.equal(v2.appliedRewriteIds.length, analysis.bulletRewrites.length);
  assert.equal(created.data.resume.latestVersionNumber, 2);
  assert.equal(created.data.resume.latestVersionId, v2.id);

  for (const rewrite of analysis.bulletRewrites) {
    assert.ok(
      v2.rawText.includes(rewrite.rewritten),
      `V2 raw text should include rewritten bullet: ${rewrite.rewritten}`,
    );
  }

  // V1 must remain exactly as uploaded, while the default active version is V2.
  const v1Snapshot = await api(`/api/resumes/${resumeId}?versionId=${v1.id}`, {
    token: primaryToken,
  });
  assert.equal(v1Snapshot.status, 200);
  assert.equal(v1Snapshot.data.activeVersion.id, v1.id);
  assert.equal(v1Snapshot.data.activeVersion.rawText, v1.rawText);
  assert.deepEqual(
    v1Snapshot.data.activeVersion.structuredData.experience[0].bullets,
    v1.structuredData.experience[0].bullets,
  );
  assert.equal(v1Snapshot.data.analysesCount, 1);
  assert.equal(v1Snapshot.data.latestAnalysis.id, analysis.id);

  const latest = await api(`/api/resumes/${resumeId}`, { token: primaryToken });
  assert.equal(latest.status, 200);
  assert.equal(latest.data.versions.length, 2);
  assert.equal(latest.data.activeVersion.id, v2.id);
  assert.equal(latest.data.resume.latestScore, null);

  for (const mode of ["words", "lines"]) {
    const diff = await api(
      `/api/resumes/${resumeId}/diff?fromVersionId=${v1.id}&toVersionId=${v2.id}&mode=${mode}`,
      { token: primaryToken },
    );
    assert.equal(diff.status, 200);
    assert.equal(diff.data.mode, mode);
    assert.equal(diff.data.fromVersion.id, v1.id);
    assert.equal(diff.data.toVersion.id, v2.id);
    assert.ok(diff.data.stats.changed > 0);
    assert.ok(diff.data.hunks.some((hunk) => hunk.added));
    assert.ok(diff.data.hunks.some((hunk) => hunk.removed));
  }
});

test("version creation validates payloads and supports selective rewrites", async () => {
  const base = { baseVersionId: v1.id, analysisId: analysis.id };

  const emptySelection = await api(`/api/resumes/${resumeId}/versions`, {
    method: "POST",
    token: primaryToken,
    body: { ...base, applyAll: false, selectedRewriteIds: [] },
  });
  assert.equal(emptySelection.status, 400);
  assert.equal(emptySelection.data.message, "Please check the highlighted fields and try again.");
  assert.ok(Array.isArray(emptySelection.data.errors));

  const invalidId = await api(`/api/resumes/${resumeId}/versions`, {
    method: "POST",
    token: primaryToken,
    body: { ...base, baseVersionId: "not-an-object-id", applyAll: true },
  });
  assert.equal(invalidId.status, 400);
  assert.ok(invalidId.data.errors.some((item) => item.field === "baseVersionId"));

  const unknownRewrite = await api(`/api/resumes/${resumeId}/versions`, {
    method: "POST",
    token: primaryToken,
    body: { ...base, selectedRewriteIds: ["does-not-exist"] },
  });
  assert.equal(unknownRewrite.status, 400);
  assert.match(unknownRewrite.data.message, /None of the selected rewrites/i);

  const unknownAnalysis = await api(`/api/resumes/${resumeId}/versions`, {
    method: "POST",
    token: primaryToken,
    body: {
      baseVersionId: v1.id,
      analysisId: new mongoose.Types.ObjectId().toString(),
      applyAll: true,
    },
  });
  assert.equal(unknownAnalysis.status, 404);
  assert.match(unknownAnalysis.data.message, /Analysis not found/i);

  const unknownBase = await api(`/api/resumes/${resumeId}/versions`, {
    method: "POST",
    token: primaryToken,
    body: {
      baseVersionId: new mongoose.Types.ObjectId().toString(),
      analysisId: analysis.id,
      applyAll: true,
    },
  });
  assert.equal(unknownBase.status, 404);
  assert.match(unknownBase.data.message, /Base version not found/i);

  const firstRewrite = analysis.bulletRewrites[0];
  const secondRewrite = analysis.bulletRewrites[1];
  const selective = await api(`/api/resumes/${resumeId}/versions`, {
    method: "POST",
    token: primaryToken,
    body: { ...base, selectedRewriteIds: [firstRewrite.id] },
  });

  assert.equal(selective.status, 201);
  v3 = selective.data.version;
  assert.equal(v3.versionNumber, 3);
  assert.equal(v3.parentVersionId, v1.id);
  assert.deepEqual(v3.appliedRewriteIds, [firstRewrite.id]);
  assert.ok(v3.rawText.includes(firstRewrite.rewritten));
  if (secondRewrite) {
    assert.equal(v3.rawText.includes(secondRewrite.rewritten), false);
  }

  // Version 2 and version 1 remain unchanged after creating V3.
  const v1Again = await api(`/api/resumes/${resumeId}?versionId=${v1.id}`, {
    token: primaryToken,
  });
  assert.equal(v1Again.data.activeVersion.rawText, v1.rawText);
  const v2Again = await api(`/api/resumes/${resumeId}?versionId=${v2.id}`, {
    token: primaryToken,
  });
  assert.equal(v2Again.data.activeVersion.rawText, v2.rawText);

  const diff = await api(
    `/api/resumes/${resumeId}/diff?fromVersionId=${v1.id}&toVersionId=${v3.id}`,
    { token: primaryToken },
  );
  assert.equal(diff.status, 200);
  assert.equal(diff.data.mode, "words");
  assert.ok(diff.data.stats.changed > 0);
});

test("diff query validation rejects missing/invalid parameters with JSON 400s", async () => {
  const missing = await api(`/api/resumes/${resumeId}/diff?fromVersionId=${v1.id}`, {
    token: primaryToken,
  });
  assert.equal(missing.status, 400);
  assert.ok(missing.data.errors.some((item) => item.field === "toVersionId"));

  const badMode = await api(
    `/api/resumes/${resumeId}/diff?fromVersionId=${v1.id}&toVersionId=${v2.id}&mode=sentences`,
    { token: primaryToken },
  );
  assert.equal(badMode.status, 400);
  assert.ok(badMode.data.errors.some((item) => item.field === "mode"));

  const badId = await api(
    `/api/resumes/${resumeId}/diff?fromVersionId=nope&toVersionId=${v2.id}`,
    { token: primaryToken },
  );
  assert.equal(badId.status, 400);
  assert.ok(badId.data.errors.some((item) => item.field === "fromVersionId"));
});

test("another user cannot read, analyze, version, diff, or delete someone else's resume", async () => {
  const register = await api("/api/auth/register", {
    method: "POST",
    body: {
      name: "Second User",
      email: "second.user@example.com",
      password: "AnotherPass123",
    },
  });
  assert.equal(register.status, 201);
  secondaryToken = tokenFrom(register);
  assert.ok(secondaryToken);

  const list = await api("/api/resumes", { token: secondaryToken });
  assert.equal(list.status, 200);
  assert.deepEqual(list.data.resumes, []);

  const read = await api(`/api/resumes/${resumeId}`, { token: secondaryToken });
  assert.equal(read.status, 404);

  const analyze = await api("/api/analyses", {
    method: "POST",
    token: secondaryToken,
    body: { resumeId, versionId: v1.id },
  });
  assert.equal(analyze.status, 404);
  assert.match(analyze.data.message, /Resume not found/i);

  const createVersion = await api(`/api/resumes/${resumeId}/versions`, {
    method: "POST",
    token: secondaryToken,
    body: { baseVersionId: v1.id, analysisId: analysis.id, applyAll: true },
  });
  assert.equal(createVersion.status, 404);
  assert.match(createVersion.data.message, /Resume not found/i);

  const diff = await api(
    `/api/resumes/${resumeId}/diff?fromVersionId=${v1.id}&toVersionId=${v2.id}`,
    { token: secondaryToken },
  );
  assert.equal(diff.status, 404);
  assert.match(diff.data.message, /could not be found/i);

  const remove = await api(`/api/resumes/${resumeId}`, {
    method: "DELETE",
    token: secondaryToken,
  });
  assert.equal(remove.status, 404);

  // The owner's data is untouched.
  const stillThere = await api(`/api/resumes/${resumeId}`, { token: primaryToken });
  assert.equal(stillThere.status, 200);
  assert.equal(stillThere.data.versions.length, 3);

  // Deleting the only analysis from another user also stays scoped to ownership.
  const analyses = await api(`/api/analyses/version/${v1.id}`, { token: secondaryToken });
  assert.equal(analyses.status, 404);
});

test("deleting a resume removes its versions and analyses", async () => {
  const removed = await api(`/api/resumes/${resumeId}`, {
    method: "DELETE",
    token: primaryToken,
  });
  assert.equal(removed.status, 200);
  assert.match(removed.data.message, /Resume deleted/i);

  const gone = await api(`/api/resumes/${resumeId}`, { token: primaryToken });
  assert.equal(gone.status, 404);

  assert.equal(await Resume.countDocuments({ _id: resumeId }), 0);
  assert.equal(await ResumeVersion.countDocuments({ resumeId }), 0);
  assert.equal(await Analysis.countDocuments({ resumeId }), 0);
});
