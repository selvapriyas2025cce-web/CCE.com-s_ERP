import axios from 'axios';

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api' });
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('my-connect-token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && localStorage.getItem('my-connect-token')) {
      localStorage.removeItem('my-connect-token');
      if (!window.location.pathname.startsWith('/login')) window.location.assign('/login');
    }
    return Promise.reject(error);
  }
);

export function downloadReport(params, format = 'csv') {
  return api.get('/reports/export', { params: { ...params, format }, responseType: 'blob' }).then(({ data }) => {
    const url = URL.createObjectURL(data);
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = `my-connect-calls.${format}`; anchor.click();
    URL.revokeObjectURL(url);
  });
}
