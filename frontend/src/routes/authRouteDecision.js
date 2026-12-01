export function authRouteDecision(status, access) {
  if (['initializing', 'unavailable'].includes(status)) return 'wait';
  if (access === 'private') {
    if (status === 'authenticating') return 'wait';
    return status === 'authenticated' ? 'allow' : 'login';
  }
  return status === 'authenticated' ? 'home' : 'allow';
}
