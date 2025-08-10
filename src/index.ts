import bcrypt from 'bcryptjs';
import { fromHono, getSwaggerUI } from 'chanfana';
import { Context, Hono } from 'hono';
import { carroRoutes } from './endpoints/carro';
import { detalleRoutes } from './endpoints/detalle';
import { notificacionRoutes } from './endpoints/notificacion';
import { createCookie, parseCookies, signJwt, verifyJwt } from './utils/jwt';
import { requireAuth as authRequired, requireRole } from './middleware/auth';

declare var crypto: Crypto;

const openapi = fromHono(new Hono(), {
  schema: { openapi: '3.1.0', info: { title: 'QMD API', version: '1.0.0' } }
});

// --- CORS Middleware ---
openapi.use('*', async (c, next) => {
  await next();
  const origin = c.req.header('Origin');
  if (origin) {
    c.res.headers.set('Access-Control-Allow-Origin', origin);
    c.res.headers.set('Vary', 'Origin');
  } else {
    c.res.headers.set('Access-Control-Allow-Origin', '*');
  }
  c.res.headers.set('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  c.res.headers.set('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-admin-token');
  c.res.headers.set('Access-Control-Allow-Credentials', 'true');
  c.res.headers.set('X-Frame-Options', 'DENY');
  c.res.headers.set('X-Content-Type-Options', 'nosniff');
  c.res.headers.set('Referrer-Policy', 'no-referrer');
});

// --- Opcional: responder preflight ---
openapi.options('*', (c) => {
  const origin = c.req.header('Origin');
  if (origin) {
    c.res.headers.set('Access-Control-Allow-Origin', origin);
    c.res.headers.set('Vary', 'Origin');
  } else {
    c.res.headers.set('Access-Control-Allow-Origin', '*');
  }
  c.res.headers.set('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  c.res.headers.set('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-admin-token');
  c.res.headers.set('Access-Control-Allow-Credentials', 'true');
  return c.body(null, 204);
});

// --- RUTAS PRINCIPALES ---
// Solo rutas globales (ciudadanos, productos, notificaciones)
openapi.get('/productos', async (c) => {
  try {
    const db = c.env.DB;
    const { results } = await db.prepare('SELECT * FROM Producto WHERE estado IS NULL OR estado != "inactivo"').all();
    return c.json(results);
  } catch (err) {
    console.error('Error en /productos:', err);
    return c.json({ error: 'Error interno en /productos', detalle: String(err) }, 500);
  }
});

// GET /ciudadanos - Listar ciudadanos
openapi.get('/ciudadanos', async (c) => {
  try {
    const db = c.env.DB;
    const { results } = await db.prepare('SELECT id, cedula, nombre, apellido FROM Ciudadano').all();
    return c.json(results);
  } catch (err) {
    console.error('Error en /ciudadanos:', err);
    return c.json({ error: 'Error interno en /ciudadanos', detalle: String(err) }, 500);
  }
});

// GET /ciudadanos/:id - Obtener un ciudadano por ID
openapi.get('/ciudadanos/:id', async (c: Context) => {
  try {
    const db = c.env.DB;
    const id = c.req.param('id');
    const ciudadano = await db.prepare('SELECT * FROM Ciudadano WHERE id = ?').bind(id).first();
    if (!ciudadano) {
      return c.json({ error: 'No encontrado' }, 404);
    }
    return c.json(ciudadano);
  } catch (err) {
    console.error('Error en /ciudadanos/:id:', err);
    return c.json({ error: 'Error interno en /ciudadanos/:id', detalle: String(err) }, 500);
  }
});

// --- LOGIN ADMIN CON TOKEN ---
// New Auth endpoints using JWT (cookie)
openapi.post('/auth/register', async (c) => {
  const { email, password, nombre, apellido, rol } = await c.req.json();
  if (!email || !password) return c.json({ error: 'Email y contraseña requeridos' }, 400);
  const db = c.env.DB;
  const exists = await db.prepare('SELECT id FROM Usuario WHERE email = ?').bind(email).first();
  if (exists) return c.json({ error: 'Email ya registrado' }, 409);
  const hash = await bcrypt.hash(password, 10);
  const role: string = ['cliente', 'vendedor', 'administrador'].includes(rol) ? rol : 'cliente';
  const res = await db.prepare('INSERT INTO Usuario (email, password_hash, nombre, apellido, rol) VALUES (?, ?, ?, ?, ?)')
    .bind(email, hash, nombre || null, apellido || null, role).run();
  return c.json({ ok: true, id: res.lastInsertRowId });
});

openapi.post('/auth/login', async (c) => {
  const { email, password } = await c.req.json();
  const db = c.env.DB;
  const user = await db.prepare('SELECT id, email, password_hash, rol, nombre, apellido FROM Usuario WHERE email = ?').bind(email).first();
  if (!user) return c.json({ error: 'Credenciales inválidas' }, 401);
  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) return c.json({ error: 'Credenciales inválidas' }, 401);
  const secret = c.env.JWT_SECRET as string;
  const jwt = await signJwt({ sub: String(user.id), email: user.email, role: user.rol, name: `${user.nombre ?? ''} ${user.apellido ?? ''}`.trim() }, secret, 60 * 60 * 24 * 7);
  const cookie = createCookie('qmd_auth', jwt, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: 60 * 60 * 24 * 7 });
  const resp = c.json({ ok: true, user: { id: user.id, email: user.email, rol: user.rol, nombre: user.nombre, apellido: user.apellido } });
  resp.headers.append('Set-Cookie', cookie);
  return resp;
});

openapi.post('/auth/logout', async (c) => {
  const resp = c.json({ ok: true });
  resp.headers.append('Set-Cookie', 'qmd_auth=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict');
  return resp;
});

openapi.get('/auth/me', async (c) => {
  const cookies = parseCookies(c.req.header('Cookie'));
  const token = cookies['qmd_auth'];
  if (!token) return c.json({ authenticated: false }, 200);
  const payload = await verifyJwt(token, c.env.JWT_SECRET as string);
  if (!payload) return c.json({ authenticated: false }, 200);
  return c.json({ authenticated: true, user: { id: payload.sub, email: payload.email, rol: payload.role, name: payload.name } });
});

// Auth middleware helpers are provided by ./middleware/auth

// Profile endpoints
openapi.get('/auth/profile', authRequired(), async (c: any) => {
  const auth = c.get('auth');
  const db = c.env.DB;
  const user = await db
    .prepare('SELECT id, email, nombre, apellido, rol FROM Usuario WHERE id = ?')
    .bind(auth.sub)
    .first();
  return c.json({ user });
});

openapi.put('/auth/profile', authRequired(), async (c: any) => {
  const auth = c.get('auth');
  const body = await c.req.json();
  const nombre = body.nombre ?? null;
  const apellido = body.apellido ?? null;
  const db = c.env.DB;
  await db
    .prepare('UPDATE Usuario SET nombre = ?, apellido = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .bind(nombre, apellido, auth.sub)
    .run();
  return c.json({ ok: true });
});

// Password reset: request
openapi.post('/auth/password/request', async (c) => {
  const { email } = await c.req.json();
  if (!email) return c.json({ ok: true }); // do not reveal
  const db = c.env.DB;
  const user = await db.prepare('SELECT id FROM Usuario WHERE email = ?').bind(email).first();
  if (!user) return c.json({ ok: true });
  const token = crypto.getRandomValues(new Uint8Array(16)).reduce((s, b) => s + b.toString(16).padStart(2, '0'), '');
  const exp = new Date(Date.now() + 1000 * 60 * 30).toISOString();
  await db.prepare('INSERT INTO PasswordResetToken (user_id, token, expires_at) VALUES (?, ?, ?)')
    .bind(user.id, token, exp).run();
  // TODO: send email with token link using existing resend util
  return c.json({ ok: true });
});

// Password reset: confirm
openapi.post('/auth/password/reset', async (c) => {
  const { token, password } = await c.req.json();
  if (!token || !password) return c.json({ error: 'Datos inválidos' }, 400);
  const db = c.env.DB;
  const rec = await db.prepare('SELECT id, user_id, expires_at, used FROM PasswordResetToken WHERE token = ?').bind(token).first();
  if (!rec || rec.used) return c.json({ error: 'Token inválido' }, 400);
  if (new Date(rec.expires_at).getTime() < Date.now()) return c.json({ error: 'Token expirado' }, 400);
  const hash = await bcrypt.hash(password, 10);
  await db.prepare('UPDATE Usuario SET password_hash = ? WHERE id = ?').bind(hash, rec.user_id).run();
  await db.prepare('UPDATE PasswordResetToken SET used = 1 WHERE id = ?').bind(rec.id).run();
  return c.json({ ok: true });
});

// requireRole is now imported from middleware/auth

// --- ENDPOINTS PROTEGIDOS ---
openapi.put('/editciudadano/:id', requireRole(['administrador']), async (c: Context) => {
  try {
    const db = c.env.DB;
    const id = c.req.param('id');
    const data = await c.req.json();
    await db.prepare('UPDATE Ciudadano SET nombre = ?, apellido = ?, cedula = ?, direccion = ?, telefono = ?, email = ?, fechaNacimiento = ?, genero = ?, estado = ? WHERE id = ?')
      .bind(
        data.nombre,
        data.apellido,
        data.cedula,
        data.direccion,
        data.telefono,
        data.email,
        data.fechaNacimiento,
        data.genero,
        data.estado,
        id
      ).run();
    return c.json({ success: true });
  } catch (err) {
    return c.json({ error: 'Error al actualizar ciudadano', detalle: String(err) }, 500);
  }
});

openapi.delete('/ciudadanos/:id', requireRole(['administrador']), async (c: Context) => {
  try {
    const db = c.env.DB;
    const id = c.req.param('id');
    // Eliminar detalles relacionados a los carros del ciudadano
    const carros = await db.prepare('SELECT id FROM CarroCompras WHERE ciudadanoId = ?').bind(id).all();
    for (const carro of carros.results) {
      await db.prepare('DELETE FROM DetalleProducto WHERE carroId = ?').bind(carro.id).run();
    }
    // Eliminar carros del ciudadano
    await db.prepare('DELETE FROM CarroCompras WHERE ciudadanoId = ?').bind(id).run();
    // Eliminar el ciudadano
    await db.prepare('DELETE FROM Ciudadano WHERE id = ?').bind(id).run();
    return c.json({ success: true });
  } catch (err) {
    console.error('Error en DELETE /ciudadanos/:id:', err);
    return c.json({ error: 'Error al eliminar ciudadano', detalle: String(err) }, 500);
  }
});

openapi.get('/carro/:ciudadanoId', async (c: Context) => {
  try {
    const db = c.env.DB;
    const ciudadanoId = c.req.param('ciudadanoId');
    const { results } = await db.prepare('SELECT * FROM CarroCompras WHERE ciudadanoId = ?').bind(ciudadanoId).all();
    return c.json(results);
  } catch (err) {
    return c.json({ error: 'Error al obtener carros', detalle: String(err) }, 500);
  }
});

// POST /ciudadanos - Crear un nuevo ciudadano
openapi.post('/ciudadanos', async (c: Context) => {
  try {
    const db = c.env.DB;
    const data = await c.req.json();
    console.log('Intentando crear ciudadano con datos:', data);
    const result = await db.prepare(`
      INSERT INTO Ciudadano (nombre, apellido, cedula, email, direccion, telefono, fechaNacimiento, genero, estado)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      data.nombre,
      data.apellido,
      data.cedula,
      data.email || null,
      data.direccion || null,
      data.telefono || null,
      data.fechaNacimiento || null,
      data.genero || null,
      'Activo' // Estado por defecto
    ).run();
    console.log('Resultado de inserción:', result);
    const ciudadano = await db.prepare('SELECT * FROM Ciudadano WHERE id = ?').bind(result.lastInsertRowId).first();
    console.log('Ciudadano creado:', ciudadano);
    return c.json(ciudadano);
  } catch (err) {
    console.error('Error al crear ciudadano:', err);
    return c.json({ error: 'Error al crear ciudadano', detalle: String(err) }, 500);
  }
});

openapi.route('/carro', carroRoutes);
openapi.route('/carro', detalleRoutes);
openapi.route('/notificaciones', notificacionRoutes);

const app = new Hono();
app.route('/api', openapi);
app.get('/', (c) => c.html(getSwaggerUI('/api/openapi.json')));

export default app;
