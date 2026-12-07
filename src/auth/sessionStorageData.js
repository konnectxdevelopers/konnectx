function storedUser(user) {
  return {
    id: user.id || null,
    name: user.name || '',
    email: user.email || '',
    capabilities: Array.isArray(user.capabilities) ? user.capabilities : [],
    activeMode: user.activeMode || 'hiring',
    selectedRole: user.selectedRole || null,
    roles: Array.isArray(user.roles)
      ? user.roles.map((item) =>
        typeof item === 'string'
          ? item
          : {
            role: item.role,
            profileCompletionStatus: item.profileCompletionStatus || 'incomplete',
          }
      )
      : [],
  };
}

export function serializeSession(session) {
  if (!session?.token || !session.user) {
    throw new Error('A valid session is required for persistence.');
  }

  return JSON.stringify({
    mode: session.mode || 'remote',
    token: session.token,
    user: storedUser(session.user),
  });
}

export function deserializeSession(value) {
  if (!value) {
    return null;
  }

  const saved = JSON.parse(value);
  if (
    typeof saved?.token !== 'string' ||
    !saved.token ||
    !saved.user ||
    typeof saved.user !== 'object'
  ) {
    throw new Error('The saved login session is invalid.');
  }

  return {
    mode: saved.mode || 'remote',
    token: saved.token,
    user: storedUser(saved.user),
  };
}
