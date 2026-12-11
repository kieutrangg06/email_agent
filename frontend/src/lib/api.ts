const resolveApiBaseUrl = (): string => {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return process.env.NEXT_PUBLIC_LOCAL_API_URL || 'http://localhost:4000';
    }
    if (host.endsWith('onrender.com')) {
      return (
        process.env.NEXT_PUBLIC_API_URL ||
        'https://email-automation-api-a377.onrender.com'
      );
    }
    // Trên VPS / Custom Domain: nếu chạy qua cổng 3000 trực tiếp thì gọi sang :4000,
    // còn chạy qua Nginx Reverse Proxy (cổng 80/443) thì dùng same-origin '' (/api/v1/...)
    if (window.location.port === '3000') {
      return `${window.location.protocol}//${host}:4000`;
    }
    return '';
  }

  return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
};

export const API_BASE_URL = resolveApiBaseUrl();
