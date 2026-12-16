import { z } from "zod";

const text = z.string().catch("").default("");
const textArray = z.array(z.string()).catch([]).default([]);
const objectId = z
  .string()
  .regex(/^[a-f\d]{24}$/i, "Must be a valid MongoDB ObjectId");

export const StructuredResumeSchema = z.object({
  basics: z
    .object({
      name: text,
      email: text,
      phone: text,
      location: text,
      linkedin: text,
      github: text,
      website: text,
    })
    .default({}),
  summary: text,
  experience: z
    .array(
      z.object({
        company: text,
        role: text,
        location: text,
        startDate: text,
        endDate: text,
        current: z.boolean().catch(false).default(false),
        bullets: textArray,
      }),
    )
    .default([]),
  education: z
    .array(
      z.object({
        institution: text,
        degree: text,
        field: text,
        startDate: text,
        endDate: text,
        gpa: text,
      }),
    )
    .default([]),
  skills: z
    .array(
      z.object({
        category: text,
        items: textArray,
      }),
    )
    .default([]),
  projects: z
    .array(
      z.object({
        name: text,
        description: text,
        technologies: textArray,
        link: text,
        bullets: textArray,
      }),
    )
    .default([]),
  certifications: z
    .array(
      z.object({
        name: text,
        issuer: text,
        date: text,
      }),
    )
    .default([]),
  languages: z
    .array(
      z.object({
        name: text,
        proficiency: text,
      }),
    )
    .default([]),
  interests: textArray,
});

export const DimensionSchema = z.object({
  keywords: z.number().min(0).max(25),
  formatting: z.number().min(0).max(25),
  impact: z.number().min(0).max(25),
  clarity: z.number().min(0).max(25),
});

export const AtsAnalysisSchema = z.object({
  overallScore: z.number().min(0).max(100),
  dimensions: DimensionSchema,
  verdict: z.string(),
  issues: z
    .array(
      z.object({
        severity: z.enum(["high", "medium", "low"]),
        title: z.string(),
        description: z.string(),
        fix: z.string(),
      }),
    )
    .length(5),
  strengths: z
    .array(
      z.object({
        title: z.string(),
        evidence: z.string(),
      }),
    )
    .length(5),
  keywords: z.object({
    present: z.array(z.string()),
    missing: z.array(z.string()),
  }),
  bulletRewrites: z
    .array(
      z.object({
        id: z.string(),
        section: z.enum(["experience", "projects"]),
        entryIndex: z.number().int().min(0),
        bulletIndex: z.number().int().min(0),
        original: z.string(),
        rewritten: z.string(),
        rationale: z.string(),
      }),
    )
    // Real resumes can have fewer than 10 bullets; the prompt asks for 10-15
    // when enough exist, and normalizeAnalysis supplements missing ones.
    .max(15),
});

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(72),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(72),
});

export const profileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  targetRoleDefault: z.string().trim().max(120).optional(),
});

export const passwordSchema = z
  .object({
    currentPassword: z.string().min(1).max(72),
    newPassword: z.string().min(8).max(72),
  })
  .refine((value) => value.currentPassword !== value.newPassword, {
    message: "New password must be different from the current password",
    path: ["newPassword"],
  });

export const uploadBodySchema = z.object({
  title: z.string().trim().max(160).optional(),
});

export const createAnalysisSchema = z.object({
  resumeId: objectId,
  versionId: objectId,
  targetRole: z.string().trim().max(120).optional(),
});

export const createVersionSchema = z
  .object({
    baseVersionId: objectId,
    analysisId: objectId,
    selectedRewriteIds: z.array(z.string().trim().min(1).max(120)).max(15).optional(),
    applyAll: z.boolean().optional(),
  })
  .refine(
    (value) => Boolean(value.applyAll) || (value.selectedRewriteIds?.length ?? 0) > 0,
    "Select at least one rewrite or set applyAll to true",
  );

export const diffQuerySchema = z.object({
  fromVersionId: objectId,
  toVersionId: objectId,
  mode: z.enum(["words", "lines"]).default("words"),
});

export const versionsQuerySchema = z.object({
  search: z.string().trim().max(160).optional(),
  resumeId: objectId.optional(),
  source: z.enum(["upload", "ai_rewrite"]).optional(),
  sort: z.enum(["newest", "oldest"]).default("newest"),
});

export const historyQuerySchema = z.object({
  type: z.enum(["all", "upload", "analysis", "version"]).default("all"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
