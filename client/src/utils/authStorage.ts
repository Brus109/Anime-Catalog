export type StoredAuthUser = {
  id: string;
  email: string;
  accessToken?: string;
};

const AUTH_STORAGE_KEY = "animerep.auth_user";
const AUTH_EVENT_NAME = "animerep-auth-changed";

export function getStoredAuthUser(): StoredAuthUser | null {
  const rawValue = localStorage.getItem(AUTH_STORAGE_KEY);

  if (!rawValue) {
    return null;
  }

  try {
    return JSON.parse(rawValue) as StoredAuthUser;
  } catch {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    return null;
  }
}

export function setStoredAuthUser(user: StoredAuthUser) {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event(AUTH_EVENT_NAME));
}

export function clearStoredAuthUser() {
  localStorage.removeItem(AUTH_STORAGE_KEY);
  window.dispatchEvent(new Event(AUTH_EVENT_NAME));
}

export function subscribeToAuthChanges(listener: () => void) {
  window.addEventListener(AUTH_EVENT_NAME, listener);
  window.addEventListener("storage", listener);

  return () => {
    window.removeEventListener(AUTH_EVENT_NAME, listener);
    window.removeEventListener("storage", listener);
  };
}
