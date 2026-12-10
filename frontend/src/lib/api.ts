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
    const baked = process.env.NEXT_PUBLIC_API_URL;
    if (baked && !baked.includes('localhost') && !baked.includes('127.0.0.1')) {
      return baked;
    }
    return `${window.location.protocol}//${host}:4000`;
  }

  return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
};

export const API_BASE_URL = resolveApiBaseUrl();
