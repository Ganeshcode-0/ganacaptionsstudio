/**
 * Supabase Auth REST client service for signup, login, logout, refresh,
 * password recovery, profile updates, and safe account deletion.
 * Requires configured SUPABASE_URL + SUPABASE_ANON_KEY / SERVICE_ROLE_KEY at runtime.
 */

const { AuthenticationError, ValidationError } = require('../errors/app-errors');

class AuthService {
  constructor(options = {}) {
    this.supabaseUrl = options.supabaseUrl || '';
    this.anonKey = options.supabasePublishableKey || options.supabaseAnonKey || '';
    this.serviceRoleKey = options.supabaseServiceRoleKey || '';
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.profileStore = options.profileStore || null;
  }

  requireSupabaseConfig(useServiceRole = false) {
    if (!this.supabaseUrl || !this.anonKey || (useServiceRole && !this.serviceRoleKey)) {
      throw new ValidationError('Supabase authentication credentials are not configured.');
    }
  }

  async authRequest(path, { method = 'POST', body, accessToken, useServiceRole = false } = {}) {
    this.requireSupabaseConfig(useServiceRole);
    const key = useServiceRole ? this.serviceRoleKey : this.anonKey;
    const res = await this.fetchImpl(`${this.supabaseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        Authorization: `Bearer ${accessToken || key}`
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) {
      throw new AuthenticationError(data?.msg || data?.error_description || `Auth request rejected (HTTP ${res.status}).`);
    }
    return data;
  }

  async register({ email, password, displayName = '' }) {
    if (!email || !password || password.length < 8) {
      throw new ValidationError('Valid email and password (>= 8 chars) are required.');
    }
    return this.authRequest('/auth/v1/signup', {
      body: { email, password, data: { display_name: displayName } }
    });
  }

  async login({ email, password }) {
    if (!email || !password) {
      throw new ValidationError('Email and password are required.');
    }
    return this.authRequest('/auth/v1/token?grant_type=password', {
      body: { email, password }
    });
  }

  async refresh(refreshToken) {
    if (!refreshToken) throw new ValidationError('refresh_token is required.');
    return this.authRequest('/auth/v1/token?grant_type=refresh_token', {
      body: { refresh_token: refreshToken }
    });
  }

  async logout(accessToken) {
    if (!accessToken) throw new AuthenticationError('Access token required.');
    return this.authRequest('/auth/v1/logout', { method: 'POST', accessToken });
  }

  async forgotPassword(email, redirectTo) {
    if (!email) throw new ValidationError('Email is required.');
    return this.authRequest('/auth/v1/recover', {
      body: { email, ...(redirectTo ? { redirect_to: redirectTo } : {}) }
    });
  }

  async resetPassword(accessToken, newPassword) {
    if (!accessToken) throw new AuthenticationError('Recovery access token required.');
    if (!newPassword || newPassword.length < 8) {
      throw new ValidationError('New password must be at least 8 characters.');
    }
    return this.authRequest('/auth/v1/user', {
      method: 'PUT',
      accessToken,
      body: { password: newPassword }
    });
  }

  async getProfile(actorUserId) {
    if (!actorUserId) throw new AuthenticationError();
    if (this.profileStore) return this.profileStore.getProfile(actorUserId);
    return { id: actorUserId };
  }

  async updateProfile(actorUserId, updates) {
    if (!actorUserId) throw new AuthenticationError();
    if (!updates || typeof updates.displayName !== 'string') {
      throw new ValidationError('displayName must be a string.');
    }
    if (this.profileStore) {
      return this.profileStore.updateProfile(actorUserId, { displayName: updates.displayName.trim() });
    }
    return { id: actorUserId, displayName: updates.displayName.trim() };
  }

  async deleteAccount(actorUserId) {
    if (!actorUserId) throw new AuthenticationError();
    if (this.profileStore) {
      await this.profileStore.softDeleteUser(actorUserId);
    }
    if (this.supabaseUrl && this.serviceRoleKey && this.fetchImpl) {
      await this.authRequest(`/auth/v1/admin/users/${encodeURIComponent(actorUserId)}`, {
        method: 'DELETE',
        useServiceRole: true
      });
    }
    return { deleted: true, userId: actorUserId };
  }
}

module.exports = { AuthService };
