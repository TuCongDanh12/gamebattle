import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { LoginRequest, LoginResponse, UserSlot } from "@arena/shared";
import type { ServerConfig } from "../config.js";

export function createAuthRouter(config: ServerConfig): Router {
  const router = Router();

  router.post("/login", (req, res) => {
    const body = req.body as Partial<LoginRequest> | undefined;
    const username = typeof body?.username === "string" ? body.username.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";

    if (username !== "coder1" && username !== "coder2") {
      res.status(401).json({ error: "Sai tên tài khoản (chỉ hỗ trợ coder1 hoặc coder2)" });
      return;
    }
    const slot: UserSlot = username;
    const valid = bcrypt.compareSync(password, config.passwordHashes[slot]);
    if (!valid) {
      res.status(401).json({ error: "Sai mật khẩu" });
      return;
    }

    const token = jwt.sign({ userId: slot, role: "FIGHTER" }, config.jwtSecret, {
      expiresIn: "12h",
    });
    const response: LoginResponse = {
      token,
      userId: slot,
      role: "FIGHTER",
    };
    res.json(response);
  });

  return router;
}
