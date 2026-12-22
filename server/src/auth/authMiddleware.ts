import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import type { UserSlot } from "@arena/shared";
import type { ServerConfig } from "../config.js";

export interface AuthJwtPayload {
  userId: UserSlot;
  role: "FIGHTER";
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthJwtPayload;
    }
  }
}

export function verifyFighterToken(token: string, jwtSecret: string): AuthJwtPayload | null {
  try {
    const decoded = jwt.verify(token, jwtSecret) as Partial<AuthJwtPayload>;
    if (
      (decoded.userId === "coder1" || decoded.userId === "coder2") &&
      decoded.role === "FIGHTER"
    ) {
      return { userId: decoded.userId, role: "FIGHTER" };
    }
    return null;
  } catch {
    return null;
  }
}

export function requireFighterAuth(config: ServerConfig): RequestHandler {
  return (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ error: "Thiếu token xác thực Bearer JWT" });
      return;
    }
    const token = authHeader.slice("Bearer ".length).trim();
    const payload = verifyFighterToken(token, config.jwtSecret);
    if (!payload) {
      res.status(401).json({ error: "Token không hợp lệ hoặc đã hết hạn" });
      return;
    }
    req.user = payload;
    next();
  };
}
