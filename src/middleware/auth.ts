import { parseCookies, verifyJwt } from '../utils/jwt';

export function requireRole(roles: Array<'cliente' | 'vendedor' | 'administrador'>) {
  return async (c: any, next: any) => {
    const cookies = parseCookies(c.req.header('Cookie'));
    const token = cookies['qmd_auth'];
    if (!token) return c.json({ error: 'No autenticado' }, 401);
    const payload = await verifyJwt(token, c.env.JWT_SECRET as string);
    if (!payload) return c.json({ error: 'Token inválido' }, 401);
    if (!roles.includes(payload.role)) return c.json({ error: 'Sin permisos' }, 403);
    c.set('auth', payload);
    return next();
  };
}

export function requireAuth() {
  return async (c: any, next: any) => {
    const cookies = parseCookies(c.req.header('Cookie'));
    const token = cookies['qmd_auth'];
    if (!token) return c.json({ error: 'No autenticado' }, 401);
    const payload = await verifyJwt(token, c.env.JWT_SECRET as string);
    if (!payload) return c.json({ error: 'Token inválido' }, 401);
    c.set('auth', payload);
    return next();
  };
}
