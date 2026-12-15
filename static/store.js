export async function request(path = '', method = 'GET', data) {
  const response = await fetch('/api/tasks' + path, {
    method,
    headers: data ? { 'Content-Type': 'application/json' } : {},
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(String(response.status));
  if (response.status !== 204) return response.json();
}
