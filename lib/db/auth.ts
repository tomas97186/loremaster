import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { getPool } from "./pool";

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

export const SESSION_COOKIE = "lm_session";
const SESSION_DAYS = 30;

export interface AuthUser {
  id: string;
  /** Email o, per gli account giocatore senza email, il nome utente. */
  email: string;
  username: string | null;
}

/** Nomi utente: 3-32 caratteri tra lettere, numeri, punto, trattino e underscore. */
export const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,32}$/;

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function startSession(userId: string) {
  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await getPool().query(
    "insert into auth_sessions (token_hash, user_id, expires_at) values ($1, $2, $3)",
    [hashToken(token), userId, expires],
  );
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.COOKIE_SECURE === "true",
    expires,
  });
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const { rows } = await getPool().query<AuthUser>(
    `select u.id, coalesce(u.email, u.username) as email, u.username
       from auth_sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

/** Accesso con email oppure nome utente. */
export async function signInWithPassword(
  identifier: string,
  password: string,
): Promise<{ error: string | null; userId?: string }> {
  const { rows } = await getPool().query<{ id: string; password_hash: string }>(
    "select id, password_hash from users where email = lower($1) or lower(username) = lower($1) limit 1",
    [identifier.trim()],
  );
  const user = rows[0];
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return { error: "Credenziali non corrette." };
  }
  await startSession(user.id);
  return { error: null, userId: user.id };
}

/** Account giocatore: solo nome utente e password. */
export async function signUpWithUsername(
  username: string,
  password: string,
): Promise<{ error: string | null; userId?: string }> {
  const name = username.trim();
  if (!USERNAME_PATTERN.test(name)) {
    return { error: "Nome utente non valido: 3-32 caratteri tra lettere, numeri, punto, trattino e underscore." };
  }
  if (password.length < 8) return { error: "La password deve avere almeno 8 caratteri." };
  const existing = await getPool().query("select 1 from users where lower(username) = lower($1)", [name]);
  if (existing.rowCount) return { error: "Nome utente già in uso." };

  const { rows } = await getPool().query<{ id: string }>(
    "insert into users (username, password_hash) values ($1, $2) returning id",
    [name, await hashPassword(password)],
  );
  await startSession(rows[0].id);
  return { error: null, userId: rows[0].id };
}

export async function signUpWithPassword(
  email: string,
  password: string,
): Promise<{ error: string | null }> {
  const normalized = email.toLowerCase();
  const existing = await getPool().query("select 1 from users where email = $1", [normalized]);
  if (existing.rowCount) return { error: "Esiste già un account con questa email." };

  const { rows } = await getPool().query<{ id: string }>(
    "insert into users (email, password_hash) values ($1, $2) returning id",
    [normalized, await hashPassword(password)],
  );
  await startSession(rows[0].id);
  return { error: null };
}

export async function signOutCurrentUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) {
    await getPool().query("delete from auth_sessions where token_hash = $1", [hashToken(token)]);
  }
  cookieStore.delete(SESSION_COOKIE);
}
