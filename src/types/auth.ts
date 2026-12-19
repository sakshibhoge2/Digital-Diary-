export type AuthUser = {
  id: string;
  fullName: string;
  email: string;
  isEmailVerified: boolean;
  accountState?: 'deleting';
};

export type LoginData = { email: string; password: string };
export type RegisterData = LoginData & { fullName: string; confirmPassword: string };
export type FieldErrors = Partial<Record<keyof RegisterData, string>>;
