import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: env.NODE_ENV === "production" ? "none" : "lax",
    path: "/",
  };
}

export function signToken(userId) {
  return jwt.sign({ sub: userId.toString() }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN,
  });
}

export function verifyToken(token) {
  return jwt.verify(token, env.JWT_SECRET);
}

export function setAuthCookie(res, token) {
  const decoded = jwt.decode(token);
  const maxAge =
    decoded?.exp && decoded.exp * 1000 > Date.now()
      ? decoded.exp * 1000 - Date.now()
      : SEVEN_DAYS_MS;
  res.cookie("token", token, {
    ...cookieOptions(),
    maxAge,
  });
}

export function clearAuthCookie(res) {
  res.clearCookie("token", cookieOptions());
}
