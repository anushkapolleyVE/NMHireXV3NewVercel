// Login session shared by every tab.
//
// The login token lives in an HttpOnly cookie set by the backend at /auth/login, so the
// browser sends it from every tab and JavaScript never sees it. Here we only keep the
// signed-in user's profile (id, name, email, role) in localStorage, so pages can read it
// synchronously; it is checked against /auth/me whenever a tab opens.

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api').replace(/\/+$/, '');

const PROFILE_KEY = 'hirex.session';
// Used before the cookie login; removed so nothing stale is read.
const LEGACY_KEYS = ['accessToken', 'userId', 'userName', 'userEmail', 'userRole'];

// Pages without the recruiter app around them (sign-in, and the candidates' own scheduling links)
export const PUBLIC_PATHS = [/^\/$/, /^\/login/, /^\/register/, /^\/schedule\//, /^\/reschedule\//];

// The backend's message when the token is missing, expired or invalid
export const SESSION_INVALID_DETAIL = 'Could not validate authentication credentials';

export function getSession() {
  try {
    const profile = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
    return profile && profile.id ? profile : null;
  } catch {
    return null;
  }
}

export function saveSession(user) {
  localStorage.setItem(PROFILE_KEY, JSON.stringify({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  }));
}

export function clearSession() {
  localStorage.removeItem(PROFILE_KEY);
}

export const isSignedIn = () => Boolean(getSession());
export const getUserId = () => getSession()?.id || null;
export const getUserName = () => getSession()?.name || '';
export const getUserRole = () => getSession()?.role || '';
export const isAdmin = () => getUserRole() === 'ADMIN';

// A message to show once on the login page (e.g. why the user was signed out)
export function setLoginNotice(message) {
  sessionStorage.setItem('loginNotice', message);
}

export function takeLoginNotice() {
  const notice = sessionStorage.getItem('loginNotice') || '';
  sessionStorage.removeItem('loginNotice');
  return notice;
}

// Checks the cookie with the backend and refreshes the stored profile.
// Signed out (401) clears it; a network error keeps it, so a blip does not sign anyone out.
export async function refreshSession() {
  try {
    const response = await fetch(`${API_BASE_URL}/auth/me`, { credentials: 'include' });
    if (response.ok) {
      const data = await response.json();
      if (data?.user?.id) {
        saveSession(data.user);
        return getSession();
      }
    }
    if (response.status === 401 || response.status === 403) {
      clearSession();
      return null;
    }
  } catch {
    // offline or server unreachable: keep what we have
  }
  return getSession();
}

export async function signOut() {
  try {
    await fetch(`${API_BASE_URL}/auth/logout`, { method: 'POST', credentials: 'include' });
  } catch {
    // the profile is cleared below either way
  }
  clearSession();
}

export function removeLegacySession() {
  LEGACY_KEYS.forEach((key) => sessionStorage.removeItem(key));
}
