import express from "express";
import bcrypt from "bcrypt";
import { User } from "../models/User.js";
import { protect } from "../middleware/auth.js";
import { authLimiter } from "../middleware/rateLimiter.js";
import { validate } from "../middleware/validate.js";
import { loginSchema, passwordSchema, profileSchema, registerSchema } from "../utils/schemas.js";
import { AppError } from "../utils/AppError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { clearAuthCookie, setAuthCookie, signToken } from "../utils/jwt.js";

const router = express.Router();

router.post(
  "/register",
  authLimiter,
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const { name, email, password } = req.body;
    const existing = await User.findOne({ email });
    if (existing) {
      throw new AppError("An account with this email already exists.", 409);
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ name, email, passwordHash });
    setAuthCookie(res, signToken(user._id));

    res.status(201).json({ user });
  }),
);

router.post(
  "/login",
  authLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    const user = await User.findOne({ email }).select("+passwordHash");
    const valid = user ? await user.comparePassword(password) : false;

    if (!user || !valid) {
      throw new AppError("Invalid email or password.", 401);
    }

    setAuthCookie(res, signToken(user._id));
    user.passwordHash = undefined;
    res.json({ user });
  }),
);

router.post("/logout", (_req, res) => {
  clearAuthCookie(res);
  res.json({ message: "Logged out" });
});

router.get("/me", protect, (req, res) => {
  res.json({ user: req.user });
});

router.patch(
  "/profile",
  protect,
  validate(profileSchema),
  asyncHandler(async (req, res) => {
    const updates = {};
    if (req.body.name !== undefined) updates.name = req.body.name;
    if (req.body.targetRoleDefault !== undefined) {
      updates.targetRoleDefault = req.body.targetRoleDefault;
    }

    const user = await User.findByIdAndUpdate(req.user._id, updates, {
      new: true,
      runValidators: true,
    }).select("-passwordHash");

    res.json({ user });
  }),
);

router.patch(
  "/password",
  protect,
  validate(passwordSchema),
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id).select("+passwordHash");
    if (!user) throw new AppError("Not authenticated. Please log in to continue.", 401);

    const valid = await user.comparePassword(req.body.currentPassword);
    if (!valid) {
      throw new AppError("Current password is incorrect.", 400);
    }

    user.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    await user.save();
    res.json({ message: "Password updated" });
  }),
);

export default router;
