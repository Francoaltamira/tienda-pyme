'use strict';

(() => {
  const TOKEN_KEY = 'tienda_pyme_token';
  const USER_KEY = 'tienda_pyme_user';
  const token = () => localStorage.getItem(TOKEN_KEY);

  async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (token()) headers.Authorization = `Bearer ${token()}`;
    const response = await fetch(url, {
      ...options,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && !location.pathname.endsWith('/login.html')) {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        location.href = '/login.html';
      }
      throw new Error(data.error || 'No se pudo completar la solicitud');
    }
    return data;
  }

  async function requireSession() {
    if (!token()) {
      location.replace('/login.html');
      throw new Error('Sesión no iniciada');
    }
    const data = await api('/api/auth/me');
    const user = data.usuario;
    document.body.classList.toggle('role-vendedor', user.rol === 'vendedor');
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    document.querySelectorAll('[data-user-name]').forEach((el) => { el.textContent = user.nombre; });
    document.querySelectorAll('[data-user-role]').forEach((el) => { el.textContent = user.rol === 'admin' ? 'Administrador' : 'Vendedor'; });
    document.querySelectorAll('[data-admin]').forEach((el) => { el.hidden = user.rol !== 'admin'; });
    document.querySelectorAll('[data-vendedor]').forEach((el) => { el.hidden = user.rol !== 'vendedor'; });
    return user;
  }

  async function logout() {
    try { if (token()) await api('/api/auth/logout', { method: 'POST' }); } catch (_) { /* limpiar sesión local igualmente */ }
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    location.href = '/login.html';
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-logout]');
    if (button) logout();
  });

  window.api = api;
  window.requireSession = requireSession;
  window.logout = logout;
  window.formatMoney = (amount) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(Number(amount || 0));
  window.currentUser = () => {
    try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
  };
})();
