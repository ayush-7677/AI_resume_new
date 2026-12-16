import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

// errorHandler imports env.js, which validates process.env at import time.
// No database or network connection is made in this unit test file.
process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/ai_resume_roaster_unit_unused";
process.env.JWT_SECRET = "unit_test_secret_at_least_32_characters_long_123456";
process.env.JWT_EXPIRES_IN = "1h";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.GEMINI_API_KEY = "demo";

const { z } = await import("zod");
const { default: multer } = await import("multer");
const {
  AtsAnalysisSchema,
  StructuredResumeSchema,
  createAnalysisSchema,
  createVersionSchema,
  diffQuerySchema,
  loginSchema,
  passwordSchema,
  profileSchema,
  registerSchema,
  uploadBodySchema,
} = await import("../src/utils/schemas.js");
const { AppError } = await import("../src/utils/AppError.js");
const { errorHandler } = await import("../src/middleware/errorHandler.js");
const { extractTextFromPdf } = await import("../src/services/pdf.service.js");
const { normalizeAnalysis } = await import("../src/services/gemini.service.js");
const { buildDiff } = await import("../src/services/diff.service.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PDF = readFileSync(path.join(__dirname, "fixtures", "valid-resume.pdf"));

function issuesOf(result) {
  assert.equal(result.success, false);
  return result.error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
}

function makeAnalysis(rewriteCount = 1) {
  return {
    overallScore: 80,
    dimensions: { keywords: 20, formatting: 20, impact: 20, clarity: 20 },
    verdict: "Solid foundation.",
    issues: Array.from({ length: 5 }, (_, index) => ({
      severity: "high",
      title: `Issue ${index}`,
      description: "Description",
      fix: "Fix",
    })),
    strengths: Array.from({ length: 5 }, (_, index) => ({
      title: `Strength ${index}`,
      evidence: "Evidence",
    })),
    keywords: { present: ["react"], missing: ["aws"] },
    bulletRewrites: Array.from({ length: rewriteCount }, (_, index) => ({
      id: `rewrite-${index}`,
      section: "experience",
      entryIndex: 0,
      bulletIndex: 0,
      original: "Original bullet",
      rewritten: "Rewritten bullet",
      rationale: "Stronger verb",
    })),
  };
}

describe("Zod schemas", () => {
  it("normalizes valid registration input and rejects invalid fields", () => {
    const ok = registerSchema.safeParse({
      name: "  Ada Lovelace  ",
      email: "  ADA@Example.COM ",
      password: "StrongPass123",
    });
    assert.equal(ok.success, true);
    assert.equal(ok.data.name, "Ada Lovelace");
    assert.equal(ok.data.email, "ada@example.com");

    const bad = issuesOf(
      registerSchema.safeParse({
        name: "A",
        email: "not-an-email",
        password: "short",
      }),
    );
    assert.ok(bad.some((issue) => issue.path === "name"));
    assert.ok(bad.some((issue) => issue.path === "email"));
    assert.ok(bad.some((issue) => issue.path === "password"));
  });

  it("caps password fields at bcrypt's 72-byte input limit and rejects identical passwords", () => {
    assert.equal(loginSchema.safeParse({ email: "a@b.com", password: "x".repeat(72) }).success, true);
    assert.equal(loginSchema.safeParse({ email: "a@b.com", password: "x".repeat(73) }).success, false);

    const same = passwordSchema.safeParse({
      currentPassword: "StrongPass123",
      newPassword: "StrongPass123",
    });
    assert.equal(same.success, false);
    assert.equal(same.error.issues[0].path.join("."), "newPassword");

    assert.equal(
      passwordSchema.safeParse({
        currentPassword: "OldPassword123",
        newPassword: "NewPassword123",
      }).success,
      true,
    );
  });

  it("trims upload titles and enforces the max length", () => {
    assert.deepEqual(uploadBodySchema.parse({ title: "  Jane Doe  " }), { title: "Jane Doe" });
    assert.equal(uploadBodySchema.safeParse({}).success, true);
    assert.equal(uploadBodySchema.safeParse({ title: "   " }).data.title, "");

    const tooLong = issuesOf(uploadBodySchema.safeParse({ title: "x".repeat(161) }));
    assert.ok(tooLong.some((issue) => issue.path === "title"));
  });

  it("requires a valid base version, analysis, and a non-empty rewrite selection", () => {
    const resumeId = "64b7f0c2a1b2c3d4e5f60708";
    const base = { baseVersionId: resumeId, analysisId: resumeId };

    assert.equal(createVersionSchema.safeParse({ ...base, applyAll: true }).success, true);
    assert.equal(
      createVersionSchema.safeParse({ ...base, selectedRewriteIds: ["rewrite-1"] }).success,
      true,
    );

    const empty = issuesOf(
      createVersionSchema.safeParse({ ...base, selectedRewriteIds: [], applyAll: false }),
    );
    assert.match(empty.map((issue) => issue.message).join(" "), /Select at least one rewrite/i);

    const ids = issuesOf(
      createVersionSchema.safeParse({ ...base, applyAll: true, baseVersionId: "not-an-id" }),
    );
    assert.ok(ids.some((issue) => issue.path === "baseVersionId"));

    const tooMany = issuesOf(
      createVersionSchema.safeParse({
        ...base,
        selectedRewriteIds: Array.from({ length: 16 }, (_, index) => `rewrite-${index}`),
      }),
    );
    assert.ok(tooMany.some((issue) => issue.path === "selectedRewriteIds"));

    const emptyItem = issuesOf(
      createVersionSchema.safeParse({ ...base, selectedRewriteIds: ["   "] }),
    );
    assert.ok(emptyItem.some((issue) => issue.path === "selectedRewriteIds.0"));
  });

  it("validates analysis creation, profile updates, and diff queries", () => {
    const objectId = "64b7f0c2a1b2c3d4e5f60708";
    assert.equal(
      createAnalysisSchema.safeParse({ resumeId: objectId, versionId: objectId }).success,
      true,
    );
    const badAnalysis = issuesOf(
      createAnalysisSchema.safeParse({
        resumeId: "nope",
        versionId: objectId,
        targetRole: "x".repeat(121),
      }),
    );
    assert.ok(badAnalysis.some((issue) => issue.path === "resumeId"));
    assert.ok(badAnalysis.some((issue) => issue.path === "targetRole"));

    assert.equal(profileSchema.safeParse({ targetRoleDefault: "  Engineer  " }).data.targetRoleDefault, "Engineer");
    assert.equal(profileSchema.safeParse({ targetRoleDefault: "x".repeat(121) }).success, false);

    const defaults = diffQuerySchema.parse({
      fromVersionId: objectId,
      toVersionId: objectId,
    });
    assert.equal(defaults.mode, "words");

    const badMode = issuesOf(
      diffQuerySchema.safeParse({
        fromVersionId: objectId,
        toVersionId: objectId,
        mode: "sentences",
      }),
    );
    assert.ok(badMode.some((issue) => issue.path === "mode"));
  });

  it("accepts resumes with fewer than 10 optimizable bullets and caps rewrites at 15", () => {
    assert.equal(AtsAnalysisSchema.safeParse(makeAnalysis(0)).success, true);
    assert.equal(AtsAnalysisSchema.safeParse(makeAnalysis(4)).success, true);
    assert.equal(AtsAnalysisSchema.safeParse(makeAnalysis(15)).success, true);

    const tooMany = issuesOf(AtsAnalysisSchema.safeParse(makeAnalysis(16)));
    assert.ok(tooMany.some((issue) => issue.path === "bulletRewrites"));
  });

  it("fills missing structured resume sections with safe defaults", () => {
    const parsed = StructuredResumeSchema.parse({
      basics: { name: "Jane Doe" },
      experience: [{ bullets: ["Built things"] }],
    });
    assert.equal(parsed.basics.name, "Jane Doe");
    assert.equal(parsed.basics.email, "");
    assert.equal(parsed.experience[0].company, "");
    assert.deepEqual(parsed.experience[0].bullets, ["Built things"]);
    assert.equal(parsed.experience[0].current, false);
    assert.deepEqual(parsed.skills, []);
    assert.deepEqual(parsed.interests, []);
  });
});

describe("errorHandler", () => {
  function handle(error) {
    const res = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    const originalError = console.error;
    console.error = () => {};
    try {
      errorHandler(error, {}, res, () => {});
    } finally {
      console.error = originalError;
    }
    return res;
  }

  it("returns operational AppError messages, details, and status codes", () => {
    const res = handle(
      new AppError("Current password is incorrect.", 400, [
        { field: "currentPassword", message: "Incorrect password" },
      ]),
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, "Current password is incorrect.");
    assert.deepEqual(res.body.errors, [
      { field: "currentPassword", message: "Incorrect password" },
    ]);
  });

  it("serializes Zod validation errors as structured 400 JSON", () => {
    const zodError = z
      .object({ email: z.string().email() })
      .safeParse({ email: "not-an-email" }).error;
    const res = handle(zodError);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, "The request could not be validated.");
    assert.ok(res.body.errors.some((item) => item.field === "email"));
  });

  it("maps Multer file-size errors to 413 and other Multer errors to 400", () => {
    const tooBig = handle(new multer.MulterError("LIMIT_FILE_SIZE"));
    assert.equal(tooBig.statusCode, 413);
    assert.equal(tooBig.body.message, "That PDF is too large. The maximum file size is 5 MB.");

    const unexpected = handle(new multer.MulterError("LIMIT_UNEXPECTED_FILE", "file"));
    assert.equal(unexpected.statusCode, 400);
    assert.match(unexpected.body.message, /^Upload error:/);
  });

  it("maps body-parser JSON and payload errors to standard JSON responses", () => {
    const parseError = handle({ type: "entity.parse.failed", message: "Unexpected token" });
    assert.equal(parseError.statusCode, 400);
    assert.equal(parseError.body.message, "The request body contains invalid JSON.");

    const tooLarge = handle({ type: "entity.too.large", message: "request entity too large" });
    assert.equal(tooLarge.statusCode, 413);
    assert.equal(tooLarge.body.message, "The request body is too large.");
  });

  it("maps Mongoose validation, cast, and duplicate key errors", () => {
    const validation = handle({
      name: "ValidationError",
      errors: { title: { path: "title", message: "Path `title` is required." } },
    });
    assert.equal(validation.statusCode, 400);
    assert.equal(validation.body.message, "Some of the provided data is invalid.");
    assert.deepEqual(validation.body.errors, [
      { field: "title", message: "Path `title` is required." },
    ]);

    const cast = handle({ name: "CastError", path: "_id", message: "Cast to ObjectId failed" });
    assert.equal(cast.statusCode, 400);
    assert.equal(cast.body.message, "Invalid value for _id.");

    const duplicate = handle({ code: 11000, keyValue: { email: "jane@example.com" } });
    assert.equal(duplicate.statusCode, 409);
    assert.equal(duplicate.body.message, "An account with this email already exists.");
  });

  it("hides internal details for non-operational 5xx errors and clamps invalid status codes", () => {
    const internal = handle(new Error("connect ECONNREFUSED secret-internal-host:27017"));
    assert.equal(internal.statusCode, 500);
    assert.equal(internal.body.message, "Something went wrong. Please try again later.");
    assert.equal(internal.body.errors, undefined);
    assert.equal(internal.body.stack, undefined);
    assert.equal(JSON.stringify(internal.body).includes("secret-internal-host"), false);

    const badGateway = handle(new AppError("The AI service timed out. Please try again in a moment.", 502));
    assert.equal(badGateway.statusCode, 502);
    assert.equal(badGateway.body.message, "The AI service timed out. Please try again in a moment.");
    assert.equal(badGateway.body.stack, undefined);

    const outOfRange = handle({ statusCode: 200, message: "odd status" });
    assert.equal(outOfRange.statusCode, 500);
    assert.equal(outOfRange.body.message, "Something went wrong. Please try again later.");
  });
});

describe("extractTextFromPdf", () => {
  it("extracts normalized text from a valid fixture PDF", async () => {
    const text = await extractTextFromPdf(FIXTURE_PDF);
    assert.ok(text.length > 100);
    assert.match(text, /Jane Doe/);
    assert.match(text, /Full stack engineer/i);
  });

  it("handles pool-backed Buffer views and plain Uint8Array input", async () => {
    // Buffer views into a shared pool used to trigger legacy pdf.js XRef
    // failures. Both a non-zero-offset Buffer view and a plain Uint8Array must
    // extract the same text.
    const pool = Buffer.allocUnsafe(8192);
    const offset = 1234;
    FIXTURE_PDF.copy(pool, offset);
    const view = pool.subarray(offset, offset + FIXTURE_PDF.length);
    assert.ok(view.byteOffset > 0);

    const fromView = await extractTextFromPdf(view);
    assert.match(fromView, /Jane Doe/);

    const plainBytes = Uint8Array.from(FIXTURE_PDF);
    const fromPlain = await extractTextFromPdf(plainBytes);
    assert.match(fromPlain, /Jane Doe/);
  });

  it("rejects empty, non-PDF, and corrupt PDF buffers with domain status codes", async () => {
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      await assert.rejects(
        () => extractTextFromPdf(Buffer.alloc(0)),
        (error) => {
          assert.equal(error.statusCode, 422);
          assert.match(error.message, /empty/i);
          return true;
        },
      );

      await assert.rejects(
        () => extractTextFromPdf(Buffer.from("plain text pretending to be a pdf")),
        (error) => {
          assert.equal(error.statusCode, 400);
          assert.match(error.message, /does not look like a valid PDF/i);
          return true;
        },
      );

      await assert.rejects(
        () => extractTextFromPdf(Buffer.from("%PDF-1.4\nthis is not a real PDF body")),
        (error) => {
          assert.equal(error.statusCode, 422);
          assert.match(error.message, /could not read this PDF/i);
          return true;
        },
      );
    } finally {
      console.warn = originalWarn;
    }
  });
});

describe("analysis normalization and diff helpers", () => {
  it("clamps dimensions, recomputes the score, dedupes keywords, and filters invalid rewrites", () => {
    const structuredData = {
      experience: [{ bullets: ["Responsible for building dashboards.", "Helped migrate APIs."] }],
      projects: [],
    };

    const result = normalizeAnalysis(
      {
        overallScore: 99,
        dimensions: { keywords: 30, formatting: -5, impact: 20.4, clarity: 15 },
        verdict: "  Solid foundation.  ",
        issues: [],
        strengths: [],
        keywords: {
          present: [" React ", "React", ""],
          missing: ["AWS", " AWS "],
        },
        bulletRewrites: [
          {
            id: "ghost",
            section: "experience",
            entryIndex: 0,
            bulletIndex: 9,
            original: "Does not exist",
            rewritten: "Nope",
            rationale: "",
          },
          {
            id: "first",
            section: "experience",
            entryIndex: 0,
            bulletIndex: 0,
            original: "Model-invented source text",
            rewritten: "Owned building dashboards.",
            rationale: "Stronger verb",
          },
          {
            id: "duplicate",
            section: "experience",
            entryIndex: 0,
            bulletIndex: 0,
            original: "Second copy",
            rewritten: "Duplicate rewrite",
            rationale: "",
          },
        ],
      },
      structuredData,
    );

    assert.deepEqual(result.dimensions, {
      keywords: 25,
      formatting: 0,
      impact: 20,
      clarity: 15,
    });
    assert.equal(result.overallScore, 60);
    assert.equal(result.verdict, "Solid foundation.");
    assert.deepEqual(result.keywords.present, ["React"]);
    assert.deepEqual(result.keywords.missing, ["AWS"]);

    assert.equal(result.bulletRewrites.some((rewrite) => rewrite.id === "ghost"), false);
    assert.equal(result.bulletRewrites.some((rewrite) => rewrite.id === "duplicate"), false);

    const first = result.bulletRewrites.find((rewrite) => rewrite.id === "first");
    assert.equal(first.original, "Responsible for building dashboards.");
    assert.equal(first.rewritten, "Owned building dashboards.");

    // Missing rewrite slots are supplemented from real bullets, never invented.
    const second = result.bulletRewrites.find((rewrite) => rewrite.bulletIndex === 1);
    assert.ok(second);
    assert.equal(second.original, "Helped migrate APIs.");
    assert.equal(new Set(result.bulletRewrites.map((rewrite) => rewrite.id)).size, result.bulletRewrites.length);
  });

  it("builds word and line diffs with accurate change markers", () => {
    const words = buildDiff("hello world", "hello brave world", "words");
    assert.equal(words.mode, "words");
    assert.ok(words.stats.additions >= 1);
    assert.ok(words.stats.changed > 0);
    assert.ok(words.hunks.some((hunk) => hunk.added && hunk.value.includes("brave")));
    assert.equal(
      words.stats.unchanged + words.stats.additions + words.stats.deletions,
      words.hunks.reduce((sum, hunk) => sum + hunk.count, 0),
    );

    const lines = buildDiff("line a\nline b", "line a\nline c", "lines");
    assert.equal(lines.mode, "lines");
    assert.ok(lines.stats.changed > 0);
    assert.ok(lines.hunks.some((hunk) => hunk.added));
    assert.ok(lines.hunks.some((hunk) => hunk.removed));
  });
});
