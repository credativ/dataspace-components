// SPDX-License-Identifier: Apache-2.0

import type { CreateUserInput, UpdateUserInput, UserDto } from '@edc-dashboard/shared';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { users, type UserRow } from '../db/schema.js';

const SALT_ROUNDS = 10;

function toDto(row: UserRow): UserDto {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listUsers(): Promise<UserDto[]> {
  const rows = await db.select().from(users).orderBy(users.createdAt);
  return rows.map(toDto);
}

export async function findUserById(id: string): Promise<UserDto | null> {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ? toDto(row) : null;
}

export async function findUserByEmail(email: string): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return row ?? null;
}

export async function countUsers(): Promise<number> {
  const rows = await db.select({ id: users.id }).from(users);
  return rows.length;
}

/** Returns the created user, or null when the email is already taken. */
export async function createUser(input: CreateUserInput): Promise<UserDto | null> {
  const existing = await findUserByEmail(input.email);
  if (existing) return null;

  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);
  const [row] = await db
    .insert(users)
    .values({ name: input.name, email: input.email, passwordHash })
    .returning();
  return toDto(row!);
}

export async function updateUser(input: UpdateUserInput): Promise<UserDto | null> {
  const patch: Partial<typeof users.$inferInsert> = {
    name: input.name,
    email: input.email,
    updatedAt: new Date(),
  };
  if (input.password && input.password.length > 0) {
    patch.passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);
  }
  const [row] = await db.update(users).set(patch).where(eq(users.id, input.user_id)).returning();
  return row ? toDto(row) : null;
}

export async function deleteUser(id: string): Promise<boolean> {
  const rows = await db.delete(users).where(eq(users.id, id)).returning({ id: users.id });
  return rows.length > 0;
}

/** Verifies credentials; returns the user DTO on success, otherwise null. */
export async function verifyCredentials(email: string, password: string): Promise<UserDto | null> {
  const row = await findUserByEmail(email);
  if (!row) return null;
  const ok = await bcrypt.compare(password, row.passwordHash);
  return ok ? toDto(row) : null;
}
