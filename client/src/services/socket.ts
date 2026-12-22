import { io, type Socket } from "socket.io-client";

export function connectArenaSocket(opts: { token?: string; spectator?: boolean }): Socket {
  return io({
    autoConnect: true,
    transports: ["websocket", "polling"],
    auth: opts.spectator ? { spectator: true } : { token: opts.token },
  });
}
