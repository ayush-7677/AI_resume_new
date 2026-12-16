import express from "express";
import mongoose from "mongoose";
import { Analysis } from "../models/Analysis.js";
import { Resume } from "../models/Resume.js";
import { ResumeVersion } from "../models/ResumeVersion.js";
import { protect } from "../middleware/auth.js";
import { aiLimiter } from "../middleware/rateLimiter.js";
import { upload } from "../middleware/upload.js";
import { validate } from "../middleware/validate.js";
import { extractTextFromPdf } from "../services/pdf.service.js";
import { parseResumeWithGemini } from "../services/gemini.service.js";
import { buildDiff } from "../services/diff.service.js";
import { createRewriteVersion } from "../services/version.service.js";
import { AppError } from "../utils/AppError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  createVersionSchema,
  diffQuerySchema,
  uploadBodySchema,
} from "../utils/schemas.js";

const router = express.Router();

function assertObjectId(value, label = "id") {
  if (!mongoose.isValidObjectId(value)) {
    throw new AppError(`Invalid ${label}.`, 400);
  }
}

router.use(protect);

router.post(
  "/upload",
  aiLimiter,
  upload.single("file"),
  validate(uploadBodySchema),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new AppError("Please attach a PDF resume to upload.", 400);
    }

    const rawText = await extractTextFromPdf(req.file.buffer);
    const structuredData = await parseResumeWithGemini(rawText);

    const fallbackTitle = String(req.file.originalname || "")
      .replace(/\.pdf$/i, "")
      .replace(/[_-]+/g, " ")
      .trim();
    const title = (
      req.body.title?.trim() ||
      structuredData.basics?.name?.trim() ||
      fallbackTitle ||
      "Untitled resume"
    ).slice(0, 160);

    let resume;
    let version;
    try {
      resume = await Resume.create({
        userId: req.user._id,
        title,
        originalFileName: req.file.originalname,
        latestVersionNumber: 1,
      });

      version = await ResumeVersion.create({
        resumeId: resume._id,
        userId: req.user._id,
        versionNumber: 1,
        parentVersionId: null,
        source: "upload",
        rawText,
        structuredData,
      });

      resume.latestVersionId = version._id;
      await resume.save();

      res.status(201).json({ resume, version });
    } catch (error) {
      await Promise.allSettled(
        [
          version?._id ? ResumeVersion.deleteOne({ _id: version._id }) : null,
          resume?._id ? Resume.deleteOne({ _id: resume._id }) : null,
        ].filter(Boolean),
      );
      throw error;
    }
  }),
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const resumes = await Resume.find({ userId: req.user._id }).sort({ updatedAt: -1 });
    const versionCounts = await ResumeVersion.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(req.user._id) } },
      { $group: { _id: "$resumeId", count: { $sum: 1 } } },
    ]);
    const counts = new Map(versionCounts.map((item) => [String(item._id), item.count]));

    res.json({
      resumes: resumes.map((resume) => ({
        ...resume.toJSON(),
        versionCount: counts.get(String(resume._id)) || 0,
      })),
    });
  }),
);

router.get(
  "/:resumeId/diff",
  validate(diffQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const { resumeId } = req.params;
    assertObjectId(resumeId, "resume id");
    const { fromVersionId, toVersionId, mode } = req.validatedQuery;

    const [fromVersion, toVersion] = await Promise.all([
      ResumeVersion.findOne({
        _id: fromVersionId,
        resumeId,
        userId: req.user._id,
      }),
      ResumeVersion.findOne({
        _id: toVersionId,
        resumeId,
        userId: req.user._id,
      }),
    ]);

    if (!fromVersion || !toVersion) {
      throw new AppError("One or both versions could not be found.", 404);
    }

    const diff = buildDiff(fromVersion.rawText, toVersion.rawText, mode);

    res.json({
      fromVersion: {
        id: fromVersion._id,
        versionNumber: fromVersion.versionNumber,
        source: fromVersion.source,
      },
      toVersion: {
        id: toVersion._id,
        versionNumber: toVersion.versionNumber,
        source: toVersion.source,
      },
      ...diff,
    });
  }),
);

router.post(
  "/:resumeId/versions",
  validate(createVersionSchema),
  asyncHandler(async (req, res) => {
    const { resumeId } = req.params;
    assertObjectId(resumeId, "resume id");

    const result = await createRewriteVersion({
      resumeId,
      userId: req.user._id,
      ...req.body,
    });

    res.status(201).json(result);
  }),
);

router.get(
  "/:resumeId",
  asyncHandler(async (req, res) => {
    const { resumeId } = req.params;
    assertObjectId(resumeId, "resume id");

    const resume = await Resume.findOne({ _id: resumeId, userId: req.user._id });
    if (!resume) throw new AppError("Resume not found.", 404);

    const versions = await ResumeVersion.find({ resumeId, userId: req.user._id }).sort({
      versionNumber: -1,
    });

    if (!versions.length) {
      throw new AppError("No versions exist for this resume.", 404);
    }

    let activeVersion = versions.find((version) => String(version._id) === String(resume.latestVersionId)) || versions[0];
    if (req.query.versionId) {
      assertObjectId(req.query.versionId, "version id");
      const requested = versions.find(
        (version) => String(version._id) === String(req.query.versionId),
      );
      if (!requested) {
        throw new AppError("That version does not belong to this resume.", 404);
      }
      activeVersion = requested;
    }

    const [latestAnalysis, analysesCount] = await Promise.all([
      Analysis.findOne({ versionId: activeVersion._id, userId: req.user._id }).sort({
        createdAt: -1,
      }),
      Analysis.countDocuments({ versionId: activeVersion._id, userId: req.user._id }),
    ]);

    res.json({
      resume,
      versions: versions.map((version) => ({
        id: version._id,
        versionNumber: version.versionNumber,
        source: version.source,
        parentVersionId: version.parentVersionId,
        appliedRewriteIds: version.appliedRewriteIds,
        createdAt: version.createdAt,
      })),
      activeVersion,
      latestAnalysis,
      analysesCount,
    });
  }),
);

router.delete(
  "/:resumeId",
  asyncHandler(async (req, res) => {
    const { resumeId } = req.params;
    assertObjectId(resumeId, "resume id");

    const resume = await Resume.findOne({ _id: resumeId, userId: req.user._id });
    if (!resume) throw new AppError("Resume not found.", 404);

    await Promise.all([
      Analysis.deleteMany({ resumeId, userId: req.user._id }),
      ResumeVersion.deleteMany({ resumeId, userId: req.user._id }),
    ]);
    await Resume.deleteOne({ _id: resume._id });

    res.json({ message: "Resume deleted" });
  }),
);

export default router;
