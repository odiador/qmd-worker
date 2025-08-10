-- Users and password reset
CREATE TABLE IF NOT EXISTS Usuario (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  nombre TEXT,
  apellido TEXT,
  rol TEXT NOT NULL DEFAULT 'cliente', -- 'cliente' | 'vendedor' | 'administrador'
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS PasswordResetToken (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES Usuario(id)
);

-- Seed an admin user (password: admin123) - replace hash accordingly in production
INSERT OR IGNORE INTO Usuario (email, password_hash, nombre, apellido, rol)
VALUES (
  'admin@admin.com',
  '$2a$10$Q9Qw6Qn1Qw6Qn1Qw6Qn1QeQ9Qw6Qn1Qw6Qn1Qw6Qn1Qw6Qn1Qw6Q.',
  'Admin', 'User', 'administrador'
);
