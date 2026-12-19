import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { User } from "../models/user.model.js";

// A deletion first closes the account to new writes, then waits for existing
// writes to finish. Expiry recovers leases left by a terminated serverless instance.
export async function accountWriteLease(req: Request, res: Response, next: NextFunction) {
  const id = req.session.auth?.userId;
  if (["GET", "HEAD", "OPTIONS"].includes(req.method) || !id || !/^[a-f\d]{24}$/i.test(id)) { next(); return; }
  const lease = randomUUID();
  const result = await User.updateOne({ _id: id, accountState: { $ne: "deleting" } }, [
    { $set: { writeLeases: { $concatArrays: [
      { $filter: { input: { $ifNull: ["$writeLeases", []] }, as: "l", cond: { $gt: ["$$l.expiresAt", "$$NOW"] } } },
      [{ id: lease, expiresAt: new Date(Date.now() + 15 * 60 * 1000) }],
    ] } } },
  ], { updatePipeline: true });
  if (!result.matchedCount) { res.status(409).json({ error: { code: "ACCOUNT_UNAVAILABLE", message: "This account is unavailable." } }); return; }
  // Release after the handler finishes its writes and before ending the
  // response. A disconnected client never releases a still-running handler.
  const end = res.end;
  let ending = false;
  res.end = function (...args: Parameters<typeof res.end>) {
    if (ending) return res;
    ending = true;
    void User.updateOne({ _id: id }, { $pull: { writeLeases: { id: lease } } })
      .catch(() => {}).finally(() => { Reflect.apply(end, res, args); });
    return res;
  } as typeof res.end;
  next();
}
