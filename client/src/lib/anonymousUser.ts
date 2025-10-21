const USER_ID_KEY = 'anonchat_user_id';
const USER_DISPLAY_NAME_KEY = 'anonchat_display_name';
const USER_AVATAR_COLOR_KEY = 'anonchat_avatar_color';

const AVATAR_COLORS = [
  '220 90% 56%',
  '168 76% 42%',
  '280 65% 60%',
  '25 95% 53%',
  '340 82% 52%',
  '142 71% 45%',
  '262 83% 58%',
];

function generateRandomId(): string {
  return crypto.randomUUID();
}

function generateDisplayName(): string {
  // Generate unique name like "user_a3f2b1c5"
  const uniqueId = crypto.randomUUID().substring(0, 8);
  return `user_${uniqueId}`;
}

function getRandomAvatarColor(): string {
  return AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
}

export function getOrCreateAnonymousUser(): { id: string; displayName: string; avatarColor: string } {
  let userId = localStorage.getItem(USER_ID_KEY);
  let displayName = localStorage.getItem(USER_DISPLAY_NAME_KEY);
  let avatarColor = localStorage.getItem(USER_AVATAR_COLOR_KEY);

  if (!userId) {
    userId = generateRandomId();
    localStorage.setItem(USER_ID_KEY, userId);
  }

  if (!displayName) {
    displayName = generateDisplayName();
    localStorage.setItem(USER_DISPLAY_NAME_KEY, displayName);
  }

  if (!avatarColor) {
    avatarColor = getRandomAvatarColor();
    localStorage.setItem(USER_AVATAR_COLOR_KEY, avatarColor);
  }

  return { id: userId, displayName, avatarColor };
}

export function updateDisplayName(newName: string): void {
  localStorage.setItem(USER_DISPLAY_NAME_KEY, newName);
}

export function getCurrentUserId(): string | null {
  // Check for authenticated user first
  const authUser = localStorage.getItem('authUser');
  if (authUser) {
    try {
      const user = JSON.parse(authUser);
      return user.id;
    } catch {
      // Invalid JSON, fall through to anonymous
    }
  }
  
  // Fall back to anonymous user ID
  return localStorage.getItem(USER_ID_KEY);
}

export function clearAnonymousUser(): void {
  localStorage.removeItem(USER_ID_KEY);
  localStorage.removeItem(USER_DISPLAY_NAME_KEY);
  localStorage.removeItem(USER_AVATAR_COLOR_KEY);
}
