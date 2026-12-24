import { beforeEach } from "vitest";
import { signToken, type JwtPayload } from "../../src/lib/auth.js";
import { UserModel } from "../../src/models/User.js";

type Role = JwtPayload["role"];

export const PEOPLE: Record<Role, { sub: string; email: string }> = {
  admin: { sub: "665f00000000000000000001", email: "admin@example.com" },
  staff: { sub: "665f00000000000000000002", email: "staff@example.com" },
  customer: { sub: "665f00000000000000000003", email: "customer@example.com" },
};

/** One account of each role before every test. Call it after `useTestDb()`. */
export function usePeople(): void {
  beforeEach(async () => {
    await UserModel.create(
      Object.entries(PEOPLE).map(([role, { sub, email }]) => ({ _id: sub, email, role })),
    );
  });
}

export const tokenOf = (role: Role) => signToken({ ...PEOPLE[role], role });
