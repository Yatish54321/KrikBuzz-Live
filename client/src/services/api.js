export async function getJSON(path, signal) {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error("Request failed: " + response.status);
  return response.json();
}

export async function requestJSON(path, { method = "GET", body, token } = {}) {
  const response = await fetch(path, { method, headers: {
    "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {})
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) { const error = new Error(data.error || "Request failed"); error.status = response.status; throw error; }
  return data;
}

