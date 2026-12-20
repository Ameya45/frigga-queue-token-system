const API_BASE = import.meta.env.VITE_API_URL || '/api';

export class ApiError extends Error {
  constructor(message, status, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

async function request(path, options = {}) {
  const { body, headers = {}, ...rest } = options;

  const config = {
    credentials: 'include',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    ...rest,
  };

  const response = await fetch(`${API_BASE}${path}`, config);
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    throw new ApiError(
      data?.message || `Request failed with status ${response.status}`,
      response.status,
      data
    );
  }

  return data;
}

export const authApi = {
  register: (payload) => request('/auth/register', { method: 'POST', body: payload }),
  login: (payload) => request('/auth/login', { method: 'POST', body: payload }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),
};

export const queueApi = {
  listQueues: () => request('/queue/queues'),
  createQueue: (payload) => request('/queue/queues', { method: 'POST', body: payload }),
  toggleQueue: (slug) => request(`/queue/queues/${encodeURIComponent(slug)}/toggle`, { method: 'PATCH' }),
  getStats: (slug, date) => {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    return request(`/queue/queues/${encodeURIComponent(slug)}/stats${qs}`);
  },
  nextTicket: (slug) => request(`/queue/queues/${encodeURIComponent(slug)}/next`, { method: 'PATCH' }),
  skipTicket: (slug) => request(`/queue/queues/${encodeURIComponent(slug)}/skip`, { method: 'PATCH' }),
  doneTicket: (slug) => request(`/queue/queues/${encodeURIComponent(slug)}/done`, { method: 'PATCH' }),
  recallTicket: (slug, number) =>
    request(`/queue/queues/${encodeURIComponent(slug)}/tickets/${encodeURIComponent(number)}/recall`, {
      method: 'PATCH',
    }),
  getPublicStatus: (slug, number) => {
    const qs = number !== undefined && number !== null ? `?number=${encodeURIComponent(number)}` : '';
    return request(`/queue/queue/${encodeURIComponent(slug)}${qs}`);
  },
  takeTicket: (slug, payload) =>
    request(`/queue/queue/${encodeURIComponent(slug)}/ticket`, {
      method: 'POST',
      body: payload,
    }),
};

export const profileApi = {
  get: () => request('/profile'),
  update: (payload) => request('/profile', { method: 'PATCH', body: payload }),
  changePassword: (payload) => request('/profile/password', { method: 'PATCH', body: payload }),
};
