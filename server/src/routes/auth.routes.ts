import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import { executeSql, queryRows } from '../config/db.js';
import { env } from '../config/env.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import type { JwtUserPayload, UserRow } from '../types/api.js';
import { AppError, isDbConnectionError, isMysqlError } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';
import {
  requestPasswordReset,
  resetPassword,
  verifyOtpCode,
} from '../services/otpService.js';
import {
  getLastSentOtpCode,
  getSentTestEmails,
  clearSentTestEmails,
} from '../services/mailService.js';

export const authRouter = Router();

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 10000 : 2500,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    data: null,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many authentication attempts. Please try again after 15 minutes.',
    },
  },
});

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(190).toLowerCase(),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(190).toLowerCase(),
  password: z.string().min(1).max(128),
});

const refreshSchema = z.object({
  refreshToken: z.string().trim().min(10),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Invalid email address.').max(190).toLowerCase(),
});

const verifyOtpSchema = z.object({
  email: z.string().trim().email('Invalid email address.').max(190).toLowerCase(),
  code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be a 6-digit number.'),
});

const resetPasswordSchema = z
  .object({
    resetToken: z.string().trim().min(32, 'Invalid reset token format.').max(128),
    password: z.string().min(8, 'Password must be at least 8 characters long.').max(128),
    confirmPassword: z.string().min(8).max(128),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

function signToken(payload: JwtUserPayload): string {
  const options: SignOptions = {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  };
  return jwt.sign(payload, env.JWT_SECRET, options);
}

function signRefreshToken(payload: JwtUserPayload): string {
  return jwt.sign({ ...payload, tokenType: 'refresh' }, env.JWT_SECRET, {
    expiresIn: '7d',
  });
}

// POST /api/auth/register — always creates a STUDENT account
authRouter.post('/register', authRateLimiter, validate({ body: registerSchema }), async (req, res, next) => {
  try {
    const { fullName, email, password } = req.body as z.infer<typeof registerSchema>;
    const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);

    const result = await executeSql(
      `INSERT INTO Users (full_name, email, password_hash, role, is_active)
       VALUES (?, ?, ?, 'STUDENT', TRUE)`,
      [fullName, email, passwordHash]
    );

    const userPayload: JwtUserPayload = {
      sub: result.insertId,
      email,
      fullName,
      role: 'STUDENT',
    };
    const token = signToken(userPayload);
    const refreshToken = signRefreshToken(userPayload);

    sendSuccess(
      res,
      {
        token,
        refreshToken,
        user: {
          id: userPayload.sub,
          fullName: userPayload.fullName,
          email: userPayload.email,
          role: userPayload.role,
        },
      },
      201
    );
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
authRouter.post('/login', authRateLimiter, validate({ body: loginSchema }), async (req, res, next) => {
  try {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const rows = await queryRows<UserRow[]>(
      `SELECT id, full_name, email, password_hash, role, is_active
         FROM Users
        WHERE email = ?
        LIMIT 1`,
      [email]
    );

    const user = rows[0];
    if (!user) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (!user.is_active) {
      throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been deactivated.');
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const userPayload: JwtUserPayload = {
      sub: user.id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
    };
    const token = signToken(userPayload);
    const refreshToken = signRefreshToken(userPayload);

    sendSuccess(res, {
      token,
      refreshToken,
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    if (err instanceof AppError || isDbConnectionError(err) || isMysqlError(err)) {
      next(err);
      return;
    }
    const requestId = randomUUID().slice(0, 8);
    console.error(`[Auth Login Error] ref=${requestId}`, err);
    next(
      new AppError(500, 'AUTH_INTERNAL_ERROR', 'Something went wrong during sign-in.', {
        requestId,
      })
    );
  }
});

// POST /api/auth/refresh — issues fresh access token from refresh token
authRouter.post('/refresh', authRateLimiter, validate({ body: refreshSchema }), async (req, res, next) => {
  try {
    const { refreshToken } = req.body as z.infer<typeof refreshSchema>;
    const decoded = jwt.verify(refreshToken, env.JWT_SECRET) as unknown as JwtUserPayload & {
      tokenType?: string;
    };

    if (decoded.tokenType !== 'refresh') {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Supplied token is not a valid refresh token.');
    }

    const rows = await queryRows<UserRow[]>(
      'SELECT id, full_name, email, role, is_active FROM Users WHERE id = ? LIMIT 1',
      [decoded.sub]
    );
    const user = rows[0];
    if (!user || !user.is_active) {
      throw new AppError(401, 'USER_INACTIVE', 'User associated with refresh token is disabled or deleted.');
    }

    const userPayload: JwtUserPayload = {
      sub: user.id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
    };

    const newAccessToken = signToken(userPayload);
    const newRefreshToken = signRefreshToken(userPayload);

    sendSuccess(res, {
      token: newAccessToken,
      refreshToken: newRefreshToken,
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err: unknown) {
    const error = err as { name?: string };
    if (error?.name === 'TokenExpiredError') {
      next(new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token has expired. Please sign in again.'));
      return;
    }
    if (error?.name === 'JsonWebTokenError') {
      next(new AppError(401, 'INVALID_REFRESH_TOKEN', 'Malformed or invalid refresh token signature.'));
      return;
    }
    next(err);
  }
});

// GET /api/auth/me
authRouter.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const rows = await queryRows<UserRow[]>(
      'SELECT id, full_name, email, role, is_active, created_at FROM Users WHERE id = ? LIMIT 1',
      [req.user!.sub]
    );
    const user = rows[0];
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Authenticated user no longer exists.');
    }
    sendSuccess(res, {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      role: user.role,
      isActive: Boolean(user.is_active),
      createdAt: user.created_at,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/forgot-password — Request 6-digit OTP code
authRouter.post('/forgot-password', validate({ body: forgotPasswordSchema }), async (req, res, next) => {
  try {
    const { email } = req.body as z.infer<typeof forgotPasswordSchema>;
    const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '127.0.0.1';
    const message = await requestPasswordReset(email, clientIp);
    sendSuccess(res, { message });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/verify-otp — Verify OTP code and obtain single-use reset token
authRouter.post('/verify-otp', validate({ body: verifyOtpSchema }), async (req, res, next) => {
  try {
    const { email, code } = req.body as z.infer<typeof verifyOtpSchema>;
    const result = await verifyOtpCode(email, code);
    sendSuccess(res, { resetToken: result.resetToken });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/reset-password — Reset password with single-use verified reset token
authRouter.post('/reset-password', validate({ body: resetPasswordSchema }), async (req, res, next) => {
  try {
    const { resetToken, password } = req.body as z.infer<typeof resetPasswordSchema>;
    await resetPassword(resetToken, password);
    sendSuccess(res, {
      message: 'Password has been reset successfully. Please sign in with your new password.',
    });
  } catch (err) {
    next(err);
  }
});

// Test-only endpoints to retrieve mock OTP codes and reset state in automated tests
if (env.NODE_ENV === 'test') {
  authRouter.get('/test/last-otp', (req, res) => {
    const email = (req.query.email as string) || '';
    const code = getLastSentOtpCode(email);
    res.json({ success: true, code, emails: getSentTestEmails() });
  });

  authRouter.post('/test/reset-otp-state', async (_req, res) => {
    await executeSql('DELETE FROM Password_Reset_Tokens');
    await executeSql('DELETE FROM Password_Reset_Otps');
    await executeSql('DELETE FROM Rate_Limits');
    clearSentTestEmails();
    res.json({ success: true });
  });
}

