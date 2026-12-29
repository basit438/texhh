import { combineWithAllErrors, err, ok, type Result } from './result';

export interface FieldError {
  readonly field: string;
  readonly message: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function fieldErrorsToMap(errors: readonly FieldError[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const item of errors) {
    if (!map[item.field]) map[item.field] = item.message;
  }
  return map;
}

export function validateEmailField(email: string): Result<string, FieldError> {
  const cleaned = email.trim().toLowerCase();
  if (!cleaned) {
    return err({ field: 'email', message: 'Email address is required.' });
  }
  if (!EMAIL_RE.test(cleaned)) {
    return err({ field: 'email', message: 'Enter a valid email address (e.g. you@example.com).' });
  }
  return ok(cleaned);
}

export function validateNameField(name: string): Result<string, FieldError> {
  const cleaned = name.trim();
  if (!cleaned) {
    return err({ field: 'name', message: 'Full name is required.' });
  }
  if (cleaned.length < 2) {
    return err({ field: 'name', message: 'Name must be at least 2 characters.' });
  }
  if (cleaned.length > 80) {
    return err({ field: 'name', message: 'Name must be 80 characters or fewer.' });
  }
  return ok(cleaned);
}

export function validateLoginPassword(password: string): Result<string, FieldError> {
  if (!password) {
    return err({ field: 'password', message: 'Password is required.' });
  }
  return ok(password);
}

export function validateNewPassword(password: string): Result<string, FieldError> {
  if (!password) {
    return err({ field: 'password', message: 'Password is required.' });
  }
  if (password.length < 8) {
    return err({ field: 'password', message: 'Password must be at least 8 characters.' });
  }
  if (password.length > 128) {
    return err({ field: 'password', message: 'Password must be 128 characters or fewer.' });
  }
  return ok(password);
}

export function validateConfirmPassword(
  password: string,
  confirmPassword: string,
): Result<string, FieldError> {
  if (!confirmPassword) {
    return err({ field: 'confirmPassword', message: 'Please confirm your password.' });
  }
  if (password !== confirmPassword) {
    return err({ field: 'confirmPassword', message: 'Passwords do not match.' });
  }
  return ok(confirmPassword);
}

export interface LoginInput {
  email: string;
  password: string;
}

export function validateLoginForm(input: LoginInput): Result<LoginInput, FieldError[]> {
  const combined = combineWithAllErrors([
    validateEmailField(input.email),
    validateLoginPassword(input.password),
  ]);
  if (!combined.ok) return combined;
  return ok({ email: combined.value[0], password: combined.value[1] });
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface ValidatedRegisterData {
  name: string;
  email: string;
  password: string;
}

export function validateRegisterForm(
  input: RegisterInput,
): Result<ValidatedRegisterData, FieldError[]> {
  const combined = combineWithAllErrors([
    validateNameField(input.name),
    validateEmailField(input.email),
    validateNewPassword(input.password),
    validateConfirmPassword(input.password, input.confirmPassword),
  ]);
  if (!combined.ok) return combined;
  return ok({
    name: combined.value[0],
    email: combined.value[1],
    password: combined.value[2],
  });
}

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Too short' | 'Weak' | 'Fair' | 'Good' | 'Strong';
}

export function getPasswordStrength(password: string): PasswordStrength {
  if (!password || password.length < 8) {
    return { score: 0, label: 'Too short' };
  }
  let score = 1;
  if (password.length >= 10) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;
  const clamped = Math.min(4, score) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, PasswordStrength['label']> = {
    1: 'Weak',
    2: 'Fair',
    3: 'Good',
    4: 'Strong',
  };
  return { score: clamped, label: labels[clamped] };
}
